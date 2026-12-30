import features from './lexicon.json' with { type: 'json' }
import textbookData from './textbooks.json' with { type: 'json' }
import { hints } from './indicators.ts'
import type { Question } from './model.ts'

export type Lesson = {
  id: string
  chapter: string
  section: string
  page: number | null
  pdf: number
  topics: string[]
  keywords: string[]
}
export type Book = {
  id: string
  filename: string
  subject: string
  grade: string
  volume: string
  edition: string
  revision: string
  pages: number
  sha: string
  lessons: Lesson[]
}
export type Reference = { book: Book; lesson: Lesson }
export type Match = Reference & { score: number; clues: string[]; topic: string; auto: boolean }
type Query = Pick<Question, 'content' | 'subject' | 'grade' | 'edition' | 'term' | 'chapter'>
export const books: Book[] = textbookData
export const references = books.flatMap((book) => book.lessons.map((lesson) => ({ book, lesson })))
const byId = new Map(references.map((ref) => [ref.lesson.id, ref]))
export const reference = (id?: string) => (id ? byId.get(id) : undefined)
export const bookName = (b: Book) => b.subject + ' ' + b.grade + b.volume
export const pageLabel = (l: Lesson) =>
  (l.page ? '课本第 ' + l.page + ' 页 · ' : '') + 'PDF 第 ' + l.pdf + ' 页'
export const semester = (b: Book) => (b.volume === '上册' ? '上学期' : b.volume === '下册' ? '下学期' : '')
export const sourceName = (id?: string) => {
  const r = reference(id)
  return r
    ? [bookName(r.book), r.book.edition, r.book.revision, r.lesson.chapter, r.lesson.section].join(' ')
    : ''
}
export function chapterLabel(q: Pick<Question, 'lessonId' | 'chapter'>) {
  const ref = reference(q.lessonId)
  return ref ? bookName(ref.book) + ' · ' + ref.lesson.chapter : q.chapter
}
export function normal(s: string) {
  return s
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s《》“”‘’、.,。·—?？!！:：$\\{}]/g, '')
    .replace(/[−–]/g, '-')
    .replace(/图像/g, '图象')
}
const plainTitle = (s: string) =>
  s
    .replace(
      /^(?:第[一二三四五六七八九十百0-9]+[章节课单元]+|(?:starter\s+)?unit\s*\d+|课题\s*\d+|\d+(?:\.\d+)?\*?)\s*/i,
      '',
    )
    .trim()
const noise =
  /^(?:问题|数据|位置|认识|概念|图形|课文|阅读|课题|应用|练习|写作|函数|学习|数学|英语|思考|分析|其他|证明|写作实践|课外古诗词诵读|实验|我们|什么|生活|时间|表示|方法|关系|过程|中国|历史|社会|世界|方向|主题|归纳|原因|人物|单元|探究|结果|总结|细节|字词|综合与实践|项目学习|知识|其他|作用|变化|活动|现象|整本书阅读|the|and|what|how|who|when|why|you|this|they|can|does|are|its|was|were|will|there|his|her|have|that|one|for|with|has|not|from|our|about|like|your)$/
type Key = { text: string; token: string; kind: 'chapter' | 'section' | 'topic' | 'word'; latin: boolean }
const frequency = new Map<string, number>()
const supplemental = features as Record<string, string>
const index = references.map((ref) => {
  const { lesson: l } = ref
  const keys = new Map<string, Key>()
  function add(text: string, kind: Key['kind']) {
    const token = normal(text)
    if (token.length < 2 || keys.has(token) || noise.test(token) || /^\d+$/.test(token)) return
    const latin = /^[a-z]+$/.test(token)
    if (latin && token.length < 3 && !['ph', 'co'].includes(token)) return
    keys.set(token, { text, token, kind, latin })
    frequency.set(token, (frequency.get(token) || 0) + 1)
  }
  add(plainTitle(l.section), 'section')
  l.topics.forEach((t) => add(t, 'topic'))
  l.keywords.forEach((t) => add(t, 'word'))
  add(plainTitle(l.chapter), 'chapter')
  return {
    ...ref,
    context: supplemental[l.id]?.split(' ') || [],
    keys: [...keys.values()].sort((a, b) => b.token.length - a.token.length),
  }
})

// These patterns describe problem structure. Their targets reference the supplied edition and section,
// never an assumed cross-edition chapter number. Only one discriminating rule wins per question.
function mathIntent(text: string): [string, string, string] | undefined {
  const s = normal(text)
  const rule = (code: string, topic: string, reason: string): [string, string, string] => [
    code,
    topic,
    reason,
  ]
  if (
    /正弦|余弦|正切|仰角|俯角|坡度|坡角/.test(s) ||
    /\b(?:sin|cos|tan|SIN|COS|TAN)(?:\s*(?:[0-9αβγθ(∠]|[A-Z]\b)|\b)/.test(text)
  )
    return /仰角|俯角|坡度|坡角|解直角三角形/.test(s)
      ? rule('28.2', '解直角三角形', '解直角三角形的应用')
      : rule('28.1', /cos|余弦/.test(s) ? '余弦' : /tan|正切/.test(s) ? '正切' : '正弦', '三角函数')
  if (/立方根|开立方|立方(?:等于|是|为)|∛/.test(s)) return rule('8.2', '立方根', '立方运算的逆运算')
  if (/平方根|开平方/.test(s) && !/方程|二次根式/.test(s))
    return rule('8.1', s.includes('算术') ? '算术平方根' : '平方根', '平方根与开平方')
  if (/^(?=.*(?:直线|切线))(?=.*圆)(?=.*(?:相切|相交|相离|公共点|位置关系|切点))/.test(s))
    return rule(
      '30.1',
      s.includes('切线') ? '切线的判定与性质' : '直线与圆的位置关系',
      '直线与圆的交点和位置',
    )
  if (/勾股定理的逆|是否.{0,5}直角三角形|判断.{0,12}直角三角形/.test(s))
    return rule('20.2', '勾股定理的逆定理', '直角三角形判定')
  if (
    /勾股|直角三角形.{0,60}(?:斜边|直角边|求.{0,5}(?:边长|的长))|两条?直角边|rt[△Δδ].{0,45}求.{0,8}长/.test(s)
  )
    return rule('20.1', '勾股定理', '直角三角形边长关系')
  if (/相似三角形|三角形相似|△[a-z]{3}[∽~]△[a-z]{3}/.test(s))
    return rule('27.2', /性质|已知|相似比/.test(s) ? '相似三角形的性质' : '相似三角形的判定', '三角形相似')
  if (/三角形全等|证明.{0,16}全等|全等的判定|求证.{0,16}≌/.test(s))
    return rule('14.2', '三角形全等的判定', '全等判定')
  if (/一元一次不等式组|解不等式组/.test(s)) return rule('11.3', '解一元一次不等式组', '不等式组')
  if (/一元一次不等式|解不等式|\d*x[+-]\d+[<>≤≥]/.test(s))
    return rule('11.2', '解一元一次不等式', '一次不等式')
  if (/三元一次方程组/.test(s)) return rule('10.4', '解三元一次方程组', '三元一次方程组')
  if (/解.{0,5}方程组|消元法|x[+-]\d*y=.{1,15}x[+-]\d*y=/.test(s))
    return rule(
      '10.2',
      s.includes('加减消元') ? '加减消元法' : s.includes('代入消元') ? '代入消元法' : '解二元一次方程组',
      '解方程组',
    )
  if (/分式方程|增根|解方程.{0,25}\/[（(]?x/.test(s))
    return rule('18.5', s.includes('增根') ? '分式方程的检验' : '解分式方程', '分式方程')
  if (/反比例函数|双曲线|y=[\dka-]+\/x/.test(s))
    return rule(/实际问题|应用题/.test(s) ? '27.3' : '27.2', '反比例函数的图象和性质', '反比例函数')
  const square = /(?:x|\))\^2/.test(s)
  if (/抛物线|二次函数|y=[+-]?[\da]*x\^2/.test(s)) {
    if (/与x轴|与一元二次方程/.test(s)) return rule('26.3', '二次函数与一元二次方程', '函数与方程的关系')
    if (/利润|实际问题/.test(s)) return rule('26.4', '二次函数的实际应用', '二次函数应用')
    return rule(
      /概念|是二次函数/.test(s) ? '26.1' : '26.2',
      /顶点|对称轴/.test(s) ? '抛物线的顶点与对称轴' : '二次函数的图象和性质',
      '二次函数',
    )
  }
  if (/一次函数|y=[+-]?[\dk]*x[+-][\db]/.test(s)) {
    const code = /概念|是一次函数/.test(s)
      ? '23.1'
      : /不等式|方程组/.test(s)
        ? '23.3'
        : /实际问题|计费/.test(s)
          ? '23.4'
          : '23.2'
    return rule(
      code,
      /待定系数|求.{0,12}(?:表达式|解析式)/.test(s) ? '待定系数法' : '一次函数的图象和性质',
      '一次函数',
    )
  }
  if (
    /一元二次方程|判别式|求根公式|配方法|两根之[和积]|韦达定理/.test(s) ||
    (square && /x/.test(s) && /=0|解方程/.test(s))
  ) {
    if (/一般形式|二次项系数|是一元二次/.test(s)) return rule('25.1', '一元二次方程的概念', '方程系数与形式')
    if (/实际问题|增长率|列出?一元二次方程解决/.test(s)) return rule('25.3', '一元二次方程的应用', '方程建模')
    const t = /判别式|实数根|根的个数/.test(s)
      ? '根的判别式'
      : /两根之[和积]|根与系数|韦达/.test(s)
        ? '根与系数的关系'
        : s.includes('配方')
          ? '配方法'
          : s.includes('公式')
            ? '求根公式'
            : /因式分解/.test(s)
              ? '因式分解法'
              : '解一元二次方程'
    return rule('25.2', t, '一元二次方程求解')
  }
  if (/分解因式|因式分解/.test(s) && /公因式|平方差|完全平方|x\^2-\d+/.test(s))
    return rule(
      s.includes('公因式') ? '17.1' : '17.2',
      s.includes('公因式') ? '提公因式法' : '公式法分解因式',
      '因式分解方法',
    )
  if (/一元一次方程/.test(s) && /实际问题|应用题|列出?一元一次方程解决/.test(s))
    return rule('5.3', '列一元一次方程解决实际问题', '方程建模')
  if (/^[+-]?\d*x[+-]\d+=[+-]?\d+$/.test(s)) return rule('5.2', '解一元一次方程', '一元一次方程形式')
  if (
    !square &&
    !/[yz]|不等式|方程组|函数|三角形|代数式|已知x=/.test(s) &&
    (/解.{0,3}一元一次方程|移项|去分母/.test(s) ||
      (/\d*x(?:[+\-]\d+)?=[+-]?\d+/.test(s) && /解|求x|方程/.test(s)))
  )
    return rule(
      '5.2',
      s.includes('移项') ? '移项' : s.includes('去分母') ? '去分母' : '解一元一次方程',
      '一次方程求解',
    )
}
function grammar(content: string) {
  const s = content.toLowerCase()
  if (
    /\b(usually|every day|every morning|always|often)\b/.test(s) &&
    /\b(he|she|it|my (?:mother|sister|brother|father))\b/.test(s)
  )
    return '一般现在时'
  if (/\b(yesterday|last (?:week|year|night)|two days ago)\b/.test(s)) return '一般过去时'
  if (/\b(right now|at the moment)\b/.test(s)) return '现在进行时'
  if (/\b(since (?:19|20)\d\d|have (?:already|never|ever)|has (?:already|never|ever))\b/.test(s))
    return '现在完成时'
  return ''
}
export function rankLessons(q: Query, anySubject = false): Match[] {
  if (!q.content.trim() || q.grade.startsWith('高')) return []
  const content = q.content.slice(0, 6000)
  const s = normal(content)
  if (s.length < 2) return []
  const english =
    content
      .normalize('NFKC')
      .toLowerCase()
      .match(/[a-z]+/g) || []
  const vocab = new Set(english)
  const math = q.subject === '数学' || anySubject ? mathIntent(content) : undefined
  const tense = grammar(content)
  const results: Match[] = []
  const contexts = hints(s)
  for (const { book, lesson, keys, context } of index) {
    if (!anySubject && q.subject !== book.subject) continue
    if (q.edition && q.edition !== book.edition && q.edition !== book.edition + '（' + book.revision + '）')
      continue
    if (q.term && semester(book) && q.term !== semester(book)) continue
    if (q.chapter && !normal(lesson.chapter + ' ' + lesson.section).includes(normal(q.chapter))) continue
    const clues: string[] = [],
      used: string[] = []
    let score = 0,
      topic = '',
      anchor = false
    const section = plainTitle(lesson.section)
    const oldMath = math && ['三角形相似', '三角函数', '解直角三角形的应用'].includes(math[2])
    const formula =
      math &&
      book.subject === '数学' &&
      lesson.section.startsWith(math[0] + ' ') &&
      (book.id === '01-12') === oldMath
    if (formula && math) {
      score = 23
      topic = lesson.topics.includes(math[1]) ? math[1] : lesson.topics[0]
      clues.push(math[2])
      anchor = true
    }
    const signal = contexts.find(([subject, t]) => subject === book.subject && lesson.topics.includes(t))
    if (signal) {
      score += 19
      topic = signal[1]
      anchor = true
      clues.push(signal[3])
    }
    if (tense && book.subject === '英语' && lesson.topics.some((t) => t.includes(tense))) {
      score += 5
      clues.push(tense)
      topic = topic || lesson.topics.find((t) => t.includes(tense))!
    }
    if (book.subject === '语文' && section.length === 1 && content.includes('《' + section + '》')) {
      score += 15
      clues.push('《' + section + '》')
      anchor = true
    }
    for (const k of keys) {
      const t = k.token
      if (!s.includes(t) || used.some((x) => x.includes(t))) continue
      if (k.latin && !vocab.has(t) && !k.text.includes(' ')) continue
      if (t === '方差' && s.includes('平方差')) continue
      if (t === '方程' && s.includes('化学方程式')) continue
      const n = frequency.get(t) || 1
      const weight = k.kind === 'chapter' ? 2 : k.kind === 'section' ? 5 : k.kind === 'topic' ? 4 : 3
      const strength = weight + Math.min(7, Math.max(0, t.length - 2) * 2) + (n === 1 ? 2 : n > 5 ? -2 : 0)
      score += Math.max(1, strength)
      if (
        /^(方差|众数|中位数|因式分解法|数轴|绝对值|凸透镜|动滑轮|细胞核|光合作用|呼吸作用)$/.test(t) &&
        k.kind !== 'chapter'
      )
        score += 4
      if (k.kind !== 'chapter' && n <= 3 && (t.length >= 3 || k.kind === 'topic' || k.kind === 'section'))
        anchor = true
      if (!topic && (k.kind === 'topic' || (k.kind === 'section' && lesson.topics.includes(k.text))))
        topic = k.text
      used.push(t)
      clues.push(k.text)
      if (used.length === 5) break
    }
    // An incidental term from the lesson body is never enough on its own.
    const support = context.filter(
      (word) =>
        (/[a-z]/.test(word) ? vocab.has(word) : s.includes(word)) && !used.some((u) => u.includes(word)),
    )
    if (
      support.length >= 2 ||
      (score && support.length) ||
      support.some((w) => w.length >= 3 && /[一-龥]/.test(w))
    ) {
      score += Math.min(
        8,
        support.reduce((n, w) => n + (w.length >= 3 ? 3 : 2), 0),
      )
      clues.push(...support.slice(0, 2))
    }
    if (!score) continue
    if (used.length === 0 && !anchor && support.length < 2 && !tense && book.grade !== q.grade) continue
    if (/单元思考与行动|活动课|跨学科主题学习/.test(lesson.section)) score -= 2
    if (
      !formula &&
      !signal &&
      book.subject === '语文' &&
      used.length &&
      used[0].length <= 2 &&
      !content.includes('《' + section + '》') &&
      used.length < 2
    )
      anchor = false
    if (
      !formula &&
      !signal &&
      book.subject === '英语' &&
      used.length === 1 &&
      /^(?:themost|haveTo|howmany|howmuch|getto|goingto|thereis|thereare|usedto|couldyouplease|mustbe|canbe|madeof|madein|mightbe|whatTime|whatcolour)$/i.test(
        used[0],
      )
    )
      anchor = false
    if (
      anySubject &&
      !formula &&
      !signal &&
      used.length === 1 &&
      keys.find((k) => k.token === used[0])?.kind === 'word' &&
      score < 12
    )
      anchor = false
    if (!topic && book.subject === '语文') {
      const link = lesson.topics.find((t) =>
        [
          '修辞',
          '对比',
          '景物',
          '描写',
          '抒情',
          '写景',
          '意象',
          '人物',
          '象征',
          '语言',
          '叙事',
          '比喻',
          '拟人',
          '文言',
          '论证',
          '说明',
          '朗读',
          '词义',
          '手法',
          '情感',
        ].some((w) => s.includes(w) && t.includes(w)),
      )
      if (link) topic = link
    }
    if (!topic) {
      const related = lesson.topics.find((t) => used.some((u) => normal(t).includes(u)))
      topic = related || (lesson.topics.length === 1 ? lesson.topics[0] : '')
    }
    if (!topic) {
      const related = lesson.topics.find((t) => normal(t).replace(/的/g, '') === used[0]?.replace(/的/g, ''))
      topic = related || section
    }
    const priority =
      (q.grade === book.grade ? 1.5 : 0) +
      (q.term && q.term === semester(book) ? 1 : 0) +
      (q.subject === book.subject ? 0.25 : 0)
    results.push({
      book,
      lesson,
      topic,
      score: score + priority,
      clues: [...new Set(clues)].slice(0, 4),
      auto: anchor && score >= 9,
    })
  }
  results.sort(
    (a, b) =>
      b.score - a.score || Number(a.book.revision === '较早版本') - Number(b.book.revision === '较早版本'),
  )
  const first = results[0]
  if (first) {
    const second = results[1]
    if (second && first.score - second.score < 3) first.auto = false
    // A chapter name alone does not distinguish editions with overlapping curricula.
    if (
      !q.term &&
      first.book.subject === '数学' &&
      /反比例函数|双曲线|y=[0-9ka-]+\/x/.test(s) &&
      results.some(
        (r) =>
          r.book.revision !== first.book.revision &&
          r.book.subject === '数学' &&
          r.lesson.chapter.includes('反比例函数'),
      )
    )
      first.auto = false
  }
  return results.slice(0, 5).map((x, i) => ({ ...x, auto: i === 0 && x.auto }))
}
