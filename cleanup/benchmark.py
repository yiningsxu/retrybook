"""Compare unmodified legacy practice images against local handwriting segmentation.

Both runs consume the same compressed image, no manual rect or answer location supplied.
"""

import json
from pathlib import Path
import time
import sys
import cv2
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from fixtures import pair, jpeg
# Keep the historical benchmark reproducible after the 1.3 upgrade.
from worker_v12 import clean, load_model

SHA = "e396488615dff875476934b2d43c94ecc1d1545ad608e67be79bf8ef9d0b0087"
STRESS = "--stress" in sys.argv
DEST = HERE.parent / "test-results" / ("cleanup-stress" if STRESS else "cleanup")


def distortion(base, image, mask):
    """No additional decisions are made from labels. The camera transform is identical for all three."""
    h, w = mask.shape
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    dst = (
        np.float32(
            [
                [w * 0.05, h * 0.07],
                [w * 0.965, h * 0.01],
                [w * 0.982, h * 0.96],
                [w * 0.03, h * 0.99],
            ]
        )
        * 0.72
    )
    matrix = cv2.getPerspectiveTransform(src, dst)

    def warped(arr):
        b = cv2.warpPerspective(
            arr,
            matrix,
            (round(w * 0.72), round(h * 0.72)),
            borderMode=cv2.BORDER_REPLICATE,
        )
        b = cv2.GaussianBlur(b, (3, 3), 0.68)
        return jpeg(b) if b.ndim == 3 else b

    return warped(base), warped(image), warped(mask)


def gray(a):
    return cv2.cvtColor(a, cv2.COLOR_RGB2GRAY).astype(np.int16)


def metrics(original, annotated, result, mask):
    # Deliberately omit intersections from the removal denominator so that an answer
    # crossing a printed outline cannot score higher by destroying that outline.
    before, raw, after = map(gray, [original, annotated, result])
    ink = (mask > 90) & (before > 165) & (before - raw >= 35)
    printed = before < 145
    lost = (after - before) > 35
    residual = np.abs(before - after) > 18
    return {
        "ink": int(ink.sum()),
        "restored": int((ink & ~residual).sum()),
        "print": int(printed.sum()),
        "printLost": int((printed & lost).sum()),
        "overlap": int((printed & (mask > 90)).sum()),
        "darkResidualMAE": round(float(np.mean(np.abs(after - before)[ink])), 2)
        if ink.any()
        else None,
    }


def summarize(rows):
    counts = {
        key: sum(r[key] for r in rows)
        for key in ("ink", "restored", "print", "printLost", "overlap")
    }
    return dict(
        **counts,
        restoredPercent=round(100 * counts["restored"] / counts["ink"], 2)
        if counts["ink"]
        else None,
        printLostPercent=round(100 * counts["printLost"] / counts["print"], 3),
    )


if __name__ == "__main__":
    DEST.mkdir(exist_ok=True, parents=True)
    session = load_model(HERE / "models" / "finetuned_e.onnx", SHA)
    if session is None:
        raise SystemExit("请先执行 node cleanup/install.mjs")
    trials = []
    for i, kind in enumerate(["math-cn", "formula", "english", "geometry", "graph"]):
        for j, ink in enumerate(["blue", "red", "pencil", "black", "clean"]):
            base, image, mask = pair(
                kind,
                ink if ink != "clean" else "black",
                (6000 if STRESS else 1000) + 11 * i + j,
            )
            if ink == "clean":
                image = base
                mask[:] = 0
            if STRESS:
                base, image, mask = distortion(base, image, mask)
            begin = time.monotonic()
            out, count, warnings = clean(image, session)
            elapsed = round(time.monotonic() - begin, 3)
            m = metrics(base, image, out, mask)
            item = {
                "kind": kind,
                "inkType": ink,
                "timing": elapsed,
                "before": metrics(base, image, image, mask),
                "after": m,
                "colorOnly": metrics(base, image, clean(image, None)[0], mask),
            }
            trials.append(item)
            print(kind, ink, summarize([m]), elapsed, flush=True)
            # keep full side-by-side renderings for inspecting weak cases
            Image.fromarray(np.hstack([image, out])).save(
                DEST / (kind + "-" + ink + ".png")
            )
    groups = {}
    for key in ["blue", "red", "pencil", "black", "clean", "all"]:
        rows = [
            item
            for item in trials
            if item["inkType"] == key or (key == "all" and item["inkType"] != "clean")
        ]
        groups[key] = {
            stage: summarize([r[stage] for r in rows])
            for stage in ("before", "colorOnly", "after")
        }
    result = {"modelSHA256": SHA, "groups": groups, "trials": trials}
    (DEST / "benchmark.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    )
    print(json.dumps(groups, indent=2))
