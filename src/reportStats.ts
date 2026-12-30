import { addDays, day, plan, repeat, status, statuses, type State } from './model.ts'

export type Counts = { independent: number; hint: number; mistake: number; total: number }
export type Daily = Map<string, Counts>
export const emptyCounts = (): Counts => ({ independent: 0, hint: 0, mistake: 0, total: 0 })

function add(to: Counts, counts: Counts) {
  to.independent += counts.independent
  to.hint += counts.hint
  to.mistake += counts.mistake
  to.total += counts.total
}
export type PracticeIds = { planned: string[]; extra: string[] }
const emptyPractice = (): PracticeIds => ({ planned: [], extra: [] })
type Topic = Counts &
  PracticeIds & {
    key: string
    subject: string
    tag: string
    questions: number
    latest: string
    levels: Set<string>
    week: Counts & PracticeIds
  }

function topicStatus(t: Topic) {
  if (!t.total) return statuses[0]
  if (t.total < 3) return '数据不足'
  if (t.levels.has(statuses[1])) return statuses[1]
  if (t.levels.has(statuses[0]) || t.levels.has(statuses[2])) return statuses[2]
  return t.levels.has(statuses[3]) ? statuses[3] : statuses[4]
}

function distinct(labels: string[]) {
  return new Set(labels.map((label) => label.trim()).filter(Boolean))
}

const sorted = (counts: Map<string, number>) =>
  Array.from(counts).sort(([a, x], [b, y]) => y - x || a.localeCompare(b, 'zh-CN'))

export function summarize(s: State, today: string) {
  const { queue, due, done } = plan(s, today)
  const dayOfWeek = new Date(today + 'T00:00:00Z').getUTCDay()
  const from = addDays(today, -((dayOfWeek + 6) % 7))
  const week = { from, to: today, reviewed: 0, untagged: 0, ...emptyCounts() }
  const scheduled = new Set(queue.map((q) => q.id))
  const order = new Map(due.map((q, i) => [q.id, i]))
  const compare = (a: string, b: string) => (order.get(a) ?? due.length) - (order.get(b) ?? due.length)
  const days: Daily = new Map()
  const totals = emptyCounts()
  const topics = new Map<string, Topic>()
  const subjects = new Map<string, number>()
  const causes = new Map<string, number>()
  let added = 0,
    recurring = 0,
    withCauses = 0,
    withTags = 0
  for (const q of s.questions) {
    if (day(new Date(q.createdAt)) === today) added++
    if (repeat(q)) recurring++
    const subject = q.subject.trim() || '未分类'
    subjects.set(subject, (subjects.get(subject) || 0) + 1)
    const reasons = distinct(q.reasons)
    if (reasons.size) withCauses++
    for (const label of reasons) causes.set(label, (causes.get(label) || 0) + 1)
    const counts = emptyCounts()
    const recent = emptyCounts()
    let lastThisWeek = ''
    let needsPractice = false
    let latest = ''
    for (const h of q.history) {
      const key = h.rating >= 3 ? 'independent' : h.rating === 2 ? 'hint' : 'mistake'
      counts[key]++
      counts.total++
      if (h.date >= from && h.date <= today) {
        recent[key]++
        recent.total++
        // Same-day attempts are appended in the order the user recorded them.
        if (h.date >= lastThisWeek) {
          lastThisWeek = h.date
          needsPractice = h.rating < 3
        }
      }
      const onDay = days.get(h.date) || emptyCounts()
      onDay[key]++
      onDay.total++
      days.set(h.date, onDay)
      if (h.date > latest) latest = h.date
    }
    add(totals, counts)
    add(week, recent)
    const tags = distinct(q.tags)
    if (recent.total) {
      week.reviewed++
      if (!tags.size) week.untagged++
    }
    if (tags.size) withTags++
    const group = scheduled.has(q.id) ? 'planned' : 'extra'
    for (const tag of tags) {
      const key = JSON.stringify([subject, tag])
      const t = topics.get(key) || {
        ...emptyCounts(),
        ...emptyPractice(),
        week: { ...emptyCounts(), ...emptyPractice() },
        key,
        subject,
        tag,
        questions: 0,
        latest: '',
        levels: new Set<string>(),
      }
      t.questions++
      t[group].push(q.id)
      add(t.week, recent)
      if (needsPractice) t.week[group].push(q.id)
      t.levels.add(status(q))
      if (latest > t.latest) t.latest = latest
      add(t, counts)
      topics.set(key, t)
    }
  }
  for (const t of topics.values()) {
    for (const bucket of [t, t.week]) {
      bucket.planned.sort(compare)
      bucket.extra.sort(compare)
    }
  }
  // All attempts count toward the denominator, but only still-unresolved questions
  // enter a practice set. Keep same-named topics in different subjects separate.
  const priorities = Array.from(topics.values(), (t) => ({
    key: t.key,
    subject: t.subject,
    tag: t.tag,
    ...t.week,
    unresolved: t.week.planned.length + t.week.extra.length,
  }))
    .filter((t) => t.unresolved > 0)
    .sort(
      (a, b) =>
        Number(!!b.planned.length) - Number(!!a.planned.length) ||
        b.unresolved - a.unresolved ||
        b.mistake - a.mistake ||
        b.hint - a.hint ||
        a.key.localeCompare(b.key, 'zh-CN'),
    )
    .slice(0, 3)
  const byTopic = Array.from(topics.values(), (t) => ({ ...t, current: topicStatus(t) })).sort(
    (a, b) =>
      Number(b.current === statuses[1]) - Number(a.current === statuses[1]) ||
      b.mistake - a.mistake ||
      b.hint - a.hint ||
      b.questions - a.questions ||
      a.tag.localeCompare(b.tag, 'zh-CN'),
  )
  return {
    count: s.questions.length,
    added,
    due: due.length,
    planned: queue.length,
    deferred: due.length - queue.length,
    week: { ...week, priorities },
    done,
    recurring,
    totals,
    days,
    withCauses,
    withTags,
    subjects: sorted(subjects),
    causes: sorted(causes),
    byTopic,
  }
}

// 固定完整时间窗，未发生复习的日期也保留在横轴上。
export function trend(days: Daily, today: string, span: 7 | 30 | 90) {
  const step = span === 7 ? 1 : span === 30 ? 5 : 10
  return Array.from({ length: span / step }, (_, i) => {
    const from = addDays(today, 1 - span + i * step)
    const counts = emptyCounts()
    for (let d = 0; d < step; d++) {
      const dayCounts = days.get(addDays(from, d))
      if (dayCounts) add(counts, dayCounts)
    }
    return { from, to: addDays(from, step - 1), ...counts }
  })
}
