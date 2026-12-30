# 拾题 · 本地数学公式识别

## 使用与边界

请框选一个完整的印刷公式，留少量白边。不要把题号、中文说明、图形、答案或相邻题目卷进选区。分式的分子分母和根号右端必须在画面内。识别结果是可编辑的 LaTeX，使用前请对照题图核对正负号、上下标和括号。尤其要检查三次根号、复杂嵌套和长分式。

通用 OCR 先返回题干。遇到独立算式或中文题干下方单独排版的一条公式时，系统可以再给出一个可选的公式版本。这个过程只把识别图送到本站部署主机，不请求外部模型。并排多道公式、图表内标注、夹在中文行中的公式、照片倾斜严重或手写数学尚需要人工处理。若模型缺失、超时或候选与通用 OCR 相同，保留通用 OCR 的结果。识别和排版通过不表示算式正确，更不能代替人工检查。

## 新主机安装

当前开发机已安装本地模型。源码包不包含模型或虚拟环境。部署端需另准备 Python 3.12 及与原 OCR 相同的 OpenCV 动态库。公式库依赖 NumPy 1.x，使用自己的环境，切勿覆盖原 OCR 的依赖。命令均在项目根目录执行。

```sh
python3.12 -m venv formula/.venv
formula/.venv/bin/python -m pip install --only-binary=:all: -r formula/requirements.txt
python3.12 formula/download.py
python3.12 formula/download.py --verify
node --test formula/formula.test.mjs
```

Windows 本地创建环境使用 `py -3.12 -m venv formula\.venv`，后续解释器路径为 `formula\.venv\Scripts\python.exe`。如使用自备 Python 环境，将服务端的 `SHITI_FORMULA_PYTHON` 配置为解释器绝对路径并重启服务。检查安装应运行上面的校验和测试。健康检查仅核对运行文件是否存在、权重大小是否匹配。

### 无公网部署

先在可访问软件源的同平台主机安装并通过校验。可用 `python3.12 -m pip download --only-binary=:all: -r formula/requirements.txt -d wheels` 准备依赖。将其中的 wheels 和公式权重目录复制到目标主机的受控位置。在目标机建立独立的虚拟环境后执行：

```sh
formula/.venv/bin/python -m pip install --no-index --find-links wheels -r formula/requirements.txt
python3.12 formula/download.py --offline /安全路径/已下载权重
python3.12 formula/download.py --verify
```

若软件包下载较慢，可选当地可用且已审核的镜像。也可参阅[项目官方列出的其他下载渠道](https://github.com/RapidAI/RapidLaTeXOCR#installation)准备完全相同的 4 个文件，务必核验。日常运行时不需要登录外部账号，不按题收费，模型不会在识别请求中临时下载。

## 模型和推理实现

- 使用 [RapidLaTeXOCR](https://github.com/RapidAI/RapidLaTeXOCR) 转换的 [LaTeX-OCR](https://github.com/lukas-blecher/LaTeX-OCR) 系列图像到序列模型。三个 ONNX 权重与一个分词文件取自[官方 v0.0.0 发布](https://github.com/RapidAI/RapidLaTeXOCR/releases/tag/v0.0.0)，约 179 MB。四个文件大小与官方发布记录逐项比对，记录下载文件的 SHA-256 为后续校验基准。清单见 [models.json](models.json)。上游发布记录未给出独立的摘要签名。
- 预处理使用 [rapid-latex-ocr 0.0.9](https://pypi.org/project/rapid-latex-ocr/0.0.9/) 的图像尺度调整和分词实现。PyPI wheel 的 SHA-256 为 `241c51047618c2bf90d94165499f8afcb75b0057dd5623337a833fefa4ea8fb4`。项目及该 wheel 内附 [MIT 许可](RapidLaTeXOCR-LICENSE.txt)，PyPI 元数据标注 Apache-2.0。模型文件由部署者从来源取得，商业部署或进一步分发权重前请单独核实授权。
- [worker.py](worker.py) 基于 CPU 运行 ONNX Runtime，限制推理线程和输入尺寸，采用确定性的逐步解码，最多 110 个生成步。对不稳定或特定宽高的公式尝试相邻尺度，综合令牌得分与候选一致性排序。内部评分未校准，不能当作正确概率。公式处理通过标准输入读取图像，使用内存传递，关闭推理遥测及外部模型下载。
- [index.mjs](index.mjs) 对图像和输出做边界校验，以 KaTeX 非信任模式检查结果。单图上限 10 MiB，同时最多两个公式进程，每次最长 25 秒。[auto.mjs](auto.mjs) 使用通用 OCR 的行框选取整张纯算式，或只裁出下方独立公式，保留前面的中文题干。

## 升级前后对照

在 macOS Apple Silicon 上按相同 JPEG 字节分别调用旧版通用 OCR 和新版专用识别。原有 OCR 额外返回行坐标，不改变原有文字识别方法。主指标用同一个 KaTeX 将输出及标注转换成 MathML，去掉标注中的 LaTeX 源码后严格比较字符串，不做数学运算或答案推断。另列去掉首尾空白和最外层美元符号后的原始 LaTeX 完全一致数。耗时从 Node 启动识别到拿到结果，包含每题独立 Python 进程和模型加载，不含手机网络。

| 单个公式已框好的测试 | 旧版 MathML 一致 | 新版 MathML 一致 | 旧版源码一致 | 新版源码一致 | 中位耗时（旧→新） |
| --- | ---: | ---: | ---: | ---: | ---: |
| 24 个开发公式，清晰 JPEG | 0/24 | 22/24 | 0/24 | 10/24 | 332 → 1,113 毫秒 |
| 同 24 个开发公式，轻斜、模糊、背景不均 | 4/24 | 22/24 | 1/24 | 9/24 | 299 → 1,038 毫秒 |
| 另外 20 个留出公式，TeX Live 独立排版 | 7/20 | 18/20 | 5/20 | 8/20 | 304 → 1,176 毫秒 |

开发题在实现时查看过，不能视为独立测试。留出组的公式、字号与排版流程在跑该组之前固定，之后没有针对错题调整识别器。该组有 1 个三次根号实质误读，另 1 个余弦式的角度符号渲染间距属性不同，虽数学内容一致仍按严格指标计为未命中。开发集中还出现漏掉整个分母和误加负号。预计真实拍照、混合排版、长题和手写输入会与测试情况不同。

**自动候选单独验证**　同一组 20 张留出图中，18 张触发公式流程。有 11 张给出不同于通用结果的候选，其中 10 张严格一致。若接受所有候选，其余沿用原识别结果，则命中 17/20。旧版正确的 7 张均未变错。整段本机流程中位耗时 1,322 毫秒。实际应用需要用户核对，未拿学生照片试验，也不能据此推断整页试卷自动切题成功率。

原始记录见 [开发集](results.json)、[留出组](holdout-results.json)和[自动路径](auto-results.json)。每题保留标注、两种输出、耗时与图像摘要。自动路径另记录是否给出候选。[测试用例](formula.test.mjs) 覆盖格式检查、中文题干保留、几何和英语排除、分式、根式及上下标的真实推理。

重新生成并运行对照需安装系统 Chrome、TeX Live 的 latex 和 dvipng。测试只使用程序生成的公式。不要用实际学生文本拼接 TeX 文件。下列命令会更新相应测试记录，重新评估前请保留原记录。

```sh
node formula/render.mjs
node formula/benchmark.mjs
formula/.venv/bin/python -I -B formula/holdout.py
node formula/benchmark.mjs --holdout
node formula/check-auto.mjs
```
