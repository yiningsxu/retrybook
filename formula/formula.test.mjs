import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { recognize } from '../ocr/recognize.mjs'
import { formulaReady, mathMarkup, recognizeFormula } from './index.mjs'
import { autoFormula, formulaRegion } from './auto.mjs'
import samples from './fixtures.json' with { type: 'json' }

const jpg = (name) => Buffer.from(samples[name], 'base64')
const strip = (latex) => latex.slice(1, -1)

test('数学比较保留根号及分数线的范围，危险及无效 LaTeX 不进入候选', () => {
  assert.equal(mathMarkup('x^2'), mathMarkup('x^{2}'))
  assert.notEqual(mathMarkup('\\sqrt{a}+b'), mathMarkup('\\sqrt{a+b}'))
  assert.notEqual(mathMarkup('\\frac{a+b}{c}'), mathMarkup('a+\\frac{b}{c}'))
  assert.equal(mathMarkup('\\href{https://example.org}{x}'), null)
  assert.equal(mathMarkup('x^{'), null)
})
test('拒绝空文件、错误文件及不合法的裁剪坐标', async () => {
  await assert.rejects(recognizeFormula(Buffer.alloc(0)), /JPEG/)
  await assert.rejects(recognizeFormula(Buffer.from('xxxxxxxxx')), /JPEG/)
  await assert.rejects(recognizeFormula(jpg('square'), 1), /选区/)
})
test('未明确独立公式时保留原 OCR，不处理图形、英语和行内混排', async () => {
  for (const name of ['english', 'math-cn', 'geometry']) {
    const b = await readFile(new URL('../ocr/fixtures/' + name + '.png', import.meta.url))
    const ocr = await recognize(b)
    assert.equal(formulaRegion(ocr), null)
    assert.equal(await autoFormula(b, ocr), null)
  }
})
test('单独裁出的分式、幂、平方根转换为可排版 LaTeX', async () => {
  assert.ok(formulaReady(), '请先安装本地公式 OCR 依赖和模型。')
  for (const [id, truth] of [
    ['fraction', '\\frac{x+1}{x-2}=2'],
    ['square', 'x^2+5x+6=0'],
    ['radical', '\\sqrt{x^2+4}'],
  ]) {
    const r = await recognizeFormula(jpg(id))
    assert.equal(mathMarkup(strip(r.text)), mathMarkup(truth), r.text)
    assert.match(r.engine, /RapidLaTeXOCR/)
    assert.ok(r.warnings.length)
  }
})
test('自动候选只替换末尾分式，保留中文题干且不改原 OCR', async () => {
  const b = jpg('mixed')
  const ocr = await recognize(b)
  const copy = structuredClone(ocr)
  assert.equal(formulaRegion(ocr)?.prefix, '解下列分式方程：')
  const candidate = await autoFormula(b, ocr)
  assert.ok(candidate)
  const [prefix, eq] = candidate.text.split('\n')
  assert.equal(prefix, ocr.text.split('\n')[0])
  assert.equal(mathMarkup(strip(eq)), mathMarkup('\\frac{x+1}{x-2}=2'))
  assert.deepEqual(ocr, copy)
})
