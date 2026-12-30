import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  ChevronDown,
  Check,
  CircleHelp,
  LibraryBig,
  ListFilter,
  Search,
  X,
} from 'lucide-react'
import {
  books,
  bookName,
  normal,
  pageLabel,
  reference,
  references,
  semester,
  type Book,
  type Lesson,
  type Reference,
} from './curriculum.ts'
import type { RankedLesson } from './semantic.ts'
import { type Question } from './model.ts'
import { Modal } from './ui.tsx'
import './library.css'

const order = ['数学', '语文', '英语', '物理', '化学', '生物学', '历史', '地理', '道德与法治', '人文地理']
const collections = order.filter((x) => books.some((b) => b.subject === x))
const filters = ['七年级', '八年级', '九年级', '未标年级']
const makeText = (b: Book, l: Lesson) =>
  normal([bookName(b), b.edition, b.revision, l.chapter, l.section, ...l.topics, ...l.keywords].join('|'))
const corpus = new Map(references.map(({ book: b, lesson: l }) => [l.id, makeText(b, l)]))
const chapters = (b: Book) => Array.from(new Set(b.lessons.map((l) => l.chapter)))
const volumeLabel = (b: Book) => b.grade + b.volume
type Props = {
  initialGrade: string
  initialSubject?: string
  questions?: Question[]
  pick?: (ref: Reference, topic?: string) => void
  see?: (q: Question) => void
  practice?: (ids: string[]) => void
  paper?: (ids: string[]) => void
}
function Edition({ book: b }: { book: Book }) {
  return (
    <span>
      {b.edition} · <span className={b.revision === '较早版本' ? 'older' : ''}>{b.revision}</span>
    </span>
  )
}
function shortPage(lesson: Lesson) {
  return lesson.page ? `第 ${lesson.page} 页` : `PDF 第 ${lesson.pdf} 页`
}

function ReferenceLine({ source, compact = false }: { source: Reference; compact?: boolean }) {
  const { book, lesson } = source
  if (compact) {
    return (
      <div className="kb-reference">
        <span>{lesson.section}</span>
        <small>
          {bookName(book)}
          {!book.grade && '（未标年级）'} · {shortPage(lesson)}
          {book.revision === '较早版本' && ' · 较早版本'}
        </small>
      </div>
    )
  }
  return (
    <div className="kb-reference">
      <small>
        {bookName(book)}　<Edition book={book} />
      </small>
      <strong>{lesson.chapter}</strong>
      <span>{lesson.section}</span>
      <small>
        {pageLabel(lesson)}
        {!book.grade ? ' · 未标年级' : ''}
      </small>
    </div>
  )
}
export function LinkedLesson({ q }: { q: Question }) {
  const source = reference(q.lessonId)
  if (!source) return null
  return (
    <div className="kb-source">
      <BookOpen size={20} />
      <div>
        <ReferenceLine source={source} />
        {q.matchedPdfPage&&q.matchedPdfPage<=source.book.pages&&<small className="kb-page-match">题干匹配页 · PDF 第 {q.matchedPdfPage} 页</small>}
        <small>{source.book.filename}</small>
      </div>
    </div>
  )
}
export default function Library({
  initialGrade,
  initialSubject,
  questions = [],
  pick,
  see,
  practice,
  paper,
}: Props) {
  const [grade, setGrade] = useState(() => {
    const relevant = books.filter((b) => b.subject === initialSubject)
    if (relevant.length && !relevant.some((b) => b.grade === initialGrade))
      return relevant[0].grade || '未标年级'
    return filters.includes(initialGrade) ? initialGrade : '七年级'
  })
  const [subject, setSubject] = useState(
    initialSubject && collections.includes(initialSubject) ? initialSubject : '数学',
  )
  const [current, selectBook] = useState(''),
    [search, searchFor] = useState(''),
    [only, mine] = useState(false)
  const [open, show] = useState<string>()
  const [limit, more] = useState(30)
  const [filter, setFilter] = useState<{ id: string; topic: string }>()
  const linked = useMemo(() => {
    const map = new Map<string, Question[]>()
    for (const q of questions) if (q.lessonId) map.set(q.lessonId, [...(map.get(q.lessonId) || []), q])
    return map
  }, [questions])
  const query = search.trim().split(/\s+/).map(normal).filter(Boolean)
  const searchResults = query.length > 0 || only
  const hits = searchResults
    ? references.filter(
        ({ lesson: l }) =>
          (!only || linked.has(l.id)) && query.every((word) => corpus.get(l.id)!.includes(word)),
      )
    : []
  const available = books.filter((b) => (b.grade || '未标年级') === grade)
  const options = collections.filter((s) => available.some((b) => b.subject === s))
  const active = options.includes(subject) ? subject : options[0]
  const stack = available.filter((b) => b.subject === active)
  const book = stack.find((b) => b.id === current) || stack[0]
  function reset() {
    show(undefined)
    selectBook('')
  }
  function navigate(b: Book, chapter: string) {
    setGrade(b.grade || '未标年级')
    setSubject(b.subject)
    selectBook(b.id)
    show(chapter)
    searchFor('')
    mine(false)
    requestAnimationFrame(() =>
      document.querySelector('.kb-chapter[open]')?.scrollIntoView({ block: 'nearest' }),
    )
  }
  function row(b: Book, l: Lesson, result = false) {
    const matched = linked.get(l.id) || []
    const topic = filter?.id === l.id ? filter.topic : ''
    const tagged = (q: Question, tag: string) =>
      q.tags.some((t) => t === tag || t.split('/').at(-1)?.trim() === tag)
    const current = topic ? matched.filter((q) => tagged(q, topic)) : matched
    const related = [...new Set([...l.topics, ...matched.flatMap((q) => q.lessonTags || [])])]
    const counts = (qs: Question[]) => {
      const done = qs.filter((q) => q.history.length).length
      const attempts = qs.flatMap((q) => q.history)
      const correct = attempts.filter((h) => h.rating >= 3).length
      return { done, attempts: attempts.length, correct }
    }
    const stats = counts(current)
    const ids = current.map((q) => q.id)
    return (
      <article key={l.id} className="kb-lesson">
        {result && (
          <small className="kb-trail">
            {bookName(b)} · {b.revision}　{l.chapter}
          </small>
        )}
        <div className="kb-line">
          <b>{l.section}</b>
          <span className="kb-page">{pageLabel(l)}</span>
        </div>
        <div className="kb-points">
          {related.map((t) => {
            if (pick)
              return (
                <button key={t} onClick={() => pick({ book: b, lesson: l }, t)} title="关联课节与知识点">
                  ＋ {t}
                </button>
              )
            const qs = matched.filter((q) => tagged(q, t))
            if (!qs.length) return <span key={t}>{t}</span>
            const subset = counts(qs)
            return (
              <button
                className="kb-topic"
                key={t}
                aria-pressed={t === topic}
                onClick={() => setFilter(t === topic ? undefined : { id: l.id, topic: t })}
              >
                {t}
                <small>
                  {qs.length} 题 · 已练 {subset.done}/{qs.length}
                </small>
              </button>
            )
          })}
        </div>
        {!!matched.length && !pick && (
          <div className="kb-study">
            <div>
              <b>
                {topic || '本节'} · {current.length} 题
              </b>
              <div className="kb-status-line">
                <progress max={Math.max(1, current.length)} value={stats.done} aria-label="已复习题数" />
                <small>
                  已练 {stats.done}/{current.length} 题
                </small>
              </div>
              {stats.attempts > 0 && (
                <small>
                  独立完成 {stats.correct}/{stats.attempts} 次{stats.attempts < 3 ? ' · 数据不足' : ''}
                </small>
              )}
            </div>
            <div className="row tight">
              {topic && (
                <button className="link" onClick={() => setFilter(undefined)}>
                  本节全部
                </button>
              )}
              {paper && (
                <button className="btn small" onClick={() => paper(ids)}>
                  选题组卷
                </button>
              )}
              {practice && (
                <button className="btn primary small" onClick={() => practice(ids)}>
                  练习 {ids.length} 题
                </button>
              )}
            </div>
          </div>
        )}
        {pick ? (
          <button className="link kb-pick" onClick={() => pick({ book: b, lesson: l })}>
            仅关联课节 <ArrowRight size={14} />
          </button>
        ) : (
          result && (
            <button className="link kb-pick" onClick={() => navigate(b, l.chapter)}>
              查看本章 <ArrowRight size={14} />
            </button>
          )
        )}
        {see &&
          current.map((q) => (
            <button className="kb-existing" key={q.id} onClick={() => see(q)}>
              <BookMarked size={15} />
              <span>{q.content || '图片错题 · ' + q.wrongDate}</span>
              <ArrowRight size={14} />
            </button>
          ))}
      </article>
    )
  }
  if (!books.length)
    return (
      <section className="card stack">
        <h2>尚未配置教材目录</h2>
        <p>录题时可以手动填写知识点。保存后，在错题本里按知识点筛选，或在首页选择专项练习。</p>
      </section>
    )
  if (!book) return <div className="muted">本年级暂无教材，请改选其他年级。</div>
  return (
    <div className={'library' + (pick ? ' compact' : '')}>
      {!pick && (
        <div className="kb-intro">
          <LibraryBig size={24} />
          <div>
            <strong>初中教材</strong>
            <small>
              {collections.length} 个学科 · {books.length} 册 · {references.length} 个课节
            </small>
          </div>
        </div>
      )}
      <div className="kb-toolbar">
        <div className="search">
          <Search size={18} />
          <input
            type="search"
            aria-label="搜索全部教材"
            placeholder="查章节、课文、知识点"
            value={search}
            onChange={(e) => {
              searchFor(e.target.value)
              more(30)
            }}
          />
        </div>
        {!pick && (
          <button
            className="btn small"
            aria-pressed={only}
            onClick={() => {
              mine(!only)
              more(30)
            }}
          >
            <ListFilter size={16} />
            已关联错题
          </button>
        )}
        {searchResults && (
          <button
            className="link"
            onClick={() => {
              searchFor('')
              mine(false)
            }}
          >
            返回目录
          </button>
        )}
      </div>
      {searchResults ? (
        <section className="card kb-results">
          <h3>全部教材中找到 {hits.length} 个课节</h3>
          {!hits.length && (
            <p className="muted">
              {only ? '还没有符合条件的关联错题。' : '试试更短的词，例如「勾股定理」或「光合作用」。'}
            </p>
          )}
          {hits.slice(0, limit).map(({ book, lesson }) => row(book, lesson, true))}
          {hits.length > limit && (
            <button className="link" onClick={() => more(limit + 30)}>
              查看更多
            </button>
          )}
        </section>
      ) : (
        <>
          <div className="kb-grades">
            {filters.map((g) => (
              <button
                key={g}
                aria-pressed={grade === g}
                onClick={() => {
                  setGrade(g)
                  reset()
                }}
              >
                {g}
              </button>
            ))}
          </div>
          <div className="kb-body">
            <div className="card kb-subjects">
              {options.map((s) => (
                <button
                  key={s}
                  aria-pressed={s === active}
                  onClick={() => {
                    setSubject(s)
                    reset()
                  }}
                >
                  <BookOpen size={17} />
                  {s}
                </button>
              ))}
            </div>
            <section className="card kb-book">
              <div className="between wrap">
                <h2>{book.subject}</h2>
                <div className="kb-volumes">
                  {stack.map((b) => (
                    <button
                      key={b.id}
                      aria-pressed={b === book}
                      onClick={() => {
                        selectBook(b.id)
                        show(undefined)
                      }}
                    >
                      {volumeLabel(b)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="kb-meta">
                <Edition book={book} />
                <span>{book.lessons.length} 个课节</span>
              </div>
              <small className="kb-filename">{book.filename}</small>
              {!book.grade && <p className="kb-info">封面只标注了上下册，年级待核实。</p>}
              {pick && <p className="kb-info">点选知识点，或仅关联课节。选择后将使用这册的科目和版本。</p>}
              {chapters(book).map((title, i) => {
                const rows = book.lessons.filter((l) => l.chapter === title)
                const count = rows.reduce((sum, l) => sum + (linked.get(l.id)?.length || 0), 0)
                return (
                  <details
                    className="kb-chapter"
                    open={open === undefined ? i === 0 : open === title}
                    key={book.id + title}
                  >
                    <summary
                      onClick={(e) => {
                        e.preventDefault()
                        show(e.currentTarget.parentElement?.hasAttribute('open') ? '' : title)
                      }}
                    >
                      <span>{title}</span>
                      <small>
                        {count ? count + ' 道错题' : rows.length + ' 节'}
                        <ChevronDown size={16} />
                      </small>
                    </summary>
                    {rows.map((l) => row(book, l))}
                  </details>
                )
              })}
            </section>
          </div>
        </>
      )}
      {!pick && (
        <p className="kb-info">
          <CircleHelp size={16} />
          页码指课节起始页。知识点依据所给教材整理，用于定位复习内容。较早版本单独列出，目录不含所有附录与复习栏。
        </p>
      )}
    </div>
  )
}

export type Selection = { mode: 'auto' | 'off' | 'fixed'; id?: string; tags?: string[] }
export function resolveSelection(selection: Selection, matches: RankedLesson[]) {
  const best = matches[0]
  const source =
    selection.mode === 'fixed'
      ? reference(selection.id)
      : selection.mode === 'auto' && best?.auto
        ? best
        : undefined
  const topics = source
    ? selection.id === source.lesson.id && selection.tags
      ? selection.tags
      : best?.lesson.id === source.lesson.id && !best.needsTopicCheck
        ? [best.topic]
        : []
    : []
  const page=source&&matches.find(m=>m.lesson.id===source.lesson.id)?.sourcePage
  return { source:source&&page?{...source,sourcePage:page}:source,topics }
}

export function applyLesson(q: Question, source: (Reference & {sourcePage?:number}) | undefined, topics: string[]): Question {
  // Keep imported associations intact when the original catalog isn't installed.
  if (!books.length && q.lessonId)
    return { ...q, lessonTags: q.lessonTags?.filter((tag) => q.tags.includes(tag)) }
  if (!source) return { ...q, lessonId: undefined, lessonTags: undefined, matchedPdfPage:undefined }
  const { book, lesson } = source
  const tags = topics.filter((t) => !q.tags.some((v) => v === t || v.split('/').at(-1)?.trim() === t))
  return {
    ...q,
    subject: book.subject,
    chapter: lesson.chapter,
    edition: book.edition,
    term: q.term || (!book.grade || book.grade === q.grade ? semester(book) : ''),
    lessonId: lesson.id,
    matchedPdfPage:source.sourcePage??(q.lessonId===lesson.id?q.matchedPdfPage:undefined),
    lessonTags: tags,
    tags: [...new Set([...q.tags, ...tags])],
  }
}

export function Align({
  q,
  matches,
  selection,
  change,
  semanticStatus,
}: {
  semanticStatus?: ReactNode
  q: Question
  matches: RankedLesson[]
  selection: Selection
  change: (next: Selection) => void
}) {
  const [modal, browse] = useState(false)
  if (!books.length || q.grade.startsWith('高')) return null
  const { source, topics } = resolveSelection(selection, matches)
  const auto = selection.mode === 'auto',
    best = matches[0]
  const available = matches.filter((x) => x.lesson.id !== source?.lesson.id)
  const choose = (target: Reference, tag?: string) => {
    change({ mode: 'fixed', id: target.lesson.id, tags: tag ? [tag] : [] })
    browse(false)
  }
  const info =
    q.edition && !books.some((b) => b.subject === q.subject && q.edition.startsWith(b.edition))
      ? '暂无此版本，可手动选册或跳过。'
      : !q.content
        ? '输入题干或识别图片后自动匹配。'
        : '未找到合适课节，可手动选择或直接保存。'
  const skip = () => change({ mode: 'off' })
  const restart = (
    <button className="link" onClick={() => change({ mode: 'auto' })}>
      重新自动匹配
    </button>
  )
  const pendingTag = auto && source && best?.needsTopicCheck ? best.topic : undefined
  const unused = source?.lesson.topics.filter((topic) => !topics.includes(topic) && !pendingTag) || []
  const topicButton = (topic: string) => {
    if (!source) return null
    const selected = topics.includes(topic)
    return (
      <button
        key={topic}
        aria-pressed={selected}
        onClick={() =>
          change({
            mode: 'fixed',
            id: source.lesson.id,
            tags: selected ? topics.filter((t) => t !== topic) : [...topics, topic],
          })
        }
      >
        {selected ? <Check size={15} aria-hidden /> : '＋'}
        {topic}
      </button>
    )
  }
  const candidates = auto && available.length > 0 && (
    <div className="kb-alternatives">
      {available.slice(0, 3).map((candidate) => {
        const { book, lesson, topic } = candidate
        return (
          <button key={lesson.id} onClick={() => choose(candidate, topic)}>
            <span>
              <b>{lesson.section}</b>
              <small>
                {bookName(book)} · {shortPage(lesson)}
              </small>
              <small>
                <Edition book={book} />
                {topic && topic !== lesson.section && ' · ' + topic}
              </small>
            </span>
            <ArrowRight size={16} aria-hidden />
          </button>
        )
      })}
    </div>
  )
  return (
    <section className={'kb-align ' + (source ? 'linked' : '')}>
      <div className="between wrap kb-align-head">
        <strong>
          <BookOpen size={17} aria-hidden />
          {source ? (auto ? '已自动匹配教材' : '已选教材') : auto ? '教材匹配 · 待确认' : '未关联教材'}
        </strong>
        <button className="link" onClick={() => browse(true)}>
          {source ? '改选课节' : '选择教材'}
        </button>
      </div>
      {semanticStatus}
      {source ? (
        <>
          <ReferenceLine source={source} compact />
          {auto&&best?.sourcePage&&<small className="kb-page-match">题干匹配页 · PDF 第 {best.sourcePage} 页</small>}
          {source.book.grade && source.book.grade !== q.grade && (
            <small className="kb-grade-note">跨年级教材，错题仍记在{q.grade}。</small>
          )}
          {pendingTag && (
            <div className="kb-points">
              <small>知识点待确认</small>
              {source.lesson.topics.map(topicButton)}
            </div>
          )}
          {topics.length > 0 && (
            <div className="kb-points" role="group" aria-label="随题保存的知识点">
              {topics.map(topicButton)}
            </div>
          )}
          <div className="kb-align-more">
            <details key={source.lesson.id}>
              <summary>
                {auto ? '依据与知识点' : '教材与知识点'}
                <ChevronDown size={15} aria-hidden />
              </summary>
              <div className="kb-align-details">
                <b>{source.lesson.chapter}</b>
                <small>
                  <Edition book={source.book} /> · {pageLabel(source.lesson)}
                </small>
                {auto && best?.clues.length ? <small>匹配依据　{best.clues.join('、')}</small> : null}
                <small>勾选的知识点随错题保存，点按可增减。</small>
                {unused.length > 0 && (
                  <div className="kb-points" role="group" aria-label="可补充的知识点">
                    {unused.map(topicButton)}
                  </div>
                )}
                {candidates && <b>其他候选</b>}
                {candidates}
                {!auto && restart}
              </div>
            </details>
            <button className="link kb-unlink" onClick={skip}>
              <X size={14} aria-hidden />
              取消关联
            </button>
          </div>
        </>
      ) : candidates ? (
        <>
          <small>选一个课节关联，或先跳过。</small>
          {candidates}
          <button className="link" onClick={skip}>
            暂不关联
          </button>
        </>
      ) : auto ? (
        <small className="kb-align-info">{info}</small>
      ) : (
        <div className="between wrap">
          <small>仍可添加自己的知识点。</small>
          {restart}
        </div>
      )}
      {modal && (
        <Modal title="从教材选择" wide close={() => browse(false)}>
          <Library
            initialGrade={
              source ? source.book.grade || '未标年级' : q.subject === '人文地理' ? '未标年级' : q.grade
            }
            initialSubject={source?.book.subject || q.subject}
            pick={choose}
          />
        </Modal>
      )}
    </section>
  )
}
