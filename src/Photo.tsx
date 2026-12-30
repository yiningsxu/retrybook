import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  Camera,
  CheckCircle2,
  Crop,
  Eraser,
  FileImage,
  ImagePlus,
  LoaderCircle,
  RotateCw,
  ScanText,
  ShieldCheck,
  Trash2,
  Undo2,
  WandSparkles,
} from 'lucide-react'
import './photo.css'
import ImageTools, { type FormulaCandidate } from './ImageTools.tsx'
import type { Similarity } from './semantic.ts'

type Props = {
  onBusy: (busy: boolean) => void
  original: string
  practice: string
  onImages: (original: string, practice: string, cleaned?: boolean) => void
  onText: (text: string, semantic?: Similarity | null, previousOCR?: string) => void
  content: string
  applyFormula: (text: string) => void
  family: boolean
  firstFile?: File
}
type Action = '裁剪' | '遮挡' | '旋转' | '增强'
type Point = { x: number; y: number }
type Area = Point & { w: number; h: number }
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
const retry = '无法连接识别服务。可直接保存题图，稍后再识别。'

async function readPhoto(file: File) {
  if (file.size > 12 * 1024 ** 2) throw new Error('原图超过 12 MB，请先缩小或换用截图。')
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const signature = String.fromCharCode(...header)
  const kind = signature.startsWith('\xff\xd8\xff')
    ? 'jpeg'
    : signature.startsWith('\x89PNG\r\n\x1a\n')
      ? 'png'
      : signature.startsWith('RIFF') && signature.endsWith('WEBP')
        ? 'webp'
        : ''
  if (!kind) throw new Error('请选择 JPG、PNG 或 WebP 图片。其他格式可先截屏。')
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('图片读取失败，请重新选择。'))
    reader.readAsDataURL(file.slice(0, file.size, 'image/' + kind))
  })
}

async function imageOf(url: string) {
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    throw new Error('浏览器无法读取这张图片，请换用截图或重拍。')
  }
  return image
}

// Work on a separate bitmap. Only the original data URL retains metadata.
function transform(source: HTMLImageElement, action?: Action, area?: Area) {
  const canvas = document.createElement('canvas')
  const w = source.naturalWidth,
    h = source.naturalHeight
  const rect = area && {
    x: Math.floor(area.x * w),
    y: Math.floor(area.y * h),
    w: Math.ceil((area.x + area.w) * w) - Math.floor(area.x * w),
    h: Math.ceil((area.y + area.h) * h) - Math.floor(area.y * h),
  }
  const crop = action === '裁剪' && rect ? rect : { x: 0, y: 0, w, h }
  const scale = Math.min(1, 2200 / Math.max(crop.w, crop.h))
  const width = Math.max(1, Math.round(crop.w * scale))
  const height = Math.max(1, Math.round(crop.h * scale))
  const turn = action === '旋转'
  canvas.width = turn ? height : width
  canvas.height = turn ? width : height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('图片过大，请尝试截取单道题目。')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  if (turn) {
    ctx.translate(height, 0)
    ctx.rotate(Math.PI / 2)
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height)
  if (action === '遮挡' && rect) {
    ctx.fillRect(rect.x * scale, rect.y * scale, rect.w * scale, rect.h * scale)
  }
  if (action === '增强') {
    // Use pixels rather than Canvas.filter so Safari also gets contrast enhancement.
    const pixels = ctx.getImageData(0, 0, width, height)
    const data = pixels.data
    for (let i = 0; i < data.length; i += 4) {
      const light = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
      data[i] = data[i + 1] = data[i + 2] = (light - 150) * 1.4 + 167
    }
    ctx.putImageData(pixels, 0, 0)
  }
  const result = canvas.toDataURL('image/jpeg', 0.94)
  canvas.width = canvas.height = 0
  if (!result.startsWith('data:image/jpeg;base64,')) throw new Error('未能生成题图，请换用较小的照片。')
  return result
}

function point(event: PointerEvent<HTMLDivElement>): Point {
  const bounds = event.currentTarget.getBoundingClientRect()
  const clip = (v: number) => Math.min(1, Math.max(v, 0))
  return {
    x: clip((event.clientX - bounds.left) / bounds.width),
    y: clip((event.clientY - bounds.top) / bounds.height),
  }
}
function rectangle(start: Point, end: Point): Area {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    w: Math.abs(start.x - end.x),
    h: Math.abs(start.y - end.y),
  }
}

export default function Photo({
  original,
  practice,
  onImages,
  onText,
  family,
  firstFile,
  onBusy,
  content,
  applyFormula,
}: Props) {
  const album = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const current = useRef({ onImages, onText })
  current.current = { onImages, onText }
  const generation = useRef(0)
  const request = useRef<AbortController | null>(null)
  const pointer = useRef<{ id: number; start: Point } | null>(null)
  const lastRead = useRef<string | undefined>(undefined)
  const [canCompare,compareBook]=useState(false)
  const [alternative, offerFormula] = useState<FormulaCandidate>()
  const [history, setHistory] = useState<string[]>([])
  const [working, setWorking] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [recognized, setRecognized] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'裁剪' | '遮挡' | null>(null)
  const [area, setArea] = useState<Area | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    onBusy(working || scanning)
  }, [working, scanning, onBusy])
  function clearSelection() {
    setArea(null)
    setMode(null)
    pointer.current = null
  }

  function invalidate() {
    request.current?.abort()
    clearSelection()
    setScanning(false)
    offerFormula(undefined)
    compareBook(false)
    setRecognized(false)
    setError('')
    setMessage('')
    return ++generation.current
  }

  async function scan(url: string, refresh = false) {
    const token = invalidate()
    const controller = new AbortController()
    request.current = controller
    setScanning(true)
    const timer = setTimeout(() => controller.abort(), 56000)
    try {
      const bytes = Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))
      const response = await fetch('/api/ocr', {
        method: 'POST',
        body: bytes,
        headers: { 'Content-Type': url.startsWith('data:image/png') ? 'image/png' : 'image/jpeg' },
        signal: controller.signal,
      })
      const result = await response.json().catch(() => null)
      if (token !== generation.current) return
      if (!response.ok || !result || !result.text?.trim()) {
        setError(result?.error || retry)
        return
      }
      current.current.onText(result.text, result.semantic, refresh ? lastRead.current : undefined)
      lastRead.current = result.text
      compareBook(!!result.semantic?.rows?.some((row:Similarity['rows'][number])=>{const hint=row[7]?.source;return hint&&hint[0]>=3&&hint[1]>=.46}))
      if (result.formulaCandidate?.text) offerFormula(result.formulaCandidate)
      setRecognized(true)
      setMessage('识别完成，请核对题目文字。' + (result.warnings || []).join(''))
    } catch {
      if (token === generation.current) setError(retry)
    } finally {
      clearTimeout(timer)
      if (token === generation.current) setScanning(false)
    }
  }

  async function load(file?: File) {
    if (!file) return
    const token = invalidate()
    setWorking(true)
    let photo: string
    try {
      const url = await readPhoto(file)
      const source = await imageOf(url)
      if (token !== generation.current) return
      photo = transform(source)
      setHistory([])
      lastRead.current = undefined
      current.current.onImages(url, photo)
    } catch (e) {
      if (token === generation.current) setError((e as Error).message)
      return
    } finally {
      if (token === generation.current) setWorking(false)
    }
    if (local) void scan(photo)
  }

  useEffect(() => {
    function paste(event: ClipboardEvent) {
      if (document.querySelector('dialog[open]')) return
      const file = Array.from(event.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'))
      if (file) {
        event.preventDefault()
        void load(file)
      }
    }
    document.addEventListener('paste', paste)
    void load(firstFile)
    return () => {
      document.removeEventListener('paste', paste)
      generation.current++
      request.current?.abort()
    }
  }, [firstFile])

  async function apply(action: Action, rect?: Area) {
    const token = invalidate()
    setWorking(true)
    try {
      const source = await imageOf(practice)
      if (token !== generation.current) return
      const photo = transform(source, action, rect)
      setHistory((prev) => [...prev.slice(-5), practice])
      current.current.onImages(original, photo)
      setMessage('题图已更新。请重新识别或手动核对题干，移除文字中的答案。')
    } catch (e) {
      if (token === generation.current) setError((e as Error).message)
    } finally {
      if (token === generation.current) setWorking(false)
    }
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    const drag = pointer.current
    if (!mode || !drag || event.pointerId !== drag.id) return
    pointer.current = null
    setArea(null)
    const rect = rectangle(drag.start, point(event))
    const frame = event.currentTarget.getBoundingClientRect()
    if (rect.w * frame.width < 5 || rect.h * frame.height < 5) {
      setError('选区太小，请按住图片并拖出一个矩形。')
      return
    }
    void apply(mode, rect)
  }

  const buttons = (
    <div className="photo-choices">
      <button type="button" className="btn primary" onClick={() => camera.current?.click()}>
        <Camera size={18} />
        拍照
      </button>
      <button type="button" className="btn" onClick={() => album.current?.click()}>
        <ImagePlus size={18} />
        {practice ? '更换图片' : '选择图片'}
      </button>
    </div>
  )

  return (
    <section
      className={'card photo' + (dragging ? ' photo-drag' : '')}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
          setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        void load(e.dataTransfer.files[0])
      }}
    >
      <input
        ref={album}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        aria-label="从相册或电脑选取图片"
        onChange={(e) => {
          void load(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <input
        ref={camera}
        type="file"
        hidden
        accept="image/*"
        capture="environment"
        aria-label="使用后置摄像头拍照"
        onChange={(e) => {
          void load(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <div className="between photo-title">
        <h2>{practice ? '练习题图' : '拍摄或选择图片'}</h2>
        {practice && (
          <button
            type="button"
            disabled={working}
            className="photo-remove"
            onClick={() => {
              invalidate()
              setHistory([])
              onImages('', '')
              setMessage('已移除图片，题目文字仍会保留。')
            }}
          >
            <Trash2 size={15} />
            移除图片
          </button>
        )}
      </div>

      {!practice ? (
        <div className="photo-drop">
          <div className="photo-icon">
            <FileImage size={40} strokeWidth={1.6} />
          </div>
          <strong>一次拍一道题</strong>
          <p>也可以把图片拖到这里，或直接粘贴截图</p>
          {buttons}
          <small>JPG、PNG、WebP · 单张不超过 12 MB</small>
        </div>
      ) : (
        <>
          <div className="photo-view">
            <div
              className={'photo-paper' + (mode ? ' selecting' : '')}
              onPointerDown={(e) => {
                if (!mode || working || !e.isPrimary || e.button !== 0) return
                e.preventDefault()
                e.currentTarget.setPointerCapture(e.pointerId)
                pointer.current = { id: e.pointerId, start: point(e) }
                setError('')
              }}
              onPointerMove={(e) => {
                if (pointer.current?.id === e.pointerId) setArea(rectangle(pointer.current.start, point(e)))
              }}
              onPointerUp={stop}
              onPointerCancel={() => {
                pointer.current = null
                setArea(null)
              }}
            >
              <img src={practice} alt="当前练习题图" draggable={false} />
              {area && (
                <div
                  className={'photo-rect' + (mode === '遮挡' ? ' cover' : '')}
                  style={{
                    left: area.x * 100 + '%',
                    top: area.y * 100 + '%',
                    width: area.w * 100 + '%',
                    height: area.h * 100 + '%',
                  }}
                />
              )}
            </div>
          </div>
          <div className="photo-tools">
            <button type="button" disabled={working} onClick={() => void apply('旋转')}>
              <RotateCw />
              旋转
            </button>
            {(['裁剪', '遮挡'] as const).map((action) => (
              <button
                type="button"
                key={action}
                disabled={working}
                aria-pressed={mode === action}
                onClick={() => {
                  clearSelection()
                  setError('')
                  if (mode !== action) setMode(action)
                }}
              >
                {action === '裁剪' ? <Crop /> : <Eraser />}
                {action}
              </button>
            ))}
            <button type="button" disabled={working} onClick={() => void apply('增强')}>
              <WandSparkles />
              增强
            </button>
            <button
              type="button"
              disabled={working || !history.length}
              onClick={() => {
                invalidate()
                current.current.onImages(original, history[history.length - 1])
                setHistory(history.slice(0, -1))
                setMessage('已撤销上一步，请核对题图和文字。')
              }}
            >
              <Undo2 />
              撤销
            </button>
          </div>
          <ImageTools
            practice={practice}
            content={content}
            disabled={working || scanning || !!mode}
            candidate={alternative} canCompare={canCompare}
            onClean={(image, rescan) => {
              invalidate()
              setHistory((prev) => [...prev.slice(-5), practice])
              current.current.onImages(original, image, true)
              if (rescan) void scan(image, true)
              else setMessage('已清理练习图。请核对图形并重新识别，避免文字中仍有答案。')
            }}
            onUpdate={(draft) => {
              applyFormula(draft)
              offerFormula(undefined)
              setMessage('公式已写入电子题干。选择「仅文字」可用修正后的题干打印。')
            }}
          />
          {mode ? (
            <p className="photo-hint">
              在图上拖动框选{mode === '裁剪' ? '要保留的题目' : '要涂白的区域'}，松开生效。再次点击「{mode}
              」取消。
            </p>
          ) : (
            <p className="photo-tip">裁剪或涂白答案，原图保持不变。</p>
          )}
          <div className="photo-controls">
            {buttons}
            <button
              type="button"
              className="btn primary"
              disabled={scanning || working || !!mode}
              onClick={() => void scan(practice)}
            >
              {scanning ? <LoaderCircle size={18} className="photo-spin" /> : <ScanText size={18} />}
              {scanning ? '识别中…' : recognized || local || error ? '重新识别' : '识别题图'}
            </button>
          </div>
        </>
      )}
      <div aria-live="polite">
        {working && <p className="photo-tip">正在处理图片…</p>}
        {error ? (
          <p className="photo-error" role="alert">
            {error}
          </p>
        ) : (
          message && (
            <p className="photo-message">
              {recognized && <CheckCircle2 size={16} />}
              {message}
            </p>
          )
        )}
      </div>
      {(!practice || family || !local) && (
        <div className="photo-privacy">
          <ShieldCheck size={17} />
          <div>
            {local ? '选图后在本机尝试识别。' : '点击识别后，本站服务器会处理题图。'}
            配有教材索引时，系统会按题干检索教材。
            {family
              ? '家庭模式保存时会同步完整原图。请先在相册中遮盖原图里的个人信息。'
              : '原图保存在本机题库中。'}
          </div>
        </div>
      )}
    </section>
  )
}
