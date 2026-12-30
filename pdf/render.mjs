import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { chromium } from 'playwright-core'
import katex from 'katex'

const style = readFileSync(new URL('./paper.css', import.meta.url), 'utf8')
const katexDir = dirname(createRequire(import.meta.url).resolve('katex'))
// The isolated print page has no network or file permissions. Embed only WOFF2 fonts.
const mathStyle = readFileSync(join(katexDir, 'katex.min.css'), 'utf8').replace(
  /src:url\(fonts\/([\w-]+\.woff2)\)[^;}]+/g,
  (_, font) =>
    'src:url(data:font/woff2;base64,' +
    readFileSync(join(katexDir, 'fonts', font), 'base64') +
    ') format("woff2")',
)

function chromePath() {
  const paths = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean)
      .map((dir) => join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    chromium.executablePath(),
  ]
  const path = process.env.CHROME_PATH || paths.find(existsSync)
  if (!path || !existsSync(path)) throw new Error('未找到 Chrome 或 Chromium，请在服务器设置 CHROME_PATH。')
  return path
}

function string(value) {
  if (typeof value === 'string' && value.length > 20000) throw new Error('单项文字过长，请缩短后再试。')
  return typeof value === 'string' ? value.trim() : ''
}

function escape(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function richText(value) {
  const delimiters = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g
  let result = '',
    position = 0
  for (const m of value.matchAll(delimiters)) {
    result += escape(value.slice(position, m.index))
    const source = m[1] ?? m[2] ?? m[3] ?? m[4]
    const displayMode = !!(m[1] || m[2])
    if (source.length > 2000) throw new Error('单条公式过长，请拆分后再试。')
    try {
      const markup = katex.renderToString(source, {
        output: 'html',
        displayMode,
        trust: false,
        strict: 'ignore',
        throwOnError: true,
        maxExpand: 300,
        maxSize: 16,
      })
      result += '<span class="equation' + (displayMode ? ' display' : '') + '">' + markup + '</span>'
    } catch {
      // Preserve the author's text when a formula is malformed.
      result += escape(m[0])
    }
    position = m.index + m[0].length
  }
  return result + escape(value.slice(position))
}

function list(value) {
  return Array.isArray(value) ? string(value.map(string).filter(Boolean).join('、')) : ''
}

function header(title, count, answers) {
  const label = answers ? '家长版　/　参考答案与解析' : '学生版　/　自主练习'
  return `<header>
    <div class="running"><b>拾题</b><span>${label}</span>
      ${
        answers
          ? '<span class="right">请在完成练习后核对</span>'
          : '<span class="right">姓名<i></i>日期<i></i></span>'
      }
    </div>
    <div class="title"><h1>${escape(title)}</h1><span>共 ${count} 题</span></div>
  </header>`
}

function article(number, meta, body) {
  return `<article>
    <div class="num">${String(number).padStart(2, '0')}</div>
    ${meta ? '<div class="meta">' + escape(meta) + '</div>' : ''}
    ${body}
  </article>`
}

function exercise(q, index, options) {
  const content = string(q.content)
  const image = typeof q.practiceImage === 'string' ? q.practiceImage.trim() : ''
  if (!content && !image) throw new Error(`第 ${index + 1} 题缺少题干或空白题图。`)
  const meta = [
    string(q.subject),
    string(q.type),
    options.showSource === true && string(q.source),
    options.showTags === true && list(q.tags),
  ]
    .filter(Boolean)
    .join('　·　')
  let body = ''
  if (content && (q.display !== 'image' || !image)) {
    body += '<div class="content">' + richText(content) + '</div>'
  }
  if (image && (q.display !== 'text' || !content)) {
    // No URLs, SVG, HTML or raw photographs in the print view.
    if (
      !/^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/|webp;base64,UklGR)[A-Za-z0-9+/]+=*$/.test(
        image,
      )
    ) {
      throw new Error(`第 ${index + 1} 题的空白题图格式无效，请使用 PNG、JPEG 或 WebP。`)
    }
    body += '<img alt="题图" src="' + image + '">'
  }
  return article(index + 1, meta, body + '<div class="space"></div>')
}

function key(q, index) {
  const meta = [string(q.subject), string(q.type)].filter(Boolean).join('　·　')
  const fields = [
    ['答案', string(q.answer) || '未填写'],
    ['解析', string(q.solution)],
    ['知识点', list(q.tags)],
    ['易错提醒', list(q.reasons)],
  ]
  return article(
    index + 1,
    meta,
    fields
      .filter(([, value]) => value)
      .map(
        ([label, value]) =>
          '<div class="field"><strong>' +
          label +
          '</strong><div class="content">' +
          richText(value) +
          '</div></div>',
      )
      .join(''),
  )
}

function documentHTML(questions, options, variant) {
  const title = string(options.title) || '错题复习卷'
  if (title.length > 200) throw new Error('试卷标题过长，请缩短后再试。')
  const space = options.space === 'large' ? 70 : options.space === 'small' ? 15 : 27
  const student =
    variant === 'parent'
      ? ''
      : '<section>' +
        header(title, questions.length, false) +
        questions.map((q, i) => exercise(q, i, options)).join('') +
        '</section>'
  const parent =
    variant !== 'student'
      ? '<section class="answers">' +
        header(title, questions.length, true) +
        questions.map(key).join('') +
        '</section>'
      : ''
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'">
    <title>${escape(title)}</title><style>${mathStyle}\n${style} .space{height:${space}mm}</style>
    </head><body>${student}${parent}</body></html>`
}

const footer = `<div style="width:100%;margin:0 17mm 5mm;border-top:1px solid #aaa;padding-top:2mm;display:flex;
  font:9pt 'PingFang SC','Microsoft YaHei','Noto Sans CJK SC',sans-serif;color:#555">
  <div style="flex:1">拾题　·　错题复习</div>
  <div>第 <span class="pageNumber"></span> 页　/　共 <span class="totalPages"></span> 页</div>
</div>`

/** Input sequence is the printed sequence. Never send an original photo to Chromium. */
export async function renderPaper({ questions, options = {} }) {
  if (!Array.isArray(questions) || !questions.length) throw new Error('请先选择题目。')
  if (questions.length > 100) throw new Error('请分卷打印，每卷至多 100 题。')
  // Old clients used answers:true for a combined PDF. A named edition always takes precedence.
  const variant =
    options.variant === undefined ? (options.answers === true ? 'combined' : 'student') : options.variant
  if (!['student', 'parent', 'combined'].includes(variant)) throw new Error('请指定有效的试卷版本。')
  let chars = 0,
    delimiters = 0
  for (const q of questions) {
    // Bound synchronous math work on the server. Ignore hidden fields entirely.
    const fields = variant === 'parent' ? [] : [q.content]
    if (variant !== 'student') fields.push(q.answer, q.solution, list(q.tags), list(q.reasons))
    for (const field of fields) {
      const text = string(field)
      chars += text.length
      delimiters += text.match(/\$|\\[[(]/g)?.length || 0
    }
    if (chars > 250000 || delimiters > 5000) throw new Error('文字或公式太多，请分卷打印。')
  }
  const html = documentHTML(questions, options, variant)
  const executablePath = chromePath()
  let browser
  try {
    browser = await chromium.launch({
      executablePath,
      chromiumSandbox: true,
      headless: true,
      timeout: 15000,
      args: ['--disable-background-networking', '--disable-component-update'],
    })
  } catch {
    throw new Error('无法启动 PDF 打印服务。请检查 Chrome 路径、执行权限和沙箱配置。')
  }
  try {
    const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
    await page.route('**/*', (route) => route.abort())
    await page.emulateMedia({ media: 'print' })
    await page.setContent(html, { waitUntil: 'load', timeout: 20000 })
    const broken = await page.evaluate(async () => {
      await document.fonts.ready
      for (const image of document.images) {
        if (!image.naturalWidth) return image.closest('article').querySelector('.num').innerText
      }
      for (const box of document.querySelectorAll('.equation')) {
        const math = box.querySelector('.katex')
        const width = box.closest('.content').clientWidth
        const actual = Math.max(math.scrollWidth, math.getBoundingClientRect().width)
        if (actual > width) box.style.fontSize = (width / actual) * 0.98 + 'em'
      }
      return ''
    })
    if (broken) throw new Error(`第 ${broken} 题的题图损坏，请重新截取后再试。`)
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: footer,
      timeout: 30000,
      margin: { top: '15mm', bottom: '20mm', left: '17mm', right: '17mm' },
    })
  } finally {
    await browser.close()
  }
}
