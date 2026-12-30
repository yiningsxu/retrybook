import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'
import { blank, day, empty, addDays, record } from '../src/model.ts'

const outDir = 'tmp/study-dist'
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
  await p.waitForTimeout(180)
  await p.screenshot({ path: 'test-results/' + name + '.png' })
}
const jump = async (target) => {
  await p.goto(base + '/#' + target)
  await p.locator('.page-' + target).waitFor()
}
const checkWidth = async () => {
  const dims = await p.evaluate(() => [innerWidth, document.documentElement.scrollWidth])
  assert.ok(dims[0] >= dims[1], p.url() + ' ' + dims)
}
const pick = async (name) => {
  await p.locator('.top .user').click()
  await click(name, p.locator('dialog[open]'))
  await p.locator('dialog[open]').waitFor({ state: 'hidden' })
}
const backup = async () => {
  const d = p.waitForEvent('download')
  await click('导出备份')
  return JSON.parse(await readFile(await (await d).path(), 'utf8')).state
}
const importState = async (state) => {
  await p
    .locator('.settings input[type=file]')
    .setInputFiles({
      name: 'test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'shiti-v1', name: '测试', state })),
    })
  await p.getByText('已恢复备份', { exact: true }).waitFor()
  await p.locator('.toast button').click()
}
try {
  await mkdir('test-results', { recursive: true })
  b = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    chromiumSandbox: true,
  })
  p = await b.newPage({
    viewport: { width: 390, height: 820 },
    locale: 'zh-CN',
    isMobile: true,
    hasTouch: true,
  })
  p.on('dialog', (d) => d.accept())
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(6500)
  await p.goto(base)
  await p.locator('.hero .photo-action').waitFor()
  assert.ok(!(await p.locator('.hero').innerText()).includes('0/0'))
  await shot('new-empty')
  await p.locator('.write-action').tap()
  await p.getByLabel('题目内容', { exact: true }).fill('求解 $2x+5=13$。')
  await p.getByLabel('正确答案', { exact: true }).fill('唯一正确答案 $x=4$')
  await click('保存错题')
  await p.locator('.selectrow').waitFor()
  await jump('home')
  await click('开始复习')
  await p.locator('.scratch').fill('先移项，2x = 8')
  assert.equal(await p.locator('.mobile-nav:visible,.sidebar:visible').count(), 0)
  assert.equal(await p.locator('.answer,.kb-source').count(), 0)
  await shot('new-review')
  await p.reload()
  await p.locator('.scratch').waitFor()
  assert.equal(await p.locator('.scratch').inputValue(), '先移项，2x = 8')
  await click('暂存并退出')
  await p.locator('.hero').waitFor()
  assert.ok(await btn('继续作答').isVisible())
  await jump('settings')
  const original = await backup()
  assert.equal(original.questions[0].history.length, 0)
  assert.ok(!JSON.stringify(original).includes('先移项'))
  await click('添加学生')
  const dialog = p.locator('dialog')
  await dialog.getByLabel('学生昵称').fill('乙同学')
  await click('添加学生档案', dialog)
  await p.locator('.settings .chip.active').filter({ hasText: '乙同学' }).waitFor()
  await click('松叶绿')
  await click('保存设置')
  await p.getByText('设置已保存', { exact: true }).waitFor()
  await jump('home')
  assert.equal(await p.locator('.top .user').getAttribute('data-color'), 'green')
  assert.ok(await p.locator('.user .student-id b').isVisible())
  assert.ok(await p.locator('.hero .photo-action').isVisible())
  await pick('同学')
  await p.locator('.home').waitFor()
  await click('继续作答')
  assert.equal(await p.locator('.scratch').inputValue(), '先移项，2x = 8')
  await click('核对答案')
  await p.getByText('唯一正确答案', { exact: false }).waitFor()
  await p.locator('.score button').last().click()
  await p.locator('.complete').waitFor()
  await click('返回首页')
  await click('查看学习报告', p.locator('.hero'))
  await jump('settings')
  const graded = await backup()
  assert.equal(graded.questions[0].history.length, 1)
  assert.equal(graded.questions[0].history[0].response, '先移项，2x = 8')
  assert.equal(
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('shiti:draft')).length),
    0,
  )
  console.log('OK 首次使用、专注复习、刷新/退出/档案切换恢复、评分后清除草稿、未评分不计入备份和历史')
  const state = { ...empty(), enabled: false, limit: 20 }
  for (let n = 0; n < 38; n++) {
    const q = {
      ...blank({ state, id: 'synthetic' }),
      content: '练习 ' + (n + 1) + '，用配方法解方程 $x^2+4x+1=0$。',
      tags: ['配方法'],
      next: day(),
    }
    const once = record(q, 2, day())
    state.questions.push(
      n < 8
        ? once
        : n < 12
          ? { ...once, history: [{ ...once.history[0], date: addDays(day(), -1) }], next: day() }
          : q,
    )
  }
  await importState(state)
  await jump('home')
  assert.match(await p.locator('.hero').innerText(), /12/)
  await click('继续复习')
  assert.match(await p.locator('.session-top').innerText(), /8\s*\/\s*20/)
  await click('退出复习')
  await p.setViewportSize({ width: 320, height: 760 })
  await checkWidth()
  await p.locator('.user').click()
  await p.getByText('本机切换记录', { exact: false }).click()
  await p.locator('.profile-log .between').first().waitFor()
  await click('关闭')
  await jump('papers')
  await checkWidth()
  await pick('乙同学')
  await p.locator('.page-papers').waitFor()
  assert.equal(await p.locator('.pp-question').count(), 0)
  await pick('同学')
  await p.locator('.pp-question').first().waitFor()
  console.log('OK 8/20 已复习，今日余量 12、档案切换记录、留在组卷页并清除原学生选择')
  await jump('settings')
  await importState({
    ...state,
    questions: graded.questions.map((q) => ({
      ...q,
      history: [{ ...q.history[0], date: addDays(day(), -1) }],
    })),
  })
  await jump('home')
  await p.getByText('今天没有待复习的题', { exact: true }).waitFor()
  assert.equal(await btn('收录新错题').count(), 1)
  console.log('OK 今日无计划的收录入口')
  assert.deepEqual(errors, [])
} catch (e) {
  if (p) {
    console.log((await p.locator('body').innerText()).slice(-550), errors)
    await shot('study-failure')
  }
  throw e
} finally {
  await b?.close()
  await server.close()
}
