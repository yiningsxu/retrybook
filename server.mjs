import http from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createFamily } from './family/index.mjs'
import { recognize } from './ocr/recognize.mjs'
import { recognizeFormula, formulaReady } from './formula/index.mjs'
import { autoFormula } from './formula/auto.mjs'
import { cleanImage, cleanupReady } from './cleanup/index.mjs'
import { searchLessons, semanticReady } from './semantic/index.mjs'
import { renderPaper } from './pdf/render.mjs'
const home = fileURLToPath(new URL('.', import.meta.url))
const root = resolve(home, 'dist')
const data = resolve(process.env.SHITI_DATA || resolve(home, 'data'))
await mkdir(data, { recursive: true, mode: 0o700 })
const family = createFamily({ dbPath: resolve(data, 'family.sqlite') })
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json',
}
function issue(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}
async function body(req, mb) {
  const pieces = []
  let size = 0
  for await (const buf of req.iterator({ destroyOnReturn: false })) {
    size += buf.length
    if (size > mb * 1024 * 1024) issue('文件太大，请缩小图片或减少题数。', 413)
    pieces.push(buf)
  }
  return Buffer.concat(pieces)
}
let active = 0
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; frame-src 'self' blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  )
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    const host = req.headers.host
    if (process.env.SHITI_HOSTNAME && host !== process.env.SHITI_HOSTNAME) issue('请检查站点域名。', 403)
    if (
      process.env.HOST !== '0.0.0.0' &&
      !process.env.SHITI_HOSTNAME &&
      !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
    )
      issue('请先配置站点域名。', 403)
    if (path.startsWith('/api/')) {
      if (
        req.headers['sec-fetch-site'] === 'cross-site' ||
        (req.headers.origin && new URL(req.headers.origin).host !== host)
      )
        issue('请在本站操作。', 403)
      if (path.startsWith('/api/family/')) return await family(req, res)
      if (path === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(
          JSON.stringify({
            app: 'shiti',
            models: { formula: formulaReady(), cleanup: cleanupReady(), semantic: semanticReady() },
          }),
        )
      }
      if (
        req.method !== 'POST' ||
        !['/api/ocr', '/api/formula', '/api/clean', '/api/semantic', '/api/pdf'].includes(path)
      )
        issue('接口不存在。', 404)
      if (active >= 3) issue('正在处理其他任务，请稍后重试。', 429)
      active++
      try {
        if (path === '/api/semantic') {
          if (!req.headers['content-type']?.startsWith('application/json')) issue('请提交题目文字。')
          const input = await body(req, 0.04)
          let text
          try {
            text = JSON.parse(input.toString())?.text
          } catch {
            issue('请检查题干格式。')
          }
          if (typeof text !== 'string' || !text.trim() || text.length > 6000)
            issue('请提交单道题干，最长 6000 个字符。')
          const rows = await searchLessons(text).catch((e) => issue(e.message, 503))
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ rows }))
        } else if (['/api/ocr', '/api/formula', '/api/clean'].includes(path)) {
          if (!/^image\/(jpeg|png)$/.test(req.headers['content-type'])) issue('仅支持 JPEG 或 PNG。')
          const input = await body(req, 10)
          let result
          if (path === '/api/clean') {
            const params = new URL(req.url, 'http://localhost').searchParams
            const rect = params.has('x')
              ? Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, Number(params.get(k) ?? NaN)]))
              : undefined
            result = await cleanImage(input, { mode: params.get('mode') || 'auto', rect }).catch((e) =>
              issue(e.message, 422),
            )
          } else if (path === '/api/formula') {
            result = await recognizeFormula(input).catch((e) => issue(e.message, 422))
          } else {
            const raw = await recognize(input).catch((e) => issue(e.message, 503))
            const [formulaCandidate, semantic] = await Promise.all([
              autoFormula(input, raw).catch(() => null),
              searchLessons(raw.text)
                .then((rows) => ({ rows }))
                .catch(() => null),
            ])
            // Never expose line geometry. A second opinion is opt-in and cannot overwrite edits.
            result = {
              text: raw.text,
              engine: raw.engine,
              warnings: raw.warnings,
              formulaCandidate,
              semantic,
            }
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify(result))
        } else {
          if (!req.headers['content-type']?.startsWith('application/json')) issue('试卷数据格式错误。')
          let spec
          try {
            spec = JSON.parse((await body(req, 90)).toString())
          } catch (e) {
            if (e.status) throw e
            issue('试卷内容无效。')
          }
          if (
            !Array.isArray(spec?.questions) ||
            !spec.questions.length ||
            spec.questions.length > 100 ||
            !spec.options
          )
            issue('每张试卷支持 1 至 100 题。')
          const pdf = await renderPaper(spec).catch((e) => {
            console.error('PDF 生成失败', e.name)
            issue('生成失败，请减少题数或检查服务器浏览器配置。', 503)
          })
          res.writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'inline; filename="shiti.pdf"',
          })
          res.end(pdf)
        }
      } finally {
        active--
      }
      return
    }
    if (!['GET', 'HEAD'].includes(req.method)) issue('请求方式错误。', 405)
    const file = path === '/' ? '/index.html' : path
    if (!/^\/(assets\/)?[\w.-]+$/.test(file) || !types[extname(file)]) issue('页面不存在。', 404)
    const content = await readFile(root + file).catch(() => issue('请运行 npm run build。', 404))
    res.writeHead(200, {
      'Content-Type': types[extname(file)],
      'Cache-Control': path.startsWith('/assets/') ? 'public,max-age=31536000,immutable' : 'no-cache',
    })
    res.end(content)
  } catch (e) {
    if (!res.headersSent)
      res.writeHead(e.status || 500, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: e.status ? e.message : '服务暂时不可用。' }))
  }
})
const port = Number(process.env.PORT || 3860)
server.listen(port, process.env.HOST || '127.0.0.1', () => console.log('拾题已启动 http://127.0.0.1:' + port))
