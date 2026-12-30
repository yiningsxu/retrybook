import { chromium } from 'playwright-core'
import { readFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import fixtures from '../formula/fixtures.json' with { type: 'json' }
const dir = await mkdtemp(join(tmpdir(), 'shiti-upgrade-'))
const app = spawn(process.execPath, ['server.mjs'], {
  env: {
    ...process.env,
    PORT: '3927',
    HOST: '127.0.0.1',
    SHITI_DATA: dir,
    SHITI_HOSTNAME: '',
    SHITI_SECURE_COOKIE: '0',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const url = 'http://127.0.0.1:3927'
const output = 'test-results/upgrade'
const errors = [],
  requests = []
let browser, page
const btn = (s, scope = page) => scope.getByRole('button', { name: s, exact: true })
const click = (s, scope = page) => btn(s, scope).click()
const shoot = (name) => page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled' })
async function fits() {
  const info = await page.evaluate(() => [
    innerWidth,
    document.documentElement.scrollWidth,
    ...[...document.querySelectorAll('dialog[open],.ai-tool,.ai-tools,.entry-fields')].flatMap((el) => [
      el.clientWidth,
      el.scrollWidth,
    ]),
  ])
  for (let i = 0; i < info.length; i += 2) assert.ok(info[i + 1] <= info[i] + 1, '页面溢出：' + info)
}
async function selectImage(file) {
  await page.locator('.photo input[type=file]').first().setInputFiles(file)
  await page.getByText(/识别完成|没有识别到/).waitFor({ timeout: 50000 })
  await page.locator('.ai-tools button:enabled').first().waitFor()
}
async function selectRegion() {
  const target = page.locator('.ai-region')
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const box = await target.boundingBox()
  await page.mouse.move(box.x + 0.025 * box.width, box.y + 0.025 * box.height)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.975, box.y + box.height * 0.975, { steps: 4 })
  await page.mouse.up()
  await page.getByText('已框选区域', { exact: true }).waitFor()
}
async function backup() {
  await click('个人设置', page.locator('.sidebar'))
  const download = page.waitForEvent('download')
  await click('导出备份')
  return JSON.parse(await readFile(await (await download).path(), 'utf8')).state
}
try {
  await mkdir(output, { recursive: true })
  await Promise.race([
    once(app.stdout, 'data'),
    once(app, 'exit').then(() => {
      throw new Error('test server failed')
    }),
  ])
  const health = await (await fetch(url + '/api/health')).json()
  assert.deepEqual(health.models, { formula: true, cleanup: true, semantic: true })
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    chromiumSandbox: true,
  })
  page = await browser.newPage({ viewport: { width: 1320, height: 940 }, locale: 'zh-CN' })
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().startsWith('http')) requests.push(new URL(r.url()))
  })
  page.on('dialog', (d) => d.accept())
  await page.addLocatorHandler(page.getByRole('dialog', { name: '每日复习提醒' }), (d) => click('关闭', d))
  await page.goto(url)
  await page.locator('.photo-action').click()
  const stem = page.locator('.entry-fields textarea').first()
  const image = page.locator('.photo-paper img')
  const check = page.locator('.confirm-image input').first()
  await selectImage({
    name: 'mixed.jpg',
    buffer: Buffer.from(fixtures.mixed, 'base64'),
    mimeType: 'image/jpeg',
  })
  const initial = await stem.inputValue()
  await page.locator('.ai-suggest').click()
  const modal = page.locator('dialog[open]')
  const replacement = page.getByLabel('修改后的题干', { exact: true })
  assert.match(await replacement.inputValue(), /分式方程.*\n.*\\frac/)
  await shoot('formula-auto')
  await click('关闭', modal)
  assert.equal(await stem.inputValue(), initial)
  await page.locator('.ai-suggest').click()
  await click('应用到题干')
  await page.locator('.semantic-status').getByText('语义与关键词匹配').waitFor()
  assert.match(await stem.inputValue(), /分式方程.*\n.*\\frac/)
  assert.match(await page.locator('.kb-align').innerText(), /分式方程/)
  await check.check()
  await click('保存并继续拍摄')
  await page.locator('.photo-drop').waitFor()
  console.log('通过　独立行分式的自动候选、关闭保留原文、应用后重新语义匹配')
  await selectImage({
    name: 'fraction.jpg',
    buffer: Buffer.from(fixtures.fraction, 'base64'),
    mimeType: 'image/jpeg',
  })
  await stem.fill('手工添加的条件：已知 x≠2。')
  await click('公式识别')
  if (await btn('重新框选', modal).isVisible()) await click('重新框选', modal)
  await selectRegion()
  await click('识别公式', modal)
  await replacement.waitFor({ timeout: 32000 })
  assert.match(await replacement.inputValue(), /手工添加.*\n.*\\frac/)
  await page.setViewportSize({ width: 375, height: 790 })
  await fits()
  await shoot('formula-phone')
  await click('应用到题干')
  assert.match(await stem.inputValue(), /手工添加.*\n.*\\frac/)
  await check.check()
  await click('保存并继续拍摄')
  await page.locator('.photo-drop').waitFor()
  console.log('通过　拖动选区、保留人工题干、追加公式、手机端布局')
  const marked = await readFile('cleanup/fixtures/geometry-red.png')
  await selectImage({ name: 'marked.png', buffer: marked, mimeType: 'image/png' })
  const original = await image.getAttribute('src')
  await check.check()
  await click('自动去手写')
  await fits()
  await click('生成去手写预览', modal)
  await btn('处理后', modal).waitFor({ timeout: 40000 })
  await click('处理前', modal)
  assert.ok(await btn('应用到练习图').isDisabled())
  assert.equal(await modal.locator('img').getAttribute('src'), original)
  await click('处理后', modal)
  await fits()
  await shoot('clean-phone')
  await page.setViewportSize({ width: 1250, height: 956 })
  await shoot('clean-desktop')
  await page.getByText('应用后重新识别题干').click()
  await click('应用到练习图')
  assert.notEqual(await image.getAttribute('src'), original)
  assert.equal(await check.isChecked(), false)
  await click('撤销')
  assert.equal(await image.getAttribute('src'), original)
  await stem.fill('人工保留题干')
  await click('自动去手写')
  await selectRegion()
  await click('生成去手写预览', modal)
  await btn('处理后', modal).waitFor({ timeout: 40000 })
  await click('应用到练习图')
  const cleaned = await image.getAttribute('src')
  assert.match(cleaned, /^data:image\/png;base64,/)
  const oldText = await stem.inputValue()
  assert.equal(oldText, '人工保留题干')
  await page.getByText(/识别完成/).waitFor({ timeout: 40000 })
  await btn('用识别结果替换题干').waitFor()
  if (await btn('用识别结果替换题干').isVisible()) {
    assert.equal(oldText, await stem.inputValue())
    await click('用识别结果替换题干')
  }
  await check.check()
  await click('保存错题')
  await page.waitForSelector('.selectrow')
  await page.reload()
  await page.locator('.selectrow').first().waitFor()
  const state = await backup()
  assert.equal(state.questions.length, 3)
  const q = state.questions[0]
  assert.equal(q.display, 'image')
  assert.equal(q.practiceImage, cleaned)
  assert.deepEqual(Buffer.from(q.originalImage.split(',')[1], 'base64'), marked)
  assert.ok(!JSON.stringify(state).includes('"rows":'))
  console.log('通过　清除预览、原图对照、应用、撤销、选区清除、重新识别、持久化与原图逐字节核验')
  await click('首页', page.locator('.sidebar nav'))
  await page.locator('.write-action').click()
  await stem.fill('竖直的穿衣镜前有一个人，他向镜子走近半米，人与像之间的距离如何变化？')
  await page.locator('select[aria-label=科目]').selectOption('物理')
  await page.getByText('语义与关键词匹配').waitFor()
  await shoot('semantic')
  await page.route('**/api/semantic', (route) => route.abort())
  await stem.fill('求电阻两端的电压，已知电阻和电流。')
  await page.getByText(/语义服务不可用/).waitFor()
  await page.getByText('已自动匹配教材').waitFor()
  await page.unroute('**/api/semantic')
  await click('重试', page.locator('.semantic-status'))
  await page.getByText('语义与关键词匹配').waitFor()
  await click('取消关联')
  await stem.fill('已知电阻与电流，计算电压。')
  await page.waitForTimeout(600)
  assert.equal(await page.getByText('未关联教材').count(), 1)
  assert.deepEqual(errors, [])
  assert.ok(requests.every((r) => r.origin === url))
  assert.ok(
    ['/api/formula', '/api/clean', '/api/semantic'].every((path) =>
      requests.some((r) => r.pathname === path),
    ),
  )
  console.log('通过　语义模型断线降级、重试、人工取消优先、全流程无跨站 HTTP 请求')
} catch (e) {
  if (page && !page.isClosed()) {
    console.log((await page.locator('body').innerText()).slice(-780))
    await shoot('failed')
  }
  console.log(errors)
  throw e
} finally {
  await browser?.close()
  app.kill()
  if (app.exitCode === null && app.signalCode === null) await once(app, 'exit')
  await rm(dir, { force: true, recursive: true })
}
