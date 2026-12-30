import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronRight, X } from 'lucide-react'
import katex from 'katex'
import { reference } from './curriculum.ts'
import { LinkedLesson } from './Library.tsx'
import 'katex/dist/katex.min.css'
import { cn, day, status, type Question } from './model.ts'
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="between modalhead">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        <div className="modalbody stack">{children}</div>
      </div>
    </dialog>
  )
}
export function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{title}</span>
      {children}
    </label>
  )
}
export function Select({
  value,
  items,
  change,
  label,
}: {
  value: string
  items: string[]
  change: (value: string) => void
  label: string
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
      {items.map((it) => (
        <option key={it} value={it}>
          {it || label}
        </option>
      ))}
    </select>
  )
}
export function MathText({ value }: { value: string }) {
  const parts: ReactNode[] = []
  let end = 0
  for (const m of value.matchAll(
    /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g,
  )) {
    parts.push(value.slice(end, m.index))
    try {
      const html = katex.renderToString(m[1] ?? m[2] ?? m[3] ?? m[4], {
        displayMode: !!(m[1] || m[2]),
        throwOnError: true,
        trust: false,
        maxSize: 16,
        maxExpand: 300,
        strict: 'ignore',
      })
      parts.push(<span key={m.index} dangerouslySetInnerHTML={{ __html: html }} />)
    } catch {
      parts.push(m[0])
    }
    end = m.index! + m[0].length
  }
  return (
    <span className="math">
      {parts}
      {value.slice(end)}
    </span>
  )
}
export function Problem({ q }: { q: Question }) {
  return (
    <div className="problem">
      {(q.display !== 'image' || !q.practiceImage) && <MathText value={q.content} />}
      {q.practiceImage && (q.display !== 'text' || !q.content) && (
        <img className="practice" src={q.practiceImage} alt="练习题图" />
      )}
    </div>
  )
}
export function Answer({ q }: { q: Question }) {
  return (
    <div className="answer stack">
      <LinkedLesson q={q} />
      {[
        ['正确答案', q.answer || '未填写，请对照教材或原卷核对'],
        ['解题过程', q.solution],
        ['上次错答', q.wrongAnswer],
        ['知识点', q.tags.join('、')],
        ['错误原因', q.reasons.join('、')],
        ['个人反思', q.reflection],
      ].map(
        ([k, v]) =>
          v && (
            <div key={k}>
              <h4>{k}</h4>
              <MathText value={v} />
            </div>
          ),
      )}
      {q.originalImage && (
        <details>
          <summary>查看原始照片</summary>
          <img className="practice" src={q.originalImage} alt="原始照片" />
          <a className="link" href={q.originalImage} download="拾题原图">
            下载原图
          </a>
        </details>
      )}
    </div>
  )
}
export function QRow({ q, open }: { q: Question; open: () => void }) {
  const label = status(q)
  const r = reference(q.lessonId)
  const lesson = r ? [r.book.grade + r.book.volume, r.lesson.section].join(' · ') : q.chapter
  return (
    <button className={'qrow' + (q.practiceImage ? ' with-thumb' : '')} onClick={open}>
      {q.practiceImage && <img className="q-thumb" src={q.practiceImage} alt="练习题图" loading="lazy" />}
      <span className="qsummary">
        <strong className="qline">
          <span
            className={
              'subject ' +
              ({ 数学: 'orange', 物理: 'blue', 语文: 'pink', 英语: 'green' } as Record<string, string>)[
                q.subject
              ]
            }
          >
            {q.subject}
          </span>
          <small>
            {cn(day(new Date(q.createdAt)))} · {q.grade}
          </small>
          <span className={'status s' + q.stage + (label === '需要重点强化' ? ' needs-work' : '')}>
            {label}
          </span>
        </strong>
        <span>{q.content ? <MathText value={q.content.slice(0, 180)} /> : '图片错题'}</span>
        <small className="qtopic">{[lesson || q.source, ...q.tags.slice(0, 2)].join(' · ')}</small>
      </span>
      <ChevronRight size={16} />
    </button>
  )
}
