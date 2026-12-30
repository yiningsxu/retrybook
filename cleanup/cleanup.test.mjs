import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { cleanupReady, cleanImage } from './index.mjs'

const fixture = (name) => readFile(new URL('./fixtures/' + name + '.png', import.meta.url))
const python =
  process.env.SHITI_OCR_PYTHON ||
  fileURLToPath(
    new URL(
      process.platform === 'win32' ? '../ocr/.venv/Scripts/python.exe' : '../ocr/.venv/bin/python',
      import.meta.url,
    ),
  )
const py = (args, input) =>
  execFileSync(python, ['-I', '-B', ...args], { input, encoding: 'utf8', maxBuffer: 6 * 1024 * 1024 })

test('拒绝无效题图、不合规选区和未知的笔迹处理方式', async () => {
  const buf = await fixture('math-cn-blue')
  await assert.rejects(cleanImage(Buffer.from('garbage')), /有效/)
  await assert.rejects(cleanImage(buf, { mode: 'other' }), /选择/)
  await assert.rejects(cleanImage(buf, { rect: { x: 0.2, y: 0.1, w: 0.9, h: 0.5 } }), /范围/)
  await assert.rejects(cleanImage(buf, { rect: { x: 0, y: 0.1, w: null, h: 0.5 } }), /范围/)
})

test('仅清彩笔时框外像素不变，原图不会被修改', async () => {
  const buf = await fixture('math-cn-blue')
  const result = await cleanImage(buf, { mode: 'color', rect: { x: 0.5, y: 0, w: 0.5, h: 1 } })
  assert.ok(result.changed)
  assert.equal(result.engine, '彩笔筛选 · 本机')
  assert.deepEqual(buf, await fixture('math-cn-blue'))
  const pair = JSON.stringify([buf.toString('base64'), result.image.split(',')[1]])
  py(
    [
      '-c',
      `
import base64,io,json,sys
from PIL import Image
import numpy as np
a,b=[np.array(Image.open(io.BytesIO(base64.b64decode(data)))) for data in json.load(sys.stdin)]
assert a.shape==b.shape and np.array_equal(a[:,:a.shape[1]//2],b[:,:a.shape[1]//2])
assert np.count_nonzero(a!=b)>100
`,
    ],
    pair,
  )
})

test('未安装分割权重时，自动清除退回彩笔并明确说明', async () => {
  const result = JSON.parse(
    py(
      [
        fileURLToPath(new URL('./worker.py', import.meta.url)),
        '{"mode":"auto"}',
        fileURLToPath(new URL('./models/no-such-file', import.meta.url)),
        'none',
      ],
      await fixture('math-cn-blue'),
    ),
  )
  assert.equal(result.engine, '彩笔筛选 · 本机')
  assert.ok(result.warnings[0].includes('未安装'))
  assert.ok(result.changed)
})

test('IS-Net 本机实测红笔、蓝笔、铅笔和黑笔预览', { skip: !cleanupReady() }, async () => {
  for (const name of ['math-cn-blue', 'geometry-red', 'english-pencil', 'formula-black']) {
    const result = await cleanImage(await fixture(name))
    assert.match(result.engine, /IS-Net/)
    assert.ok(result.changed && result.removedPixels > 100)
    assert.ok(result.image.startsWith('data:image/png;base64,'))
  }
})
