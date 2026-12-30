// Isolated end-to-end test: never writes to the user's build, running server, browser profile, or family database.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { createServer } from 'node:net'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import { empty, blank, day, addDays, record } from '../src/model.ts'

const dir = await mkdtemp(join(tmpdir(), 'shiti-papers-'))
const shotDir = process.env.SHITI_PAPER_SHOTS
const today = day()
const profile = { id: 'paper-test', name: '测试同学', revision: 1, state: empty() }
const geometry = 'data:image/png;base64,' + (await readFile('ocr/fixtures/geometry.png')).toString('base64')
const sample = {
  ...empty(),
  enabled: false,
  limit: 3,
  questions: [
    {
      ...blank(profile),
      id: 'first',
      content: '计算小明的行程 $x+5=11$。',
      next: addDays(today, -1),
      answer: '甲答案',
      solution: '甲过程',
      reflection: 'PRIVATE',
      wrongAnswer: 'WRONG',
      tags: ['一元一次方程'],
      reasons: ['审题不完整'],
    },
    {
      ...blank(profile),
      id: 'second',
      display: 'image',
      practiceImage: geometry,
      content: 'HIDDEN_OCR',
      answer: '乙答案',
      originalImage: geometry,
      tags: ['勾股定理'],
    },
    { ...blank(profile), id: 'extra', subject: '物理', content: '额外到期题' },
    record({ ...blank(profile), id: 'done', content: '今日已经完成' }, 4, today),
  ],
}
let server, browser
try {
  await build({
    configFile: false,
    logLevel: 'error',
    cacheDir: join(dir, 'cache'),
    build: { outDir: join(dir, 'dist'), target: 'es2020' },
  })
  await copyFile('server.mjs', join(dir, 'server.mjs'))
  for (const path of ['family', 'ocr', 'pdf', 'formula', 'cleanup', 'semantic']) await symlink(resolve(path), join(dir, path), 'junction')
  execFileSync(process.execPath, [resolve('precache.mjs')], { cwd: dir })
  const free = createServer()
  free.listen(0, '127.0.0.1')
  await once(free, 'listening')
  const port = String(free.address().port)
  await new Promise((resolve) => free.close(resolve))
  server = spawn(process.execPath, [join(dir, 'server.mjs')], {
    env: { ...process.env, PORT: port, HOST: '127.0.0.1', SHITI_HOSTNAME: '', SHITI_DATA: join(dir, 'data') },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('临时服务未启动')
    }),
  ])
  const address = 'http://127.0.0.1:' + port
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    chromiumSandbox: true,
  })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1360, height: 960 } })
  page.setDefaultTimeout(18000)
  const button = (name, ctx = page) => ctx.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const errors = []
  const requests = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
  page.on('request', (req) => {
    if (req.url() === address + '/api/pdf') requests.push(req.postDataJSON())
  })
  const shot = async (name) => {
    if (shotDir) await page.screenshot({ path: join(shotDir, name + '.png'), fullPage: true })
  }
  const restore = async (state) => {
    await page.goto(address + '/#settings')
    await page
      .locator('.settings input[type=file]')
      .setInputFiles({
        name: 'test.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ format: 'shiti-v1', state })),
      })
    await page.getByText('已恢复备份').waitFor()
    await page.goto(address + '/#papers')
    await page.locator('.pp-options').waitFor()
  }
  const download = async (name = '下载 PDF', ctx = page) => {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 40000 }),
      button(name, ctx).click(),
    ])
    const path = await file.path()
    const text = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }).replace(/\s+/g, '')
    if (shotDir)
      execFileSync('pdftoppm', [
        '-f',
        '1',
        '-l',
        '1',
        '-singlefile',
        '-scale-to',
        '760',
        '-png',
        path,
        join(shotDir, requests.at(-1).options.variant),
      ])
    return text
  }
  const rows = page.locator('.pp-question')
  const history = page.locator('.pp-record')
  await restore(sample)
  assert.equal(await rows.count(), 2)
  await click('全部到期')
  assert.equal(await rows.count(), 3)
  await click('全部错题')
  assert.equal(await rows.count(), 4)
  await page.getByLabel('学科', { exact: true }).selectOption('物理')
  assert.equal(await rows.count(), 1)
  await click('今日计划')
  await page.getByLabel('知识点', { exact: true }).selectOption('勾股定理')
  assert.equal(await rows.count(), 1)
  await click('今日计划')
  assert.doesNotMatch(await page.locator('.pp-layout').innerText(), /PRIVATE|WRONG|HIDDEN_OCR|甲答案|乙答案/)
  assert.equal(requests.length, 0)
  await shot('pc')
  await click('预览与打印')
  const viewer = page.getByRole('dialog', { name: '试卷预览' })
  await viewer.locator('iframe').waitFor()
  await viewer.locator('button:not([disabled])').filter({ hasText: '打印试卷' }).waitFor()
  assert.equal(await history.count(), 0)
  await click('关闭预览')
  await click('家长答案')
  const front = await download('一键下载今日学生卷')
  await history.first().waitFor()
  assert.match(front, /学生版.*计算小明/)
  assert.doesNotMatch(front, /甲答案|乙答案|甲过程|一元一次方程|审题不完整|额外到期题|HIDDEN_OCR/)
  const studentPayload = requests.at(-1)
  assert.equal(studentPayload.options.variant, 'student')
  assert.equal(studentPayload.questions.length, 2)
  assert.doesNotMatch(
    JSON.stringify(studentPayload.questions),
    /originalImage|studentId|wrongAnswer|answer|solution|reasons|tags|reflection|HIDDEN_OCR/,
  )
  const key = await download()
  assert.match(key, /家长版.*甲答案.*甲过程.*乙答案.*勾股定理/)
  assert.doesNotMatch(key, /学生版|计算小明|HIDDEN_OCR|PRIVATE|WRONG/)
  assert.doesNotMatch(
    JSON.stringify(requests.at(-1).questions),
    /content|Image|studentId|wrongAnswer|reflection/,
  )
  await click('合订版')
  const full = await download()
  assert.match(full, /学生版.*计算小明.*家长版.*甲答案.*乙答案/)
  assert.equal(await history.count(), 1)
  await page.reload()
  await click('重新下载')
  await page.getByLabel('重印版本').selectOption('parent')
  await click('预览重印')
  await viewer.locator('iframe').waitFor()
  assert.match(await download('下载 PDF', viewer), /家长版.*甲答案.*乙答案/)
  await click('关闭预览')
  assert.equal(await history.count(), 1)
  await click('学生卷')
  await click('上移第 2 题')
  await download()
  await history.nth(1).waitFor()
  assert.equal(requests.at(-1).questions[0].display, 'image')
  await button('回录结果', history.first()).click()
  await page.getByText('卷面第 1 题').waitFor()
  await page.locator('.review .practice').waitFor()
  await click('核对答案')
  await page.getByText('乙答案').waitFor()
  await page.locator('.score button').last().click()
  await page.getByText('卷面第 2 题').waitFor()
  await click('返回试卷')
  await page.getByRole('button', { name: /继续回录/ }).click()
  await page.getByText('卷面第 2 题').waitFor()
  await click('核对答案')
  await page.getByText('甲答案').waitFor()
  await page.locator('.score button').last().click()
  await page.getByText('这份试卷已回录完成').waitFor()
  await click('返回试卷')
  await history.nth(1).waitFor()
  assert.equal(await rows.count(), 0)
  assert.equal(await button('一键下载今日学生卷').isDisabled(), true)
  await click('全部到期')
  assert.equal(await rows.count(), 1)
  await click('全部错题')
  await click('筛选')
  await button('重新下载', history.first()).click()
  for (const width of [1100, 850, 430, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 840 })
    await page.evaluate(() => window.scrollTo(0, 0))
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(overflow <= 0, '宽度 ' + width + ' 溢出 ' + overflow)
    if (width < 900) {
      const small = await page
        .locator('.papers button:visible,.papers select:visible')
        .evaluateAll((elements) =>
          elements
            .filter((el) => el.offsetHeight < 44 || el.offsetWidth < 44)
            .map((el) => [el.className, el.textContent, el.offsetWidth, el.offsetHeight]),
        )
      assert.deepEqual(small, [])
    }
    if (width === 390 || width === 320) await shot('mobile-' + width)
  }
  await click('查看卷面')
  await page.locator('.pp-scroll').waitFor()
  await page.context().setOffline(true)
  await click('下载 PDF')
  await page.locator('.pp-error').waitFor()
  assert.equal(await history.count(), 2)
  await page.context().setOffline(false)
  const deleted = {
    ...sample,
    papers: [
      {
        id: 'partial',
        createdAt: new Date().toISOString(),
        ids: ['removed', 'first'],
        options: { title: '旧卷', space: 'medium', showTags: false, showSource: false, answers: true },
      },
    ],
  }
  await restore(deleted)
  await click('剩余题重组')
  assert.equal(await rows.count(), 1)
  assert.equal(await button('学生卷').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(errors, [])
  console.log('通过：题量限制、版本隔离、下载与预览、同序回录、缺题重组、响应式布局和断网错误')
} finally {
  await browser?.close()
  if (server && server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  await rm(dir, { recursive: true, force: true })
}
