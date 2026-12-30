import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Check, CheckCheck, FilePenLine, ScanLine, X } from 'lucide-react'
import {
  cn,
  day,
  plan,
  ratings,
  record,
  schedule,
  type State,
  type Rating,
  type Paper,
  type Question,
} from './model.ts'
import { Answer, Problem } from './ui.tsx'
import { drafts, putDraft, type DraftSpace } from './drafts.ts'
import './focus.css'

type Props = {
  state: State
  today: string
  custom?: string[]
  paper?: Paper
  space: DraftSpace
  risk: (dirty: boolean) => void
  save: (s: State) => Promise<boolean>
  home: () => void
  print: () => void
  add: () => void
  notify: (m: string) => void
}
export default function Review(props: Props) {
  const { state, today, custom, paper, home, print, add, space } = props
  const daily = plan(state, today)
  const [ids] = useState(() => paper?.ids || custom || daily.queue.map((q) => q.id))
  const [completed, setCompleted] = useState<string[]>([])
  const [initialDone] = useState(() => (custom || paper ? 0 : daily.done))
  const questions = ids.map((id) => state.questions.find((q) => q.id === id))
  const pending = questions.filter(
    (q): q is Question =>
      !!q && !completed.includes(q.id) && (!paper || !q.history.some((h) => h.paperId === paper.id)),
  )
  const q = pending[0],
    n = questions.filter(Boolean).length + initialDone
  const index = questions.indexOf(q) + initialDone,
    done = n - pending.length
  if (!q)
    return (
      <div className="card complete blank">
        <img src="/mascot.png" alt="" />
        <h2>
          {paper
            ? '这份试卷已回录完成'
            : completed.length
              ? '本轮复习完成'
              : daily.due.length
                ? '已达到今日题量上限'
                : '今天没有待复习的题目'}
        </h2>
        <p>
          {paper
            ? '已记录 ' + done + ' 道，已删除的题目自动跳过。'
            : daily.due.length
              ? daily.queue.length
                ? '今天的计划还有 ' + daily.queue.length + ' 道待复习。'
                : '另有 ' + daily.due.length + ' 道顺延，可在设置中调整每日上限。'
              : state.questions.length
                ? '今天已复习 ' + daily.done + ' 道，后续安排可在日历中查看。'
                : '收录错题后，当天就能开始订正。'}
        </p>
        <div className="row">
          <button className="btn" onClick={paper ? print : home}>
            {paper ? '返回试卷' : '返回首页'}
          </button>
          {!state.questions.length && (
            <button className="btn primary" onClick={add}>
              <ScanLine size={18} />
              拍照录题
            </button>
          )}
        </div>
      </div>
    )
  return (
    <div className="review focus-session stack">
      <section className="session-top">
        <div className="between">
          <button className="link" onClick={paper ? print : home}>
            <ArrowLeft size={18} />
            {paper ? '返回试卷' : '退出复习'}
          </button>
          <span>
            已完成 <b>{done}</b> / {n} <span className="session-left"> · 剩余 {pending.length} 道</span>
          </span>
        </div>
        <progress aria-label="本轮复习进度" max={n} value={done} />
      </section>
      <Exercise
        key={q.id}
        {...props}
        q={q}
        index={index}
        pending={pending}
        space={space}
        advance={() => setCompleted((old) => [...old, q.id])}
      />
    </div>
  )
}
function Exercise({
  q,
  index,
  pending,
  advance,
  state,
  space,
  risk,
  today,
  custom,
  paper,
  notify,
  save,
  home,
}: Props & { q: Question; index: number; pending: Question[]; advance: () => void }) {
  const [initial] = useState(() => (paper ? '' : drafts(space, [q])[0]?.response || ''))
  const [response, write] = useState(initial)
  const [shown, reveal] = useState(false)
  const [loading, wait] = useState(false)
  const [unsaved, failed] = useState(false)
  const proof = useRef<HTMLDivElement>(null)
  function change(v: string) {
    write(v)
    const ok = putDraft(space, q, v, custom ? pending.map((x) => x.id) : undefined)
    failed(!ok)
    risk(!ok)
  }

  useEffect(() => {
    if (shown) proof.current?.scrollIntoView({ block: 'nearest' })
  }, [shown])
  async function score(rating: Rating) {
    if (loading) return
    wait(true)
    const updated = record(q, rating, day(), paper?.id, response.trim())
    const ok = await save({
      ...state,
      questions: state.questions.map((it) => (it.id === q.id ? updated : it)),
    })
    wait(false)
    if (ok) {
      advance()
      notify((rating === 1 ? '请重新学习解题方法，' : '') + '下次复习 · ' + cn(updated.next, true))
      window.scrollTo(0, 0)
    }
  }
  return (
    <div className="card study-page stack">
      <div className="between">
        <h2>{paper ? '卷面第 ' + (index + 1) + ' 题' : '第 ' + (index + 1) + ' 题'}</h2>
        <span className="muted">{q.type || '自主练习'}</span>
      </div>
      <Problem q={q} />
      {!paper && (!shown || response) && (
        <div className="workspace">
          <div className="between">
            <label htmlFor="work">
              <FilePenLine size={17} />
              我的作答
            </label>
            {response && (
              <small role="status" className={unsaved ? 'danger' : 'draft-ok'}>
                {unsaved ? (
                  '暂存失败，请勿退出'
                ) : (
                  <>
                    <CheckCheck size={15} />
                    {initial === response ? '已恢复草稿' : space.family ? '已暂存于本标签页' : '已暂存于本机'}
                  </>
                )}
              </small>
            )}
          </div>
          <textarea
            id="work"
            className="scratch"
            value={response}
            onChange={(e) => change(e.target.value)}
            placeholder="在这里作答，也可以用纸笔完成"
            readOnly={shown}
            rows={shown ? 2 : 4}
          />
          {response && !shown && (
            <button
              className="link discard"
              onClick={() => {
                if (confirm('清除这道题的作答草稿？')) change('')
              }}
            >
              <X size={15} />
              清除草稿
            </button>
          )}
        </div>
      )}
      {!shown ? (
        <div className="study-actions">
          {response && (
            <button className="link" disabled={unsaved} onClick={home}>
              暂存并退出
            </button>
          )}
          <button className="btn primary" onClick={() => reveal(true)}>
            核对答案
            <ArrowRight size={18} />
          </button>
        </div>
      ) : (
        <>
          <div ref={proof}>
            <Answer q={q} />
          </div>
          <div className="between wrap">
            <h3>这次完成得怎么样？</h3>
            <button className="link" disabled={loading} onClick={() => reveal(false)}>
              <BookOpen size={16} />
              返回题目
            </button>
          </div>
          <div className="score">
            {ratings.map((label, i) => {
              const next = schedule(q, (i + 1) as Rating, today).next
              return (
                <button key={label} disabled={loading} onClick={() => score((i + 1) as Rating)}>
                  <span className="row">
                    {i === 3 && <Check size={18} />}
                    {label}
                  </span>
                  <small>{cn(next)}复习</small>
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
