// Comparison uses identical JPEG bytes. Run with node formula/benchmark.mjs from repository root.
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { recognize } from '../ocr/recognize.mjs'
import { formulaReady, recognizeFormula, mathMarkup } from './index.mjs'
import { formulaRegion } from './auto.mjs'
import holdout from './holdout.json' with { type: 'json' }
import development from './examples.json' with { type: 'json' }
import assert from 'node:assert/strict'

assert.ok(formulaReady(), '请先按 formula/README.md 安装公式模型。')
const clean = (text) => text.trim().replace(/^\$([^$]*)\$$/s, '$1')
async function run(engine, img, truth) {
  const t0 = performance.now()
  let text = '',
    error = ''
  try {
    text = (await engine(img)).text
  } catch (e) {
    error = e.message
  }
  const ms = Math.round(performance.now() - t0)
  const raw = clean(text)
  const expected = mathMarkup(truth)
  assert.ok(expected, truth)
  return {
    text,
    ...(error ? { error } : {}),
    ms,
    literal: raw === truth,
    match: mathMarkup(raw) === expected,
  }
}
const separate = process.argv.includes('--holdout')
const modes = separate ? ['holdout'] : ['clean', 'tilt']
const examples = separate ? holdout : development
const result = []
for (const type of modes) {
  for (const [i, [label, truth]] of examples.entries()) {
    const img = await readFile(new URL('../tmp/formula/fixtures/' + type + '-' + i + '.jpg', import.meta.url))
    let region = null
    const baseline = async (bytes) => {
      const original = await recognize(bytes)
      region = formulaRegion(original)
      return original
    }
    const before = await run(baseline, img, truth)
    const after = await run(recognizeFormula, img, truth)
    const item = {
      type,
      i,
      label,
      truth,
      imageSha256: createHash('sha256').update(img).digest('hex'),
      before,
      after,
      detected: !!region,
    }
    result.push(item)
    console.log(type, i, label, before.match, after.match, before.ms, after.ms)
  }
}
const summary = {}
for (const type of [...modes, 'all']) {
  const sample = result.filter((r) => r.type === type || type === 'all')
  const metrics = { n: sample.length }
  for (const k of ['before', 'after']) {
    const times = sample.map((r) => r[k].ms).sort((a, b) => a - b)
    metrics[k] = {
      literal: sample.filter((r) => r[k].literal).length,
      mathml: sample.filter((r) => r[k].match).length,
      medianMs: (times[times.length / 2] + times[times.length / 2 - 1]) / 2,
      p95Ms: times[Math.ceil(times.length * 0.95) - 1],
    }
  }
  metrics.gated = sample.filter((r) => r.detected).length
  summary[type] = metrics
}
console.log(summary)
await writeFile(
  new URL(separate ? './holdout-results.json' : './results.json', import.meta.url),
  JSON.stringify({ summary, result }, null, 2) + '\n',
)
