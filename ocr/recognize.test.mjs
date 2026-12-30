import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { recognize } from './recognize.mjs'

const fixture = (name) => readFileSync(new URL('./fixtures/' + name + '.png', import.meta.url))

for (const [name, patterns] of [
  ['math-cn', [/一元一次方程/, /\$3x\+5=20\$/, /求x的值/]],
  ['english', [/Choose the correct answer/, /She usually \(go \/ goes\) to school by bike/]],
  ['geometry', [/直角三角形ABC/, /AC=3/, /BC=4/, /斜边AB/]],
  ['formula', [/一元二次方程/, /\$x\^\{2\}\+5x\+6=0\$/]],
]) {
  test('local model reads ' + name, async () => {
    const result = await recognize(fixture(name))
    assert.match(result.engine, /PP-OCRv4/)
    for (const pattern of patterns) assert.match(result.text, pattern)
  })
}

test('bad format, invalid stream and size limit return actionable errors', async () => {
  await assert.rejects(recognize(Buffer.from('fake image')), /JPG/)
  await assert.rejects(recognize(fixture('math-cn').subarray(0, 10)), /JPG/)
  const oversized = Buffer.alloc(12 * 1024 ** 2 + 1)
  fixture('english').copy(oversized)
  await assert.rejects(recognize(oversized), /12 MB/)
})

test('unavailable engine gives a friendly error and does not leak the interpreter path', async () => {
  const saved = process.env.SHITI_OCR_PYTHON
  try {
    process.env.SHITI_OCR_PYTHON = '/missing-ocr-for-test/python'
    await assert.rejects(recognize(fixture('english')), (error) => {
      assert.match(error.message, /手动录入/)
      assert.doesNotMatch(error.message, /missing-ocr-for-test/)
      return true
    })
  } finally {
    if (saved === undefined) delete process.env.SHITI_OCR_PYTHON
    else process.env.SHITI_OCR_PYTHON = saved
  }
})
