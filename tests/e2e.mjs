import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir, readFile, mkdtemp } from 'node:fs/promises'
import { spawn, execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { day, addDays } from '../src/model.ts'
const folder = 'test-results'
await mkdir(folder, { recursive: true })
const env = {
  ...process.env,
  SHITI_DATA: await mkdtemp(join(tmpdir(), 'shiti-e2e-')),
  PORT: '3982',
  HOST: '127.0.0.1',
  SHITI_HOSTNAME: '',
}
const address = 'http://127.0.0.1:' + env.PORT
let server, browser, p
async function launch(failure = false) {
  const child = spawn(process.execPath, ['server.mjs'], {
    env: { ...env, ...(failure ? { SHITI_OCR_PYTHON: '/missing-shiti-python' } : {}) },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('server startup failed')
    }),
  ])
  return child
}
const errors = []
const log = (...args) => console.log('✓', ...args)
const btn = (name, exact = true) => p.getByRole('button', { name, exact }).first()
const click = async (name, exact = true) => btn(name, exact).click()
const nav = async (name) =>
  p
    .locator('.sidebar:visible nav button,.mobile-nav:visible button')
    .filter({ hasText: name })
    .first()
    .click()
const shot = async (label) => {
  await p.waitForTimeout(120)
  await p.screenshot({ path: folder + '/' + label + '.png' })
}
async function create(ctx) {
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
  page.setDefaultTimeout(9000)
  await page.addLocatorHandler(page.getByRole('dialog', { name: '每日复习提醒' }), (d) =>
    d.getByRole('button', { name: '关闭' }).click(),
  )
  await page.goto(address)
  await page.waitForSelector('.home')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  return page
}
async function fits() {
  const result = await p.evaluate(() => ({
    actual: document.documentElement.scrollWidth,
    expected: innerWidth,
  }))
  assert.ok(result.actual <= result.expected, JSON.stringify(result) + ' ' + p.url())
}
async function backup() {
  await nav('个人设置')
  const item = p.waitForEvent('download')
  await click('导出备份')
  return JSON.parse(await readFile(await (await item).path(), 'utf8')).state
}
async function form() {
  await p.locator('.confirm-image input[type=checkbox]').first().check()
  await click('保存错题')
  await p.waitForSelector('.selectrow')
}
async function drag(mode) {
  await click(mode)
  const r = await p.locator('.photo-paper').boundingBox()
  await p.mouse.move(r.x + 2, r.y + 2)
  await p.mouse.down()
  await p.mouse.move(r.x + r.width - 3, r.y + r.height - 3, { steps: 8 })
  await p.mouse.up()
  await p.getByText(/题图已更新/).waitFor()
}
try {
  server = await launch()
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    chromiumSandbox: true,
  })
  const ctx = await browser.newContext({
    locale: 'zh-CN',
    timezoneId: 'America/New_York',
    viewport: { width: 1366, height: 900 },
  })
  p = await create(ctx)
  await p.locator('.photo-action').click()
  assert.equal(await p.locator('input[capture]').getAttribute('capture'), 'environment')
  const files = ['math-cn', 'english', 'geometry', 'formula']
  const expected = [/一元一次方程/, /goes/, /三角形/, /x\^\{2\}/]
  const answers = ['五', 'goes', '5', '-2 或 -3']
  for (const [i, f] of files.entries()) {
    if (i) await click('拍照录题')
    await p
      .locator('.photo input[type=file]')
      .first()
      .setInputFiles('ocr/fixtures/' + f + '.png')
    await p.getByText(/识别完成/).waitFor({ timeout: 35000 })
    const content = p.locator('.entry textarea').first()
    const val = await content.inputValue()
    console.log(f, JSON.stringify(val))
    assert.match(val, expected[i])
    if (i === 0) {
      await drag('裁剪')
      await content.fill('已知一元一次方程 $3x+5=20$，求 x 的值。')
      await p.locator('input[type=date]').fill('2026-08-03')
      await p.getByText('已自动匹配教材').waitFor()
      assert.match(await p.locator('.kb-align').innerText(), /5.2 解一元一次方程/)
    }
    if (i === 1) await p.locator('select[aria-label="科目"]').selectOption('英语')
    if (i === 2) await content.fill('如图，在直角三角形 ABC 中，已知 AC = 3，BC = 4，求斜边 AB 的长。')
    if (i !== 2) await p.locator('.confirm-image select').selectOption('text')
    if (i === 3) await shot('entry')
    await p
      .locator('.entry textarea')
      .nth(1)
      .fill('参考标记' + i + ' ' + answers[i])
    await form()
    log(f, '上传，识别，保存')
  }
  await p.close()
  p = await create(ctx)
  await p.locator('.recent .qrow').nth(3).waitFor()
  await shot('populated')
  const after = await backup()
  assert.equal(after.questions.length, 4)
  for (const [i, q] of [...after.questions].reverse().entries()) {
    assert.deepEqual(
      Buffer.from(q.originalImage.split(',')[1], 'base64'),
      await readFile('ocr/fixtures/' + files[i] + '.png'),
    )
    assert.match(q.practiceImage, /^data:image\/jpeg/)
    assert.equal(q.next, day())
    assert.equal(q.history.length, 0)
  }
  assert.equal(after.questions.at(-1).wrongDate, '2026-08-03')
  assert.equal(after.questions.at(-1).content, '已知一元一次方程 $3x+5=20$，求 x 的值。')
  assert.equal(after.questions[1].content.endsWith('长。'), true)
  assert.deepEqual(after.questions.at(-1).tags, ['解一元一次方程'])
  assert.match(after.questions.at(-1).chapter, /第五章 一元一次方程/)
  assert.match(after.questions[0].chapter, /第二十五章 一元二次方程/)
  assert.match(after.questions[1].chapter, /第二十章 勾股定理/)
  assert.ok(after.questions[0].tags.includes('解一元二次方程'))
  assert.ok(after.questions[1].tags.includes('勾股定理'))
  assert.ok(after.questions[2].tags.includes('一般现在时（实义动词）'))
  log('关闭网页重开、纠正文字、错题日期、标签、原图逐字节一致')
  await nav('我的错题本')
  await p.getByRole('searchbox').fill('一元一次')
  assert.equal(await p.locator('.qrow').count(), 1)
  await p.locator('.qrow').first().click()
  await click('编辑')
  await p.locator('.entry textarea').first().fill('改正后，求一元一次方程 $3x+5=20$ 的解。')
  await click('保存修改')
  await p
    .getByText(/改正后/)
    .first()
    .waitFor()
  log('搜索、编辑')
  await nav('组卷打印')
  await p.getByRole('button', { name: '上移第 2 题' }).click()
  await click('宽松')
  const downloadPromise = p.waitForEvent('download', { timeout: 35000 })
  await click('下载 PDF')
  const pdf = folder + '/练习卷.pdf'
  await (await downloadPromise).saveAs(pdf)
  const words = execFileSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8' })
  const info = execFileSync('pdfinfo', [pdf], { encoding: 'utf8' })
  assert.match(info, /A4/)
  assert.doesNotMatch(words, /参考标记|家长版|知识点|解题过程/)
  assert.ok(words.includes('改正后') && words.indexOf('Choose') < words.indexOf('改正后'))
  assert.match(words, /一元二次方程/)
  console.log(info.match(/Pages:.+/)[0])
  log('下载多题 A4，题序调整，中文、英文，无答案字段泄漏')
  await click('回录结果')
  for (let i = 0; i < 4; i++) {
    await p.getByText('卷面第 ' + (i + 1) + ' 题').waitFor()
    assert.equal(await p.locator('.answer').count(), 0)
    assert.equal(await p.locator('.kb-source').count(), 0)
    if (i === 2) assert.equal(await p.locator('.practice').count(), 1)
    await click('核对答案')
    await p.getByText(new RegExp('参考标记' + [1, 0, 2, 3][i])).waitFor()
    await p.locator('.score button').nth(i).click()
    if (!i) {
      await click('返回试卷')
      await click('继续回录', false)
    }
  }
  await p.getByText('这份试卷已回录完成').waitFor()
  const reviewed = await backup()
  assert.equal(reviewed.papers.length, 1)
  for (const [i, id] of reviewed.papers[0].ids.entries()) {
    const q = reviewed.questions.find((q) => q.id === id)
    assert.equal(q.history[0].rating, i + 1)
    assert.equal(q.next, addDays(day(), 1))
    assert.equal(q.stage, i === 3 ? 1 : 0)
  }
  log('学生页隐藏答案、4 档纸质回录、中途退出、按原卷序继续')
  await nav('我的错题本')
  await p.locator('.qrow').first().click()
  await click('复习此题')
  assert.equal(await p.locator('.answer').count(), 0)
  assert.equal(await p.locator('.kb-source').count(), 0)
  await p.locator('.scratch').fill('我的解法')
  await click('核对答案')
  await p.locator('.score button').last().click()
  await p.getByText('本轮复习完成').waitFor()
  const practiced = await backup()
  assert.equal(practiced.questions[0].next, addDays(day(), 3))
  assert.equal(practiced.questions[0].history.length, 2)
  assert.equal(practiced.questions[0].history.at(-1).response, '我的解法')
  log('电子练习，第二次独立熟练改为三天后，多条历史')
  await nav('学习报告')
  await shot('reports')
  await ctx.setOffline(true)
  await p.reload()
  await p.locator('.reports').waitFor()
  await nav('我的错题本')
  await click('手动录入')
  await p.locator('.entry textarea').first().fill('离线新题')
  await click('保存错题')
  await p.locator('.qrow').filter({ hasText: '离线新题' }).click()
  await click('删除')
  await p.getByText(/错题已删除/).waitFor()
  await nav('组卷打印')
  await click('全部错题')
  await click('下载 PDF')
  await p.locator('.pp-error').waitFor()
  await ctx.setOffline(false)
  log('断网 PWA 重开、手动保存与删除、PDF 服务不可用提示')
  await nav('我的错题本')
  await click('拍照录题')
  const ended = once(server, 'exit')
  server.kill()
  await ended
  server = await launch(true)
  await p.locator('.photo input[type=file]').first().setInputFiles('ocr/fixtures/geometry.png')
  await p.locator('.photo-error').waitFor()
  await form()
  await p.locator('.qrow img').first().waitFor()
  log('实际禁用 OCR 解释器后，显示失败提示并成功仅保存题图')
  for (const width of [390, 320, 768, 1024]) {
    await p.setViewportSize({ width, height: 820 })
    for (const [id, target] of [
      ['home', '.home'],
      ['book', '.selectrow'],
      ['report', '.reports'],
      ['settings', '.settings'],
      ['library', '.library'],
      ['review', '.review'],
      ['papers', '.papers'],
    ]) {
      await p.goto(address + '/#' + id)
      await p.waitForSelector(target)
      await fits()
      if (width === 390) await shot('mobile-' + id)
    }
    await nav('我的错题本')
    await p.locator('main').getByRole('button', { name: '拍照录题' }).click()
    await p.waitForSelector('.photo')
    await fits()
    if (width === 390) await shot('mobile-entry')
    await click('取消')
    log(width + 'px 全页无水平溢出')
  }
  const mobile = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 375, height: 730 },
  })
  await p.close()
  p = await create(mobile)
  await p.locator('.mobile-camera').tap()
  await p.locator('.photo input').first().setInputFiles('ocr/fixtures/geometry.png')
  await p.locator('.photo-error').waitFor()
  await p.locator('.confirm-image input').tap()
  await btn('保存错题').tap()
  await p.locator('.qrow').waitFor()
  await p.locator('.mobile-nav button').filter({ hasText: '今日复习' }).tap()
  await btn('核对答案').tap()
  await p.locator('.score button').first().tap()
  await p.locator('.complete').waitFor()
  log('触屏模拟点击拍照入口、上传、确认、保存、复习和评分')
  assert.deepEqual(errors, [])
  console.log('全部端到端测试通过')
} catch (e) {
  console.log(e.message, errors)
  if (p && !p.isClosed()) {
    await shot('failed')
    console.log((await p.locator('body').innerText()).slice(-900))
  }
  throw e
} finally {
  await browser?.close()
  server?.kill()
}
