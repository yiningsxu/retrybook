// 项目根目录执行 node tests/entry-ui.mjs。需要 Chrome 和本地 OCR，自动构建 tmp/entry-dist。
// Vite 临时端口、真实 OCR、内存 SQLite 及独立浏览器上下文，无需 npm start 或已有学生数据。
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'
import { createFamily } from '../family/index.mjs'
import { recognize } from '../ocr/recognize.mjs'
import { reference } from '../src/curriculum.ts'

const outDir = 'tmp/entry-dist'
await build({ build: { outDir }, logLevel: 'error' })
delete process.env.SHITI_DATA_KEY_FILE
const family = createFamily({ dbPath: ':memory:', registration: true, secureCookie: false })
const server = await preview({
  configFile: false,
  build: { outDir },
  preview: { host: '127.0.0.1', port: 0 },
  plugins: [
    {
      name: 'entry-test-backend',
      configurePreviewServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          if (req.url.startsWith('/api/family/')) return family(req, res)
          if (req.url !== '/api/ocr') return next()
          res.setHeader('Content-Type', 'application/json')
          try {
            const result = await recognize(Buffer.concat(await Array.fromAsync(req)))
            res.end(JSON.stringify(result))
          } catch (err) {
            res.statusCode = 503
            res.end(JSON.stringify({ error: err.message }))
          }
        })
      },
    },
  ],
})
const base = 'http://127.0.0.1:' + server.httpServer.address().port
const errors = []
const fixture = 'ocr/fixtures/formula.png'
const button = (root, name) => root.getByRole('button', { name, exact: true })
const click = (root, name) => button(root, name).click()
const visible = (loc) => loc.waitFor({ state: 'visible' })
const toast = async (p, expected) => {
  const box = p.locator('.toast')
  await visible(box.filter({ hasText: expected }))
  await click(box, '关闭消息')
}
async function fits(p) {
  const fault = await p.evaluate(() => {
    if (document.documentElement.scrollWidth > innerWidth) return '页面水平溢出'
    for (const target of document.querySelectorAll(
      'dialog[open],.entry button,.entry select,.entry textarea,.entry-save button',
    )) {
      const rect = target.getBoundingClientRect()
      if (rect.width && (rect.left < -1 || rect.right > innerWidth + 1)) {
        return '超出视口 ' + (target.innerText || target.className)
      }
    }
    return ''
  })
  assert.equal(fault, '')
}
async function dock(p) {
  await visible(p.locator('.entry-save'))
  await fits(p)
  const positions = await p.locator('.entry-save .btn').evaluateAll((elements) =>
    elements.map((el) => {
      const { x, y, width, height, bottom } = el.getBoundingClientRect()
      return {
        visible: y >= 0 && bottom <= innerHeight + 1 && bottom >= innerHeight - 50,
        unobstructed: el.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
        touch: height >= 44,
      }
    }),
  )
  assert.ok(
    positions.length && positions.every((d) => d.visible && d.unobstructed && d.touch),
    JSON.stringify(positions),
  )
  assert.equal(await p.locator('.mobile-nav:visible').count(), 0)
}
async function capture(p) {
  await visible(p.locator('.capturing .photo-drop'))
  await visible(button(p, '拍照'))
  await visible(button(p, '选择图片'))
  await visible(button(p, '改为手动录入'))
  assert.equal(await p.locator('.entry-fields,.entry-save,.confirm-image,.photo img').count(), 0)
  assert.equal(await p.locator('input[capture="environment"]').count(), 1)
  assert.match(await p.locator('.entry-steps [aria-current]').innerText(), /拍摄或选图/)
  await fits(p)
}
async function upload(p, file) {
  await p.locator('.photo input[type=file]').first().setInputFiles(file)
  await p
    .locator('.photo-message,.photo-error')
    .filter({ hasText: /识别完成|失败|无法|不可用/ })
    .waitFor({ timeout: 35000 })
  assert.equal(await p.locator('.photo-error').count(), 0)
  assert.match(await p.locator('.entry-steps [aria-current]').innerText(), /核对题目/)
}
async function align(p) {
  const panel = p.locator('.kb-align')
  await visible(panel.getByText('已自动匹配教材'))
  const summary = panel.locator('.kb-align-more summary')
  const expanded = panel.locator('.kb-align-details')
  assert.equal(await expanded.isVisible(), false)
  assert.match(await panel.locator('.kb-reference').innerText(), /25\.2/)
  assert.match(await panel.locator('.kb-reference').innerText(), /九年级上册/)
  assert.match(await panel.locator('.kb-reference').innerText(), /第\s*5\s*页/)
  assert.ok(await panel.locator('button[aria-pressed=true]:visible').count())
  const short = (await panel.boundingBox()).height
  assert.ok(short < 300, '单个知识点的折叠摘要过高')
  await visible(panel.locator('.kb-grade-note'))
  await summary.click()
  await visible(expanded)
  assert.match(await expanded.innerText(), /匹配依据/)
  assert.match(await expanded.innerText(), /PDF 第/)
  assert.ok(await expanded.locator('button[aria-pressed=false]:visible').count())
  assert.ok((await panel.boundingBox()).height > short)
  await fits(p)
  await summary.click()
  assert.equal(await expanded.isVisible(), false)
  console.log('通过　教材摘要展开与收起，折叠高度', Math.round(short), 'px')
}
async function editImage(p, mode) {
  const format = p.locator('.entry-display select')
  const clean = p.locator('.confirm-image input').first()
  const img = p.locator('.photo-paper img')
  const check = async () => {
    assert.equal(await format.inputValue(), mode)
    assert.equal(await clean.isChecked(), false)
  }
  await format.selectOption(mode)
  await clean.check()
  const dimensions = await img.evaluate((el) => [el.naturalWidth, el.naturalHeight])
  const waitWidth = (width) =>
    p.waitForFunction((w) => document.querySelector('.photo-paper img')?.naturalWidth === w, width)
  await click(p, '旋转')
  await waitWidth(dimensions[1])
  await check()
  await clean.check()
  await click(p, '撤销')
  await waitWidth(dimensions[0])
  await check()
  await clean.check()
  await click(p, '裁剪')
  const paper = p.locator('.photo-paper')
  await paper.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const { x, y, width, height } = await paper.boundingBox()
  const session = await p.context().newCDPSession(p)
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: x + width * 0.02, y: y + height * 0.02 }],
  })
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: x + width * 0.9, y: y + height * 0.96 }],
  })
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await session.detach()
  await p.waitForFunction((w) => {
    const img = document.querySelector('.photo-paper img')
    return img.naturalWidth > 0 && img.naturalWidth < w
  }, dimensions[0])
  await check()
  await click(p, '预览练习题')
  const view = p.getByRole('dialog', { name: '练习题预览' })
  await visible(view)
  assert.match(await view.innerText(), /一元二次方程/)
  assert.doesNotMatch(await view.innerText(), /答案标记/)
  assert.equal(await view.locator('img.practice').count(), mode === 'both' ? 1 : 0)
  await fits(p)
  await click(view, '继续编辑')
  await click(p, '撤销')
  await waitWidth(dimensions[0])
  await check()
  console.log('通过　旋转、撤销、触屏裁剪与预览，保持显示方式', mode)
}
let browser
async function fresh(start) {
  const p = await browser.newPage({
    viewport: { width: 320, height: 690 },
    hasTouch: true,
    isMobile: true,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    serviceWorkers: 'block',
  })
  p.setDefaultTimeout(6000)
  p.on('pageerror', (error) => errors.push(error.message))
  p.on('dialog', (dialog) => {
    errors.push(dialog.message())
    void dialog.dismiss()
  })
  await p.addLocatorHandler(p.getByRole('dialog', { name: '每日复习提醒' }), (d) => click(d, '关闭'))
  await p.goto(base + '/#' + start)
  return p
}
try {
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    chromiumSandbox: true,
  })
  const p = await fresh('home')
  await click(p.locator('.mobile-nav'), '拍照录题')
  await capture(p)
  await upload(p, fixture)
  await dock(p)
  await align(p)
  const content = p.locator('.entry textarea').first()
  assert.match(await content.inputValue(), /一元二次方程/)
  await p.getByLabel('正确答案', { exact: true }).fill('答案标记')
  for (const mode of ['text', 'both']) await editImage(p, mode)
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 690 })
    for (const fraction of [0, 0.55, 1]) {
      await p.evaluate(
        (f) => window.scrollTo({ top: f * document.body.scrollHeight, behavior: 'instant' }),
        fraction,
      )
      await dock(p)
    }
  }
  console.log('通过　320 和 390 像素下保存栏始终可见、可点且无横向溢出')
  await click(p, '保存错题')
  assert.equal(
    await p
      .locator('.confirm-image input')
      .first()
      .evaluate((el) => el === document.activeElement),
    true,
  )
  await toast(p, /检查练习题图/)
  await p.locator('.confirm-image input').first().check()
  await click(p, '保存并继续拍摄')
  await capture(p)
  await toast(p, /已保存/)
  await upload(p, 'ocr/fixtures/english.png')
  assert.match(await content.inputValue(), /Choose the correct answer/)
  assert.equal(await p.locator('.entry-display select').inputValue(), 'image')
  assert.equal(await p.locator('.confirm-image input').first().isChecked(), false)
  assert.equal(await p.getByLabel('正确答案', { exact: true }).inputValue(), '')
  assert.equal(await p.getByLabel('科目', { exact: true }).inputValue(), '英语')
  await p.locator('.confirm-image input').first().check()
  await click(p, '保存错题')
  await p.waitForSelector('.selectrow')
  assert.equal(await p.locator('.selectrow').count(), 2)
  console.log('通过　题图确认必填，保存并继续拍摄清空上一道状态')
  await click(p.locator('.mobile-nav'), '拍照录题')
  await click(p, '改为手动录入')
  await visible(content)
  assert.equal(await p.locator('.photo,.entry-another').count(), 0)
  assert.equal(await p.locator('.entry-steps:visible').count(), 0)
  assert.equal(await p.locator('h1').innerText(), '手动录入')
  await content.fill('反比例函数的图象和性质')
  const choices = p.locator('.kb-align .kb-alternatives button')
  await visible(choices.first())
  assert.ok((await choices.count()) >= 2)
  for (const item of await choices.all()) {
    assert.match(await item.innerText(), /版本|修订/)
    assert.match(await item.innerText(), /第\s*\d+\s*页/)
    assert.ok((await item.boundingBox()).height >= 44)
  }
  await fits(p)
  await click(p, '暂不关联')
  await visible(p.getByText('未关联教材'))
  await click(p, '重新自动匹配')
  await visible(choices.first())
  console.log('通过　手动入口状态、待确认教材的版本与页码、跳过和重新匹配')
  await content.fill('解一元一次方程：3x + 9 = 18。')
  await click(p, '预览')
  await visible(p.getByRole('dialog', { name: '练习题预览' }))
  await click(p, '继续编辑')
  await dock(p)
  await click(p, '保存错题')
  await p.waitForSelector('.selectrow')
  assert.equal(await p.locator('.selectrow').count(), 3)
  await p.goto(base + '/#settings')
  const download = p.waitForEvent('download')
  await click(p, '导出备份')
  const questions = JSON.parse(await readFile(await (await download).path(), 'utf8')).state.questions
  assert.deepEqual(
    questions.map((q) => q.display),
    ['text', 'image', 'both'],
  )
  const prior = questions[2]
  assert.equal(reference(prior.lessonId).lesson.page, 5)
  assert.equal(prior.originalImage, 'data:image/png;base64,' + (await readFile(fixture)).toString('base64'))
  assert.equal(new Set(questions.map((q) => q.id)).size, 3)
  console.log('通过　改为手动、预览、保存、导出，确认照片原件与课节')
  const f = await fresh('settings')
  await click(f, '创建家庭账号')
  const account = f.getByRole('dialog', { name: '创建家庭账号' })
  await account.getByLabel('账号', { exact: true }).fill('录题测试')
  await account.getByLabel('密码', { exact: true }).fill('Synthetic-test-5682')
  await account.getByLabel('学生昵称', { exact: true }).fill('测试同学')
  await account.getByRole('checkbox').check()
  await click(account, '创建家庭账号')
  await visible(button(f, '退出登录'))
  await click(f.locator('.mobile-nav'), '拍照录题')
  await upload(f, fixture)
  const checks = f.locator('.confirm-image input')
  await checks.first().check()
  await click(f, '保存错题')
  assert.equal(await checks.nth(1).evaluate((el) => el === document.activeElement), true)
  await toast(f, /确认原图/)
  await checks.nth(1).check()
  await click(f, '保存错题')
  await visible(f.locator('.selectrow'))
  assert.equal(await f.locator('.selectrow').count(), 1)
  assert.deepEqual(errors, [])
  console.log('通过　家庭模式另需原图上传同意，保存后仅见本档案一题')
} finally {
  await browser?.close()
  await server.close()
  family.close()
}
