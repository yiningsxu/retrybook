import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'
import { blank, day, empty, addDays, record } from '../src/model.ts'
import { rankLessons } from '../src/curriculum.ts'
const outDir = 'tmp/visual-dist'
await build({ build: { outDir }, logLevel: 'error' })
const server = await preview({
  configFile: false,
  build: { outDir },
  preview: { host: '127.0.0.1', port: 0 },
})
const base = 'http://127.0.0.1:' + server.httpServer.address().port
let b, p
const errors = []
const btn = (name, scope = p) => scope.getByRole('button', { name, exact: true })
const click = (name, scope) => btn(name, scope).click()
const shot = async (name) => {
  await p.waitForTimeout(190)
  await p.screenshot({ path: 'test-results/' + name + '.png' })
}
const jump = async (target) => {
  await p.goto(base + '/#' + target)
  await p.locator('.page-' + target).waitFor()
}
const state = { ...empty(), enabled: false, limit: 6, grade: '八年级' }
const image = async (file) =>
  'data:image/png;base64,' + (await readFile('ocr/fixtures/' + file + '.png')).toString('base64')
for (const [i, content] of [
  '在直角三角形 ABC 中，已知两直角边分别为 3 和 4，求斜边长。',
  '用配方法解方程 $x^2+5x+6=0$。',
  'She usually (go / goes) to school by bike.',
  '已知 $3x+5=20$，求 x 的值。',
  '已知两条直角边长，求直角三角形的斜边长。',
  '在直角三角形中，两条直角边分别为 6 和 8，求斜边。',
  '用配方法求解 $x^2-6x+1=0$。',
  '用配方法解 $x^2-2x-5=0$。',
].entries()) {
  let q = {
    ...blank({ state, id: 'demo' }),
    content,
    subject: i === 2 ? '英语' : '数学',
    source: i % 2 ? '单元测试' : '日常作业',
    answer: '核对用测试答案',
    createdAt: new Date(Date.now() - i * 2000).toISOString(),
  }
  const hit = rankLessons(q)[0]
  if (hit?.auto)
    Object.assign(q, {
      lessonId: hit.lesson.id,
      chapter: hit.lesson.chapter,
      edition: hit.book.edition,
      lessonTags: [hit.topic],
      tags: [hit.topic],
    })
  if (i < 4) {
    q.practiceImage = await image(['geometry', 'formula', 'english', 'math-cn'][i])
    q.originalImage = q.practiceImage
    q.display = 'image'
  }
  if (i === 0 || i === 5) q = record(q, 2, day())
  if (i === 3) q = record(q, 4, day())
  if (i === 1) {
    q = record(q, 1, addDays(day(), -1))
  }
  state.questions.push(q)
}
const check = async (label) => {
  const over = await p.evaluate(() => {
    const nodes = [
      ...document.querySelectorAll(
        'main button,select,textarea,main input,.library article,.rp-week,.entry-save,dialog[open]',
      ),
    ]
    const result = nodes
      .map((el) => [el, el.getBoundingClientRect()])
      .filter(
        ([el, r]) =>
          r.width &&
          r.height &&
          r.bottom > 0 &&
          r.top < innerHeight &&
          (r.left < -1 || r.right > innerWidth + 1),
      )
    return [
      innerWidth,
      document.documentElement.scrollWidth,
      result.map(([el, r]) => [el.className, el.innerText?.slice(0, 28), r.x, r.right]),
    ]
  })
  assert.ok(over[0] >= over[1] && !over[2].length, label + ' ' + JSON.stringify(over))
}
try {
  await mkdir('test-results', { recursive: true })
  b = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    chromiumSandbox: true,
  })
  p = await b.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', reducedMotion: 'reduce' })
  p.on('dialog', (d) => d.accept())
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(4900)
  await jump('settings')
  await p
    .locator('.settings input[type=file]')
    .setInputFiles({
      name: 'test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'shiti-v1', name: '测试', state })),
    })
  await p.getByText('已恢复备份', { exact: true }).waitFor()
  await p.getByLabel('学生昵称', { exact: true }).fill('小禾')
  await click('保存设置')
  await p.locator('.user').filter({ hasText: '小禾' }).waitFor()
  await jump('library')
  await click('已关联错题')
  const lesson = p.locator('.kb-lesson').filter({ hasText: '20.1 ' }).first()
  assert.match(await lesson.innerText(), /已练 2\/3/)
  await lesson.locator('.kb-topic').first().click()
  await lesson.locator('button.btn.primary').click()
  await p.locator('.focus-session').waitFor()
  assert.match(await p.locator('.session-top').innerText(), /0\s*\/\s*3/)
  await click('退出复习')
  await jump('report')
  const week = p.locator('.rp-week')
  assert.match(await week.innerText(), /勾股定理/)
  await week.getByRole('button', { name: '组卷', exact: true }).first().click()
  await p.locator('.pp-rows').waitFor()
  assert.equal(await p.locator('.pp-pick .pp-switch button[aria-pressed=true]').innerText(), '自选题目')
  await jump('report')
  await week.locator('.rp-exercise').first().click()
  await p.locator('.focus-session').waitFor()
  await click('退出复习')
  console.log('OK 课节已练题数、知识点筛选、教材复习、周报练习与组卷')
  await jump('settings')
  await click('跟随系统')
  await p.emulateMedia({ colorScheme: 'dark' })
  await p.waitForSelector('html[data-theme=dark]')
  await p.emulateMedia({ colorScheme: 'light' })
  await p.waitForSelector('html[data-theme=light]')
  for (const [theme, label, size] of [
    ['light', '浅色', '标准'],
    ['dark', '深色', '特大'],
  ]) {
    await jump('settings')
    await click(label)
    await click(size)
    await p.reload()
    await p.waitForSelector('html[data-theme=' + theme + '] .settings')
    for (const width of [320, 390, 768, 920, 1366]) {
      await p.setViewportSize({ width, height: width < 600 ? 845 : 935 })
      for (const target of ['home', 'book', 'library', 'report', 'papers', 'settings', 'review']) {
        await jump(target)
        await check(theme + ' ' + width + ' ' + target)
        if (width === 390 || width === 1366) await shot('rev-' + theme + '-' + width + '-' + target)
        if (target === 'review') {
          const size = await p.locator('.problem').evaluate((el) => getComputedStyle(el).fontSize)
          assert.equal(size, theme === 'dark' ? '24px' : '18px')
          await click('核对答案')
          await check('answer')
        }
      }
      await jump('book')
      await p.locator('.selectrow .qrow').first().click()
      await click('编辑')
      await p.locator('.entry').waitFor()
      await check('entry ' + width)
      await p.locator('.kb-align').scrollIntoViewIfNeeded()
      await check('entry kb ' + width)
      if (width === 390 || width === 1366) await shot('rev-' + theme + '-' + width + '-edit')
      await click('取消')
      console.log('OK', theme, width)
    }
  }
  assert.deepEqual(errors, [])
} catch (e) {
  if (p) {
    console.log((await p.locator('body').innerText()).slice(-620), errors)
    await shot('visual-failed')
  }
  throw e
} finally {
  await b?.close()
  await server.close()
}
