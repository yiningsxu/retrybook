import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const b = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  chromiumSandbox: true,
})
try {
  const page = await b.newPage({
    locale: 'zh-CN',
    viewport: { width: 390, height: 800 },
    isMobile: true,
    hasTouch: true,
  })
  const base = 'http://127.0.0.1:3860'
  const external = [],
    captured = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (!['http:', 'https:'].includes(url.protocol)) return
    if (url.origin !== base) external.push(url.origin)
    if (url.pathname === '/api/ocr' || url.pathname === '/api/pdf') captured.push(url.pathname)
  })
  await page.goto(base)
  await page.locator('.mobile-camera').tap()
  await page.locator('.photo input').first().setInputFiles('ocr/fixtures/math-cn.png')
  await page.getByText(/识别完成/).waitFor()
  await page.locator('.confirm-image input').tap()
  await page.getByRole('button', { name: '保存错题' }).tap()
  await page.waitForSelector('.selectrow')
  await page.getByRole('button', { name: '组卷打印' }).tap()
  const down = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载 PDF' }).tap()
  const file = await readFile(await (await down).path())
  assert.equal(file.subarray(0, 5).toString(), '%PDF-')
  assert.deepEqual(external, [])
  assert.deepEqual(captured, ['/api/ocr', '/api/pdf'])
  console.log('通过　手机触控模拟录题、OCR 和 PDF 下载均只请求本站')
} finally {
  await b.close()
}
