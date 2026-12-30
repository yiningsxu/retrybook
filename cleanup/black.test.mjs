import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { cleanupReady } from './index.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const python =
  process.env.SHITI_OCR_PYTHON ||
  fileURLToPath(
    new URL(
      process.platform === 'win32' ? '../ocr/.venv/Scripts/python.exe' : '../ocr/.venv/bin/python',
      import.meta.url,
    ),
  )

test('黑笔跨过三角形时与 1.2 版同图比较，保留原图、标签和印刷底图', { skip: !cleanupReady() }, () => {
  const result = JSON.parse(
    execFileSync(
      python,
      [
        '-I',
        '-B',
        '-c',
        `
from pathlib import Path
import json,sys,numpy as np
sys.path.insert(0,sys.argv[1])
import worker,worker_v12
from benchmark import SHA, pair, metrics
s=worker.load_model(Path(sys.argv[1])/'models'/'finetuned_e.onnx',SHA)
a,b,m=pair('geometry','black',1036)
base=b.copy()
v12=metrics(a,b,worker_v12.clean(b,s)[0],m)
v13=metrics(a,b,worker.clean(b,s)[0],m)
pure=metrics(a,a,worker.clean(a,s)[0],m)
print(json.dumps([v12,v13,pure,bool(np.array_equal(base,b))]))
`,
        root,
      ],
      { encoding: 'utf8', env: { ...process.env, ORT_DISABLE_TELEMETRY: '1' } },
    ),
  )
  const [v12, v13, pure, preserved] = result
  assert.equal(preserved, true)
  assert.equal(v12.ink, v13.ink)
  assert.ok(v13.restored > v12.restored)
  assert.ok(v13.restored / v13.ink > 0.85)
  assert.ok(v13.printLost / v13.print < 0.001)
  assert.equal(pure.printLost, 0)
})

test('手写圈与印刷文字连通时，仍保留大部分相交印刷像素', { skip: !cleanupReady() }, () => {
  const [v13, unchanged] = JSON.parse(
    execFileSync(
      python,
      [
        '-I',
        '-B',
        '-c',
        `
import json,sys,numpy as np
from pathlib import Path
sys.path.insert(0,sys.argv[1])
import worker
from benchmark import SHA,pair,distortion,metrics
s=worker.load_model(Path(sys.argv[1])/'models'/'finetuned_e.onnx',SHA)
a,b,m=distortion(*pair('english','black',6025))
out=worker.clean(b,s)[0]
region=worker.clean(b,s,{'x':0.,'y':.5,'w':1.,'h':.5})[0]
print(json.dumps([metrics(a,b,out,m),bool(np.array_equal(region[:round(len(b)/2)],b[:round(len(b)/2)]))]))
`,
        root,
      ],
      { encoding: 'utf8', env: { ...process.env, ORT_DISABLE_TELEMETRY: '1' } },
    ),
  )
  assert.ok(v13.restored / v13.ink > 0.8)
  assert.ok(v13.printLost / v13.print < 0.01)
  assert.equal(unchanged, true)
})
