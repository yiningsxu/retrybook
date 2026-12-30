"""Local, non-generative handwriting segmentation. Input via stdin, output via stdout."""

import base64
import hashlib
import json
import sys
from io import BytesIO
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

cv2.setNumThreads(2)
AUTO = "IS-Net 手写分割 · 本机"
COLOR = "彩笔筛选 · 本机"
MISSING = "未安装手写分割模型，本次仅清除红蓝彩笔。"


def load_model(path, expected):
    if not path.exists():
        return None
    if path.stat().st_size != 176174239:
        raise ValueError("手写模型版本不符，请重新安装。")
    content = path.read_bytes()
    if hashlib.sha256(content).hexdigest() != expected:
        raise ValueError("手写模型校验失败，请重新安装。")
    import onnxruntime as ort

    ort.disable_telemetry_events()
    config = ort.SessionOptions()
    config.inter_op_num_threads = 1
    config.intra_op_num_threads = 3
    return ort.InferenceSession(content, config, providers=["CPUExecutionProvider"])


def estimate_ink(image, session, has_color):
    h, w = image.shape[:2]
    # Single questions only. Limit CPU memory even for extremely narrow or large crops.
    scale = min(1.35, 1056 / max(h, w), (640000 / (h * w)) ** 0.5)
    shape = (max(20, round(w * scale)), max(20, round(h * scale)))
    frame = cv2.resize(
        image, shape, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR
    )
    frame = cv2.copyMakeBorder(frame, 16, 16, 16, 16, cv2.BORDER_REPLICATE)
    if not has_color:
        # Reduce print contrast on the model copy only. This helps with dark monochrome pen marks.
        frame = cv2.convertScaleAbs(frame, alpha=0.66, beta=80)
    pixels = (frame.astype(np.float32) / 255.0 - 0.5).transpose(2, 0, 1)[None]
    logits = session.run(["logits"], {"input": pixels})[0][0, :, 16:-16, 16:-16]
    probs = np.exp(logits - logits.max(axis=0))
    probs /= probs.sum(axis=0)
    # Give priority to retaining print where both classes occupy the same pixel.
    prediction = probs[2] + 0.12 * probs[3]
    return cv2.resize(prediction, (w, h), interpolation=cv2.INTER_LINEAR)


def components(mask):
    return cv2.connectedComponentsWithStats(mask.astype("uint8"), connectivity=8)[1:3]


def averages(labels, values, areas):
    return np.bincount(
        labels.ravel(), weights=values.ravel(), minlength=len(areas)
    ) / np.maximum(areas, 1)


def segments(image, session, selected):
    h, w = image.shape[:2]
    k = max(13, int(round(max(h, w) / 40)) | 1)
    gray = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY)
    paper = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))
    contrast = paper.astype(np.int16) - gray
    r, g, b = [x.astype(np.int16) for x in cv2.split(image)]
    # The original image is never modified. Chroma differences use signed channels.
    chroma = np.maximum(r - np.maximum(g, b), b - np.maximum(r, g))
    visible = (contrast > 28) | (chroma > 45)
    color = (chroma > 38) & visible
    dark = ((gray < paper * 0.40) & (chroma < 32)) | (gray < paper * 0.18)
    too_colorful = color.mean() > 0.08
    ink = np.zeros((h, w), bool)
    warnings = []

    def dilate(mask, radius):
        return (
            cv2.dilate(mask.astype("uint8"), np.ones((2 * radius + 1,) * 2, np.uint8))
            != 0
        )

    if session is not None:
        confidence = estimate_ink(image, session, color.sum() > max(50, h * w * 0.0004))
        # Remove strongly indicated coloured components only. Repeatedly coloured print is not
        # guaranteed to be segmented, hence explicit preview and the colour-only alternative.
        labels, stats = components(color)
        areas = stats[:, 4]
        means = averages(labels, confidence, areas)
        picked = (means > 0.24) & (areas > 8)
        picked[0] = False
        ink |= picked[labels]

        # Pale pencil may cross black printing. Split on dark print to avoid clearing both together.
        pale = visible & ~dilate(dark, 1) & ~color
        labels, stats = components(pale)
        areas = stats[:, 4]
        means = averages(labels, confidence, areas)
        picked = (means > 0.41) & (areas > 18)
        picked[0] = False
        ink |= picked[labels]

        labels, stats = components(dark)
        _, _, width, height, areas = stats.T
        means = averages(labels, confidence, areas)
        # Keep long ruled lines, axes, and large connected diagrams even when a model trained
        # on lettering identifies a smooth curve as an answer.
        structure = (
            (width >= max(h, w) * 0.22)
            | (height >= max(h, w) * 0.22)
            | ((width > max(h, w) * 0.15) & (height > max(h, w) * 0.12))
        )
        protected = structure[labels] & dark
        if np.count_nonzero(protected & (confidence > 0.6)) > 50:
            warnings.append("图中长线和连通图形已优先保留，请查看图形附近是否有残笔。")
        picked = (means > (0.42 if selected else 0.61)) & (areas > 10) & ~structure
        picked[0] = False
        if not selected:
            size = max(h, w)
            # Compact labels near large two-dimensional drawings often look handwritten.
            # Preserve them even if the nearby model probability is high.
            diagram = structure & (width > 0.09 * size) & (height > 0.09 * size)
            diagram[0] = False
            small = (width < 0.055 * size) & (height < 0.045 * size)
            near_figure = np.zeros_like(small)
            if diagram.any():
                near = dilate(diagram[labels], int(size * 0.06))
                near_figure = (averages(labels, near, areas) > 0.15) & small
                picked &= ~near_figure
            # Extend across short gaps on the same answer line. No extension into figures
            # or to a low-confidence glyph detached from the handwritten cluster.
            if picked.any():
                dy, dx = max(3, int(size * 0.007)), max(7, int(size * 0.03))
                bridge = cv2.dilate(
                    picked[labels].astype(np.uint8),
                    np.ones((dy * 2 + 1, dx * 2 + 1), np.uint8),
                )
                neighbors = averages(labels, bridge, areas) > 0.12
                picked |= (
                    neighbors
                    & (means > 0.40)
                    & (areas > 10)
                    & ~structure
                    & ~near_figure
                )
        neutral = picked[labels]
        # The model can over-segment cropped print or diagrams. Withhold a destructive preview.
        if neutral.sum() > max(32, dark.sum() * 0.54) and not selected:
            neutral[:] = False
            warnings.append("黑色区域难以区分，请框选答案后再试，或手动遮挡。")
        ink |= neutral
        keep = dark & ~neutral
    else:
        ink |= color
        keep = dark
    if too_colorful:
        warnings.append("画面有大片颜色，彩色印刷内容也可能被擦除。请仔细核对。")
        if session is None and not selected:
            ink[:] = False
    # Tight edge expansion cleans antialiasing and JPEG fringe only where nearby ink was found.
    fringe = dilate(ink, 2) & ((contrast > 9) | (chroma > 14))
    filled = (
        cv2.morphologyEx(
            (ink | fringe).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)
        )
        != 0
    )
    # Disregard JPEG-sized isolated dark flecks only inside a selected stroke.
    labels, stats = components(keep)
    mask = filled & ~(keep & (stats[labels, 4] > 5))
    # Whole-image mode must not erase a lone punctuation mark, exponent, short minus
    # or a fragment of a diagram label. Tiny corrections can be selected explicitly.
    if (
        not selected
        and session is not None
        and mask.sum() < min(300, max(80, h * w * 0.0006))
    ):
        mask[:] = False
    return mask, warnings


def clean(image, session, rect=None):
    mask, warnings = segments(image, session, rect is not None)
    h, w = mask.shape
    if rect is not None:
        x, y, rw, rh = (rect[k] for k in ("x", "y", "w", "h"))
        x0, y0, x1, y1 = (
            round(x * w),
            round(y * h),
            round((x + rw) * w),
            round((y + rh) * h),
        )
        if x1 - x0 < 4 or y1 - y0 < 4:
            raise ValueError("选区太小，请重新框选。")
        mask[:y0, :] = False
        mask[y1:, :] = False
        mask[:, :x0] = False
        mask[:, x1:] = False
    out = image.copy()
    if mask.any():
        # Reconstruct only a smooth local paper colour; never synthesize a glyph or a graph.
        k = max(19, round(max(h, w) / 38) | 1)
        gray = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY)
        light = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))
        # Ignore foreground when estimating the paper tone. A simple dilation leaves a readable
        # bright ghost of the answer, especially on shaded pages.
        weights = (
            (gray.astype(np.int16) >= light.astype(np.int16) - 11) & ~mask
        ).astype(np.float32)
        n = cv2.boxFilter(weights, -1, (k, k))
        total = cv2.boxFilter(
            image.astype(np.float32) * weights[:, :, None], -1, (k, k)
        )
        paper = total / np.maximum(n[:, :, None], 1e-6)
        empty = n < 0.025
        if np.any(empty & mask):
            # Expand search for paper on dense answers.
            width = 3 * k
            n2 = cv2.boxFilter(weights, -1, (width, width))
            total2 = cv2.boxFilter(
                image.astype(np.float32) * weights[:, :, None], -1, (width, width)
            )
            paper[empty] = total2[empty] / np.maximum(n2[empty, None], 1e-6)
            paper[empty & (n2 < 0.025)] = (
                np.median(image[weights > 0], axis=0) if weights.any() else 255.0
            )
        out[mask] = np.rint(paper[mask]).clip(0, 255).astype(np.uint8)
    changed = int(np.count_nonzero(np.any(out != image, axis=2)))
    if changed:
        warnings.append("可能残留手迹或误擦印刷内容，请核对文字、公式和图形后再应用。")
    else:
        warnings.append("未找到可安全清除的笔迹，可框选答案或手动遮挡。")
    return out, changed, warnings


def main():
    options = json.loads(sys.argv[1])
    with Image.open(
        BytesIO(sys.stdin.buffer.read()), formats=("JPEG", "PNG")
    ) as opened:
        if (
            min(opened.size) < 20
            or max(opened.size) > 4000
            or opened.width * opened.height > 5000000
        ):
            raise ValueError(
                "请先裁剪为单道题，题图最长边不超过 4000 像素、总像素不超过 500 万。"
            )
        img = ImageOps.exif_transpose(opened).convert("RGBA")
        sheet = Image.new("RGB", img.size, "white")
        sheet.paste(img, mask=img.getchannel("A"))
        image = np.asarray(sheet)
    auto = options["mode"] == "auto"
    session = load_model(Path(sys.argv[2]), sys.argv[3]) if auto else None
    out, count, warnings = clean(image, session, options.get("rect"))
    if session is None and auto:
        warnings.insert(0, MISSING)
    if session is None and not auto:
        warnings.insert(0, "仅按颜色筛选红蓝笔迹，彩色印刷文字和图形可能一起被清除。")
    ok, encoded = cv2.imencode(
        ".png", out[:, :, ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 3]
    )
    if not ok:
        raise ValueError("无法生成预览，请缩小图片。")
    return {
        "engine": AUTO if session else COLOR,
        "changed": bool(count),
        "removedPixels": count,
        "image": "data:image/png;base64," + base64.b64encode(encoded).decode("ascii"),
        "warnings": warnings,
    }


if __name__ == "__main__":
    try:
        print(json.dumps(main(), ensure_ascii=True))
    except (ValueError, OSError, Image.DecompressionBombError) as error:
        message = (
            str(error)
            if isinstance(error, ValueError)
            and str(error).startswith(("请", "选区", "手写", "无法"))
            else "无法处理图片，请检查格式并重新裁剪。"
        )
        print(json.dumps({"error": message}, ensure_ascii=True))
