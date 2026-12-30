"""Build a second fixed-font corpus separately from the KaTeX development images.
Only fixed checked-in expressions from this repository are used. Don't feed student text to TeX.
"""
import json
from pathlib import Path
import subprocess
import os

HERE = Path(__file__).resolve().parent
TMP = HERE.parent / 'tmp/formula/fixtures'
TMP.mkdir(exist_ok=True, parents=True)
items = json.loads((HERE / "holdout.json").read_text(encoding='utf-8'))
doc = r"""\documentclass[12pt]{article}
\usepackage{amsmath}
\pagestyle{empty}
\begin{document}
"""
doc += '\n\\newpage\n'.join('\\[ '+latex+' \\]' for _,latex in items)
doc += '\n\\end{document}\n'
(TMP / "holdout.tex").write_text(doc)
env = {**os.environ, 'TEXMFVAR': str(TMP / 'texmf'), 'TEXMFCACHE':str(TMP / 'texmf')}
subprocess.run(["latex", "-no-shell-escape","-halt-on-error", "-interaction=batchmode","holdout.tex"],env=env,cwd=TMP,check=True)
subprocess.run(["dvipng", "-D", "192", "-T", "tight", "-bg","White","-o","tex-%d.png","holdout.dvi"],env=env,cwd=TMP,check=True)
from PIL import Image, ImageOps
for i in range(len(items)):
    with Image.open(TMP / f"tex-{i+1}.png") as img:
        ImageOps.expand(img.convert("RGB"), border=15, fill='white').save(TMP / f'holdout-{i}.jpg',quality=94)
