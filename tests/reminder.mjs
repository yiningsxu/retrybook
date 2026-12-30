import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  chromiumSandbox: true,
})
try {
  const p = await browser.newPage({ timezoneId: 'Europe/Paris', locale: 'zh-CN' })
  const localURL = 'http://127.0.0.1:3860'
  const outside = []
  p.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(localURL + '/')) outside.push(req.url())
  })
  p.setDefaultTimeout(7000)
  await p.clock.install({ time: new Date('2027-01-05T11:27:00Z') })
  await p.goto(localURL)
  await p.locator('.write-action').click()
  await p.getByLabel('题目内容', { exact: true }).fill('求解 $2x+4=8$')
  await p.getByRole('button', { name: '保存错题' }).click()
  await p.locator('.selectrow').waitFor()
  await p.locator('.sidebar nav').getByRole('button', { name: '首页' }).click()
  await p.clock.fastForward('01:30')
  assert.equal(await p.locator('dialog').count(), 0)
  await p.clock.fastForward('02:00')
  await p.getByRole('dialog', { name: '每日复习提醒' }).waitFor()
  assert.match(await p.locator('dialog').innerText(), /数学 1 道/)
  const dl = p.waitForEvent('download')
  await p.getByText('下载 ICS 日历').click()
  const ics = await readFile(await (await dl).path(), 'utf8')
  assert.match(ics, /DTSTART:20270105T113000Z/)
  assert.match(ics, /RRULE:FREQ=DAILY/)
  await p.getByLabel('关闭', { exact: true }).click()
  await p.clock.fastForward('05:00')
  assert.equal(await p.locator('dialog').count(), 0)
  assert.deepEqual(outside, [])
  console.log('通过　北京时间 19:30 应用内提醒、当日去重、实际 ICS 下载和无跨站 HTTP 请求')
} finally {
  await browser.close()
}
