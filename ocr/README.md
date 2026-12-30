# 单题图片识别

识别运行在部署拾题的主机。手机连到家庭服务器时，所选题图要从手机发送到该服务器。本机访问 127.0.0.1 时，识别也在这台电脑上完成。识别进程只从标准输入读图，不写题图文件，不调用云端识别接口。模型已包含在 RapidOCR 安装包中，运行时无需下载模型或配置 API 密钥。学生不需要单独安装这些组件。

## 安装与验证

项目根目录下使用 **Python 3.12** 和项目所需的 Node.js。以下命令供部署者首次安装时使用。

```sh
python3.12 -m venv ocr/.venv
ocr/.venv/bin/python -m pip install --only-binary=:all: -r ocr/requirements.txt
node --test ocr/recognize.test.mjs
```

- 已使用 uv 创建环境的电脑也可运行 `uv pip install --python ocr/.venv/bin/python -r ocr/requirements.txt`。
- Windows 使用 `py -3.12 -m venv ocr\.venv`，后续将解释器路径替换为 `ocr\.venv\Scripts\python.exe`。
- Linux 建议 x86_64、glibc 2.36 或更新版本、Python 3.12。Debian 12 的 OpenCV 运行库可用 `apt-get install libgl1 libglib2.0-0`。如缺少动态库，可用 `ocr/.venv/bin/python -c "import cv2, onnxruntime, rapidocr_onnxruntime"` 定位缺失项。
- 自定义 Python 环境时，服务端设置 `SHITI_OCR_PYTHON` 为已装齐依赖的解释器绝对路径。默认使用上面的项目内环境。
- 部署者可选用能访问且受信任的包镜像。无网安装可在与部署主机相同的平台和 Python 版本上运行 `python3.12 -m pip download --only-binary=:all: -r ocr/requirements.txt -d wheels`，复制 wheels 目录后给安装命令补上 `--no-index --find-links wheels`。不同平台间请重新安装依赖，勿复制虚拟环境。
- 本次在 macOS arm64 运行，虚拟环境约 214 MB。Linux x86_64 manylinux_2_36 的 13 个依赖已做二进制包解析预演，未在 Linux 或 Windows 上执行推理。安装下载阶段需要可用的软件源或上述离线包。本次没有中国大陆真实网络测试条件。

## 数据处理和边界

先旋正照片、裁出完整的一道题，遮盖姓名、考号、个人成绩及答案。请对照原图校对题干、数字、负号、大小写和指数。图形、坐标系和表格需要保留干净题图，模型只能读取其中部分文字，不能复原图形结构。

识别基于 RapidOCR / PP-OCRv4 的印刷文字模型。脚本会把它读出的简单等式、比较符号、加减乘除、Unicode 数字上标转成可编辑的行内 LaTeX，例如 `$x^{2}+5x+6=0$`。不会猜测 `x2` 是否应该为平方。复杂分式、根式、矩阵、手写题、重叠批注、模糊或倾斜图片可能出错，请手动修改或直接保留题图。通用识别本身不解析二维排版。拾题 1.2 另接入[本地公式识别](../formula/README.md)，可框选分式和根式。

浏览器可选择最多 12 MiB 的 JPEG、PNG 或 WebP。原图不重新编码，裁剪、遮挡、增强等操作应用到练习题图。在本机地址选图会自动识别，在远程站点需点击识别按钮。发送给识别服务的是最长边不超过 2200 像素的 JPEG 练习题图或去手写后的 PNG 练习题图。家庭模式下，保存整道题会另行同步完整原图，在练习题图上的遮挡不会改动原图。如果不希望姓名等出现在家庭服务器上，请先在相册里遮盖这些信息，再选择处理后的图片。

`POST /api/ocr` 的请求体上限是 10 MiB。`recognize.mjs` 提供 `await recognize(buffer)`，成功返回 `{text, engine, warnings, lines}`。lines 只在服务内部用于定位公式。网页使用的 OCR 接口返回题干及可选的 formulaCandidate、semantic，不保存行框。单独调用此函数时，输入为单张 JPEG 或 PNG，最多 12 MiB、2400 万像素、最长边 10000 像素。推理前把最长边缩至不超过 1750 像素。每个 Node 进程最多同时启动两个识别任务，每次限 25 秒。引擎缺失、超时、解码失败和空白图片会给出可展示的中文错误信息。生产环境还应在上传入口限制请求体和频率。

## 测试样本

`fixtures/` 为程序生成的试题，不含学生信息。使用现成 PNG 跑测试无需系统字体。`make_fixtures.py` 仅在需要重新生成图片时使用，依赖 macOS 上的宋体和 Times New Roman。

| 图片 | 本机实测结果 |
| --- | --- |
| math-cn.png | 读出一元一次方程和 `$3x+5=20$` |
| english.png | 正确读出两行英文，包括 go / goes |
| geometry.png | 读出直角三角形及 AC、BC 长度。图中 A、B 被另列为文本，未读出 C，图形仍需保留 |
| formula.png | 读出一元二次方程和 `$x^{2}+5x+6=0$` |

以上四张图转为 JPEG（质量 90）后另行实测，主体文字与公式仍可读出。另测不同字体的行内算式时，发现上标 ² 可能被读为普通数字 2，字母 x 也可能被读为乘号 ×。自动化测试还检查了伪装图片、损坏文件、超限输入和引擎不可用的提示。小样本仅验证链路，不能推算真实手机照片识别准确率。
