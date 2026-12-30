import { Fragment, useMemo, useState } from 'react'
import {
  Archive,
  BookOpen,
  BookPlus,
  CalendarCheck2,
  CalendarDays,
  ChartNoAxesCombined,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Lightbulb,
  Printer,
  NotebookPen,
  CalendarClock,
  Tags,
  Target,
  type LucideIcon,
} from 'lucide-react'
import { addDays, calendar, cn, statuses, type State } from './model.ts'
import { emptyCounts, summarize, trend, type Counts, type Daily, type PracticeIds } from './reportStats.ts'
import { maxQuestions } from './paperSpec.ts'
import './reports.css'

type Summary = ReturnType<typeof summarize>
type Actions = { practice?: (ids: string[]) => void; paper?: (ids: string[]) => void }
type Props = { state: State; today: string } & Actions

function Heading({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
  return (
    <h2 className="rp-heading">
      <Icon aria-hidden size={19} strokeWidth={1.8} />
      {title}
    </h2>
  )
}

function Metric({
  icon: Icon,
  label,
  value,
  unit = '道',
}: {
  icon: LucideIcon
  label: string
  value: string | number
  unit?: string
}) {
  return (
    <div className="rp-metric">
      <dt>
        <Icon aria-hidden size={15} strokeWidth={1.7} />
        {label}
      </dt>
      <dd>
        {value}
        <small>{unit}</small>
      </dd>
    </div>
  )
}

function SummaryRow({ report: r }: { report: Summary }) {
  const { total, independent, mistake } = r.totals
  const percent = total ? Number(((independent * 100) / total).toFixed(1)) + '%' : '—'
  return (
    <section className="rp-card rp-summary" aria-label="学习概况">
      <dl>
        <Metric icon={Archive} label="累计错题" value={r.count} />
        <Metric icon={BookPlus} label="今日新增" value={r.added} />
        <Metric icon={Clock3} label="今日计划剩余" value={r.planned} />
        <Metric icon={CheckCheck} label="今日已复习" value={r.done} />
        <Metric icon={CalendarDays} label="全部到期" value={r.due} />
        <Metric icon={CalendarClock} label="顺延复习" value={r.deferred} />
      </dl>
      <details className="rp-details">
        <summary>
          <span>
            累计独立答对率 <strong>{percent}</strong>
            {total
              ? '（' + independent + ' / ' + total + ' 次） · 再次出错 ' + mistake + ' 次'
              : ' · 尚无复习记录'}
            {total < 5
              ? ' · 数据不足，暂不判断趋势'
              : r.recurring
                ? ' · 最近连续两次未独立完成 ' + r.recurring + ' 道'
                : ''}
          </span>
          <span>
            统计说明 <ChevronDown size={14} />
          </span>
        </summary>
        <p>
          只统计当前档案保留的题目。今日新增按录入日期计算，已复习按题目去重。全部到期包含逾期题，等于今日计划剩余加上顺延的题目。
        </p>
        <p>
          每次评分计一次复习。独立答对率按两种独立完成的次数除以全部复习次数计算。“完全不会”计为再次出错。“需提示”单独计数。
          累计少于 5 次时数据较少，各科收录数量不能代表学科水平。
        </p>
      </details>
    </section>
  )
}

function PracticeActions({ items, practice, paper }: { items: PracticeIds } & Actions) {
  const [includeExtra, setExtra] = useState(false)
  const { planned, extra } = items
  const outside = !planned.length || includeExtra
  const ids = outside ? [...planned, ...extra] : planned
  if ((!practice && !paper) || !ids.length) return null
  return (
    <div className="rp-drill">
      {planned.length && extra.length ? (
        <label>
          <input type="checkbox" checked={includeExtra} onChange={(e) => setExtra(e.target.checked)} />
          今日计划内 {planned.length} 题，另加计划外 {extra.length} 题
        </label>
      ) : (
        <span className="rp-note">{outside ? '计划外加练，评分后更新复习日期' : '已按今日计划排序'}</span>
      )}
      <div className="rp-actions">
        {practice && (
          <button
            type="button"
            className={'rp-exercise' + (outside ? ' rp-extra' : '')}
            onClick={() => practice([...ids])}
          >
            <NotebookPen size={16} aria-hidden />
            {outside ? '加练' : '练习'} {ids.length} 题
          </button>
        )}
        {paper && (
          <button type="button" onClick={() => paper(ids.slice(0, maxQuestions))}>
            <Printer size={16} aria-hidden />
            {ids.length > maxQuestions ? '前 ' + maxQuestions + ' 题组卷' : '组卷'}
          </button>
        )}
      </div>
    </div>
  )
}

function Week({ report: r, practice, paper }: { report: Summary } & Actions) {
  const w = r.week
  const emptyMessage = !w.total
    ? '本周还没有复习记录。完成复习并评分后，可在这里查看需要重练的知识点。'
    : w.untagged === w.reviewed
      ? '本周复习的题目尚未标注知识点。为错题添加标签后即可按知识点练习。'
      : '本周已标注的题目，最近一次都已独立完成。'
  return (
    <section className="rp-card rp-week" aria-label="本周优先练习">
      <div className="rp-head">
        <Heading icon={Target} title="本周优先练习" />
        <span className="rp-note">{rangeText(w.from, w.to)} · 北京时间</span>
      </div>
      {w.total > 0 && (
        <p className="rp-overview">
          本周复习 <strong>{w.reviewed} 道</strong>，独立答对{' '}
          <strong>
            {w.independent} / {w.total} 次
          </strong>
          {w.total < 5 && ' · 数据较少'}
          {w.untagged > 0 && w.untagged < w.reviewed && ' · ' + w.untagged + ' 道未标注知识点'}
        </p>
      )}
      {w.priorities.length ? (
        <>
          <p className="rp-note">
            优先列出本周最后一次仍需提示或完全不会的题目，最多显示 3 个知识点。
            {!r.planned && '今日计划已无剩余，可按需加练。'}
          </p>
          <ul className="rp-priorities">
            {w.priorities.map((t) => (
              <li key={t.key}>
                <div className="rp-priority-copy">
                  <h3>
                    <span>{t.subject}</span>
                    {t.tag}
                  </h3>
                  <p>
                    独立答对 {t.independent} / {t.total} 次 · 需提示 {t.hint} 次 · 再次出错 {t.mistake} 次
                  </p>
                </div>
                <PracticeActions items={t} practice={practice} paper={paper} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="rp-note">{emptyMessage}</p>
      )}
    </section>
  )
}

const rangeText = (from: string, to: string) => (from === to ? cn(from) : cn(from) + '至' + cn(to))
const shortDate = (date: string) => Number(date.slice(5, 7)) + '/' + Number(date.slice(-2))
const describe = (c: Counts) =>
  '独立答对 ' + c.independent + ' 次，需提示 ' + c.hint + ' 次，完全不会 ' + c.mistake + ' 次'

function Trend({ days, today }: { days: Daily; today: string }) {
  const [span, setSpan] = useState<7 | 30 | 90>(7)
  const [selected, setSelected] = useState(-1)
  const bins = trend(days, today, span)
  const max = Math.max(...bins.map((b) => b.total))
  const focus = bins.at(selected)!
  return (
    <section className="rp-card rp-trend">
      <div className="rp-head">
        <Heading icon={ChartNoAxesCombined} title="复习趋势" />
        <div className="rp-switch" role="group" aria-label="统计时长">
          {([7, 30, 90] as const).map((n) => (
            <button
              type="button"
              key={n}
              aria-pressed={n === span}
              onClick={() => {
                setSelected(-1)
                setSpan(n)
              }}
            >
              {n} 天
            </button>
          ))}
        </div>
      </div>
      {max ? (
        <>
          <div className="rp-legend">
            <span>
              <i className="rp-good" />
              独立答对
            </span>
            <span>
              <i className="rp-hint" />
              需提示
            </span>
            <span>
              <i className="rp-miss" />
              完全不会
            </span>
          </div>
          <div className="rp-plot" data-window={span}>
            {bins.map((b, i) => (
              <div className="rp-bin" key={b.to} data-selected={b === focus}>
                <button
                  type="button"
                  aria-pressed={b === focus}
                  aria-label={rangeText(b.from, b.to) + '，' + describe(b)}
                  onClick={() => setSelected(i)}
                  onFocus={() => setSelected(i)}
                />
                <span className="rp-column">
                  <span>{b.total}</span>
                  <span className="rp-stack" style={{ height: (b.total / max) * 83 + '%' }}>
                    <i className="rp-miss" style={{ flex: b.mistake }} />
                    <i className="rp-hint" style={{ flex: b.hint }} />
                    <i className="rp-good" style={{ flex: b.independent }} />
                  </span>
                </span>
                <span className="rp-date">{shortDate(b.to)}</span>
              </div>
            ))}
          </div>
          <select
            className="rp-choose-period"
            data-window={span}
            aria-label="选择趋势时段"
            value={selected < 0 ? bins.length - 1 : selected}
            onChange={(e) => setSelected(Number(e.target.value))}
          >
            {bins.map((b, i) => (
              <option key={b.to} value={i}>
                {rangeText(b.from, b.to)} · {b.total} 次
              </option>
            ))}
          </select>
          <div className="rp-readout" aria-live="polite">
            <strong>{rangeText(focus.from, focus.to)}</strong>
            <span>{describe(focus)}</span>
          </div>
        </>
      ) : (
        <div className="rp-empty">
          <CalendarCheck2 size={34} strokeWidth={1.3} />
          <span>近 {span} 天还没有复习记录</span>
        </div>
      )}
    </section>
  )
}

function Calendar({ days, today }: { days: Daily; today: string }) {
  const [picked, setPicked] = useState(today)
  const month = picked.slice(0, 7)
  const selected = days.get(picked) || emptyCounts()
  const first = month + '-01'
  const following = addDays(first, 31).slice(0, 7) + '-01'
  return (
    <section className="rp-card rp-calendar">
      <div className="rp-head">
        <Heading icon={CalendarDays} title="复习日历" />
        <div className="rp-month">
          <button type="button" aria-label="上个月" onClick={() => setPicked(addDays(first, -1))}>
            <ChevronLeft size={17} />
          </button>
          <span>
            {month.slice(0, 4)}年{Number(month.slice(5))}月
          </span>
          <button
            type="button"
            aria-label="下个月"
            disabled={following > today}
            onClick={() => setPicked(following.slice(0, 7) === today.slice(0, 7) ? today : following)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="rp-grid">
        {'一二三四五六日'.split('').map((w) => (
          <span key={w}>{w}</span>
        ))}
        {calendar(first).map((d) => {
          if (!d.startsWith(month)) return <span key={d} />
          const c = days.get(d) || emptyCounts()
          const heat = c.total === 0 ? 0 : c.total < 3 ? 1 : c.total < 6 ? 2 : c.total < 10 ? 3 : 4
          return (
            <div
              key={d}
              className="rp-day"
              data-heat={heat}
              data-selected={d === picked}
              data-future={d > today}
            >
              <button
                type="button"
                onClick={() => setPicked(d)}
                disabled={d > today}
                aria-pressed={d === picked}
                aria-current={d === today ? 'date' : undefined}
                aria-label={cn(d, true) + '，' + describe(c)}
              >
                {Number(d.slice(-2))}
              </button>
              <span>{Number(d.slice(-2))}</span>
            </div>
          )
        })}
      </div>
      <input
        type="date"
        className="rp-choose-date"
        aria-label="查看复习日期"
        value={picked}
        max={today}
        onChange={(e) => {
          const d = e.target.value
          if (d && d <= today && e.target.validity.valid) setPicked(d)
        }}
      />
      <div className="rp-heat-foot">
        <span aria-live="polite">
          {cn(picked)} · 复习 {selected.total} 次
        </span>
        <span aria-label="颜色越深，复习次数越多">
          少
          {[0, 1, 2, 3, 4].map((n) => (
            <i key={n} data-heat={n} />
          ))}
          多
        </span>
      </div>
      {selected.total > 0 && <p className="rp-note rp-day-details">{describe(selected)}</p>}
    </section>
  )
}

function More({ all, count, onClick }: { all: boolean; count: number; onClick: () => void }) {
  return (
    <button type="button" className="rp-more" aria-expanded={all} onClick={onClick}>
      {all ? '收起' : '查看全部 ' + count + ' 项'}
      <ChevronDown size={15} />
    </button>
  )
}

function Distribution({ report: r, by }: { report: Summary; by: 'subjects' | 'causes' }) {
  const [all, setAll] = useState(false)
  const list = r[by]
  const subjects = by === 'subjects'
  return (
    <section className="rp-card">
      <div className="rp-head">
        <Heading icon={subjects ? BookOpen : CircleHelp} title={subjects ? '学科分布' : '错误原因'} />
        <span className="rp-note">
          {subjects ? '共 ' + r.count + ' 道' : '已标注 ' + r.withCauses + ' / ' + r.count + ' 道'}
        </span>
      </div>
      {!list.length ? (
        <div className="rp-empty rp-compact">
          {subjects ? '收录错题后可查看学科分布' : '为错题标注原因后可查看分布'}
        </div>
      ) : (
        <ul className={'rp-bars ' + (subjects ? 'rp-subjects' : 'rp-causes')}>
          {list.slice(0, all ? undefined : 5).map(([label, n]) => (
            <li key={label}>
              <span>{label}</span>
              <span aria-hidden className="rp-track">
                <i style={{ width: (n * 100) / r.count + '%' }} />
              </span>
              <span>{n} 道</span>
            </li>
          ))}
        </ul>
      )}
      {list.length > 5 && <More all={all} count={list.length} onClick={() => setAll(!all)} />}
    </section>
  )
}

function Topics({ report: r, practice, paper }: { report: Summary } & Actions) {
  const [opened, setOpened] = useState('')
  const canPractice = !!(practice || paper)
  const [all, setAll] = useState(false)
  const items = r.byTopic
  const labels = ['收录题数', '复习次数', '独立答对', '需提示', '再次出错']
  return (
    <section className="rp-card rp-topics">
      <div className="rp-head">
        <Heading icon={Lightbulb} title="知识点掌握情况" />
        <span className="rp-note">
          已标注 {r.withTags} / {r.count} 道
        </span>
      </div>
      {!items.length ? (
        <div className="rp-empty rp-compact">
          <Tags size={26} strokeWidth={1.4} />
          添加知识点标签后可查看各项复习表现
        </div>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>知识点</th>
                {labels.map((l) => (
                  <th key={l}>{l}</th>
                ))}
                <th>最近复习</th>
                <th>当前状态</th>
              </tr>
            </thead>
            <tbody>
              {items.slice(0, all ? undefined : 8).map((t) => {
                const path = t.tag
                  .split('/')
                  .map((s) => s.trim())
                  .filter(Boolean)
                const leaf = path.pop() || t.tag
                return (
                  <Fragment key={t.key}>
                    <tr>
                      <th scope="row">
                        {canPractice ? (
                          <button
                            className="rp-topic-open"
                            type="button"
                            onClick={() => setOpened(opened === t.key ? '' : t.key)}
                            aria-expanded={opened === t.key}
                            aria-label={'按知识点练习 ' + t.subject + ' ' + t.tag}
                          >
                            <strong>{leaf}</strong>
                            <ChevronDown size={16} aria-hidden />
                          </button>
                        ) : (
                          <strong>{leaf}</strong>
                        )}
                        <span>{[t.subject, ...path].join(' · ')}</span>
                      </th>
                      {[t.questions, t.total, t.independent, t.hint, t.mistake].map((n, i) => (
                        <td key={i} data-label={labels[i]}>
                          {n}
                        </td>
                      ))}
                      <td className="rp-latest" data-label="最近复习">
                        {t.latest ? cn(t.latest, true) : '—'}
                      </td>
                      <td className="rp-phase">
                        <span data-level={statuses.indexOf(t.current)}>{t.current}</span>
                      </td>
                    </tr>
                    {opened === t.key && (
                      <tr className="rp-drill-row">
                        <td colSpan={8}>
                          <div className="rp-details-row">
                            <span>
                              {t.subject} · {leaf} · 共 {t.questions} 道
                            </span>
                            <PracticeActions items={t} practice={practice} paper={paper} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
          {items.length > 8 && <More all={all} count={items.length} onClick={() => setAll(!all)} />}
          <p className="rp-note">
            本表为累计结果。每道题可计入多个知识点和错误原因。知识点累计复习不足 3
            次时，暂不判断掌握程度。有题目需要重点强化时优先提示，全部达到基本掌握或长期复习才显示相应状态。
          </p>
        </>
      )}
    </section>
  )
}

export default function Reports({ state, today, practice, paper }: Props) {
  const report = useMemo(() => summarize(state, today), [state, today])
  return (
    <div className="reports">
      <Week report={report} practice={practice} paper={paper} />
      <SummaryRow report={report} />
      <div className="rp-row rp-activity">
        <Trend days={report.days} today={today} />
        <Calendar days={report.days} today={today} key={today} />
      </div>
      <div className="rp-row">
        <Distribution report={report} by="subjects" />
        <Distribution report={report} by="causes" />
      </div>
      <Topics report={report} practice={practice} paper={paper} />
    </div>
  )
}
