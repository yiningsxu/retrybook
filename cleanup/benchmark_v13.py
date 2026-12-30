"""Re-run both IS-Net decoders with the exact 1.2 development fixtures, no annotated region."""
import hashlib
import json
from pathlib import Path
from statistics import median
import sys
import time

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from benchmark import SHA, distortion, metrics, pair, summarize
import worker
import worker_v12

DEST = HERE.parent / "test-results" / "cleanup-v13"
COLORS = ("black", "blue", "red", "pencil", "clean")
CASES = ("math-cn", "formula", "english", "geometry", "graph")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(session, stress):
    comp = []
    group = "stress" if stress else "standard"
    folder = DEST / group
    folder.mkdir(exist_ok=True, parents=True)
    ref = json.loads((HERE / "metrics.json").read_text(encoding="utf-8"))[
        "cleanup-stress" if stress else "cleanup"
    ]
    for ink in COLORS:
        for i, kind in enumerate(CASES):
            j = ("blue", "red", "pencil", "black", "clean").index(ink)
            index = (6000 if stress else 1000) + 11 * i + j
            a, b, m = pair(kind, ink if ink != "clean" else "black", index)
            if ink == "clean":
                b = a
                m[:] = 0
            if stress:
                a, b, m = distortion(a, b, m)
            row = dict(
                kind=kind,
                inkType=ink,
                seed=index,
                sha256=hashlib.sha256(b.tobytes()).hexdigest(),
            )
            results = [b]
            for key, mod in [("v12", worker_v12), ("v13", worker)]:
                begin = time.monotonic()
                image, _, warnings = mod.clean(b, session)
                row[key + "_ms"] = round((time.monotonic() - begin) * 1000, 1)
                row[key] = metrics(a, b, image, m)
                results.append(image)
            truth = next(
                item
                for item in ref["trials"]
                if item["kind"] == kind and item["inkType"] == ink
            )
            # Floating-point details may differ across OpenCV releases. Record any drift instead of hiding it.
            row["matchesRecordedV12"] = row["v12"] == truth["after"]
            comp.append(row)
            if ink == "black":
                Image.fromarray(np.hstack(results)).save(folder / (kind + "-black.png"))
        print(group, ink, flush=True)
    out = {}
    for ink in (*COLORS, "all"):
        subset = [
            r
            for r in comp
            if r["inkType"] == ink or ink == "all" and r["inkType"] != "clean"
        ]
        out[ink] = {}
        for key in ["v12", "v13"]:
            data = [r[key] for r in subset]
            out[ink][key] = dict(
                **summarize(data),
                medianMs=median([r[key + "_ms"] for r in subset]),
                n=len(subset),
                restoredAtLeast95=sum(
                    1 for r in data if r["ink"] and r["restored"] >= r["ink"] * 0.95
                )
            )
    return dict(summary=out, trials=comp)


if __name__ == "__main__":
    session = worker.load_model(HERE / "models" / "finetuned_e.onnx", SHA)
    if session is None:
        raise SystemExit("请先安装 IS-Net 模型。")
    result = dict(
        sha256=dict(
            model=SHA,
            v12=digest(HERE / "worker_v12.py"),
            v13=digest(HERE / "worker.py"),
        ),
        standard=run(session, False),
        stress=run(session, True),
    )
    (DEST / "metrics_v13.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    for key in ["standard", "stress"]:
        print(
            key,
            "matches v12",
            sum(row["matchesRecordedV12"] for row in result[key]["trials"]),
        )
        for name, stats in result[key]["summary"].items():
            print(name, stats)
