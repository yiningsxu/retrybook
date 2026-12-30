// 运行 npm run build 后执行 node tests/family-ui.mjs。使用两份独立的临时 Chrome 环境。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('../', import.meta.url))
const executablePath = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  process.env.ProgramFiles && join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
  chromium.executablePath(),
].find((p) => p && existsSync(p))
assert.ok(executablePath, '请设置 CHROME_PATH')
assert.ok(existsSync(join(root, 'dist/index.html')), '请先执行 npm run build')
const directory = await mkdtemp(join(tmpdir(), 'shiti-family-ui-'))
const keyFile = join(directory, 'synthetic.key')
await writeFile(keyFile, randomBytes(32), { mode: 0o600 })
const port = '3984'
const base = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'inherit'],
  env: {
    ...process.env,
    PORT: port,
    HOST: '127.0.0.1',
    SHITI_DATA: directory,
    SHITI_DATA_KEY_FILE: keyFile,
    SHITI_HOSTNAME: '',
    SHITI_REGISTRATION: 'open',
    SHITI_SECURE_COOKIE: '0',
  },
})
const ended = new Promise((resolve) => server.once('exit', resolve))
const browsers = [],
  errors = []
const parent = '测试家长',
  student = '测试学生'
const password = 'Synthetic-test-5682'
const alpha = '甲同学',
  beta = '乙同学'
const local = '仅本机练习 11 加 7 等于多少'
const family = '甲同学练习 15 减 6 等于多少'
const sibling = '乙同学练习 2 乘 4 等于多少'
const extra = '甲同学补录 24 除以 6 等于多少'
const button = (p, name) => p.getByRole('button', { name, exact: true })
const dialog = (p, name) => p.getByRole('dialog', { name, exact: true })
const visible = async (locator) => locator.waitFor({ state: 'visible' })
const heading = (p, title) => visible(p.getByRole('heading', { name: title, exact: true }))
const profile = (p, name) => visible(p.locator('.settings .chip.active').filter({ hasText: name }))

async function launch(phone = false) {
  const browser = await chromium.launch({
    executablePath,
    chromiumSandbox: true,
    headless: true,
    args: ['--disable-background-networking'],
  })
  browsers.push(browser)
  const p = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 920 },
    isMobile: phone,
    hasTouch: phone,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    acceptDownloads: true,
  })
  p.setDefaultTimeout(7000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('dialog', async (d) => {
    if (d.type() === 'confirm' && /将用备份中的|关闭该学生的独立登录|永久删除整个家庭/.test(d.message()))
      await d.accept()
    else {
      errors.push('未预期的对话框 ' + d.message())
      await d.dismiss()
    }
  })
  await p.addLocatorHandler(dialog(p, '每日复习提醒'), async (d) => button(d, '关闭').click())
  await p.goto(base + '/#settings')
  await visible(button(p, '登录家庭题库'))
  return p
}
async function settings(p) {
  if (!(await p.locator('.settings').isVisible())) {
    await p.locator('header.top button.user').click()
    await button(dialog(p, '学习档案'), '个人设置与学生管理').click()
  }
  await visible(p.locator('.settings'))
}
async function book(p, expected) {
  await button(p, '我的错题本').click()
  await visible(p.getByRole('searchbox', { name: '搜索错题' }))
  const list = await p.locator('.selectrow .qsummary > span').allTextContents()
  assert.deepEqual(list.sort(), [...expected].sort())
}
async function add(p, content, answer) {
  await button(p, '手动录入').click()
  await p.getByLabel('题目内容', { exact: true }).fill(content)
  await p.getByLabel('正确答案', { exact: true }).fill(answer)
  await p.getByLabel('知识点', { exact: true }).fill('四则运算')
  await button(p, '保存错题').click()
  await visible(p.locator('.selectrow').filter({ hasText: content }))
}
async function account(p, title, user, name) {
  await button(p, title === '添加学生档案' ? '添加学生' : title).click()
  const d = dialog(p, title)
  if (user) {
    await d.getByLabel('账号', { exact: true }).fill(user)
    await d.getByLabel('密码', { exact: true }).fill(password)
  }
  if (name) {
    await d.getByLabel('学生昵称', { exact: true }).fill(name)
    await d.getByRole('checkbox').check()
  }
  await button(d, title).click()
  await d.waitFor({ state: 'hidden' })
  await visible(button(p, '退出登录'))
  if (name) await profile(p, name)
}
async function backup(p) {
  const result = p.waitForEvent('download')
  await button(p, '导出备份').click()
  const download = await result
  const buffer = await readFile(await download.path())
  const data = JSON.parse(buffer.toString('utf8'))
  assert.equal(data.format, 'shiti-v1')
  return { data, file: { name: download.suggestedFilename(), mimeType: 'application/json', buffer } }
}
async function activate(p, name) {
  await button(p.locator('.settings'), name).click()
  await profile(p, name)
}
async function logout(p) {
  await settings(p)
  await button(p, '退出登录').click()
  await visible(button(p, '登录家庭题库'))
  await p.reload()
  await visible(button(p, '登录家庭题库'))
  assert.equal((await p.context().cookies(base + '/api/family/session')).length, 0)
}

try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('临时服务启动超时')), 15000)
    server.once('error', reject)
    server.stdout.on('data', (chunk) => {
      if (chunk.toString().includes(base)) {
        clearTimeout(timeout)
        resolve()
      }
    })
    ended.then((code) => {
      clearTimeout(timeout)
      reject(new Error('测试服务退出 ' + code))
    })
  })
  const p = await launch()
  await book(p, [])
  await add(p, local, '18')
  await settings(p)
  const savedLocal = await backup(p)
  assert.equal(savedLocal.data.state.questions[0].content, local)
  await account(p, '创建家庭账号', parent, alpha)
  await book(p, [])
  await add(p, family, '9')
  await settings(p)
  await account(p, '设置学生登录', student)
  await visible(button(p, '关闭独立登录'))
  await account(p, '添加学生档案', null, beta)
  await book(p, [])
  await add(p, sibling, '8')
  await settings(p)
  await activate(p, alpha)
  await book(p, [family])
  await settings(p)
  console.log('通过　本机与家庭分离，家长注册、学生授权及同家庭两个档案隔离')

  const s = await launch(true)
  await button(s, '登录家庭题库').click()
  const signin = dialog(s, '登录家庭题库')
  await signin.getByLabel('账号', { exact: true }).fill(student)
  await signin.getByLabel('密码', { exact: true }).fill('wrong-test-value')
  await button(signin, '登录家庭题库').click()
  await visible(signin.getByRole('alert').filter({ hasText: '账号或密码不正确' }))
  await button(signin, '关闭').click()
  await account(s, '登录家庭题库', student)
  await profile(s, alpha)
  assert.deepEqual(await s.locator('.settings .chip').allTextContents(), [alpha])
  for (const title of ['添加学生', '删除当前学生档案', '注销家庭账号', '设置学生登录']) {
    assert.equal(await button(s, title).count(), 0)
  }
  await book(s, [family])
  await s.locator('.selectrow .qrow').click()
  await button(s, '复习此题').click()
  await s.locator('textarea.scratch').fill('9')
  await button(s, '核对答案').click()
  await s.getByRole('button', { name: /独立且熟练完成/ }).click()
  await heading(s, '本轮复习完成')
  await book(s, [family])
  await add(s, extra, '4')
  await s.reload()
  await book(s, [family, extra])
  assert.ok(await s.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('通过　第二个 Chrome 独立学生登录，390 像素宽屏幕复习和补录，刷新后仍保留')

  await button(p, '保存设置').click()
  const conflict = dialog(p, '尚未保存')
  await visible(conflict.getByText(/另一台设备已更新/))
  await button(conflict, '返回继续编辑').click()
  await p.reload()
  await profile(p, alpha)
  const synced = await backup(p)
  assert.deepEqual(
    synced.data.state.questions.map((q) => q.content),
    [extra, family],
  )
  const reviewed = synced.data.state.questions[1]
  assert.equal(reviewed.history.length, 1)
  assert.equal(reviewed.history[0].rating, 4)
  assert.equal(reviewed.history[0].response, '9')
  await activate(p, beta)
  await book(p, [sibling])
  await settings(p)
  await activate(p, alpha)
  await book(p, [family, extra])
  console.log('通过　旧版本保存提示冲突，家长刷新可见学生作答、评分和补录，另一档案不受影响')

  await logout(s)
  await book(s, [])
  await settings(s)
  await account(s, '登录家庭题库', parent)
  await profile(s, alpha)
  await activate(s, beta)
  await book(s, [sibling])
  await logout(s)
  await account(s, '登录家庭题库', student)
  await profile(s, alpha)
  await settings(p)
  await button(p, '关闭独立登录').click()
  await button(p, '关闭独立登录').waitFor({ state: 'hidden' })
  await s.reload()
  await visible(button(s, '登录家庭题库'))
  await book(s, [])
  console.log('通过　退出回到独立本机数据，跨浏览器家长登录，撤权后学生会话失效')

  await logout(p)
  await book(p, [local])
  await add(p, '临时题目，验证恢复时会被原备份替换', '0')
  await settings(p)
  await p.locator('.settings input[type=file]').setInputFiles(savedLocal.file)
  await visible(p.getByRole('status').filter({ hasText: '已恢复备份' }))
  await p.reload()
  await book(p, [local])
  await settings(p)
  const restored = await backup(p)
  assert.deepEqual(restored.data, savedLocal.data)
  console.log('通过　本机导出、覆盖恢复、重载及重新导出结果一致')

  await account(p, '登录家庭题库', parent)
  await button(p, '注销家庭账号').click()
  const close = dialog(p, '注销家庭账号')
  await close.getByLabel('密码', { exact: true }).fill(password)
  await button(close, '注销家庭账号').click()
  await visible(button(p, '登录家庭题库'))
  await book(p, [local])
  assert.deepEqual(errors, [])
  console.log('通过　注销测试家庭后本机题库完整，无页面脚本错误')
} finally {
  await Promise.allSettled(browsers.map((b) => b.close()))
  if (server.exitCode === null) server.kill()
  await ended
  await rm(directory, { recursive: true, force: true })
}
