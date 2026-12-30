# RetryBook 拾题 · 本地教材与语义检索

**公开仓库不含教材、目录、提取脚本、检索索引、评测题集或模型权重。** 没有教材时，可以手动添加知识点、录入错题、安排复习和组卷。按课节匹配时才需要配置本模块。

## 接入自有目录

前端读取两个本地 JSON 文件。构建前会为缺失的文件创建空数组或空对象，保留已有文件。请先在仓库外备份已有目录和索引。

| 文件 | 格式及用途 |
| --- | --- |
| `src/textbooks.json` | 教材数组，默认 `[]`。每册有唯一的 `id`，`lessons` 数组按 PDF 页码排序。课节 `id` 须为全库唯一且稳定的 16 位小写十六进制字符串，`topics` 数组不能为空。完整字段见 [Book 和 Lesson 类型](../src/curriculum.ts)。 |
| `src/lexicon.json` | 可选补充关键词，默认 `{}`。以课节 ID 为键、以空格分隔的关键词字符串为值。 |

只需目录和关键词匹配时，准备好这两份文件，运行 `npm run build` 并重新打开应用即可。课节 ID 用于关联已有错题，请勿把同一 ID 分配给不同的课节。现有规则针对初中教材，使用其他版本时请先核对推荐结果。

**注意发布范围。** 构建工具会把这两份 JSON 编进浏览器可以下载的前端资源。请仅使用获准在该范围内分享的目录和词表。构建公开站点时使用干净的源码副本，勿从有私有教材的工作目录直接发布 `dist/`。

## 可选的语义检索

语义检索结合本地目录、正文词频和向量。已有完整本地环境的用户可继续使用匹配的目录和索引。更换教材目录后需要重新生成索引。以下步骤均从项目根目录执行。

1. 按 [OCR 说明](../ocr/README.md)安装 Python 3.12 虚拟环境。服务可用 `SHITI_SEMANTIC_PYTHON` 指定其他安装了 NumPy、ONNX Runtime 的解释器。
2. 运行 `node semantic/install.mjs --base-only` 下载并校验 [BGE 中文向量模型](https://huggingface.co/BAAI/bge-small-zh-v1.5)的 [ONNX 转换版](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781)与词表。下载脚本使用 `curl`。离线部署可先在联网设备运行该脚本，再将 `semantic/models/bge.onnx` 和 `semantic/models/vocab.txt` 复制到目标机相同目录，运行 `node semantic/install.mjs --base-only --verify` 离线校验。
3. 若已有与 `src/textbooks.json` 内容及版本一致的 `semantic/terms.npz` 和 `semantic/lessons.npz`，可直接使用。否则按下节准备本地教材文件，生成两份索引。仅安装模型不能启用检索。
4. 运行 `npm run build`，重启应用服务并刷新页面。检查 [GET /api/health](http://127.0.0.1:3860/api/health) 中的 `models.semantic`，再录入一条不含个人信息的测试题。健康检查只验证文件是否存在，实际检索时还会检查模型与目录版本。

### 用自有教材生成索引

准备好非空的 `src/textbooks.json`。对目录中的每册教材，使用该册的 `id` 作为文件名，在 `tmp/books/` 中放置两份文件。

- `<id>.pdf` 为获准使用的本地 PDF。目录中的 `sha` 填写此文件的 SHA-256 十六进制摘要，`pages` 填写总页数。
- `<id>.txt` 为按页提取的 UTF-8 纯文本，页间使用换页符 `\f`。可用 Poppler 的 `pdftotext -layout` 从 PDF 提取。每节的 `pdf` 为从 1 开始的 PDF 起始页，`page` 为印刷页码或 `null`。

以下命令会更新现有索引，运行前请备份。Windows 用户将解释器路径换成 `ocr\.venv\Scripts\python.exe`。

```sh
ocr/.venv/bin/python -I -B semantic/terms.py tmp/books
ocr/.venv/bin/python -I -B semantic/engine.py build tmp/books
```

生成索引无需任何学生题目。请按授权范围保管和使用教材及派生文件，不要把它们提交到公开仓库。`npm run test:models` 中的教材测试使用特定私有目录，使用自有目录时请另选已核对课节与标签的题目验证。

### 可选的第二次排序与页码定位

- 要在初步检索后进一步比较题干与候选课节，运行 `node semantic/install.mjs` 安装包含重排模型在内的完整文件，再用 `node semantic/install.mjs --verify` 校验。重排使用 Python 的 `tokenizers` 包，已装有相同 Python 版本的公式识别环境时可复用。设置 `SHITI_RERANK=off` 可关闭重排。
- 如需按教材中连续出现的词组辅助定位页码，运行 `ocr/.venv/bin/python -I -B semantic/passages.py tmp/books` 生成本地 `semantic/passages.npz`。该功能适合每册少于 1,024 页的教材。设置 `SHITI_CONCORDANCE=off` 可关闭页码定位。
- 以上两项均缺失时仍可运行基础语义检索。配置变更后请重启服务。

## 检索与隐私

- 识别图片时，部署主机可直接使用 OCR 文字检索。手动输入或修改题干时，本机地址默认在输入停顿后检索。访问远程家庭服务器时，需主动点「启用语义匹配」才会提交手工编辑的文字。手选课节、取消关联和高中题不会自动套用初中语义结果。
- [向量检索](engine.py)比较题干与课节概述、正文段落和知识点。[词项索引](terms.py)保存短词特征编号和词频。特征编号不具备加密作用。[混合排序](../src/semantic.ts)综合检索结果、结构规则和学科、年级、版本等条件。请核对候选课节与标签，尤其是跨册或综合题。
- `POST /api/semantic` 接收包含 `text` 的 JSON，最多 6,000 字符，检索取前 2,500 字符。服务返回课节标识和匹配分数，不返回教材正文。排序结果不会写入学生档案。主动保存的课节和标签会进入备份及家庭同步。
- 将 `SHITI_SEMANTIC` 设为 `off` 并重启服务可关闭语义检索。若服务不可用，有本地目录时仍可按关键词和公式规则检索。
