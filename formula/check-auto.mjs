import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { recognize } from '../ocr/recognize.mjs'
import { autoFormula } from './auto.mjs'
import { mathMarkup } from './index.mjs'
import results from './holdout-results.json' with { type: 'json' }

const records = []
const cm = (text) => mathMarkup(text.trim().replace(/^\$([^$]*)\$$/s, '$1'))
for (const item of results.result) {
  const { i, truth, imageSha256 } = item
  const img = await readFile(new URL('../tmp/formula/fixtures/holdout-' + i + '.jpg', import.meta.url))
  assert.equal(
    createHash('sha256').update(img).digest('hex'),
    imageSha256,
    '请先在本机运行 node formula/benchmark.mjs --holdout',
  )
  const t = performance.now()
  const before = await recognize(img).catch((e) => ({ text: '', error: e.message }))
  const candidate = await autoFormula(img, before)
  const raw = before.text
  const after = candidate?.text ?? raw
  const match = cm(after) === cm(truth)
  const offered = !!candidate
  const ms = Math.round(performance.now() - t)
  records.push({ i, truth, raw, after, match, offered, ms })
  console.log(i, match, offered, ms)
}
const counts = {
  total: records.length,
  offered: records.filter((x) => x.offered).length,
  offeredCorrect: records.filter((x) => x.match && x.offered).length,
  matchIfAccepted: records.filter((x) => x.match).length,
  correctLost: records.filter((x) => !x.match && cm(x.raw) === cm(x.truth)).length,
}
console.log(counts)
await writeFile(
  new URL('./auto-results.json', import.meta.url),
  JSON.stringify({ counts, records }, null, 2) + '\n',
)
