import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  Download,
  ImagePlus,
  PencilLine,
  Eye,
  Plus,
  FileText,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import {
  blank,
  cn,
  day,
  editions,
  grades,
  ratings,
  reasons,
  recommend,
  sources,
  status,
  statuses,
  subjects,
  type Profile,
  type Question,
  type State,
} from './model.ts'
import { Answer, Field, MathText, Modal, Problem, QRow, Select } from './ui.tsx'
import { backup } from './store.ts'
import Photo from './Photo.tsx'
import './entry.css'
import { hybridRank, type Similarity } from './semantic.ts'
import { useSemantic } from './useSemantic.tsx'
import { Align, applyLesson, resolveSelection, type Selection } from './Library.tsx'
import { books, chapterLabel, rankLessons, reference, semester, sourceName } from './curriculum.ts'
type Base = { p: Profile; save: (s: State) => Promise<boolean>; notify: (m: string) => void }
export function Entry({
  p,
  save,
  notify,
  original,
  photo,
  firstFile,
  family,
  finish,
  again,
  manual,
  cancel,
  markDirty,
}: {
  markDirty: () => void
  original?: Question
  photo: boolean
  firstFile?: File
  family: boolean
  finish: () => void
  again: () => void
  manual: () => void
  cancel: () => void
} & Base) {
  const prior = reference(original?.lessonId)
  // Keep manual tags separate; changing the suggested chapter must never delete a user's own tag.
  const [q, set] = useState<Question>(() =>
    original && prior
      ? { ...original, chapter: '', tags: original.tags.filter((t) => !original.lessonTags?.includes(t)) }
      : original || blank(p),
  )
  const [selection, chooseLesson] = useState<Selection>(() =>
    original && prior
      ? { mode: 'fixed', id: prior.lesson.id, tags: original.lessonTags || [] }
      : { mode: original ? 'off' : 'auto' },
  )
  const [subjectFixed, fixSubject] = useState(!!original)
  const [fromPhoto, setFromPhoto] = useState(false)
  const allSubjects = fromPhoto && !subjectFixed
  const semantic = useSemantic(q.content, books.length > 0 && selection.mode === 'auto' && !q.grade.startsWith('高'))
  const matches = useMemo(
    () => hybridRank(q, allSubjects, semantic.semantic),
    [q.subject, q.grade, q.content, q.term, q.edition, q.chapter, allSubjects, semantic.semantic],
  )
  const { source, topics } = resolveSelection(selection, matches)
  function associate(next: Selection) {
    markDirty()
    chooseLesson(next)
    if (next.mode === 'fixed') {
      const picked = reference(next.id)
      if (picked) {
        fixSubject(true)
        set((old) => ({
          ...old,
          subject: picked.book.subject,
          edition: picked.book.edition,
          term: old.grade === picked.book.grade ? semester(picked.book) : '',
          chapter: '',
        }))
      }
    }
    if (next.mode === 'auto' && q.chapter) set((old) => ({ ...old, chapter: '' }))
  }
  function acceptText(content: string, vectors?: Similarity | null) {
    semantic.seed(content, vectors)
    setFromPhoto(true)
    const best = subjectFixed ? undefined : hybridRank({ ...q, content }, true, vectors || undefined)[0]
    const english =
      !q.grade.startsWith('高') &&
      (content.match(/[a-z]{3,}/gi) || []).length >= 5 &&
      !/[一-龥]{4,}/.test(content)
    const subject = best?.auto ? best.book.subject : english && !subjectFixed ? '英语' : q.subject
    set((old) => ({ ...old, content, subject }))
    markDirty()
  }
  const [withPhoto, toggle] = useState(photo || !!q.originalImage)
  const [tag, write] = useState('')
  const [clean, confirm] = useState(!!q.practiceImage)
  const [consent, setConsent] = useState(false)
  const [more, expand] = useState(!!original)
  const [pending, offer] = useState('')
  const [pendingVectors, cacheVectors] = useState<Similarity | null>()
  const field = <K extends keyof Question>(k: K, v: Question[K]) => {
    markDirty()
    if (k === 'chapter' || k === 'edition') chooseLesson({ mode: k === 'chapter' && v ? 'off' : 'auto' })
    set((old) => {
      if (k === 'content' && allSubjects && selection.mode === 'auto' && typeof v === 'string') {
        const match = rankLessons({ ...old, content: v }, true)[0]
        return { ...old, content: v, subject: match?.auto ? match.book.subject : old.subject }
      }
      return { ...old, [k]: v }
    })
  }
  const select = (key: keyof Question, title: string, items: string[]) => (
    <Field title={title}>
      <Select
        label={title}
        value={
          key === 'subject' && source
            ? source.book.subject
            : key === 'term' && source && source.book.grade === q.grade
              ? q.term || semester(source.book)
              : String(q[key])
        }
        items={items}
        change={(v) => {
          if (key === 'subject') fixSubject(true)
          if (key === 'subject' || key === 'grade' || key === 'term') chooseLesson({ mode: 'auto' })
          set((old) => ({
            ...old,
            [key]: v,
            ...(key === 'grade' &&
            (['道德与法治', '思想政治'].includes(old.subject) ||
              (old.subject === '人文地理' && v.startsWith('高')))
              ? { subject: v.startsWith('高') ? '思想政治' : '道德与法治' }
              : {}),
          }))
        }}
      />
    </Field>
  )
  const textarea = (key: keyof Question, label: string, placeholder: string, rows = 2) => (
    <Field title={label}>
      <textarea
        rows={rows}
        placeholder={placeholder}
        value={String(q[key])}
        onChange={(e) => field(key, e.target.value)}
      />
    </Field>
  )
  const suggest = recommend(q, p.state.questions)
  const addTag = (value = tag) => {
    field('tags', [
      ...new Set([
        ...q.tags,
        ...value
          .split(/[,，、\n]/)
          .map((v) => v.trim())
          .filter(Boolean),
      ]),
    ])
    write('')
  }
  const [pendingSave, setPending] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const capture = withPhoto && !q.practiceImage && !original && !q.content && photo
  const display: Question['display'] = !q.practiceImage ? 'text' : !q.content.trim() ? 'image' : q.display
  function missing(selector: string, msg: string) {
    const el = document.querySelector<HTMLElement>('.entry ' + selector)
    el?.focus({ preventScroll: true })
    el?.scrollIntoView({ block: 'center', behavior: 'instant' })
    notify(msg)
  }
  async function submit(another = false) {
    if (pendingSave || photoBusy) return
    if (!q.content.trim() && !q.practiceImage) return missing('textarea', '请填写题目内容或选择题图')
    if (!q.wrongDate || q.wrongDate > day()) return missing('input[type=date]', '请选择今天或更早的错误日期')
    if (q.practiceImage && !clean)
      return missing('.confirm-image input', '请先检查练习题图，遮住答案和批改痕迹后勾选确认')
    if (q.originalImage && family && !consent)
      return missing('.confirm-image input:not(:checked)', '请先确认原图可以保存到家庭题库')
    const next = applyLesson(
      {
        ...q,
        content: q.content.trim(),
        matchedPdfPage:original?.content.trim()===q.content.trim()?q.matchedPdfPage:undefined,
        display,
        tags: [
          ...new Set([
            ...q.tags,
            ...tag
              .split(/[,，、\n]/)
              .map((v) => v.trim())
              .filter(Boolean),
          ]),
        ],
      },
      source,
      topics,
    )
    if (!original) {
      next.createdAt = new Date().toISOString()
      next.next = day()
    }
    setPending(true)
    const questions = original
      ? p.state.questions.map((x) => (x.id === q.id ? next : x))
      : [next, ...p.state.questions]
    const ok = await save({ ...p.state, questions })
    setPending(false)
    if (ok) {
      if (another) again()
      else finish()
      notify(original ? '修改已保存' : another ? '已保存，可以拍下一题' : '已收录到错题本，今天开始订正')
    }
  }
  return (
    <div className={'entry-flow ' + (capture ? 'capturing' : '')}>
      {photo && withPhoto && !original && (
        <ol className="entry-steps" aria-label="录题进度">
          {['拍摄或选图', '核对题目', '保存'].map((title, i) => {
            const n = capture ? 0 : pendingSave ? 2 : 1
            return (
              <li key={title} aria-current={i === n ? 'step' : undefined} className={i < n ? 'finished' : ''}>
                <span>{i < n ? <Check size={15} /> : i + 1}</span>
                {title}
              </li>
            )
          })}
        </ol>
      )}
      <div className={'entry ' + (withPhoto ? 'has-photo' : '')}>
        {withPhoto && (
          <div>
            <Photo
              original={q.originalImage}
              practice={q.practiceImage}
              family={family}
              firstFile={firstFile}
              onBusy={setPhotoBusy}
              content={q.content}
              applyFormula={(text) => {
                acceptText(text)
                offer('')
                cacheVectors(undefined)
              }}
              onImages={(originalImage, practiceImage, cleaned) => {
                markDirty()
                set((old) => ({
                  ...old,
                  originalImage,
                  practiceImage,
                  display: !practiceImage
                    ? 'text'
                    : cleaned
                      ? 'image'
                      : old.practiceImage
                        ? old.display
                        : 'image',
                }))
                confirm(false)
                setConsent(false)
                offer('')
              }}
              onText={(text, vectors, previousOCR) => {
                if (q.content.trim() && q.content !== text && q.content !== previousOCR) {
                  offer(text)
                  cacheVectors(vectors)
                } else acceptText(text, vectors)
              }}
            />
            {capture && (
              <div className="row entry-manual">
                <button className="btn" onClick={cancel}>
                  取消
                </button>
                <button className="link" onClick={manual}>
                  <PencilLine size={17} />
                  改为手动录入
                </button>
              </div>
            )}
            {q.practiceImage && (
              <div className="card stack confirm-image">
                <div className="entry-display">
                  {' '}
                  <Field title="复习与打印">
                    <select
                      value={display}
                      onChange={(e) => field('display', e.target.value as Question['display'])}
                    >
                      <option value="image">仅题图</option>
                      <option disabled={!q.content.trim()} value="text">
                        仅文字
                      </option>
                      <option disabled={!q.content.trim()} value="both">
                        文字和题图
                      </option>
                    </select>
                  </Field>
                  <button className="btn small" onClick={() => setPreview(true)}>
                    <Eye size={16} />
                    预览练习题
                  </button>
                </div>
                <label className="check">
                  <input type="checkbox" checked={clean} onChange={(e) => confirm(e.target.checked)} />
                  已检查题图，不含答案、批改或个人信息
                </label>
                {family && (
                  <label className="check">
                    <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                    同意将未遮挡的原始照片及其元数据一同保存到家庭服务器
                  </label>
                )}
              </div>
            )}
          </div>
        )}
        {!capture && (
          <div className="card stack entry-fields">
            <div className="between">
              <h2>
                <FileText />
                {q.practiceImage ? '核对题目' : '题目信息'}
              </h2>
              {!q.practiceImage && q.content.trim() && (
                <button className="link" onClick={() => setPreview(true)}>
                  <Eye size={16} />
                  预览
                </button>
              )}
              {!withPhoto && (
                <button className="link" onClick={() => toggle(true)}>
                  <ImagePlus size={17} />
                  添加题图
                </button>
              )}
            </div>
            <div>
              {textarea('content', '题目内容', '只填写题干，可在这里修正识别结果。', q.practiceImage ? 2 : 4)}
              <small>
                公式示例 $x^2 + 2x = 3$
                {q.practiceImage && q.display === 'image' ? '。当前按题图出题。' : ''}
              </small>
              {pending && (
                <aside className="hint stack">
                  <MathText value={pending} />
                  <div className="row">
                    <button
                      className="link"
                      onClick={() => {
                        acceptText(pending, pendingVectors)
                        offer('')
                      }}
                    >
                      用识别结果替换题干
                    </button>
                    <button className="link" onClick={() => offer('')}>
                      保留现有内容
                    </button>
                  </div>
                </aside>
              )}
              {/[\$\\]/.test(q.content) && (
                <div className="preview">
                  <MathText value={q.content} />
                </div>
              )}
            </div>
            <div className="fields">
              {select(
                'subject',
                '科目',
                subjects.filter(
                  (s) =>
                    s !== (q.grade.startsWith('高') ? '道德与法治' : '思想政治') &&
                    !(q.grade.startsWith('高') && s === '人文地理'),
                ),
              )}
              {select('grade', '年级', grades)}
              <Field title="最初错误日期">
                <input
                  type="date"
                  max={day()}
                  value={q.wrongDate}
                  onChange={(e) => field('wrongDate', e.target.value)}
                />
              </Field>
              {select('source', '题目来源', sources)}
            </div>
            <Align
              q={q}
              matches={matches}
              selection={selection}
              change={associate}
              semanticStatus={semantic.status}
            />
            <div className="stack tight tag-entry">
              <strong>{source ? '补充知识点' : '知识点'}</strong>
              {!!q.tags.length && (
                <div className="row tight">
                  {q.tags.map((t) => (
                    <button
                      className="chip active"
                      key={t}
                      onClick={() =>
                        field(
                          'tags',
                          q.tags.filter((v) => v !== t),
                        )
                      }
                    >
                      {t}
                      <X size={15} />
                    </button>
                  ))}
                </div>
              )}
              <div className="inline">
                <input
                  placeholder="添加知识点，可用 / 表示层级"
                  aria-label="知识点"
                  value={tag}
                  onChange={(e) => write(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      addTag()
                    }
                  }}
                />
                <button className="btn" onClick={() => addTag()}>
                  添加
                </button>
              </div>
              {suggest.length && !source ? (
                <>
                  <small>本地推荐 · 点击确认，未选择的标签不会保存</small>
                  <div className="row tight">
                    {suggest.map((t) => (
                      <button key={t} className="chip" onClick={() => addTag(t)}>
                        ＋ {t}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                !q.tags.length && !source && <small>待确认 · 填写题干后会推荐有依据的知识点</small>
              )}
            </div>
            {textarea('answer', '正确答案', '选填，核对答案时显示', 2)}
            <details open={more} onToggle={(e) => expand(e.currentTarget.open)}>
              <summary>
                解析、错因与更多分类 <ChevronDown size={17} />
              </summary>
              <div className="stack extra">
                {textarea('solution', '解题过程', '记录推导步骤和方法', 3)}
                {textarea('wrongAnswer', '我的错误答案', '记录第一次的作答')}
                <div className="stack tight">
                  <strong>错误原因 · 可多选</strong>
                  <div className="row tight">
                    {reasons.map((r) => (
                      <button
                        key={r}
                        className={'chip ' + (q.reasons.includes(r) ? 'active' : '')}
                        onClick={() =>
                          field(
                            'reasons',
                            q.reasons.includes(r) ? q.reasons.filter((v) => v !== r) : [...q.reasons, r],
                          )
                        }
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                {textarea('reflection', '个人反思', '写下原因或下次需要注意的地方')}
                <div className="fields">
                  {select('difficulty', '难度', ['简单', '中等', '困难'])}
                  {select('term', '学期', ['', '上学期', '下学期'])}
                  <Field title="教材版本">
                    <input
                      list="editions"
                      placeholder="选择或输入"
                      value={source?.book.edition || q.edition}
                      onChange={(e) => field('edition', e.target.value)}
                    />
                  </Field>
                  <datalist id="editions">
                    {editions.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </datalist>
                  {(['chapter', 'type', 'region'] as const).map((k, i) => (
                    <Field key={k} title={['章节', '题型', '地区'][i]}>
                      <input
                        value={k === 'chapter' && source ? source.lesson.chapter : q[k]}
                        placeholder="选填"
                        onChange={(e) => field(k, e.target.value)}
                      />
                    </Field>
                  ))}
                </div>
              </div>
            </details>
          </div>
        )}
      </div>
      {!capture && (
        <div className="entry-save">
          <button className="link entry-cancel" disabled={pendingSave} onClick={cancel}>
            取消
          </button>
          <small>
            {family ? '家庭题库' : '本机题库'} · {p.name}
          </small>
          {withPhoto && !original && (
            <button
              className="btn entry-another"
              disabled={pendingSave || photoBusy}
              onClick={() => submit(true)}
            >
              <Plus size={17} />
              保存并继续拍摄
            </button>
          )}
          <button className="btn primary" disabled={pendingSave || photoBusy} onClick={() => submit()}>
            <Check size={18} />
            {pendingSave ? '保存中…' : original ? '保存修改' : '保存错题'}
          </button>
        </div>
      )}
      {preview && (
        <Modal wide title="练习题预览" close={() => setPreview(false)}>
          <small>{q.type || q.subject} · 仅显示复习与学生卷中使用的题面</small>
          <Problem q={{ ...q, display }} />
          <button className="btn primary" onClick={() => setPreview(false)}>
            继续编辑
          </button>
        </Modal>
      )}
    </div>
  )
}
export function Detail({
  q,
  close,
  edit,
  remove,
  practice,
}: {
  q: Question
  close: () => void
  edit: () => void
  remove: () => void
  practice: () => void
}) {
  return (
    <Modal title="错题详情" close={close} wide>
      <div className="muted">
        {[q.grade, q.term, q.subject, q.type, q.difficulty, q.source, q.edition, q.chapter, q.region]
          .filter(Boolean)
          .join(' · ')}
      </div>
      <Problem q={q} />
      {q.display === 'image' && q.content && (
        <div>
          <h4>电子题目</h4>
          <MathText value={q.content} />
        </div>
      )}
      <Answer q={q} />
      <div className="row">
        <small>错误于 {cn(q.wrongDate, true)}</small>
        <small>收录于 {cn(day(new Date(q.createdAt)), true)}</small>
      </div>
      <div>
        <h3>复习记录 · {q.history.length} 次</h3>
        <p className="muted">
          {status(q)}　下次复习 {cn(q.next, true)}
        </p>
        {[...q.history].reverse().map((h) => (
          <div className="history" key={h.at}>
            <div className="between">
              <span>
                {cn(h.date, true)} · {h.paperId ? '纸质' : '电子'}
              </span>
              <strong>{ratings[h.rating - 1]}</strong>
            </div>
            {h.response && <small>作答　{h.response}</small>}
          </div>
        ))}
      </div>
      <div className="row">
        <button className="btn danger" onClick={remove}>
          <Trash2 size={17} />
          删除
        </button>
        <button className="btn" onClick={edit}>
          <PencilLine size={17} />
          编辑
        </button>
        <button className="btn primary" onClick={practice}>
          复习此题
          <ArrowRight size={17} />
        </button>
      </div>
    </Modal>
  )
}
export function Notebook({
  p,
  open,
  add,
  paper,
  remove,
}: {
  p: Profile
  open: (q: Question) => void
  add: (camera: boolean) => void
  paper: (ids: string[]) => void
  remove: (ids: string[]) => Promise<boolean>
}) {
  const [search, type] = useState(''),
    [subject, sub] = useState(''),
    [grade, gr] = useState(''),
    [mastery, ms] = useState(''),
    [chapter, setChapter] = useState(''),
    [tag, tagged] = useState(''),
    [from, start] = useState(''),
    [to, end] = useState(''),
    [filters, flip] = useState(false),
    [ids, choose] = useState<string[]>([])
  const qs = p.state.questions
  const list = qs.filter(
    (q) =>
      (!subject || q.subject === subject) &&
      (!grade || q.grade === grade) &&
      (!mastery || status(q) === mastery) &&
      (!chapter || chapterLabel(q) === chapter) &&
      (!tag || q.tags.includes(tag)) &&
      q.wrongDate >= from &&
      (!to || q.wrongDate <= to) &&
      [
        q.content,
        sourceName(q.lessonId),
        q.subject,
        q.source,
        q.type,
        q.edition,
        q.chapter,
        q.region,
        q.term,
        q.difficulty,
        q.reflection,
        ...q.tags,
        ...q.reasons,
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const all = list.length > 0 && list.every((q) => ids.includes(q.id))
  return (
    <div className="stack">
      <div className="between wrap">
        <div className="search">
          <Search size={19} />
          <input
            type="search"
            aria-label="搜索错题"
            value={search}
            onChange={(e) => type(e.target.value)}
            placeholder="搜索题目、知识点或错因"
          />
        </div>
        <div className="row">
          <button className="btn" onClick={() => flip(!filters)}>
            <SlidersHorizontal size={17} />
            筛选
          </button>
          <button className="btn" onClick={() => add(false)}>
            <PencilLine size={17} />
            手动录入
          </button>
          <button className="btn primary" onClick={() => add(true)}>
            <Camera size={17} />
            拍照录题
          </button>
        </div>
      </div>
      {filters && (
        <div className="card fields filters">
          <Select label="全部科目" value={subject} items={['', ...subjects]} change={sub} />
          <Select label="全部年级" value={grade} items={['', ...grades]} change={gr} />
          <Select
            label="全部章节"
            value={chapter}
            items={['', ...new Set(qs.map(chapterLabel).filter(Boolean))]}
            change={setChapter}
          />
          <Select label="全部掌握状态" value={mastery} items={['', ...statuses]} change={ms} />
          <Select
            label="全部知识点"
            value={tag}
            items={['', ...new Set(qs.flatMap((q) => q.tags))]}
            change={tagged}
          />
          <Field title="错误日期从">
            <input type="date" value={from} onChange={(e) => start(e.target.value)} />
          </Field>
          <Field title="到">
            <input type="date" value={to} onChange={(e) => end(e.target.value)} />
          </Field>
          <button
            className="link"
            onClick={() => {
              type('')
              sub('')
              gr('')
              ms('')
              tagged('')
              setChapter('')
              start('')
              end('')
            }}
          >
            清空筛选
          </button>
        </div>
      )}
      <section className="card">
        <div className="between wrap">
          <label className="check">
            <input
              type="checkbox"
              checked={all}
              disabled={!list.length}
              onChange={() =>
                choose(
                  all
                    ? ids.filter((id) => !list.some((q) => q.id === id))
                    : [...new Set([...ids, ...list.map((q) => q.id)])],
                )
              }
            />
            全选 · 共 {list.length} 道题
          </label>
          {!!ids.length && (
            <div className="row">
              <button className="link" onClick={() => choose([])}>
                取消选择 ({ids.length})
              </button>
              <button
                className="btn small"
                onClick={() =>
                  backup(p, { ...p.state, questions: qs.filter((q) => ids.includes(q.id)), papers: [] })
                }
              >
                <Download size={16} />
                导出
              </button>
              <button
                className="btn small danger"
                onClick={async () => {
                  if (await remove(ids)) choose([])
                }}
              >
                删除
              </button>
              <button className="btn primary small" onClick={() => paper(ids)}>
                <Printer size={16} />
                组卷
              </button>
            </div>
          )}
        </div>
        {list.length ? (
          list.map((q) => (
            <div className="selectrow" key={q.id}>
              <label className="row-check">
                <input
                  type="checkbox"
                  aria-label={'选择题目 ' + q.id}
                  checked={ids.includes(q.id)}
                  onChange={() => choose(ids.includes(q.id) ? ids.filter((i) => i !== q.id) : [...ids, q.id])}
                />
              </label>
              <QRow q={q} open={() => open(q)} />
            </div>
          ))
        ) : (
          <div className="blank">
            <img src="/book.svg" alt="" />
            <h3>{qs.length ? '没有匹配的题目' : '还没有收录错题'}</h3>
            <p>{qs.length ? '试着更换关键词或筛选条件' : '拍照或手动录入第一道题吧'}</p>
          </div>
        )}
      </section>
    </div>
  )
}
