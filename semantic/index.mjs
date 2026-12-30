import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const path = (name) => fileURLToPath(new URL(name, import.meta.url))
const python =
  process.env.SHITI_SEMANTIC_PYTHON ||
  process.env.SHITI_OCR_PYTHON ||
  path(process.platform === 'win32' ? '../ocr/.venv/Scripts/python.exe' : '../ocr/.venv/bin/python')
const unavailable = '语义模型暂不可用，仍可按关键词匹配。'
let active
export function semanticReady() {
  return (
    process.env.SHITI_SEMANTIC !== 'off' &&
    existsSync(python) &&
    ['models/bge.onnx', 'models/vocab.txt', 'lessons.npz', 'terms.npz'].every((f) => existsSync(path(f)))
  )
}
function stop(worker) {
  if (active === worker) active = undefined
  clearTimeout(worker.idle)
  worker.lines.close()
  worker.process.kill('SIGKILL')
  for (const pending of worker.jobs.splice(0)) {
    clearTimeout(pending.timer)
    pending.reject(new Error(unavailable))
  }
}
export function closeSemantic() {
  if (active) stop(active)
}
function start() {
  const child = spawn(python, ['-I', '-B', path('refine.py'), 'serve'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
    env: {
      ...process.env,
      TOKENIZERS_PARALLELISM: 'false',
      HF_HUB_OFFLINE: '1',
      OPENBLAS_NUM_THREADS: '1',
      OMP_NUM_THREADS: '2',
      ORT_DISABLE_TELEMETRY: '1',
    },
  })
  const worker = { process: child, lines: createInterface({ input: child.stdout }), jobs: [] }
  child.on('error', () => stop(worker))
  child.stdin.on('error', () => stop(worker))
  child.once('exit', () => {
    if (active === worker) stop(worker)
  })
  worker.lines.on('line', (line) => {
    const task = worker.jobs.shift()
    if (!task) return stop(worker)
    clearTimeout(task.timer)
    try {
      const result = JSON.parse(line)
      if (!Array.isArray(result.rows) || !result.rows.length) throw new Error()
      task.resolve(result.rows)
    } catch {
      task.reject(new Error(unavailable))
    }
    if (!worker.jobs.length) {
      // One anonymous FIFO. Never cache a user's text, request, or score.
      worker.idle = setTimeout(() => stop(worker), 90000)
      worker.idle.unref()
      worker.process.unref()
      worker.process.stdin.unref?.()
      worker.process.stdout.unref?.()
    }
  })
  return worker
}
export async function searchLessons(text) {
  if (!semanticReady() || typeof text !== 'string' || !text.trim()) throw new Error(unavailable)
  const w = (active ??= start())
  if (w.jobs.length >= 6) throw new Error('语义检索繁忙，请稍后再试。')
  clearTimeout(w.idle)
  w.process.ref()
  w.process.stdin.ref?.()
  w.process.stdout.ref?.()
  return new Promise((resolve, reject) => {
    w.jobs.push({ resolve, reject, timer: setTimeout(() => stop(w), 12000) })
    w.process.stdin.write(JSON.stringify({ text: text.slice(0, 2500) }) + '\n')
  })
}
