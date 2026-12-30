<p align="center">
  <img src="public/logo.svg" width="84" alt="拾题的橘猫标志">
</p>

<h1 align="center">RetryBook · 拾题</h1>

<p align="center">把做错的题收起来，按掌握程度安排下一次练习。</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="docs/使用指南.md">使用指南</a> ·
  <a href="docs/部署说明.md">自托管</a> ·
  <a href="LICENSE">MIT License</a>
</p>

**拾题**是一款面向初高中学生和家庭的本地优先错题本。你可以拍照或手动收题，先独立作答，再核对答案。喜欢用纸笔练习时，可以把当天的错题排成 A4 试卷，做完后按题号回录结果。

*RetryBook is a local-first study app that turns missed questions into spaced review sessions and printable worksheets. It supports optional local OCR and self-hosted family accounts.*

![使用虚构题目演示的拾题首页，展示今日进度、最近收录和复习日历](docs/home.png)

## 快速开始

准备 **Node.js 24 或更高版本**、npm 和 Git。在终端运行以下命令。

```sh
git clone https://github.com/yiningsxu/retrybook.git
cd retrybook
npm ci
npm run build
npm start
```

打开 [http://127.0.0.1:3860/](http://127.0.0.1:3860/)。本机模式免注册，题库初始为空。基础功能无需 Python、模型权重或 AI 服务密钥。按 `Ctrl+C` 停止服务。

**试着录入第一道题**　点「手动录入」，在题目内容中填写 `解方程 $2x+5=13$。`，在正确答案中填写 `$x=4$`，添加知识点「一元一次方程」并保存。回到首页，点「开始复习」。核对答案并自评后，拾题会安排下次练习。

## 从收录到复习

- **整理题目**　拍照、粘贴截图或输入文字和 LaTeX 公式。可以裁剪题图、遮住答案，分别保留原图和练习图。
- **安排复习**　新题当天订正。连续独立熟练完成时，复习间隔依次为 1、3、7、14、30、60 天。遇到不会的题，次日再练。
- **专项练习**　按学科、知识点和错因筛选题目。学习报告展示近 7、30 或 90 天的作答趋势。
- **组卷打印**　从今日计划或自选题目生成学生卷，可单独打印家长答案。纸笔练习和在线作答使用同一份复习记录。

## 按需启用

| 功能 | 需要准备 |
| --- | --- |
| [A4 试卷与答案 PDF](pdf/README.md) | 在服务主机安装 Chrome 或 Chromium 和中文字体。 |
| [中英文 OCR](ocr/README.md) | Python 3.12 与 RapidOCR。可用[合成数学题](ocr/fixtures/math-cn.png)体验拍照录题。 |
| [公式识别](formula/README.md)与[自动去手写](cleanup/README.md) | 分别安装本地模型，应用前核对分数线、负号、上标和图形。 |
| [教材匹配](semantic/README.md) | 自备获准使用的教材目录。语义检索另需模型及配套索引。没有目录时可手动填写知识点。 |
| [家庭共享](family/README.md) | 自托管 Node.js 服务和 SQLite 数据库。多设备访问请先配置 HTTPS 与访问控制。 |

公开仓库不包含教材原件、教材派生索引、模型权重或学生档案。构建会为缺失的本地目录生成空数据，保留已有文件。自备目录会打包进前端资源，公开部署前请确认其分享范围。

## 数据与备份

本机题库保存在当前浏览器的 IndexedDB。请固定使用同一浏览器和网址，定期在「个人设置」中导出备份。**导出的 JSON 包含原图和答案，未加密。** 导入会替换当前档案，建议先在新档案中检查。

使用家庭账号时，保存会将完整原图及元数据同步到家庭服务器。请在选图前去掉姓名、学校、考号和人脸。在练习图上遮挡不会改变原图。识别与打印在部署拾题的主机上运行。

## 开发与测试

前端使用 React、TypeScript 和 Vite，服务端使用 Node.js 与 SQLite。完成快速开始后，保留 `npm start`，另开终端运行 `npm run dev`。开发地址有独立的浏览器题库。

| 命令 | 验证范围 |
| --- | --- |
| `npm test` | 复习排期、错题与备份、报告、组卷和家庭权限。未配置教材时跳过特定教材的回归测试。 |
| `npm run test:ocr` | 使用合成题图验证 OCR，需要安装 OCR 依赖。 |
| `npm run test:vision` | 公式识别和去手写，需要相应模型及 OCR 环境。 |
| `npm run test:pdf` | 排版、分页和答案隔离，需要浏览器与 Poppler。 |

教材重建和专项评测脚本依赖本地资料，详见[教材检索说明](semantic/README.md)。存储格式和接口见[数据结构与扩展](docs/数据结构.md)。

## 许可证

项目原创代码采用 [MIT License](LICENSE)。第三方代码和模型沿用各自的授权条款，详见 [RapidLaTeXOCR 许可](formula/RapidLaTeXOCR-LICENSE.txt)、[去手写模型许可](cleanup/LICENSE.model)和[署名声明](cleanup/NOTICE)。
