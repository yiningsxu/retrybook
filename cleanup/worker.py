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


def estimate_ink(image, session, has_color, zoom=1.0):
    h, w = image.shape[:2]
    # Single questions only. Limit CPU memory even for extremely narrow or large crops.
    scale = zoom * min(1.35, 1056 / max(h, w), (640000 / (h * w)) ** 0.5)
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


def encircled_answers(dark, confidence, size):
    """Conservatively separate a hand-drawn oval fused with the word inside it."""
    answer = np.zeros_like(dark)
    if min(dark.shape) < 40:
        return answer
    outlines, _ = cv2.findContours(
        dark.astype("uint8"), cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE
    )
    h, w = dark.shape
    for contour in outlines:
        x, y, a, b = cv2.boundingRect(contour)
        if not (
            size * 0.045 < a < size * 0.32
            and size * 0.038 < b <= a * 1.13
            and b > 20
            and a < 3.3 * b
        ):
            continue
        if cv2.contourArea(contour, oriented=True) < a * b * 0.42:
            continue
        # Fit the *inner* rim after discarding protruding printed letters.
        center = contour[:, 0, :] - [x + (a - 1) * 0.5, y + (b - 1) * 0.5]
        rim = contour[np.linalg.norm(center / [a * 0.5, b * 0.5], axis=1) > 0.87]
        for _ in range(3):
            if len(rim) < max(16, len(contour) * 0.61):
                break
            try:
                ((cx, cy), (u, v), angle) = cv2.fitEllipse(rim)
            except cv2.error:
                break
            if not np.isfinite([cx, cy, u, v, angle]).all():
                break
            if min(u, v) < 0.6 * b or max(u, v) > 1.4 * max(a, b):
                break
            theta = np.deg2rad(angle)
            sn, cs = np.sin(theta), np.cos(theta)
            projected = (contour[:, 0, :] - [cx, cy]) @ np.array([[cs, -sn], [sn, cs]])
            rim = contour[
                abs(np.linalg.norm(projected / [u * 0.5, v * 0.5], axis=1) - 1) < 0.047
            ]
        else:
            pad = max(5, round(b * 0.22))
            x0, x1 = max(0, x - pad), min(w, x + a + pad)
            y0, y1 = max(0, y - pad), min(h, y + b + pad)
            yy, xx = np.ogrid[y0:y1, x0:x1]
            X = ((xx - cx) * cs + (yy - cy) * sn) / (u * 0.5)
            Y = ((yy - cy) * cs - (xx - cx) * sn) / (v * 0.5)
            r = np.hypot(X, Y)
            delta = (
                (r - 1) * r / np.maximum(1e-5, np.hypot(X / (u * 0.5), Y / (v * 0.5)))
            )
            roi = dark[y0:y1, x0:x1]
            core = roi & (r < 0.8)
            if core.sum() < a * b * 0.02:
                continue
            # Estimate pen width from fractions of complete concentric foreground rings.
            thick = 0
            for j in range(min(13, round(b * 0.14))):
                band = (delta >= j) & (delta < j + 1)
                if band.sum() < 8 or roi[band].mean() < 0.78:
                    break
                thick += 1
            if thick < 2:
                continue
            candidate = roi & (delta >= -1.4) & (delta <= thick + 1.2)
            if confidence[y0:y1, x0:x1][candidate].mean() < 0.18:
                continue
            # Do not remove crossings with glyphs continuing through both sides.
            radius = thick + 4
            support = np.ones((2 * radius + 1, 2 * radius + 1), np.uint8)
            inside = cv2.dilate((roi & (delta < -1.4)).astype("uint8"), support)
            outside = cv2.dilate((roi & (delta > thick + 1.2)).astype("uint8"), support)
            answer[y0:y1, x0:x1] |= candidate & ((inside & outside) == 0)
    return answer


def crossing_marks(large, dark, confidence, typical):
    """Detach suspicious pen branches from image-wide rulings without infilling the ruling."""
    h, w = dark.shape
    size = max(h, w)
    result = np.zeros_like(dark)
    if not np.any(large):
        return result
    lines = cv2.HoughLinesP(
        large.astype("uint8"),
        1,
        np.pi / 720,
        threshold=max(20, int(size * 0.095)),
        minLineLength=size * 0.16,
        maxLineGap=2,
    )
    if lines is None:
        return result
    guides = np.zeros_like(dark, dtype="uint8")
    for x0, y0, x1, y1 in lines.reshape(-1, 4)[:200]:
        dx, dy = abs(x1 - x0), abs(y1 - y0)
        if min(dx, dy) < 0.06 * max(dx, dy) or np.hypot(dx, dy) > size * 0.31:
            cv2.line(
                guides,
                (int(x0), int(y0)),
                (int(x1), int(y1)),
                1,
                max(5, round(size * 0.006)),
            )
    if not np.any(guides):
        return result
    free = large & (guides == 0)
    labels, stats = components(free)
    _, _, W, H, A = stats.T
    confidence_score = averages(labels, confidence, A)
    distances = cv2.distanceTransform(free.astype("uint8"), cv2.DIST_L2, 5)
    ridge = (distances >= cv2.dilate(distances, np.ones((3, 3), np.uint8))) & free
    radius = averages(
        labels[ridge], distances[ridge], np.bincount(labels[ridge], minlength=len(A))
    )
    candidates = (
        (confidence_score > 0.66)
        & (radius >= max(1.6, typical * 1.12))
        & (W > size * 0.017)
        & (W < size * 0.19)
        & (H > size * 0.014)
        & (H < size * 0.14)
        & (A > size * 0.19)
    )
    candidates[0] = False
    result = candidates[labels]
    return result


def neutral_marks(gray, paper, chroma, confidence, second, selected):
    """Classify neutral strokes using two model scales and local pen vs print geometry."""
    h, w = gray.shape
    size = max(h, w)
    dark = ((gray < paper * 0.52) & (chroma < 32)) | (gray < paper * 0.18)
    labels, stats = components(dark)
    _, _, width, height, area = stats.T
    means = averages(labels, confidence, area)
    extra = averages(labels, second, area)

    # Estimate stroke radii on local ridges, not at their antialiased edges.
    distance = cv2.distanceTransform(dark.astype("uint8"), cv2.DIST_L2, 5)
    ridge = dark & (distance >= cv2.dilate(distance, np.ones((3, 3), np.uint8)))
    ridges = labels[ridge]
    count = np.bincount(ridges, minlength=len(area))
    radius = averages(ridges, distance[ridge], count)
    deviations = np.sqrt(
        np.maximum(0, averages(ridges, distance[ridge] ** 2, count) - radius**2)
    )
    solid = deviations <= 0.32 * radius
    compact = (
        (width < size * 0.066)
        & (height < size * 0.075)
        & (width >= 4)
        & (height >= 5)
        & (area > 20)
        & (count >= 4)
    )
    compact[0] = False
    if compact.sum() >= 6:
        typical = np.percentile(radius[compact], 30)
        text_height = np.percentile(height[compact], 63)
    else:
        typical, text_height = max(1, size / 560), size / 27
    light_print = (
        (area >= 6)
        & (height >= 3)
        & (height < size * 0.05)
        & (width < size * 0.05)
        & (count >= 2)
    )
    if light_print.sum() >= 15 and np.median(radius[light_print]) < 1.25:
        typical = min(typical, 1.12)
        text_height = min(text_height, np.percentile(height[light_print], 80))
    # Handwritten additions often have a larger, more uniform stroke than nearby typeset text.
    heavy = (radius >= max(1.65, typical * 1.40)) & solid & (count > 6)
    emphatic = (radius >= max(1.95, typical * 1.66)) & solid & (count > 10)
    large = (height > text_height * 1.22) | (width > text_height * 1.20)
    structure = (
        (width > size * 0.21)
        | (height > size * 0.21)
        | ((width > size * 0.15) & (height > size * 0.12))
    )
    structure[0] = False
    diagram = structure & (width > size * 0.085) & (height > size * 0.085)
    near_figure = np.zeros_like(compact)
    if diagram.any():
        near = cv2.dilate(
            diagram[labels].astype("uint8"),
            np.ones((int(size * 0.12) | 1,) * 2, np.uint8),
        )
        near_figure = (
            (averages(labels, near, area) > 0.12)
            & (width < size * 0.055)
            & (height < size * 0.045)
        )
    score = np.maximum(0.68 * means + 0.32 * extra, 0.9 * extra)
    eligible = (area > 10) & ~structure
    eligible[0] = False
    trusted = (means > 0.64) & ((extra > 0.28) | (means > 0.8))
    probable = ((score > 0.47) & heavy & large) | (score > 0.72)
    # Guard against isolated high-confidence punctuation, diagram and equation symbols.
    picked = eligible & (trusted | probable | ((score > 0.16) & emphatic & large))
    if selected:
        picked |= eligible & (
            (means > 0.44) | (extra > 0.51) | (heavy & (score > 0.16))
        )
    else:
        picked &= ~near_figure
    if picked.any():
        dy, dx = max(3, int(size * 0.009)), max(8, int(size * 0.045))
        bridge = cv2.dilate(
            picked[labels].astype("uint8"), np.ones((2 * dy + 1, 2 * dx + 1), np.uint8)
        )
        neighbor = averages(labels, bridge, area) > 0.10
        picked |= (
            eligible
            & neighbor
            & ~near_figure
            & ((score > 0.42) | (heavy & (score > 0.19)) | (emphatic & large))
        )
    if picked.any():
        adjacent = cv2.dilate(
            picked[labels].astype("uint8"),
            np.ones((int(0.024 * size) | 1, int(0.18 * size) | 1), np.uint8),
        )
        line = averages(labels, adjacent, area) > 0.1
        picked |= (
            line
            & eligible
            & ~near_figure
            & ((emphatic & large) | ((radius > 1.82) & (score > 0.35) & solid))
        )
    if not selected:
        picked &= (radius >= 1.35) | ((score > 0.85) & (area > 50))
    neutral = picked[labels]
    # If a response fills most of a close-up, retain thin print and only return well-supported strokes.
    if neutral.sum() > max(32, dark.sum() * 0.54) and not selected:
        picked &= (
            (heavy & large)
            | (heavy & (score > 0.36))
            | (emphatic & neighbor)
            | ((radius > 1.85) & (score > 0.35) & (area > 38) & solid)
        )
        neutral = picked[labels]
    confidence_blend = np.maximum(confidence, second)
    large_ink = structure[labels] & dark
    neutral |= crossing_marks(large_ink, dark, confidence_blend, typical)
    rings = encircled_answers(dark, confidence_blend, size)
    if rings.any():
        # Ring pixels can share one component with the answer choices.
        # In that case trust only the estimated rim, not the entire component.
        protected_ring = np.zeros(len(area), dtype=bool)
        protected_ring[np.unique(labels[rings])] = True
        neutral &= ~protected_ring[labels]
        neutral |= rings
    # A long, isolated checkmark must not be mistaken for a thin printed diagram.
    isolated = (
        structure
        & emphatic
        & (score > 0.62)
        & (width < size * 0.40)
        & (height < size * 0.16)
        & (height > size * 0.05)
    )
    neutral |= isolated[labels]
    return neutral, dark, large_ink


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
        # Do not treat cyan/magenta textbook construction lines as red-blue annotations.
        extra_hue = ((np.abs(g - b) > 62) & (r > b)) | ((np.abs(g - r) > 62) & (b > r))
        picked = (
            (means > 0.24) & (areas > 8) & (averages(labels, extra_hue, areas) < 0.28)
        )
        picked[0] = False
        ink |= picked[labels]

        # Pale pencil may cross black printing. Split on dark print to avoid clearing both together.
        pale = visible & ~dilate(dark, 1) & ~color
        labels, stats = components(pale)
        areas = stats[:, 4]
        means = averages(labels, confidence, areas)
        thick_pale = cv2.erode(pale.astype("uint8"), np.ones((3, 3), np.uint8))
        interior = averages(labels, thick_pale, areas)
        tone = averages(labels, (gray > paper * 0.45) & (gray < paper * 0.70), areas)
        picked = (means > 0.41) & (areas > 18) & (averages(labels, chroma, areas) < 20)
        pencil = picked & (interior > 0.28) & (tone > 0.46) & (areas > 65)
        pencil[0] = False
        soft_marks = areas[pencil].sum() > max(200, h * w * 0.0009)
        if not soft_marks:
            picked &= (tone > 0.47) & (interior > 0.29) & (areas > 66)
        picked[0] = False
        ink |= picked[labels]

        # The second pass works on a neutral paper copy even if a textbook contains coloured print.
        second = estimate_ink(
            cv2.cvtColor(gray, cv2.COLOR_GRAY2RGB), session, False, 0.78
        )
        saturation = np.maximum.reduce((r, g, b)) - np.minimum.reduce((r, g, b))
        neutral, dark, protected = neutral_marks(
            gray, paper, saturation, confidence, second, selected
        )
        if np.count_nonzero(protected & (confidence > 0.6)) > 50:
            warnings.append("图中长线和连通图形已优先保留，请查看图形附近是否有残笔。")
        if soft_marks:
            # A layer of faint strokes makes otherwise normal, dark print appear handwritten.
            # Require both independent views to agree, and keep all diagram branches intact.
            labels, stats = components(neutral & ~protected)
            areas = stats[:, 4]
            neutral &= (
                (averages(labels, confidence, areas) > 0.84)
                & (averages(labels, second, areas) > 0.81)
                & (areas > 65)
            )[labels]
            neutral &= ~protected
        ink |= neutral
        keep = (
            ((gray < paper * 0.40) & (chroma < 32)) | (gray < paper * 0.18)
        ) & ~neutral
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
            raise ValueError("请先裁剪为单道题，题图最长边不超过 4000 像素、总像素不超过 500 万。")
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
