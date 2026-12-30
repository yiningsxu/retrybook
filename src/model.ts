import { validColor, type Color } from './profile.ts'
import { matchCatalog } from './catalog.ts'
export const grades = ['七年级', '八年级', '九年级', '高一', '高二', '高三']
export const subjects = [
  '数学',
  '语文',
  '英语',
  '物理',
  '化学',
  '生物学',
  '历史',
  '地理',
  '人文地理',
  '道德与法治',
  '思想政治',
  '其他',
]
export const editions = ['人教版', '统编版', '北师大版', '苏教版', '沪教版', '外研版']
export const sources = [
  '日常作业',
  '课堂练习',
  '练习册',
  '单元测试',
  '周考',
  '月考',
  '期中考试',
  '期末考试',
  '中考模拟',
  '高考模拟',
  '历年真题',
  '其他',
]
export const reasons = [
  '基础概念不理解',
  '知识点遗忘',
  '公式记忆错误',
  '计算错误',
  '正负号错误',
  '单位换算错误',
  '审题不完整',
  '忽略限制条件',
  '解题方法选择错误',
  '逻辑推理错误',
  '书写或表达不规范',
  '知识迁移困难',
  '时间分配不合理',
  '其他',
]
export const intervals = [1, 3, 7, 14, 30, 60]
export const ratings = ['完全不会', '需要提示才能完成', '独立完成但不熟练', '独立且熟练完成']
export const statuses = ['尚未复习', '需要重点强化', '正在巩固', '基本掌握', '长期复习']
export type Rating = 1 | 2 | 3 | 4
export type Attempt = {
  date: string
  at: string
  rating: Rating
  stage: number
  next: string
  paperId?: string
  response?: string
}
export type Question = {
  id: string
  studentId: string
  wrongDate: string
  createdAt: string
  grade: string
  term: string
  region: string
  subject: string
  edition: string
  chapter: string
  lessonId?: string
  matchedPdfPage?: number
  lessonTags?: string[]
  type: string
  source: string
  content: string
  originalImage: string
  practiceImage: string
  display: 'text' | 'image' | 'both'
  wrongAnswer: string
  answer: string
  solution: string
  tags: string[]
  reasons: string[]
  reflection: string
  difficulty: string
  stage: number
  next: string
  history: Attempt[]
}
export type Options = {
  title: string
  space: 'small' | 'medium' | 'large'
  showTags: boolean
  showSource: boolean
  answers: boolean
}
export type Paper = { id: string; createdAt: string; ids: string[]; options: Options }
export type State = {
  version: 1
  color?: Color
  grade: string
  region: string
  edition: string
  limit: number
  reminder: string
  enabled: boolean
  questions: Question[]
  papers: Paper[]
}
export type Student = { id: string; name: string; revision: number; username?: string | null }
export type Profile = Student & { state: State }
export type Session = { user: { username: string; role: 'owner' | 'student' } | null; students: Student[] }
export function empty(): State {
  return {
    version: 1,
    grade: '七年级',
    region: '',
    edition: '',
    limit: 20,
    reminder: '19:30',
    enabled: true,
    questions: [],
    papers: [],
  }
}
export const uid = () =>
  crypto.randomUUID?.() ||
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
export const day = (d = new Date()) => new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 10)
export const clock = (d = new Date()) => new Date(d.getTime() + 8 * 3600000).toISOString().slice(11, 16)
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(date + 'T00:00:00Z') + 86400000 * n).toISOString().slice(0, 10)
export function cn(date: string, year = false) {
  const [y, m, d] = date.split('-')
  return (year ? y + '年' : '') + Number(m) + '月' + Number(d) + '日'
}
export function blank(p: Profile): Question {
  return {
    id: uid(),
    studentId: p.id,
    wrongDate: day(),
    createdAt: new Date().toISOString(),
    grade: p.state.grade,
    term: '',
    region: p.state.region,
    subject: '数学',
    edition: p.state.edition,
    chapter: '',
    type: '',
    source: '日常作业',
    content: '',
    originalImage: '',
    practiceImage: '',
    display: 'text',
    wrongAnswer: '',
    answer: '',
    solution: '',
    tags: [],
    reasons: [],
    reflection: '',
    difficulty: '中等',
    stage: 0,
    next: day(),
    history: [],
  }
}
export function schedule(q: Question, rating: Rating, date: string) {
  let stage = q.stage,
    wait = 1
  if (rating === 1) stage = 0
  if (rating === 2) {
    stage = Math.max(0, stage - 1)
    wait = intervals[Math.max(0, stage - 1)]
  }
  if (rating === 3) wait = intervals[Math.max(0, stage - 1)]
  if (rating === 4) {
    stage = Math.min(6, stage + 1)
    wait = intervals[stage - 1]
  }
  return { stage, next: addDays(date, wait) }
}
export function record(
  q: Question,
  rating: Rating,
  date: string,
  paperId?: string,
  response?: string,
): Question {
  const s = schedule(q, rating, date)
  return {
    ...q,
    ...s,
    history: [...q.history, { ...s, rating, date, at: new Date().toISOString(), paperId, response }],
  }
}
export function status(q: Question) {
  if (!q.history.length) return statuses[0]
  if (q.history.at(-1)!.rating <= 2) return statuses[1]
  return statuses[q.stage >= 5 ? 4 : q.stage >= 3 ? 3 : 2]
}
export const repeat = (q: Question) => q.history.length >= 2 && q.history.slice(-2).every((h) => h.rating < 3)
export function plan(s: State, date: string) {
  const done = s.questions.filter((q) => q.history.some((h) => h.date === date)).length
  const due = s.questions
    .filter((q) => q.next <= date)
    .sort(
      (a, b) =>
        Number(b.next < date) - Number(a.next < date) ||
        Number(repeat(b)) - Number(repeat(a)) ||
        a.next.localeCompare(b.next) ||
        a.createdAt.localeCompare(b.createdAt),
    )
  return { done, due, queue: due.slice(0, Math.max(0, s.limit - done)) }
}
export function calendar(date: string) {
  const start = new Date(date.slice(0, 7) + '-01T00:00:00Z')
  const n = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate()
  const offset = (start.getUTCDay() + 6) % 7
  return Array.from({ length: Math.ceil((n + offset) / 7) * 7 }, (_, i) =>
    addDays(date.slice(0, 7) + '-01', i - offset),
  )
}
export function ics(time: string, date: string, id: string) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const start =
    new Date(date + 'T' + time + ':00+08:00').toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Shiti//Review//ZH',
    'BEGIN:VEVENT',
    'UID:review-' + id + '@shiti.local',
    'DTSTAMP:' + stamp,
    'DTSTART:' + start,
    'DURATION:PT20M',
    'RRULE:FREQ=DAILY',
    'SUMMARY:拾题 · 每日错题复习',
    'BEGIN:VALARM',
    'TRIGGER:PT0M',
    'ACTION:DISPLAY',
    'DESCRIPTION:打开拾题查看今日任务',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}
// General concepts only. No chapter mappings or textbook ordering are inferred.
const rules: Record<string, [RegExp, string][]> = {
  数学: [
    [/一元二次方程|(?:[a-z]\s*(?:²|\^\{?2\}?).{0,32}=)/i, '数与代数 / 方程与不等式 / 一元二次方程'],
    [/一元一次方程|解方程.{0,12}\d?x\s*[+\-−]\s*\d+\s*=/i, '数与代数 / 方程与不等式 / 一元一次方程'],
    [/勾股|直角三角形.{0,20}(斜边|直角边)/, '图形与几何 / 勾股定理'],
    [/三角形|△|\\triangle/, '图形与几何 / 三角形'],
    [/二次函数|抛物线/, '函数 / 二次函数'],
    [/一次函数/, '函数 / 一次函数'],
    [/等差数列/, '数列 / 等差数列'],
    [/判别式/, '一元二次方程 / 根的判别式'],
    [/因式分解/, '数与代数 / 因式分解'],
    [/概率/, '统计与概率 / 概率'],
    [/导数|求导/, '导数及其应用'],
  ],
  英语: [
    [/usually|every day|一般现在时/i, '语法 / 一般现在时'],
    [/yesterday|last (week|year)|ago\b|一般过去时/i, '语法 / 一般过去时'],
    [/since |现在完成时/i, '语法 / 现在完成时'],
    [/被动语态/, '语法 / 被动语态'],
    [/定语从句/, '语法 / 定语从句'],
    [/阅读理解|read the (passage|text)/i, '阅读理解'],
  ],
  物理: [
    [/匀速直线运动|求.{0,8}速度/, '运动 / 速度'],
    [/电阻|电流|欧姆定律/, '电学 / 电流、电压与电阻'],
    [/摩擦力/, '力学 / 摩擦力'],
    [/浮力/, '力学 / 浮力'],
    [/光的折射/, '光学 / 光的折射'],
  ],
  道德与法治: [
    [/宪法/, '法治 / 宪法'],
    [/人格尊严/, '人格尊严权'],
  ],
  思想政治: [
    [/价值规律/, '经济 / 价值规律'],
    [/唯物辩证法/, '哲学 / 唯物辩证法'],
  ],
  语文: [
    [/修辞/, '语言运用 / 修辞手法'],
    [/病句/, '语言运用 / 病句'],
    [/文言文/, '文言文阅读'],
  ],
  化学: [
    [/化学方程式/, '化学方程式'],
    [/酸碱|pH/, '酸碱性'],
  ],
  地理: [[/经纬|经度|纬度/, '地球与地图 / 经纬网']],
  生物学: [
    [/光合作用/, '光合作用'],
    [/细胞分裂/, '细胞分裂'],
  ],
  历史: [[/辛亥革命/, '中国近代史 / 辛亥革命']],
}
export function recommend(q: Question, qs: Question[]) {
  const result = new Set<string>(matchCatalog(q))
  if (!q.content.trim()) return []
  for (const [rule, tag] of Object.hasOwn(rules, q.subject) ? rules[q.subject] : [])
    if (rule.test(q.content)) result.add(tag)
  for (const prev of qs) {
    if (
      prev.id === q.id ||
      prev.subject !== q.subject ||
      prev.grade !== q.grade ||
      prev.edition !== q.edition
    )
      continue
    for (const tag of prev.tags) {
      const leaf = tag.split('/').at(-1)!.trim()
      if (leaf.length > 1 && q.content.includes(leaf)) result.add(tag)
    }
  }
  return [...result].filter((t) => !q.tags.includes(t)).slice(0, 5)
}
export function verify(data: unknown, id: string): State {
  const s = data as State
  const fail = () => {
    throw new Error('档案格式不正确或版本不兼容，原数据未更改。')
  }
  const strings = (xs: unknown) => Array.isArray(xs) && xs.every((x) => typeof x === 'string')
  const valid = (date: string) =>
    typeof date === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    addDays(date, 0) === date
  const timestamp = (ts: string) => typeof ts === 'string' && Number.isFinite(Date.parse(ts))
  const image = (v: string) => !v || /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(v)
  if (
    !s ||
    s.version !== 1 ||
    (s.color !== undefined && !validColor(s.color)) ||
    !grades.includes(s.grade) ||
    !strings([s.edition, s.region]) ||
    !Number.isInteger(s.limit) ||
    s.limit < 1 ||
    s.limit > 200 ||
    typeof s.enabled !== 'boolean' ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.reminder) ||
    !Array.isArray(s.questions) ||
    !Array.isArray(s.papers)
  )
    fail()
  const ids = new Set<string>()
  for (const q of s.questions) {
    if (
      !q ||
      !strings([
        q.id,
        q.content,
        q.subject,
        q.grade,
        q.term,
        q.region,
        q.edition,
        q.chapter,
        q.type,
        q.source,
        q.originalImage,
        q.practiceImage,
        q.wrongAnswer,
        q.answer,
        q.solution,
        q.reflection,
        q.difficulty,
      ]) ||
      !q.id ||
      !grades.includes(q.grade) ||
      !subjects.includes(q.subject) ||
      ids.has(q.id) ||
      !image(q.originalImage) ||
      !image(q.practiceImage) ||
      !(q.content.trim() || q.practiceImage) ||
      !['text', 'image', 'both'].includes(q.display) ||
      !strings(q.tags) ||
      (q.lessonId !== undefined && (typeof q.lessonId !== 'string' || !/^[a-f0-9]{16}$/.test(q.lessonId))) ||
      (q.matchedPdfPage!==undefined&&(!q.lessonId||!Number.isInteger(q.matchedPdfPage)||q.matchedPdfPage<1||q.matchedPdfPage>10000))||
      (q.lessonTags !== undefined &&
        (!strings(q.lessonTags) || q.lessonTags.some((t) => !q.tags.includes(t)))) ||
      !strings(q.reasons) ||
      !valid(q.wrongDate) ||
      !valid(q.next) ||
      !timestamp(q.createdAt) ||
      !Number.isInteger(q.stage) ||
      q.stage < 0 ||
      q.stage > 6 ||
      !Array.isArray(q.history) ||
      q.history.some(
        (h) =>
          !h ||
          !valid(h.date) ||
          !valid(h.next) ||
          !timestamp(h.at) ||
          ![1, 2, 3, 4].includes(h.rating) ||
          typeof (h.response ?? '') !== 'string',
      )
    )
      fail()
    ids.add(q.id)
    q.studentId = id
  }
  for (const paper of s.papers)
    if (
      !paper ||
      typeof paper.id !== 'string' ||
      !strings(paper.ids) ||
      paper.ids.length < 1 ||
      paper.ids.length > 100 ||
      new Set(paper.ids).size !== paper.ids.length ||
      !timestamp(paper.createdAt) ||
      typeof paper.options?.title !== 'string' ||
      !['small', 'medium', 'large'].includes(paper.options.space) ||
      ['answers', 'showTags', 'showSource'].some(
        (k) => typeof paper.options[k as keyof Options] !== 'boolean',
      )
    )
      fail()
  return s
}
