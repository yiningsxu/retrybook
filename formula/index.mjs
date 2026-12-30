import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import katex from 'katex'
import manifest from './models.json' with { type: 'json' }

const python =
  process.env.SHITI_FORMULA_PYTHON ||
  fileURLToPath(
    new URL(
      process.platform === 'win32' ? './.venv/Scripts/python.exe' : './.venv/bin/python',
      import.meta.url,
    ),
  )
const worker = fileURLToPath(new URL('./worker.py', import.meta.url))
const unavailable = '公式识别服务暂不可用，请检查本机公式模型，或手动填写 LaTeX。'
let running = 0

export function formulaReady() {
  if (!existsSync(python) || !existsSync(worker)) return false
  return Object.entries(manifest).every(([name, spec]) => {
    const info = statSync(new URL('./models/' + name, import.meta.url), { throwIfNoEntry: false })
    return info?.isFile() && info.size === spec.bytes
  })
}

export function mathMarkup(text) {
  if (
    typeof text !== 'string' ||
    !text ||
    text.length > 720 ||
    /[\x00-\x1F$%#]/.test(text) ||
    /\\(?:g?def|let|futurelet|glob[a-z]*|newcommand|renewcommand|includegraphics|url|href|html\w*|input|require)\b/i.test(
      text,
    )
  )
    return null
  try {
    return katex
      .renderToString(text, {
        displayMode: true,
        output: 'mathml',
        throwOnError: true,
        trust: false,
        strict: 'error',
        maxExpand: 300,
        maxSize: 16,
      })
      .replace(/<annotation[\s\S]*?<\/annotation>/, '')
  } catch {
    return null
  }
}

export async function recognizeFormula(buffer, top = 0) {
  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length < 8 ||
    (buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' &&
      buffer.subarray(0, 3).toString('hex') !== 'ffd8ff')
  ) {
    throw new Error('请选择有效的 JPEG 或 PNG 题图。')
  }
  if (buffer.length > 10 * 1024 * 1024) throw new Error('请先将图片裁剪到单个公式。')
  if (!Number.isFinite(top) || top < 0 || top > 0.95) throw new Error('公式选区无效，请重新框选。')
  if (!formulaReady()) throw new Error(unavailable)
  if (running >= 2) throw new Error('公式服务繁忙，请稍后重试。')
  running++
  try {
    return await new Promise((resolve, reject) => {
      const child = execFile(
        python,
        ['-I', '-B', worker, String(top)],
        {
          timeout: 25000,
          killSignal: 'SIGKILL',
          windowsHide: true,
          maxBuffer: 256 * 1024,
          encoding: 'utf8',
          env: {
            ...process.env,
            HF_HUB_DISABLE_TELEMETRY: '1',
            HF_HUB_OFFLINE: '1',
            ORT_DISABLE_TELEMETRY: '1',
            TOKENIZERS_PARALLELISM: 'false',
            OPENBLAS_NUM_THREADS: '1',
            OMP_NUM_THREADS: '2',
            OPENCV_OPENCL_RUNTIME: 'disabled',
          },
        },
        (error, stdout) => {
          if (error)
            return reject(
              new Error(error.killed ? '公式识别超时，请只框选一个完整公式后重试。' : unavailable),
            )
          try {
            const result = JSON.parse(stdout)
            if (result.error) return reject(new Error(result.error))
            if (!mathMarkup(result.text))
              return reject(new Error('公式不完整或无法排版，请重新框选或手动录入。'))
            resolve({
              text: '$' + result.text + '$',
              engine: 'RapidLaTeXOCR · ONNX',
              warnings: result.warnings,
            })
          } catch {
            reject(new Error(unavailable))
          }
        },
      )
      child.stdin?.on('error', () => {}).end(buffer)
    })
  } finally {
    running--
  }
}
