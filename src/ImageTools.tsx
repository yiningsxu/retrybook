import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  Check,
  ChevronLeft,
  LoaderCircle,
  ScanLine,
  SquareFunction,
  Sparkles,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { MathText, Modal } from './ui.tsx'
import katex from 'katex'
import './imageTools.css'

type Point = { x: number; y: number }
type Area = Point & { w: number; h: number }
type Kind = 'formula' | 'clean'
export type FormulaCandidate = { text: string; engine: string; warnings: string[] }
type Cleaned = { image: string; changed: boolean; engine: string; warnings: string[] }
type Props = {
  practice: string
  content: string
  disabled: boolean
  candidate?: FormulaCandidate
  canCompare?:boolean
  onClean: (value: string, rescan: boolean) => void
  onUpdate: (content: string) => void
}
function point(e: PointerEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect()
  const clamp = (x: number) => Math.min(1, Math.max(0, x))
  return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
}
function box(a: Point, b: Point): Area {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}
function SelectArea({
  image,
  area,
  setArea,
  locked,
}: {
  image: string
  area?: Area
  setArea: (a?: Area) => void
  locked: boolean
}) {
  const pointer = useRef<{ id: number; from: Point } | undefined>(undefined)
  const [drawing, draw] = useState<Area>()
  const frame = drawing || area
  return (
    <div className="ai-stage">
      <div
        className={'ai-region' + (locked ? ' locked' : '')}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || locked) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          pointer.current = { id: e.pointerId, from: point(e) }
        }}
        onPointerMove={(e) => {
          if (pointer.current?.id === e.pointerId) draw(box(pointer.current.from, point(e)))
        }}
        onPointerUp={(e) => {
          if (pointer.current?.id !== e.pointerId) return
          const r = box(pointer.current.from, point(e))
          pointer.current = undefined
          draw(undefined)
          const b = e.currentTarget.getBoundingClientRect()
          if (r.w * b.width >= 5 && r.h * b.height >= 5) setArea(r)
        }}
        onPointerCancel={() => {
          pointer.current = undefined
          draw(undefined)
        }}
      >
        <img alt="当前题图选区" src={image} draggable={false} />
        {frame && (
          <span
            style={{
              left: frame.x * 100 + '%',
              top: frame.y * 100 + '%',
              width: frame.w * 100 + '%',
              height: frame.h * 100 + '%',
            }}
          />
        )}
      </div>
    </div>
  )
}
function dataBlob(url: string) {
  const type = url.startsWith('data:image/png;') ? 'image/png' : 'image/jpeg'
  return new Blob([Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))], { type })
}
async function cut(url: string, area?: Area): Promise<Blob> {
  if (!area) return dataBlob(url)
  const img = new Image()
  img.src = url
  await img.decode()
  const c = document.createElement('canvas')
  c.width = Math.round(img.naturalWidth * area.w)
  c.height = Math.round(img.naturalHeight * area.h)
  if (c.width < 16 || c.height < 12) throw new Error('选区太小，请框住完整公式。')
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, -Math.round(img.naturalWidth * area.x), -Math.round(img.naturalHeight * area.y))
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('无法截取图片，请重新选取。'))), 'image/png'),
  )
}
function Tool({
  kind,
  close,
  practice,
  content,
  onClean,
  onUpdate,
  candidate,canCompare,
}: Props & { kind: Kind; close: () => void }) {
  const formula = kind === 'formula'
  const [rescan, setRescan] = useState(['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname))
  const [mode, chooseMode] = useState<'auto' | 'color' | 'book'>(canCompare?'book':'auto')
  const [area, select] = useState<Area>()
  const [busy, wait] = useState(false),
    [error, fail] = useState('')
  const [cleaned, preview] = useState<Cleaned>(),
    [before, original] = useState(false)
  const [suggestion, suggest] = useState(formula ? candidate : undefined)
  const [draft, write] = useState(suggestion?.text || '')
  const req = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      req.current?.abort()
    },
    [],
  )
  const back = () => {
    preview(undefined)
    suggest(undefined)
    original(false)
    fail('')
  }
  async function run() {
    wait(true)
    fail('')
    const ctl = new AbortController()
    req.current = ctl
    const timer = setTimeout(() => ctl.abort(), mode==='book'?82000:45000)
    try {
      const body = formula ? await cut(practice, area) : dataBlob(practice)
      const params = new URLSearchParams({ mode })
      if (area) for (const [k, v] of Object.entries(area)) params.set(k, String(v))
      const r = await fetch(formula ? '/api/formula' : '/api/clean?' + params, {
        method: 'POST',
        body,
        signal: ctl.signal,
      })
      const result = await r.json().catch(() => null)
      if (!r.ok || !result) throw new Error(result?.error || '服务暂不可用，请稍后再试。')
      if (ctl.signal.aborted) return
      if (formula) {
        suggest(result)
        write(content.trim() ? content.trimEnd() + '\n' + result.text : result.text)
      } else preview(result)
    } catch (e) {
      fail(
        ctl.signal.aborted
          ? '处理超时，请缩小图片再试。'
          : e instanceof TypeError
            ? '无法连接本站，请检查网络。'
            : (e as Error).message,
      )
    } finally {
      clearTimeout(timer)
      wait(false)
    }
  }
  const edits = [...content.matchAll(/\$[^$\n]+\$/g)]
  const math = suggestion?.text.match(/\$[^$\n]+\$/g)?.at(-1)
  const manual = !!suggestion && suggestion !== candidate
  const remote = !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  let valid = !!draft.trim()
  if (suggestion) {
    try {
      if ((draft.match(/\$/g)?.length || 0) % 2 !== 0) valid = false
      for (const m of draft.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$/g))
        katex.renderToString(m[1] ?? m[2], { trust: false, maxExpand: 300, maxSize: 16, throwOnError: true })
    } catch {
      valid = false
    }
  }
  return (
    <Modal title={formula ? '数学公式识别' : '自动去手写'} close={close} wide>
      <div className="ai-tool stack">
        {cleaned ? (
          <>
            <div className="ai-tabs">
              <button aria-pressed={before} onClick={() => original(true)}>
                处理前
              </button>
              <button aria-pressed={!before} onClick={() => original(false)}>
                处理后
              </button>
            </div>
            <div className="ai-stage">
              <img alt={before ? '处理前题图' : '去手写预览'} src={before ? practice : cleaned.image} />
            </div>
            <strong>{cleaned.changed ? '对照原图，确认题目和图形完整' : '没有检测到可清除的手写笔迹'}</strong>
            <small>
              {cleaned.engine}　{cleaned.warnings.join(' ')}
            </small>
            {cleaned.changed && (
              <div className="ai-advice">
                <label className="check">
                  <input type="checkbox" checked={rescan} onChange={(e) => setRescan(e.target.checked)} />
                  应用后重新识别题干
                </label>
                <small>
                  {rescan
                    ? (remote ? '将清理后的题图交给本站重新识别。' : '将用干净题图更新原识别结果。') +
                      '手动修改的题干会保留。'
                    : '练习图会更新，请自行核对文字中是否有答案。'}
                  原图始终保留。
                </small>
              </div>
            )}
            <div className="row between">
              <button className="link" onClick={back}>
                <ChevronLeft size={16} />
                重新选择
              </button>
              <button
                className="btn primary"
                disabled={!cleaned.changed || before}
                onClick={() => {
                  onClean(cleaned.image, rescan)
                  close()
                }}
              >
                <Check size={17} />
                应用到练习图
              </button>
            </div>
          </>
        ) : suggestion ? (
          <>
            <SelectArea image={practice} locked area={area} setArea={select} />
            <div className="between wrap">
              <strong>核对题干与公式</strong>
              <small>{suggestion.engine}</small>
            </div>
            {content.trim() && (
              <details className="ai-existing">
                <summary>查看当前题干</summary>
                <MathText value={content} />
              </details>
            )}
            {manual && !!content.trim() && (
              <div className="row tight">
                <button className="chip" onClick={() => write(content.trimEnd() + '\n' + suggestion.text)}>
                  追加到末尾
                </button>
                {math &&
                  edits.slice(0, 8).map((m, i) => (
                    <button
                      className="chip"
                      key={i}
                      onClick={() =>
                        write(content.slice(0, m.index) + math + content.slice(m.index! + m[0].length))
                      }
                    >
                      替换第 {i + 1} 个公式
                    </button>
                  ))}
                <button className="chip" onClick={() => write(suggestion.text)}>
                  仅保留新公式
                </button>
              </div>
            )}
            <label className="field">
              修改后的题干
              <textarea
                aria-label="修改后的题干"
                rows={3}
                value={draft}
                onChange={(e) => write(e.target.value)}
              />
            </label>
            <div className="ai-math">
              <MathText value={draft} />
            </div>
            {!valid ? (
              <small className="danger">请检查公式语法、括号和美元符号是否成对。</small>
            ) : (
              <small>请核对分子、分母、根号范围和指数。应用后可在题干中继续修改。</small>
            )}
            <div className="row between">
              <button className="link" onClick={back}>
                <ChevronLeft size={16} />
                重新框选
              </button>
              <button
                className="btn primary"
                disabled={!valid}
                onClick={() => {
                  onUpdate(draft.trim())
                  close()
                }}
              >
                应用到题干
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              {formula
                ? '拖动框住一个完整公式，避开中文、题号和答案。只有公式时可直接识别整张。'
                : '默认清除整张练习图上的笔迹。若有插图或坐标轴，建议只框选答题区。'}
            </p>
            <SelectArea
              image={practice}
              area={area}
              locked={busy}
              setArea={(a) => {
                select(a)
                fail('')
              }}
            />
            <div className="between">
              <small>{area ? '已框选区域' : '当前范围 · 整张题图'}</small>
              <button className="link" disabled={!area || busy} onClick={() => select(undefined)}>
                <RotateCcw size={15} />
                重置选区
              </button>
            </div>
            {!formula && (
              <>
                <div className="ai-tabs ai-clean-modes">
                  <button disabled={busy} aria-pressed={mode === 'auto'} onClick={() => chooseMode('auto')}>
                    智能清除
                  </button>
                  <button disabled={busy} aria-pressed={mode === 'book'} onClick={()=>chooseMode('book')}>教材对照</button>
                  <button disabled={busy} aria-pressed={mode === 'color'} onClick={() => chooseMode('color')}>
                    仅去红蓝笔
                  </button>
                </div>
                <small>
                  {mode === 'book'?'先在本地教材中查找原页，核对版面后清理。若找不到原页，将改用智能清除。':mode === 'auto'
                    ? '同时识别粗细黑笔、圈画和其他笔色。印刷与笔迹重叠时可能残留或误擦，请对照预览。'
                    : '按颜色筛选红蓝笔迹，彩色印刷内容也可能被擦掉。'}
                </small>
              </>
            )}
            <div className="ai-info">
              <ShieldCheck size={16} />
              {remote
                ? formula
                  ? '识别时只将选区发送到本站服务器。'
                  : '预览时将整张练习图发送到本站服务器，只修改选区。'
                : '在本机运行，不上传至第三方。'}
            </div>
            {error && (
              <p role="alert" className="danger">
                {error}
              </p>
            )}
            <button className="btn primary" disabled={busy} onClick={run}>
              {busy ? (
                <>
                  <LoaderCircle className="photo-spin" size={18} />
                  正在处理…
                </>
              ) : formula ? (
                '识别公式'
              ) : (
                '生成去手写预览'
              )}
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
export default function ImageTools(props: Props) {
  const [kind, open] = useState<Kind>()
  return (
    <>
      <div className="ai-tools">
        <button disabled={props.disabled} onClick={() => open('formula')}>
          <SquareFunction size={18} />
          公式识别
        </button>
        <button disabled={props.disabled} onClick={() => open('clean')}>
          <Sparkles size={18} />
          自动去手写
        </button>
      </div>
      {props.candidate && (
        <button className="ai-suggest" disabled={props.disabled} onClick={() => open('formula')}>
          <ScanLine size={17} />
          发现另一种公式读法，点此核对
        </button>
      )}
      {kind && <Tool {...props} kind={kind} close={() => open(undefined)} />}
    </>
  )
}
