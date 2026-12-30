import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
const b = await chromium.launch({ channel: 'chrome', chromiumSandbox: true })
try {
  const p = await b.newPage()
  const svg = await readFile('public/logo.svg', 'base64')
  for (const size of [192, 512]) {
    await p.setViewportSize({ width: size, height: size })
    await p.setContent(
      '<body style="margin:0;background:#fff6e5;display:grid;place-items:center;height:100vh"><img style="width:81%" src="data:image/svg+xml;base64,' +
        svg +
        '"></body>',
    )
    await p.screenshot({ path: 'public/icon-' + size + '.png' })
  }
} finally {
  await b.close()
}
