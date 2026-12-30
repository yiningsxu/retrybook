"""Offline image-to-LaTeX inference on an explicitly chosen region, via RapidAI's ONNX models."""
import io
import json
import re
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

HERE = Path(__file__).resolve().parent
MODELS = HERE / "models"
cv2.setNumThreads(2)


def open_image(raw, region):
    with Image.open(io.BytesIO(raw), formats=("JPEG", "PNG")) as file:
        if file.width * file.height > 24_000_000 or max(file.size) > 10000:
            raise ValueError("题图过大，请先缩小。")
        image = ImageOps.exif_transpose(file)
        if region:
            y = max(0, int(image.height * region))
            image = image.crop((0, y, image.width, image.height))
        image.thumbnail((1750, 1750), Image.Resampling.LANCZOS)
        if "A" in image.getbands() or "transparency" in image.info:
            rgba = image.convert("RGBA")
            image = Image.new("RGB", image.size, "white")
            image.paste(rgba, mask=rgba.getchannel("A"))
        gray = np.asarray(image.convert("L"))
    if min(gray.shape) < 12 or max(gray.shape) > 40 * min(gray.shape):
        raise ValueError("公式选区过小或过窄，请重新框选。")
    if float(gray.std()) < 3:
        raise ValueError("未找到公式，请框选清晰的单个算式。")
    # Normalize lighting; avoid flattening small exponents, minus signs or fraction bars.
    if float(np.median(gray)) < 110:
        gray = 255 - gray
    lo, hi = np.percentile(gray, (0.5, 90))
    if hi - lo < 10:
        raise ValueError("题图对比度过低，请重新拍摄。")
    return np.clip((gray.astype(np.float32) - lo) * (255 / (hi - lo)), 0, 255).astype(np.uint8)


class Recognizer:
    def __init__(self):
        import onnxruntime as ort
        ort.disable_telemetry_events()
        from rapid_latex_ocr.utils import PreProcess, TokenizerCls
        from rapid_latex_ocr import LaTeXOCR

        # Preprocessing follows the MIT-licensed RapidAI 0.0.9 implementation.
        # Initialize only local models and never invoke the package's download path.
        self.max_dims, self.min_dims = [672, 192], [32, 32]
        self.pre_pro = PreProcess(max_dims=self.max_dims, min_dims=self.min_dims)
        self.tokenizer = TokenizerCls(MODELS / 'tokenizer.json')
        self.post_process = LaTeXOCR.post_process
        self.pre_process = LaTeXOCR.pre_process.__get__(self)
        self.loop_image_resizer = LaTeXOCR.loop_image_resizer.__get__(self)
        def make_session(name):
            options = ort.SessionOptions()
            options.intra_op_num_threads = 2
            options.inter_op_num_threads = 1
            options.log_severity_level = 3
            session = ort.InferenceSession(str(MODELS / name), sess_options=options,
                                           providers=['CPUExecutionProvider'])
            keys = [inp.name for inp in session.get_inputs()]
            return lambda values: session.run(None, dict(zip(keys, values)))
        self.image_resizer = make_session("image_resizer.onnx")
        self.encode = make_session("encoder.onnx")
        self.decode = make_session("decoder.onnx")

    def infer(self, tensor):
        # A greedy decoding pass with a hard bound for incorrect or very long crops.
        context = self.encode([tensor])[0]
        tokens = [1]
        losses = []
        for _ in range(110):
            seq = np.array([tokens], dtype=np.int64)
            logits = self.decode([seq, np.ones(seq.shape, dtype=bool), context])[0][0, -1]
            token = int(np.argmax(logits))
            losses.append(float(np.log(np.sum(np.exp(logits - logits[token])))))
            if token == 2:
                break
            tokens.append(token)
        else:
            return None
        if len(tokens) < 2:
            return None
        text = self.post_process(self.tokenizer.token2str(np.array([tokens[1:]]))[0]).strip()
        text = re.sub(r"\\(?:displaystyle|scriptstyle|textstyle|scriptscriptstyle|quad|qquad)\b", "", text)
        text = re.sub(r"\\[ ,;:!]", "", text).strip()
        if not re.search('[a-zA-Z0-9]', text) or text.count('{') != text.count('}') or len(text) > 720:
            return None
        # Confidence proxies guide multi-scale decoding only. They are not calibrated probabilities.
        risk = np.mean(losses) + 0.05 * max(losses)
        if re.search(r"\\(?:mathbf|mathcal|mathbb|mathsf|text|boldsymbol)\b", text):
            risk += 0.12
        return text, float(risk)

    def recognize(self, gray):
        rgb = cv2.cvtColor(gray, cv2.COLOR_GRAY2RGB)
        base = self.loop_image_resizer(rgb)
        results = []
        initial = self.infer(base)
        if initial:
            results.append(initial)
        # Test neighboring scales when the network is uncertain or the resizer is at an extreme.
        h,w = base.shape[-2:]
        if not initial or initial[1] > 0.06 or w <= 128 or h >= 64:
            cropped = self.pre_pro.pad(Image.fromarray(gray))
            for ratio in (1.25,0.80):
                target_w = min(672, max(32,round(w*ratio)))
                target_h = max(20, min(192, round(cropped.height*target_w/cropped.width)))
                tensor,_ = self.pre_process(cropped.convert("RGB"),1,target_w,target_h)
                attempt = self.infer(tensor)
                if attempt:
                    results.append(attempt)
        if not results:
            raise ValueError("未能识别完整公式，请重新框选。")
        def key(text):
            return text.strip()
        def rank(item):
            agreement=sum(key(t)==key(item[0]) for t,_ in results)-1
            return item[1]-0.1*agreement
        text,risk = min(results,key=rank)
        return text, risk, results


def main():
    try:
        gray = open_image(sys.stdin.buffer.read(), float(sys.argv[1]) if len(sys.argv)>1 else 0)
        result, risk, attempts = Recognizer().recognize(gray)
        warnings = ["请核对分数线、根号范围、正负号和上下标。"]
        if risk > 0.2 or len(attempts)>1 and len(set(t for t,_ in attempts))==len(attempts):
            warnings.insert(0, "候选有不确定之处，建议逐项比对。")
        return {"text":result,"warnings":warnings}
    except (OSError, Image.DecompressionBombError):
        return {"error":"无法读取图片，请选择有效的 JPEG 或 PNG。"}
    except ValueError as exc:
        return {"error":str(exc) if str(exc).startswith(("题图","未能","公式选区","未找到")) else "无法识别，请只框选一个完整公式。"}


if __name__ == '__main__':
    print(json.dumps(main(), ensure_ascii=True))
