import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
await mkdir('test-results', { recursive: true })
const b = await chromium.launch({ channel: 'chrome', chromiumSandbox: true })
try {
  const p = await b.newPage({ locale: 'zh-CN' })
  p.on('pageerror', (e) => console.log('error', e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text())
  })
  await p.goto('http://127.0.0.1:3860')
  await p.waitForSelector('.hero', { timeout: 8000 })
  await p.waitForLoadState('networkidle')
  for (const width of [1440, 1120, 920, 390, 320]) {
    await p.setViewportSize({ width, height: 900 })
    await p.screenshot({ path: 'test-results/home' + width + '.png', fullPage: true })
  }
} finally {
  await b.close()
}
