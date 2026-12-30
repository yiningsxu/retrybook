"""Local OCR for one cropped question. Input bytes on stdin, one JSON object on stdout."""
from io import BytesIO
import json
import re
import sys
from PIL import Image, ImageOps

# Only mark up a conservative subset of inline arithmetic. In particular,
# do not guess whether "x2" is a subscript, exponent, or OCR error.
MATH_RUN = re.compile(r"[a-zA-Z0-9²³⁰¹⁴⁵⁶⁷⁸⁹.()\t +\-−=<>≤≥≠±×÷*/^]+")
SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹"
POWER = re.compile(f"[{SUPERSCRIPTS}]+")
EXPONENTS = str.maketrans(SUPERSCRIPTS, "0123456789")
SYMBOLS = str.maketrans({
    "−": "-", "≤": r"\le ", "≥": r"\ge ", "≠": r"\ne ",
    "±": r"\pm ", "×": r"\times ", "÷": r"\div ", "*": r"\times ",
})


def math_run(match):
    raw = match.group()
    expr = raw.strip().rstrip(".")
    if not expr or re.search(r"[A-Za-z]{3,}", expr):
        return raw
    if not re.search(r"[=+±×÷*<>≤≥≠^]|[\d)]\s*[-−/]\s*\d", expr) and not POWER.search(expr):
        return raw
    if not re.search("[a-zA-Z0-9]", expr) or expr.count("(") != expr.count(")"):
        return raw
    latex = POWER.sub(lambda m: "^{" + m[0].translate(EXPONENTS) + "}", expr)
    latex = re.sub(r"\s+", "", latex).translate(SYMBOLS)
    return raw.replace(expr, f"${latex}$", 1)


def read_page():
    try:
        with Image.open(BytesIO(sys.stdin.buffer.read()), formats=("JPEG", "PNG")) as src:
            if src.width * src.height > 24_000_000 or max(src.size) > 10000:
                return {"error": "图片过大，请先裁剪到单道题。"}
            if min(src.size) < 15 or max(src.size) > 50 * min(src.size):
                return {"error": "选区过窄，请重新框选完整的题目。"}
            src.thumbnail((1750, 1750), Image.Resampling.LANCZOS)
            page = ImageOps.exif_transpose(src)
            if "A" in page.getbands() or "transparency" in page.info:
                rgba = page.convert("RGBA")
                page = Image.new("RGB", rgba.size, "white")
                page.paste(rgba, mask=rgba.getchannel("A"))
            else:
                page = page.convert("RGB")
    except (ValueError, OSError, Image.DecompressionBombError):
        return {"error": "无法读取图片，请改用有效的 JPG 或 PNG 题图。"}

    import onnxruntime as ort
    ort.disable_telemetry_events()
    from rapidocr_onnxruntime import RapidOCR
    import cv2
    cv2.setNumThreads(2)
    # A long, narrow crop should not have its shorter side scaled to full-page resolution.
    engine = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1, det_limit_type="max")
    boxes, _ = engine(page)
    if not boxes:
        return {"error": "没有识别到清晰的文字，请调整选区或直接保存题图。"}

    lines = []
    uncertain = False
    for polygon, text, confidence in boxes:
        if not text.strip():
            continue
        uncertain |= confidence < 0.85
        y = [point[1] for point in polygon]
        middle = sum(y) / len(y)
        height = max(y) - min(y)
        left = min(point[0] for point in polygon)
        # Rejoin fragments on a shared baseline and keep distinct lines separate.
        if not lines or abs(middle - lines[-1][0]) > min(lines[-1][1], height) * 0.48:
            lines.append((middle, height, []))
        lines[-1][2].append((left, text.strip(), min(y), max(y), max(p[0] for p in polygon)))

    # Keep the original recognized strings and line positions for optional formula recognition.
    # Coordinates refer to the oriented image, regardless of the size used for inference.
    def relative(value, side):
        return max(0.0, min(1.0, float(value)/side))
    layout = [{
        "text": " ".join(part[1] for part in sorted(items)),
        "left": relative(min(p[0] for p in items), page.width),
        "right": relative(max(p[4] for p in items), page.width),
        "top": relative(min(p[2] for p in items), page.height),
        "bottom": relative(max(p[3] for p in items), page.height),
    } for _, _, items in lines]
    rows = [r["text"] for r in layout]
    raw = "\n".join(rows)
    if not raw:
        return {"error": "未检测到文字，可直接保存题图。"}
    output = raw if "$" in raw else MATH_RUN.sub(math_run, raw)
    warnings = []
    if uncertain:
        warnings.append("部分文字识别把握较低，请对照题图核实。")
    if "$" in output:
        warnings.append("请核对运算符、上下标和分数。")
    return {"engine": "RapidOCR · PP-OCRv4", "text": output, "warnings": warnings, "lines": layout}


if __name__ == "__main__":
    print(json.dumps(read_page(), ensure_ascii=True))
