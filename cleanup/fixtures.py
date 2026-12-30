"""Controlled document fixtures with paired print and pen masks. No external or student data."""

from pathlib import Path
import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
# Skeletal paths for each pen stroke. Reproducible fixtures, not handwritten by students.
GLYPHS = {
    "x": [
        [(0, 14), (10, 14), (21, 32), (29, 54), (39, 54)],
        [(42, 12), (31, 16), (18, 35), (-2, 56)],
    ],
    "=": [[(0, 27), (18, 24), (37, 24)], [(0, 43), (21, 41), (39, 41)]],
    "5": [
        [
            (38, 2),
            (28, 1),
            (8, 4),
            (5, 30),
            (19, 22),
            (30, 24),
            (37, 32),
            (34, 46),
            (26, 57),
            (11, 59),
            (1, 53),
        ]
    ],
    "2": [
        [
            (2, 15),
            (13, 5),
            (24, 1),
            (33, 6),
            (33, 19),
            (26, 29),
            (4, 54),
            (3, 58),
            (20, 55),
            (38, 55),
        ]
    ],
    "3": [
        [
            (1, 9),
            (17, 3),
            (31, 5),
            (19, 20),
            (10, 26),
            (23, 24),
            (32, 28),
            (35, 38),
            (29, 50),
            (18, 56),
            (5, 55),
        ]
    ],
    "-": [[(0, 32), (18, 29), (39, 29)]],
    "B": [
        [(9, 3), (4, 58)],
        [
            (3, 6),
            (23, -1),
            (33, 6),
            (29, 18),
            (8, 30),
            (26, 26),
            (37, 33),
            (35, 44),
            (22, 54),
            (4, 56),
        ],
    ],
    "✓": [[(-10, 22), (9, 46), (16, 56), (23, 44), (44, 13), (78, -22)]],
    "×": [[(0, 0), (30, 30), (59, 50)], [(51, -9), (33, 18), (2, 63)]],
    "解": [
        [(15, 0), (1, 17)],
        [(7, 11), (24, 9), (17, 20)],
        [(1, 20), (19, 18), (20, 56), (13, 53)],
        [(2, 20), (0, 40), (-5, 57)],
        [(10, 22), (8, 54)],
        [(2, 31), (19, 28)],
        [(2, 43), (19, 39)],
        [(29, 7), (53, 3), (49, 19), (42, 16)],
        [(37, 7), (32, 15), (25, 22)],
        [(31, 25), (27, 33)],
        [(30, 31), (55, 27)],
        [(39, 20), (37, 59)],
        [(24, 42), (57, 38)],
    ],
}
COLORS = {
    "blue": (23, 51, 174),
    "red": (200, 25, 39),
    "pencil": (137, 132, 128),
    "black": (20, 19, 18),
}


def draw(shape, marks, rng):
    mask = np.zeros(shape, np.uint8)
    for text, x, y, size, angle in marks:
        a = angle * np.pi / 180
        rotate = np.array([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]])
        advance = 0
        for char in text:
            for stroke in GLYPHS[char]:
                coords = np.float32(stroke)
                coords += rng.normal(0, 1.1, coords.shape)
                coords[:, 0] -= 0.09 * coords[:, 1]
                coords[:, 0] += advance
                coords = coords.dot(rotate) * size + [x, y]
                cv2.polylines(
                    mask,
                    [coords.round().astype(np.int32)],
                    False,
                    255,
                    int(max(2, size * 4.2)),
                    cv2.LINE_AA,
                )
            advance += 74 if char == "解" else rng.uniform(46, 56)
    return mask


def lines():
    pic = np.full((500, 1050, 3), 255, np.uint8)
    cv2.putText(
        pic,
        "y = f(x)",
        (66, 85),
        cv2.FONT_HERSHEY_TRIPLEX,
        1.85,
        (10, 10, 10),
        3,
        cv2.LINE_AA,
    )
    cv2.line(pic, (450, 42), (450, 462), (20, 20, 20), 3)
    cv2.line(pic, (188, 360), (750, 360), (20, 20, 20), 3)
    pts = np.array(
        [(x, int(408 - (x - 450) ** 2 / 152)) for x in range(230, 670)], dtype=np.int32
    )
    cv2.polylines(pic, [pts], False, (23, 23, 23), 3, cv2.LINE_AA)
    cv2.putText(
        pic, "O", (406, 402), cv2.FONT_HERSHEY_SIMPLEX, 1.25, (0, 0, 0), 2, cv2.LINE_AA
    )
    return pic


def sheet(kind):
    if kind == "graph":
        return lines()
    orig = np.array(
        Image.open(ROOT / "ocr" / "fixtures" / (kind + ".png")).convert("RGB")
    )
    return cv2.copyMakeBorder(
        orig,
        0,
        185 if kind == "formula" else 15,
        0,
        0,
        cv2.BORDER_CONSTANT,
        value=(255, 255, 255),
    )


def jpeg(arr):
    # JPEG encode/decode in RGB order, using cv2 for stable paired alignments.
    return cv2.imdecode(
        cv2.imencode(".jpg", arr[:, :, ::-1], [cv2.IMWRITE_JPEG_QUALITY, 94])[1], 1
    )[:, :, ::-1].copy()


def pair(kind, ink, index=0):
    rng = np.random.default_rng(1487 + index)
    clean = sheet(kind)
    h, w = clean.shape[:2]
    strokes = {
        "math-cn": [("x=5", 728, 96, 1.22, -5)],
        "english": [("B", 960, 32, 1.18, -8)],
        "formula": [
            ("解", 72, 300, 1.28, 4),
            ("x=-2", 228, 296, 1.31, -4),
            ("x=-3", 542, 286, 1.19, -3),
        ],
        "geometry": [
            ("5", 564, 232, 1.1, 3),
            ("3", 314, 279, 1, -10),
            ("✓", 932, 293, 1.52, -7),
        ],
        "graph": [("x=2", 754, 182, 1, -8), ("×", 645, 301, 1.25, -5)],
    }[kind]
    pen = draw((h, w), strokes, rng)
    if kind == "english":
        cv2.ellipse(pen, (495, 155), (61, 37), -7, 0, 360, 255, 4, cv2.LINE_AA)
    if kind == "math-cn":
        cv2.line(pen, (763, 182), (960, 162), 255, 3, cv2.LINE_AA)
    if kind == "geometry":
        cv2.line(pen, (296, 373), (581, 285), 255, 4, cv2.LINE_AA)
    if kind == "formula":
        cv2.line(clean, (34, 399), (812, 399), (20, 20, 20), 2, cv2.LINE_AA)
    y, x = np.indices((h, w), dtype=np.float32)
    lighting = 0.90 + 0.04 * np.sin(5 * x / w) + 0.04 * y / h
    if ink in ("pencil", "red"):
        lighting = lighting - 0.11 * np.exp(
            -((x / w - 0.45) ** 2 / 0.045 + (y / h - 0.52) ** 2 / 0.30)
        )
    lighting = lighting[:, :, None]
    clean = clean * lighting + rng.normal(0, 1.25, (h, w, 1))
    clean = clean.clip(0, 255).astype(np.uint8)
    rgb = np.float32(COLORS[ink]) + rng.normal(
        0, 12 if ink == "pencil" else 4, (h, w, 1)
    )
    alpha = pen[:, :, None] / 255.0
    mixed = (
        (clean * (1 - alpha) + np.minimum(clean, rgb * lighting) * alpha)
        .clip(0, 255)
        .astype("uint8")
    )
    return jpeg(clean), jpeg(mixed), pen


if __name__ == "__main__":
    target = ROOT / "cleanup/fixtures"
    target.mkdir(exist_ok=True)
    for i, (kind, ink) in enumerate(
        [
            ("math-cn", "blue"),
            ("geometry", "red"),
            ("formula", "black"),
            ("english", "pencil"),
        ]
    ):
        a, b, m = pair(kind, ink, i)
        Image.fromarray(b).save(target / (kind + "-" + ink + ".png"))
