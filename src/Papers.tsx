import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  CalendarCheck,
  CircleCheck,
  ClipboardList,
  Download,
  Eye,
  FileText,
  History,
  Image as ImageIcon,
  ListChecks,
  Printer,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import {
  clock,
  cn,
  day,
  plan,
  repeat,
  type Options,
  type Paper,
  type Profile,
  type Question,
  type State,
} from './model.ts'
import { download } from './store.ts'
import { chapterLabel } from './curriculum.ts'
import { MathText } from './ui.tsx'
import {
  batches,
  defaultOptions,
  face,
  maxQuestions,
  paperFor,
  paperSpec,
  variants,
  type Variant,
} from './paperSpec.ts'
import './papers.css'

type Props = {
  p: Profile
  today: string
  initial: string[]
  save: (s: State) => Promise<boolean>
  recall: (paper: Paper) => void
  notify: (msg: string) => void
}
type Preview = { paper: Paper; pdf: Blob; variant: Variant }
const emptyFilters = { subject: '', tag: '', chapter: '', reason: '', start: '', end: '' }
const unique = (values: string[]) => [...new Set(values.filter(Boolean))]
const spaces = { small: '紧凑', medium: '标准', large: '宽松' }
const editions = Object.keys(variants) as Variant[]

function Select({
  title,
  choices,
  value,
  change,
}: {
  title: string
  choices: string[]
  value: string
  change: (v: string) => void
}) {
  return (
    <select value={value} aria-label={title} onChange={(e) => change(e.target.value)}>
      <option value="">全部{title}</option>
      {choices.map((v) => (
        <option key={v} value={v}>
          {v}
        </option>
      ))}
    </select>
  )
}

function Draft({ chosen, options, variant }: { chosen: Question[]; options: Options; variant: Variant }) {
  const [expanded, setExpanded] = useState(false)
  const spec = paperSpec(chosen, options, variant)
  const title = spec.options.title
  if (!chosen.length) return null
  const sections = variant === 'combined' ? ['student', 'parent'] : [variant]
  return (
    <div className="pp-draft">
      <div className="between">
        <b>卷面速览 · {chosen.length} 题</b>
        <small>实际分页以 PDF 为准</small>
      </div>
      <button className="pp-mobile-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? '收起卷面' : '查看卷面'} <ChevronDown size={16} />
      </button>
      <div
        key={variant}
        className={'pp-scroll' + (expanded ? ' pp-show' : '')}
        tabIndex={0}
        aria-label="卷面内容"
      >
        {sections.map((sheet) => {
          const answers = sheet === 'parent'
          return (
            <div key={sheet} className={'pp-sheet pp-' + options.space}>
              <div className="pp-mast">
                <span>拾题　{answers ? '家长版 / 参考答案与解析' : '学生版 / 自主练习'}</span>
                {!answers && <span>姓名 ______</span>}
              </div>
              <strong>{title}</strong>
              {spec.questions.map((q, i) => (
                <div key={chosen[i].id} className="pp-draft-question">
                  <b>{String(i + 1).padStart(2, '0')}</b>
                  <div>
                    <div className="pp-meta">
                      {[
                        q.subject,
                        q.type,
                        !answers && q.source,
                        !answers && options.showTags && q.tags?.join('、'),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {answers ? (
                      <div className="pp-key">
                        <div>
                          答案　
                          <MathText value={q.answer || '未填写'} />
                        </div>
                        {q.solution && (
                          <div>
                            解析　
                            <MathText value={q.solution} />
                          </div>
                        )}
                        {!!q.tags?.length && <div>知识点　{q.tags.join('、')}</div>}
                        {!!q.reasons?.length && <div>易错提醒　{q.reasons.join('、')}</div>}
                      </div>
                    ) : (
                      <>
                        {'content' in q && q.content && <MathText value={q.content} />}
                        {'practiceImage' in q && q.practiceImage && (
                          <img src={q.practiceImage} loading="lazy" alt={'第 ' + (i + 1) + ' 题练习题图'} />
                        )}
                        <div className="pp-blank" />
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function PdfPreview({
  item,
  close,
  deliver,
  busy,
  problem,
}: {
  item: Preview
  close: () => void
  deliver: (item: Preview, print?: Window) => void
  busy: boolean
  problem: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [url, setUrl] = useState('')
  useEffect(() => {
    const url = URL.createObjectURL(item.pdf)
    setUrl(url)
    const el = dialog.current!
    el.showModal()
    return () => {
      el.close()
      URL.revokeObjectURL(url)
    }
  }, [item])
  return (
    <dialog
      ref={dialog}
      className="pp-dialog"
      aria-label="试卷预览"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="pp-bar">
        <b>
          {variants[item.variant]}预览 · {item.paper.ids.length} 题
        </b>
        <button className="pp-icon" aria-label="关闭预览" disabled={busy} onClick={close}>
          <X size={21} />
        </button>
      </div>
      {url && (
        <iframe
          title="A4 试卷"
          ref={frame}
          src={url + '#toolbar=0&view=FitH'}
          onLoad={() => setReady(true)}
        />
      )}
      <div className="pp-bar">
        {problem ? (
          <small className="pp-error" role="alert">
            {problem}
          </small>
        ) : (
          <small className="muted">如设备不支持预览或打印，请下载 PDF 后打开。</small>
        )}
        <div className="pp-actions">
          <button
            className="btn"
            disabled={busy || !ready}
            onClick={() => {
              const win = frame.current?.contentWindow
              if (win) deliver(item, win)
            }}
          >
            <Printer size={17} />
            打印试卷
          </button>
          <button className="btn primary" disabled={busy} onClick={() => deliver(item)}>
            <Download size={17} />
            下载 PDF
          </button>
        </div>
      </div>
    </dialog>
  )
}

export default function Papers({ p, today, initial, save, recall, notify }: Props) {
  const state = p.state
  const all = state.questions
  const byId = useMemo(() => new Map(all.map((q) => [q.id, q])), [all])
  const { queue, due, done } = useMemo(() => plan(state, today), [state, today])
  const dailyBatches = batches(queue)
  const [manual, setManual] = useState(() => unique(initial).filter((id) => byId.has(id)))
  const [scope, setScope] = useState(manual.length ? '自选题目' : '今日计划')
  const [filters, setFilters] = useState(emptyFilters)
  const [expanded, setExpanded] = useState(false)
  const [sort, setSort] = useState('')
  const [order, setOrder] = useState<string[] | null>(null)
  const [picked, setPicked] = useState<string[] | null>(null)
  const [options, setOptions] = useState<Options>(() => defaultOptions(today))
  const [variant, setVariant] = useState<Variant>('student')
  const [reprint, setReprint] = useState<{ id: string; variant: Variant } | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  const [historyLimit, setHistoryLimit] = useState(5)
  const top = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [p.id])
  const fromIds = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? [])
  const invalidRange = !!(filters.start && filters.end && filters.start > filters.end)
  const extraCount = [filters.chapter, filters.reason, filters.start, filters.end].filter(Boolean).length

  const base =
    scope === '自选题目'
      ? fromIds(manual)
      : scope === '今日计划'
        ? queue
        : scope === '全部到期'
          ? due
          : scope === '反复出错'
            ? all.filter(repeat)
            : all
  const matches = base.filter(
    (q) =>
      (!filters.subject || filters.subject === q.subject) &&
      (!filters.tag || q.tags.includes(filters.tag)) &&
      (!filters.chapter || filters.chapter === chapterLabel(q)) &&
      (!filters.reason || q.reasons.includes(filters.reason)) &&
      (!filters.start || q.wrongDate >= filters.start) &&
      (!filters.end || q.wrongDate <= filters.end),
  )
  if (sort === 'new') matches.sort((a, b) => b.wrongDate.localeCompare(a.wrongDate))
  if (sort === 'old') matches.sort((a, b) => a.wrongDate.localeCompare(b.wrongDate))
  if (sort === 'subject') matches.sort((a, b) => a.subject.localeCompare(b.subject, 'zh-CN'))
  const rows = order ? fromIds(order) : matches
  const limit = Math.min(maxQuestions, rows.length)
  const selection = new Set(picked ?? rows.slice(0, limit).map((q) => q.id))
  const chosen = rows.filter((q) => selection.has(q.id))
  const qty = chosen.length
  const included = chosen.map((q) => q.id)
  const waiting = !!busy

  function filter(patch: Partial<typeof filters>) {
    setFilters({ ...filters, ...patch })
    setPicked(null)
    setOrder(null)
    setProblem('')
    if (sort === 'custom') setSort('')
  }
  function move(i: number, delta: number) {
    const ids = rows.map((q) => q.id)
    const other = ids.indexOf(included[included.indexOf(ids[i]) + delta])
    if (other === -1) return
    ;[ids[i], ids[other]] = [ids[other], ids[i]]
    setPicked(included)
    setOrder(ids)
    setSort('custom')
  }
  function changeSort(value: string) {
    setSort(value)
    setOrder(null)
    setPicked(included)
  }
  function regroup(paper: Paper) {
    setManual(paper.ids.filter((id) => byId.has(id)))
    setScope('自选题目')
    filter(emptyFilters)
    setSort('')
    setOptions({ ...paper.options, answers: false, showSource: false, showTags: false })
    setVariant('student')
    top.current?.scrollIntoView({ block: 'start' })
  }

  async function remember(paper: Paper) {
    if (state.papers.some((item) => item.id === paper.id)) return
    try {
      if (await save({ ...state, papers: [paper, ...state.papers] })) return
    } catch {
      /* keep the PDF available even if saving the paper order fails */
    }
    const message = 'PDF 已生成，但未能保存题序。请检查存储空间或网络后重试。'
    setProblem(message)
    notify(message)
  }
  async function deliver(item: Preview, frame?: Window) {
    setProblem('')
    setBusy('deliver')
    try {
      if (frame) {
        frame.focus()
        frame.print()
      } else {
        const title = item.paper.options.title.replace(/[\\/:*?"<>|]/g, '-')
        download(title + '（' + variants[item.variant] + '）.pdf', item.pdf)
      }
      await remember(item.paper)
    } catch {
      const message = frame ? '无法直接打印，请先下载 PDF。' : '无法开始下载，请检查浏览器下载权限。'
      setProblem(message)
      notify(message)
    } finally {
      setBusy('')
    }
  }
  async function generate(
    action: 'preview' | 'download',
    edition: Variant = variant,
    previous?: Paper,
    quick?: Question[],
  ) {
    if (waiting || request.current) return
    const paper =
      previous ?? paperFor(state.papers, quick ?? chosen, quick ? defaultOptions(today) : options, today)
    const qs = fromIds(paper.ids)
    if (!qs.length || qs.length !== paper.ids.length) {
      notify('部分题目已移除，请重新选题。')
      return
    }
    setProblem('')
    setBusy(previous?.id ?? (quick ? 'quick' : action))
    const controller = new AbortController()
    request.current = controller
    const timeout = setTimeout(() => controller.abort('timeout'), 75000)
    try {
      const payload = paperSpec(qs, paper.options, edition)
      const response = await fetch('/api/pdf', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('application/pdf')) {
        const error = await response.json().catch(() => null)
        throw new Error(error?.error || 'PDF 服务返回异常，请稍后重试。')
      }
      const pdf = await response.blob()
      if ((await pdf.slice(0, 5).text()) !== '%PDF-') throw new Error('试卷文件不完整，请重试。')
      if (controller.signal.aborted) return
      const item = { paper, pdf, variant: edition }
      if (action === 'preview') setPreview(item)
      else await deliver(item)
    } catch (e) {
      if (controller.signal.aborted && controller.signal.reason !== 'timeout') return
      const msg = controller.signal.aborted
        ? '生成超时，请减少题量后重试。'
        : e instanceof Error && !(e instanceof TypeError)
          ? e.message
          : '无法连接打印服务，请检查网络和服务器后重试。'
      setProblem(msg)
      notify(msg)
    } finally {
      clearTimeout(timeout)
      request.current = null
      setBusy('')
    }
  }

  return (
    <div className="papers" ref={top}>
      <section className="card pp-quick">
        <div className="pp-quick-text">
          <span className="pp-quick-icon">
            <CalendarCheck size={23} />
          </span>
          <div>
            <h2>今日计划 · {queue.length} 题</h2>
            <small>
              {due.length} 题到期，今日已做 {done} 题，每日上限 {state.limit} 题。
            </small>
          </div>
        </div>
        <div className="pp-quick-buttons">
          {(dailyBatches.length ? dailyBatches : [[]]).map((batch, index) => (
            <button
              key={index}
              className="btn primary"
              disabled={waiting || !batch.length}
              onClick={() => generate('download', 'student', undefined, batch)}
            >
              <Download size={17} />
              {busy === 'quick'
                ? '生成中…'
                : dailyBatches.length > 1
                  ? '学生卷 ' + (index + 1) + ' · ' + batch.length + ' 题'
                  : '一键下载今日学生卷'}
            </button>
          ))}
        </div>
      </section>
      <div className="pp-layout">
        <section className="card pp-pick">
          <div className="between">
            <h2>
              <ListChecks />
              选择题目
            </h2>
            <span className="muted">
              已选 <b>{qty}</b> 题
            </span>
          </div>
          <div className="pp-switch" aria-label="选题范围">
            {[...(manual.length ? ['自选题目'] : []), '今日计划', '全部到期', '全部错题', '反复出错'].map(
              (s) => (
                <button
                  key={s}
                  aria-pressed={scope === s}
                  onClick={() => {
                    setScope(s)
                    filter(emptyFilters)
                    setSort('')
                  }}
                >
                  {s}
                </button>
              ),
            )}
          </div>
          {scope === '今日计划' && due.length > queue.length && (
            <small className="muted">
              {queue.length ? '已按剩余题量选取，逾期和反复出错题优先。' : '今日题量已满。'}另有{' '}
              {due.length - queue.length} 题可在「全部到期」中查看。
            </small>
          )}
          <div className="pp-filters">
            <Select
              title="学科"
              choices={unique(all.map((q) => q.subject))}
              value={filters.subject}
              change={(subject) => filter({ subject })}
            />
            <Select
              title="知识点"
              choices={unique(all.flatMap((q) => q.tags))}
              value={filters.tag}
              change={(tag) => filter({ tag })}
            />
            <button className="btn pp-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              <SlidersHorizontal size={16} />
              筛选{extraCount || ''}
            </button>
          </div>
          {expanded && (
            <div className="pp-extra">
              <Select
                title="章节"
                choices={unique(all.map(chapterLabel))}
                value={filters.chapter}
                change={(chapter) => filter({ chapter })}
              />
              <Select
                title="错误原因"
                choices={unique(all.flatMap((q) => q.reasons))}
                value={filters.reason}
                change={(reason) => filter({ reason })}
              />
              <label className="field">
                最初错误日期从
                <input
                  type="date"
                  aria-label="开始日期"
                  value={filters.start}
                  onChange={(e) => filter({ start: e.target.value })}
                />
              </label>
              <label className="field">
                至
                <input
                  type="date"
                  aria-label="结束日期"
                  value={filters.end}
                  onChange={(e) => filter({ end: e.target.value })}
                />
              </label>
            </div>
          )}
          <div className="pp-selection">
            <button
              className="pp-link"
              disabled={!limit}
              onClick={() => setPicked(qty === limit ? [] : null)}
            >
              {limit && qty === limit ? '清空选择' : rows.length > 100 ? '选前 100 题' : '全选'}
            </button>
            <span className="muted">共 {rows.length} 题</span>
            <select aria-label="题目顺序" value={sort} onChange={(e) => changeSort(e.target.value)}>
              <option value="">默认顺序</option>
              <option value="new">错题日期从新到旧</option>
              <option value="old">错题日期从旧到新</option>
              <option value="subject">按学科排列</option>
              {sort === 'custom' && <option value="custom">手动排序</option>}
            </select>
          </div>
          {rows.length ? (
            <div className="pp-rows">
              {rows.map((q, i) => {
                const index = included.indexOf(q.id)
                const front = face(q)
                return (
                  <div key={q.id} className="pp-question">
                    <label>
                      <input
                        type="checkbox"
                        checked={index >= 0}
                        disabled={index < 0 && qty === maxQuestions}
                        onChange={(e) =>
                          setPicked(
                            e.target.checked ? [...included, q.id] : included.filter((id) => id !== q.id),
                          )
                        }
                      />
                      <span className="pp-summary">
                        <small>
                          {index >= 0 ? '第 ' + (index + 1) + ' 题 · ' : ''}
                          {q.subject} · {cn(q.wrongDate, q.wrongDate.slice(0, 4) !== today.slice(0, 4))}
                        </small>
                        {front.content?.trim() ? (
                          <span>
                            <MathText value={q.content.trim().slice(0, 160)} />
                          </span>
                        ) : (
                          <span>
                            <ImageIcon size={15} />
                            题图
                          </span>
                        )}
                      </span>
                      {front.practiceImage && <img loading="lazy" src={front.practiceImage} alt="空白题图" />}
                    </label>
                    {index >= 0 && (
                      <div className="pp-move">
                        <button
                          aria-label={'上移第 ' + (index + 1) + ' 题'}
                          className="pp-icon"
                          disabled={!index}
                          onClick={() => move(i, -1)}
                        >
                          <ArrowUp size={16} />
                        </button>
                        <button
                          aria-label={'下移第 ' + (index + 1) + ' 题'}
                          className="pp-icon"
                          disabled={index === qty - 1}
                          onClick={() => move(i, 1)}
                        >
                          <ArrowDown size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="pp-empty">
              <FileText size={34} />
              <b>
                {!all.length
                  ? '还没有可组卷的错题'
                  : invalidRange
                    ? '开始日期应早于或等于结束日期'
                    : scope === '今日计划' && !queue.length
                      ? '今日计划已清空'
                      : '当前范围没有题目'}
              </b>
              {!all.length ? (
                <span>录入错题后，就能生成 A4 练习卷。</span>
              ) : (
                <button
                  className="pp-link"
                  onClick={() => {
                    setScope('全部错题')
                    filter(emptyFilters)
                  }}
                >
                  查看全部错题
                </button>
              )}
            </div>
          )}
          {rows.length > 0 && (
            <small className="muted pp-footnote">
              切换筛选条件会重新选题，最多 100 题。{scope === '反复出错' ? '最近两次均未独立完成。' : ''}
            </small>
          )}
        </section>

        <section className="card pp-options">
          <div className="between">
            <h2>
              <Printer />
              试卷与预览
            </h2>
            <span className="pp-size">A4</span>
          </div>
          <div className="pp-switch" aria-label="输出版本">
            {editions.map((v) => (
              <button
                key={v}
                aria-pressed={variant === v}
                onClick={() => {
                  setVariant(v)
                  setProblem('')
                }}
              >
                {variants[v]}
              </button>
            ))}
          </div>
          <label className="field">
            试卷标题
            <input
              value={options.title}
              maxLength={80}
              placeholder="错题复习卷"
              onChange={(e) => setOptions({ ...options, title: e.target.value })}
            />
          </label>
          <div className="pp-spec">
            <label className="field">
              题目数量
              <input
                type="number"
                min={0}
                max={limit}
                value={qty || ''}
                placeholder="0"
                disabled={!limit}
                onChange={(e) =>
                  setPicked(
                    rows
                      .slice(0, Math.max(0, Math.min(limit, Math.floor(Number(e.target.value)))))
                      .map((q) => q.id),
                  )
                }
              />
            </label>
            {variant !== 'parent' ? (
              <div className="field">
                答题留白
                <div className="pp-switch pp-space">
                  {(Object.keys(spaces) as Options['space'][]).map((s) => (
                    <button
                      key={s}
                      aria-pressed={options.space === s}
                      onClick={() => setOptions({ ...options, space: s })}
                    >
                      {spaces[s]}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="pp-parent-format">独立答案页 · 按学生卷题序</div>
            )}
          </div>
          {variant !== 'parent' && (
            <div className="pp-checks">
              {(
                [
                  ['showTags', '显示知识点'],
                  ['showSource', '显示题目来源'],
                ] as const
              ).map(([k, title]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={options[k]}
                    onChange={(e) => setOptions({ ...options, [k]: e.target.checked })}
                  />
                  {title}
                </label>
              ))}
            </div>
          )}
          <div className="pp-note">
            <FileText size={18} />
            <span>
              {variant === 'student'
                ? '仅题面和答题区，请检查题干和题图内是否留有答案。'
                : variant === 'parent'
                  ? '仅供家长核对，含答案、解析、知识点和易错提醒。'
                  : '卷末附答案页，请与学生卷分开打印。'}
              {variant !== 'student' && chosen.some((q) => !q.answer.trim()) && ' 部分题目尚未填写答案。'}
            </span>
          </div>
          <div className="pp-actions">
            <button className="btn" disabled={!qty || waiting} onClick={() => generate('preview')}>
              <Eye size={17} />
              {busy === 'preview' ? '生成中…' : '预览与打印'}
            </button>
            <button className="btn primary" disabled={!qty || waiting} onClick={() => generate('download')}>
              <Download size={17} />
              {busy === 'download' ? '生成中…' : '下载 PDF'}
            </button>
          </div>
          <Draft chosen={chosen} options={options} variant={variant} />
          {problem && !preview && (
            <small className="pp-error" role="alert">
              {problem}
            </small>
          )}
          <small className="muted pp-footnote">
            所选试卷内容交给本站生成 PDF。下载或打印后可按题序回录。
          </small>
        </section>
      </div>

      <section className="card pp-history">
        <h2>
          <History />
          组卷记录
        </h2>
        {!state.papers.length ? (
          <p className="muted">下载或打印后，试卷会出现在这里。完成纸笔练习后，在这里记录复习结果。</p>
        ) : (
          <>
            <p className="muted">同日、同题序和相同版式共用一次回录。重印保留原题序，内容以当前题库为准。</p>
            {state.papers.slice(0, historyLimit).map((paper) => {
              const current = fromIds(paper.ids)
              const missing = paper.ids.length - current.length
              const done = current.filter((q) => q.history.some((a) => a.paperId === paper.id)).length
              const when = new Date(paper.createdAt)
              return (
                <div key={paper.id} className="pp-record">
                  <div className="pp-record-main">
                    <div>
                      <b>{paper.options.title || '错题复习卷'}</b>
                      <small>
                        {cn(day(when), true)} {clock(when)} · 共 {paper.ids.length} 题
                        {paper.options.answers ? ' · 曾附答案' : ''}
                        {missing > 0 ? ' · ' + missing + ' 题已删除' : ''}
                      </small>
                    </div>
                    <div className="pp-record-actions">
                      {missing ? (
                        <button
                          className="btn small"
                          disabled={!current.length || waiting}
                          onClick={() => regroup(paper)}
                        >
                          剩余题重组
                        </button>
                      ) : (
                        <button
                          className="btn small"
                          disabled={waiting}
                          aria-expanded={reprint?.id === paper.id}
                          onClick={() =>
                            setReprint(reprint?.id === paper.id ? null : { id: paper.id, variant: 'student' })
                          }
                        >
                          <Printer size={15} />
                          重新下载
                        </button>
                      )}
                      {done === current.length && done > 0 ? (
                        <span className="pp-done">
                          <CircleCheck size={16} />
                          已回录
                        </span>
                      ) : (
                        <button
                          className="btn small"
                          disabled={!current.length || waiting}
                          onClick={() => recall(paper)}
                        >
                          <ClipboardList size={15} />
                          {done ? '继续回录 ' + done + '/' + current.length : '回录结果'}
                        </button>
                      )}
                    </div>
                  </div>
                  {!missing && reprint?.id === paper.id && (
                    <div className="pp-reprint">
                      <select
                        value={reprint.variant}
                        aria-label="重印版本"
                        onChange={(e) => setReprint({ id: paper.id, variant: e.target.value as Variant })}
                      >
                        {editions.map((v) => (
                          <option key={v} value={v}>
                            {variants[v]}
                          </option>
                        ))}
                      </select>
                      <button
                        className="btn small"
                        disabled={waiting}
                        onClick={() => generate('preview', reprint.variant, paper)}
                      >
                        <Eye size={16} />
                        预览重印
                      </button>
                      <button
                        className="btn small"
                        disabled={waiting}
                        onClick={() => generate('download', reprint.variant, paper)}
                      >
                        <Download size={16} />
                        {busy === paper.id ? '生成中…' : '下载' + variants[reprint.variant]}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
            {historyLimit < state.papers.length && (
              <button className="pp-link" onClick={() => setHistoryLimit(historyLimit + 10)}>
                查看更多 <ChevronDown size={16} />
              </button>
            )}
          </>
        )}
      </section>
      {preview && (
        <PdfPreview
          item={preview}
          busy={waiting}
          problem={problem}
          close={() => setPreview(null)}
          deliver={deliver}
        />
      )}
    </div>
  )
}
