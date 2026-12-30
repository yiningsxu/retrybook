// Synthetic, labelled test images. No student photos are required.
import { chromium } from 'playwright-core'
import katex from 'katex'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import examples from './examples.json' with { type: 'json' }

const fixtures = fileURLToPath(new URL('../tmp/formula/fixtures', import.meta.url))
const root = dirname(createRequire(import.meta.url).resolve('katex'))
const css = (await readFile(join(root, 'katex.min.css'), 'utf8')).replace(
  /src:url\(fonts\/([\w-]+\.woff2)\)[^;}]+/g,
  (_, font) => 'src:url(FONT:' + font + ') format("woff2")',
)
let local = css
for (const [, font] of css.matchAll(/FONT:([\w-]+\.woff2)/g)) {
  local = local.replace(
    'FONT:' + font,
    'data:font/woff2;base64,' + (await readFile(join(root, 'fonts', font), 'base64')),
  )
}
await mkdir(fixtures, { recursive: true })
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  chromiumSandbox: true,
})
try {
  const page = await browser.newPage({
    viewport: { width: 1800, height: 700 },
    offline: true,
    serviceWorkers: 'block',
  })
  await page.setContent(
    '<!doctype html><style>' +
      local +
      'body {margin:0} article {display:inline-block;color:#141414;background:#fff;font-size:36px;padding:18px 26px} .katex-display{margin:0}.tilt{background:linear-gradient(104deg,#dcd8ce,#fff);color:#2b2b2b;font-size:29px}.tilt .katex{transform:rotate(-1.6deg);filter:blur(.45px)}</style><article></article>',
  )
  const el = page.locator('article')
  for (const [i, [, latex]] of examples.entries()) {
    const html = katex.renderToString(latex, {
      displayMode: true,
      output: 'html',
      trust: false,
      throwOnError: true,
    })
    for (const kind of ['clean', 'tilt']) {
      await el.evaluate(
        async (el, { html, kind }) => {
          el.className = kind
          el.innerHTML = html
          el.getBoundingClientRect()
          await document.fonts.ready
        },
        { html, kind },
      )
      const img = await el.screenshot({ type: 'jpeg', quality: kind === 'clean' ? 94 : 70 })
      await writeFile(join(fixtures, kind + '-' + i + '.jpg'), img)
    }
  }
} finally {
  await browser.close()
}
console.log('已生成 ' + 2 * examples.length + ' 张测试题图。')
