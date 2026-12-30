import { useState } from 'react'
import {
  AlarmClock,
  ArrowRight,
  CalendarDays,
  Camera,
  BookCheck,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  LibraryBig,
  NotebookTabs,
} from 'lucide-react'
import { calendar, clock, cn, plan, repeat, type Profile, type Question } from './model.ts'
import { Modal, QRow } from './ui.tsx'
import { exportCalendar } from './Settings.tsx'
import { books } from './curriculum.ts'
type Props = {
  p: Profile
  today: string
  add: (camera: boolean) => void
  go: (page: 'book' | 'review' | 'settings' | 'report' | 'library') => void
  open: (q: Question) => void
  remind: () => void
  resume?: () => void
  practice: (ids: string[]) => void
}
export function Reminders({
  p,
  today,
  close,
  edit,
}: {
  p: Profile
  today: string
  close: () => void
  edit: () => void
}) {
  const { queue, due, done } = plan(p.state, today)
  const counts = [...new Set(queue.map((q) => q.subject))]
    .map((s) => s + ' ' + queue.filter((q) => q.subject === s).length + ' 道')
    .join('、')
  return (
    <Modal title="每日复习提醒" close={close}>
      <div className="hint stack tight">
        <h3>今日还有 {queue.length} 道计划复习</h3>
        <p>
          {counts || '已完成 ' + done + ' 道'}
          {queue.length ? '，预计 ' + Math.ceil(queue.length * 2.5) + ' 分钟' : ''}
        </p>
        {!!queue.length && <small>其中 {queue.filter(repeat).length} 道连续两次未能独立完成</small>}
        {due.length > queue.length && <small>超过上限的 {due.length - queue.length} 道会保留在队列中</small>}
      </div>
      <p>应用内提醒　{p.state.enabled ? '每天 ' + p.state.reminder : '已关闭'}</p>
      <p className="muted">
        仅在网页打开时生效。要在关闭应用后收到提醒，请把日历文件导入系统日历并允许通知。
      </p>
      <div className="row">
        <button className="btn" onClick={() => exportCalendar(p)}>
          下载 ICS 日历
        </button>
        <button className="btn primary" onClick={edit}>
          调整提醒和题量
        </button>
      </div>
    </Modal>
  )
}
function Calendar({ today, qs, open }: { today: string; qs: Question[]; open: (q: Question) => void }) {
  const [month, move] = useState(today.slice(0, 7)),
    [selected, pick] = useState('')
  const [year, m] = month.split('-').map(Number)
  const change = (delta: number) => move(new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0, 7))
  const done = qs.filter((q) => q.history.some((h) => h.date === selected))
  const tasks = qs.filter((q) => (selected === today ? q.next <= today : q.next === selected))
  return (
    <section className="card calendar stack">
      <div className="between">
        <h2>
          <CalendarDays />
          复习日历
        </h2>
        <div className="month">
          <button aria-label="上个月" onClick={() => change(-1)}>
            <ChevronLeft size={17} />
          </button>
          <button title="回到本月" onClick={() => move(today.slice(0, 7))}>
            {year}年{m}月
          </button>
          <button aria-label="下个月" onClick={() => change(1)}>
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="dates">
        {Array.from('一二三四五六日').map((s) => (
          <small key={s}>{s}</small>
        ))}
        {calendar(month).map((d) => {
          const completed = qs.some((q) => q.history.some((h) => h.date === d))
          const upcoming = qs.some((q) => q.next === d || (d === today && q.next < today))
          return (
            <button
              key={d}
              aria-label={cn(d, true)}
              onClick={() => pick(d)}
              className={d === today ? 'today' : !d.startsWith(month) ? 'other' : ''}
            >
              <span>{Number(d.slice(-2))}</span>
              <i>
                {completed && <b className="dot green" />}
                {upcoming && <b className="dot" />}
              </i>
            </button>
          )
        })}
      </div>
      <div className="legend">
        <span>
          <i className="dot green" />
          已复习
        </span>
        <span>
          <i className="dot" />
          待复习
        </span>
      </div>
      {selected && (
        <Modal title={cn(selected, true)} close={() => pick('')}>
          <h3>
            已复习 {done.length} 道 · 待复习 {tasks.length} 道
          </h3>
          {done.length + tasks.length ? (
            [...done, ...tasks].map((q) => (
              <QRow
                key={q.id}
                q={q}
                open={() => {
                  pick('')
                  open(q)
                }}
              />
            ))
          ) : (
            <p className="muted">这一天没有复习记录或待办。</p>
          )}
        </Modal>
      )}
    </section>
  )
}
export default function Home({ p, today, add, go, open, remind, resume, practice }: Props) {
  const qs = p.state.questions,
    { done, queue, due } = plan(p.state, today),
    total = queue.length + done
  const fresh = !qs.length,
    active = !!queue.length,
    finished = !active && !!done
  const cta = resume
    ? '继续作答'
    : active
      ? done
        ? '继续复习'
        : '开始复习'
      : finished
        ? '查看学习报告'
        : fresh
          ? '拍照录题'
          : '收录新错题'
  const recordFirst = !resume && !active && !finished
  const h = Number(clock().slice(0, 2))
  const greeting = h < 6 ? '夜深了' : h < 11 ? '早上好' : h < 14 ? '中午好' : h < 18 ? '下午好' : '晚上好'
  const tags = new Map<string, string[]>()
  const ordered = [...due, ...qs.filter((q) => q.next > today)]
  for (const q of ordered) {
    if (q.history.length && q.history.at(-1)!.rating > 2) continue
    for (const t of new Set(q.tags)) {
      const name = q.subject + ' · ' + t
      if (!tags.has(name)) tags.set(name, [])
      tags.get(name)!.push(q.id)
    }
  }
  return (
    <div className="home">
      <section className="hero">
        <img src="/mascot.png" className="mascot" alt="戴眼镜、认真写题的橘白猫" />
        <div className="greet">
          <h1>
            {greeting}，{p.name}！
          </h1>
          <svg
            viewBox="0 0 32 30"
            width="29"
            fill="none"
            stroke="#f69941"
            strokeWidth="3.3"
            strokeLinecap="round"
          >
            <path d="M4 11L6 2M13 16L23 6M18 24L29 23" />
          </svg>
        </div>
        <div className={'daily-copy ' + (active ? 'active' : '')}>
          {fresh ? (
            <p>开始整理第一道错题</p>
          ) : active ? (
            <p>
              今日计划还剩 <strong>{queue.length}</strong> 道题
            </p>
          ) : finished ? (
            <p>
              <BookCheck size={19} />
              今日计划已完成
            </p>
          ) : (
            <p>今天没有待复习的题</p>
          )}
          {!!total && (
            <div className="progress-line">
              <progress aria-label="今日复习进度" value={done} max={total} />
              <span>
                已完成 {done}/{total}
              </span>
            </div>
          )}
          {fresh && <small>{books.length ? '拍下题目，自动匹配教材' : '拍照或手动录入，按计划复习'}</small>}
          {!fresh && !total && <small>可随时补录以前的错题</small>}
          {due.length > queue.length && <small>另有 {due.length - queue.length} 道顺延</small>}
        </div>
        <button
          className={'btn primary' + (recordFirst ? ' photo-action' : '')}
          onClick={resume || (() => (active ? go('review') : finished ? go('report') : add(true)))}
        >
          {recordFirst ? <Camera size={19} /> : null}
          {cta}
          {!recordFirst && <ArrowRight size={19} />}
        </button>
      </section>
      <div className="actions">
        {recordFirst ? (
          <button onClick={() => go(books.length ? 'library' : 'book')} className="photo-action-alt">
            <span>
              <strong>
                {books.length ? '教材目录' : '错题本'}
                <ChevronRight />
              </strong>
              <small>{books.length ? '按年级查知识点' : '按知识点找题'}</small>
            </span>
            <img src="/book.svg" alt="" />
          </button>
        ) : (
          <button onClick={() => add(true)} className="photo-action">
            <span>
              <strong>
                拍照录题
                <ChevronRight />
              </strong>
              <small>拍照或上传图片</small>
            </span>
            <img src="/camera.svg" alt="" />
          </button>
        )}
        <button onClick={() => add(false)} className="write-action">
          <span>
            <strong>
              手动录入
              <ChevronRight />
            </strong>
            <small>输入文字和公式</small>
          </span>
          <img src="/pen.svg" alt="" />
        </button>
      </div>
      <div className="home-col">
        <section className="card recent">
          <div className="between">
            <h2>
              <NotebookTabs />
              最近收录
            </h2>
            <button className="more" onClick={() => go('book')}>
              查看全部
              <ChevronRight size={16} />
            </button>
          </div>
          {qs.length ? (
            <div>
              {qs.slice(0, 5).map((q) => (
                <QRow key={q.id} q={q} open={() => open(q)} />
              ))}
            </div>
          ) : (
            <div className="blank">
              <img src="/book.svg" alt="" />
              <h3>还没有收录错题</h3>
              <p>拍照或手动录入，开始整理你的第一道错题吧</p>
            </div>
          )}
        </section>
        <section className="card focus stack">
          <div className="between">
            <h2>
              <Lightbulb />
              重点知识点
            </h2>
            <button className="more" onClick={() => go('report')}>
              学习报告
              <ChevronRight size={16} />
            </button>
          </div>
          {books.length > 0 && (
            <button className="kb-shortcut" onClick={() => go('library')}>
              <LibraryBig size={17} />
              教材知识库
              <ChevronRight size={16} />
            </button>
          )}
          {tags.size ? (
            <>
              <small>未复习或最近一次未独立完成的题目</small>
              {[...tags]
                .sort((a, b) => b[1].length - a[1].length)
                .slice(0, 5)
                .map(([k, ids]) => (
                  <button className="between topic-practice" key={k} onClick={() => practice(ids)}>
                    <span>{k}</span>
                    <b>
                      练习 {ids.length} 题 <ChevronRight size={15} />
                    </b>
                  </button>
                ))}
            </>
          ) : (
            <p className="muted">确认题目知识点后，这里会列出需要优先巩固的内容。</p>
          )}
        </section>
      </div>
      <div className="home-col">
        <Calendar today={today} qs={qs} open={open} />
        <button className="card reminder between" onClick={remind}>
          <span className="row">
            <span className="alarm">
              <AlarmClock size={23} />
            </span>
            <span>
              <b>每日复习提醒</b>
              <small>{p.state.enabled ? '每天 ' + p.state.reminder : '已关闭'}</small>
            </span>
          </span>
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  )
}
