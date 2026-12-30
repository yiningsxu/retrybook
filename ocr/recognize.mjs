import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const worker = fileURLToPath(new URL('./worker.py', import.meta.url))
const python = fileURLToPath(new URL(
  process.platform === 'win32' ? './.venv/Scripts/python.exe' : './.venv/bin/python',
  import.meta.url
))

const busy = '识别服务繁忙，请稍后重试，或先保存题图。'
const unavailable = '本地识别服务暂不可用。可先保存题图或手动录入。'
let active = 0

// One isolated process per question. The image is passed through a pipe, never a filename or shell.
export async function recognize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8 ||
    !(buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ||
      buffer.subarray(0, 3).toString('hex') === 'ffd8ff')) {
    throw new Error('请选择有效的 JPG 或 PNG 题图。')
  }
  if (buffer.length > 12 * 1024 ** 2) throw new Error('题图超过 12 MB，请先裁剪到单道题。')
  if (active >= 2) throw new Error(busy)
  active++
  try {
    return await new Promise((resolve, reject) => {
      const child = execFile(process.env.SHITI_OCR_PYTHON || python, ['-I', '-B', worker], {
        timeout: 25_000,
        killSignal: 'SIGKILL',
        maxBuffer: 256 * 1024,
        windowsHide: true,
        encoding: 'utf8',
        env: {
          ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '2',
          ORT_DISABLE_TELEMETRY: '1', OPENCV_OPENCL_RUNTIME: 'disabled',
        },
      }, (error, stdout) => {
        if (error) {
          reject(new Error(error.killed ? '识别超时，请缩小选区后重试，或直接保存题图。' : unavailable))
          return
        }
        try {
          const result = JSON.parse(stdout)
          if (result.error) reject(new Error(result.error))
          else if (typeof result.text === 'string' && result.text.trim()) resolve(result)
          else reject(new Error(unavailable))
        } catch {
          reject(new Error(unavailable))
        }
      })
      // ENOENT or an early exit may also close the pipe. execFile reports the exit above.
      child.stdin?.on('error', () => {}).end(buffer)
    })
  } finally {
    active--
  }
}
