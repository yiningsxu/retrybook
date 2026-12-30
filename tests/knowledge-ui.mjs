// Run against the local app using a fresh browser context, with zero real student records.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdir, readFile } from 'node:fs/promises'
import { reference } from '../src/curriculum.ts'
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  chromiumSandbox: true,
})
const base = 'http://127.0.0.1:3860'
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1400, height: 920 } })
const p = await context.newPage(),
  output = 'test-results'
const errors = [],
  outside = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('dialog', (d) => d.accept())
p.on('request', (r) => {
  if (/^https?:/.test(r.url()) && !r.url().startsWith(base + '/')) outside.push(r.url())
})
p.setDefaultTimeout(8000)
await p.addLocatorHandler(p.getByRole('dialog', { name: '每日复习提醒' }), (d) =>
  d.getByLabel('关闭', { exact: true }).click(),
)
const button = (name, scope = p) => scope.getByRole('button', { name, exact: true })
const click = (name, scope = p) => button(name, scope).click()
const nav = (name) => click(name, p.locator('.sidebar nav'))
const shot = (name) => p.screenshot({ path: output + '/' + name + '.png' })
async function fits() {
  const info = await p.evaluate(() => [
    innerWidth,
    document.documentElement.scrollWidth,
    document.querySelector('dialog[open]')?.scrollWidth,
    document.querySelector('dialog[open]')?.clientWidth,
  ])
  assert.ok(info[1] <= info[0] && (!info[2] || info[2] <= info[3]), 'mobile width ' + JSON.stringify(info))
}
const cases = [
  ['语文', '请赏析老舍的《济南的冬天》中的景物描写。', '01-01', 6],
  ['英语', 'She usually (go / goes) to school by bike.', '01-13', 27],
  ['物理', '电阻两端电压为 6 V，通过的电流为 2 A，求电阻。', '03-03', 98],
  ['化学', '请配平化学方程式，写出反应条件。', '03-04', 117],
  ['生物学', '请简述绿色植物光合作用的实质。', '03-07', 29],
  ['历史', '简述辛亥革命的历史意义。', '02-09', 52],
  ['地理', '地球自转为什么会产生昼夜交替？', '04-01', 21],
  ['道德与法治', '宪法在国家法律体系中的地位是什么？', '02-04', 2],
  ['人文地理', '开展社会调查前，如何制定调查方案？', '04-06', 70],
  ['数学', '用配方法解一元二次方程。', '01-11', 5],
]
try {
  await mkdir(output, { recursive: true })
  await p.goto(base + '/index.html#library')
  await p.waitForSelector('.kb-book')
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await shot('library')
  await click('九年级')
  await click('九年级下册')
  assert.match(await p.locator('.kb-book').innerText(), /较早版本/)
  await click('未标年级')
  assert.match(await p.locator('.kb-book').innerText(), /人文地理/)
  const search = p.getByRole('searchbox', { name: '搜索全部教材' })
  await search.fill('数学 勾股定理')
  assert.match(await p.locator('.kb-results').innerText(), /八年级下册/)
  await p.locator('.kb-results .kb-pick').first().click()
  await p.waitForSelector('.kb-chapter[open]')
  assert.match(await p.locator('.kb-chapter[open]').innerText(), /第二十章/)
  for (const width of [768, 390, 320]) {
    await p.setViewportSize({ width, height: 845 })
    await fits()
    if (width === 390) await shot('library-mobile')
    await search.fill('一般现在时')
    await fits()
    await click('返回目录')
  }
  await p.setViewportSize({ width: 1400, height: 920 })
  await nav('我的错题本')
  let manualTopics = 0
  for (const [subject, content, book, page] of cases) {
    const input = await p.evaluate((text) => {
      const c = document.createElement('canvas')
      c.width = 1420
      c.height = 180
      const g = c.getContext('2d')
      g.fillStyle = '#fff'
      g.fillRect(0, 0, c.width, c.height)
      g.font = '48px "Songti SC", "PingFang SC", sans-serif'
      g.fillStyle = '#000'
      g.fillText(text, 35, 104, 1350)
      return c.toDataURL()
    }, content)
    await click('拍照录题')
    await p
      .locator('.photo input')
      .first()
      .setInputFiles({
        name: 'test.png',
        mimeType: 'image/png',
        buffer: Buffer.from(input.split(',')[1], 'base64'),
      })
    await p.getByText(/识别完成/).waitFor({ timeout: 35000 })
    const actual = await p.locator('.entry textarea').first().inputValue()
    const panel = p.locator('.kb-align')
    console.log(
      subject,
      actual,
      await panel
        .locator('.kb-reference span')
        .first()
        .textContent({ timeout: 500 })
        .catch(() => '-'),
    )
    assert.equal(await p.getByLabel('科目', { exact: true }).inputValue(), subject)
    await panel.getByText('已自动匹配教材').waitFor()
    if (await panel.getByText('知识点待确认').isVisible()) {
      assert.equal(await panel.locator('button[aria-pressed=true]').count(), 0)
      manualTopics++
      await panel.locator('.kb-points button').first().click()
      await panel.locator('.kb-points button[aria-pressed=true]').first().waitFor()
    }
    await p.locator('.confirm-image input').check()
    if (subject === '数学') {
      await panel.scrollIntoViewIfNeeded()
      await shot('matched')
      await p.setViewportSize({ width: 375, height: 820 })
      await panel.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await fits()
      await shot('matched-mobile')
      await p.setViewportSize({ width: 1400, height: 920 })
    }
    await click('保存错题')
    await p.waitForSelector('.selectrow')
  }
  await nav('个人设置')
  const dl = p.waitForEvent('download')
  await click('导出备份')
  const qs = JSON.parse(await readFile(await (await dl).path(), 'utf8')).state.questions.reverse()
  assert.equal(qs.length, cases.length)
  for (const [i, [subject, , book, page]] of cases.entries()) {
    const q = qs[i],
      src = reference(q.lessonId)
    assert.equal(q.subject, subject)
    assert.equal(src.book.id, book)
    assert.equal(src.lesson.page, page)
    assert.equal(q.chapter, src.lesson.chapter)
    assert.ok(q.tags.length >= 1)
    assert.ok(q.tags.includes(q.lessonTags[0]))
  }
  console.log('通过　10 学科合成题图片真实识别、自动填入科目/教材/课节、保存与导出。需确认标签', manualTopics)
  await nav('教材知识库')
  await click('已关联错题')
  assert.equal(await p.locator('.kb-existing').count(), 10)
  await p.locator('.kb-existing').first().click()
  await p.locator('dialog .kb-source').waitFor()
  await click('关闭')
  await nav('我的错题本')
  await p.getByRole('searchbox').fill('25.2')
  assert.equal(await p.locator('.selectrow').count(), 1)
  await p.locator('.qrow').first().click()
  await click('复习此题')
  assert.equal(await p.locator('.kb-source').count(), 0)
  await click('核对答案')
  assert.match(await p.locator('.kb-source').innerText(), /25.2/)
  await click('退出复习')
  await nav('我的错题本')
  await p.locator('.qrow').first().click()
  await click('编辑')
  await click('取消关联')
  await p.locator('.entry textarea').first().fill('请选择正确选项。')
  await click('保存修改')
  await p.locator('.qrow').first().click()
  assert.equal(await p.locator('.kb-source').count(), 0)
  await click('关闭')
  console.log('通过　从课节回查、详情展示、核对前隐藏、取消关联')
  await click('手动录入')
  await p.locator('.entry textarea').first().fill('反比例函数的图象和性质')
  await p.getByText('教材匹配 · 待确认').waitFor()
  assert.ok((await p.locator('.kb-alternatives button').count()) >= 2)
  await click('选择教材')
  const modal = p.locator('dialog[open]')
  await p.setViewportSize({ width: 320, height: 720 })
  await fits()
  await modal.getByRole('searchbox').fill('根的判别式')
  await fits()
  await click('＋ 根的判别式', modal)
  await p.locator('.entry textarea').first().fill('方程有多少个实数根？')
  await click('保存错题')
  await p.locator('.qrow').first().click()
  assert.match(await p.locator('.answer').innerText(), /根的判别式/)
  await click('关闭')
  await p.setViewportSize({ width: 1400, height: 920 })
  await context.setOffline(true)
  await nav('教材知识库')
  await p.reload()
  await search.fill('根的判别式')
  await click('已关联错题')
  assert.equal(await p.locator('.kb-existing').count(), 1)
  assert.deepEqual(errors, [])
  assert.deepEqual(outside, [])
  console.log('通过　版本重叠待确认、手机选课、离线重开、没有向站外请求')
} catch (e) {
  console.error((await p.locator('body').innerText()).slice(-1050), errors)
  await shot('library-failed')
  throw e
} finally {
  await browser.close()
}
