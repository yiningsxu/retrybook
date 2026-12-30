// Single-shot local worker. The original image stays in the browser; only the practice crop enters this pipe.
import {recognize} from '../ocr/recognize.mjs'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { cleanupReady, path, sha } from './model.mjs'
export { cleanupReady }

const worker = fileURLToPath(new URL('./worker.py', import.meta.url))
const python = fileURLToPath(
  new URL(
    process.platform === 'win32' ? '../ocr/.venv/Scripts/python.exe' : '../ocr/.venv/bin/python',
    import.meta.url,
  ),
)
const failed = '本机手写清除服务暂不可用，请稍后重试或用「遮挡」手动清理。'
let working = false

function checked(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('请检查清除选项。')
  const { rect, mode = 'auto' } = options
  if (!['auto', 'color','book'].includes(mode)) throw new Error('请选择智能清除、教材对照或仅清彩笔。')
  if (rect != null) {
    const { x, y, w, h } = rect
    if (
      ![x, y, w, h].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      w <= 0 ||
      h <= 0 ||
      x + w > 1.000001 ||
      y + h > 1.000001
    )
      throw new Error('请在图片范围内重新选择清除区域。')
    return { mode, rect: { x, y, w, h } }
  }
  return { mode }
}

// The client cannot supply a book, page number or a reference picture.
// Both localization and spatial verification use only the uploaded practice crop.
async function byBook(buffer, rect){
  if(process.env.SHITI_BOOK_REFERENCE==='off')return null
  const ocr=await recognize(buffer).catch(()=>null)
  const text=ocr?.lines?.map(r=>r.text).join('\n').slice(0,2500)
  if(!text)return null
  const script=fileURLToPath(new URL('./reference.py',import.meta.url))
  return new Promise(resolve=>{
    const p=execFile(process.env.SHITI_OCR_PYTHON||python,['-I','-B',script,JSON.stringify(rect||null)],{
       timeout:15000,killSignal:'SIGKILL',maxBuffer:32*1024*1024,encoding:'utf8',windowsHide:true,
       env:{...process.env,OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'2'}},(err,stdout)=>{
        if(err)return resolve(null)
        try{
           const r=JSON.parse(stdout)
           resolve(r?.image?.startsWith('data:image/png;base64,')&&typeof r.changed==='boolean'?r:null)
        }catch{resolve(null)}
    })
    p.stdin?.on('error',()=>{});p.stdin?.write(JSON.stringify(text)+'\n');p.stdin?.end(buffer)
  })
}

export async function cleanImage(buffer, options = {}) {
  const config = checked(options)
  if (!Buffer.isBuffer(buffer) || !['ffd8ff', '89504e'].includes(buffer.subarray(0, 3).toString('hex')))
    throw new Error('请使用有效的 JPEG 或 PNG 练习题图。')
  if (buffer.length > 10 * 1024 * 1024) throw new Error('图片超过 10 MB，请先裁剪。')
  if (working) throw new Error('正在清除其他题图上的笔迹，请稍后重试。')
  working = true
  try {
    const requestedBook=config.mode==='book'
    if(requestedBook){
      const result=await byBook(buffer,config.rect)
      if(result)return result
      config.mode='auto'
    }
    return await new Promise((resolve, reject) => {
      // Only whitelisted numbers / enum values may enter argv. No file path from the user.
      const child = execFile(
        process.env.SHITI_OCR_PYTHON || python,
        ['-I', '-B', worker, JSON.stringify(config), path, sha],
        {
          timeout: 35_000,
          killSignal: 'SIGKILL',
          maxBuffer: 32 * 1024 * 1024,
          encoding: 'utf8',
          windowsHide: true,
          env: {
            ...process.env,
            OPENBLAS_NUM_THREADS: '1',
            OMP_NUM_THREADS: '3',
            ORT_DISABLE_TELEMETRY: '1',
            OPENCV_OPENCL_RUNTIME: 'disabled',
          },
        },
        (error, stdout) => {
          if (error) return reject(new Error(error.killed ? '清除超时，请缩小练习题图后重试。' : failed))
          try {
            const result = JSON.parse(stdout)
            if (requestedBook&&result?.warnings)result.warnings.unshift('未能核对教材原页，已改用普通清除。')
            if (result.error) reject(new Error(result.error))
            else if (
              result.image?.startsWith('data:image/png;base64,') &&
              typeof result.changed === 'boolean'
            )
              resolve(result)
            else reject(new Error(failed))
          } catch {
            reject(new Error(failed))
          }
        },
      )
      child.stdin?.on('error', () => {}).end(buffer)
    })
  } finally {
    working = false
  }
}
