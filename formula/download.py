"""Installation only. Download versioned ONNX weights or copy an offline set with checksum verification."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parent
TARGET = ROOT / "models"
SPEC = json.loads((ROOT / "models.json").read_text(encoding='utf-8'))


def verified(path: Path, entry: dict) -> bool:
    if not path.is_file() or path.stat().st_size != entry["bytes"]:
        return False
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest() == entry["sha256"]


def install(name, spec, offline, verify):
    dest = TARGET / name
    if verified(dest, spec):
        print(f"{name}　校验通过")
        return
    if verify:
        raise SystemExit(f"{name}　缺少文件或校验失败，请重新安装。")
    if dest.exists():
        raise SystemExit(f"{dest} 与版本清单不符，请先备份并移走此文件。")
    temp = None
    try:
        with tempfile.NamedTemporaryFile(dir=TARGET, delete=False) as fp:
            temp = Path(fp.name)
            reader = (offline / name).open("rb") if offline else urllib.request.urlopen(spec["url"], timeout=120)
            with reader:
                total = 0
                while chunk := reader.read(1024 * 1024):
                    total += len(chunk)
                    if total > spec["bytes"]:
                        raise ValueError(f"{name} 文件大小超出清单。")
                    fp.write(chunk)
        if not verified(temp, spec):
            raise ValueError(f"{name}　SHA-256 不匹配，未安装。")
        os.replace(temp, dest)
        print(f"{name}　已安装")
    finally:
        if temp:
            temp.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--offline", type=Path, help="从已有权重目录离线安装")
    mode.add_argument("--verify", action="store_true", help="仅校验已安装文件，完全离线")
    args = parser.parse_args()
    if not args.verify:
        TARGET.mkdir(exist_ok=True)
    for name, spec in SPEC.items():
        install(name, spec, args.offline, args.verify)
