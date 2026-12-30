import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, empty, record, statuses } from '../src/model.ts'
import { summarize, trend } from '../src/reportStats.ts'

const today = '2027-01-01'
function question(subject, ratings) {
  let q = {
    ...blank({ id: 'test', state: empty() }),
    subject,
    createdAt: '2026-12-31T16:00:00.000Z',
    wrongDate: '2026-08-15',
    tags: ['标签', ' 标签 '],
    reasons: ['原因', '原因'],
    next: today,
  }
  for (const [date, rating] of ratings) q = record(q, rating, date)
  return q
}

test('空报告保留缺失信息，不生成趋势或掌握结论', () => {
  const r = summarize(empty(), today)
  assert.equal(r.count, 0)
  assert.equal(r.totals.total, 0)
  assert.equal(r.byTopic.length, 0)
  assert.equal(r.days.size, 0)
})

test('按北京时间和题目去重，复习结果按每次计数，区分同名跨学科标签', () => {
  const a = question('数学', [
    ['2026-12-31', 3],
    [today, 4],
    [today, 1],
    [today, 2],
  ])
  const b = question('英语', [])
  const c = { ...question('物理', [[today, 4]]), tags: [], reasons: [], createdAt: '2026-12-31T15:59:59Z' }
  const r = summarize({ ...empty(), questions: [a, b, c] }, today)
  assert.equal(r.added, 2)
  assert.equal(r.due, 1)
  assert.equal(r.done, 2)
  assert.equal(r.recurring, 1)
  assert.deepEqual(r.totals, { total: 5, independent: 3, hint: 1, mistake: 1 })
  assert.equal(r.days.get(today).total, 4)
  assert.deepEqual(r.causes, [['原因', 2]])
  assert.equal(r.withCauses, 2)
  assert.equal(r.byTopic.length, 2)
  assert.equal(r.byTopic[0].current, statuses[1])
  assert.equal(r.byTopic[0].questions, 1)
  assert.equal(r.byTopic[0].total, 4)
  assert.equal(r.byTopic[0].latest, today)
  assert.equal(r.byTopic[1].current, statuses[0])
})

test('跨年趋势不漏计、不重叠，样本不足时不判定知识点掌握', () => {
  const q = question('数学', [
    ['2026-12-25', 4],
    ['2027-01-01', 4],
  ])
  const r = summarize({ ...empty(), questions: [q] }, today)
  assert.equal(r.byTopic[0].current, '数据不足')
  for (const span of [7, 30, 90]) {
    const bins = trend(r.days, today, span)
    assert.equal(bins.at(-1).to, today)
    assert.equal(
      bins.reduce((s, b) => s + b.total, 0),
      span === 7 ? 1 : 2,
    )
  }
})

test('本周按北京时间从周一开始，跨年不重置，最近一次已独立完成的题不再推荐', () => {
  const before = question('数学', [['2026-12-27', 1]])
  const recovered = question('数学', [
    ['2026-12-28', 1],
    [today, 2],
    [today, 3],
  ])
  const struggling = question('数学', [
    ['2026-12-28', 4],
    [today, 2],
  ])
  const r = summarize({ ...empty(), questions: [before, recovered, struggling] }, today)
  assert.equal(r.week.from, '2026-12-28')
  assert.equal(r.week.to, today)
  assert.equal(r.week.reviewed, 2)
  assert.equal(r.week.total, 5)
  assert.equal(r.week.independent, 2)
  assert.equal(r.week.hint, 2)
  assert.equal(r.week.mistake, 1)
  assert.equal(r.week.priorities.length, 1)
  assert.deepEqual(r.week.priorities[0].extra, [struggling.id])
  assert.deepEqual(r.week.priorities[0].planned, [])
  assert.equal(r.week.priorities[0].total, 5)
  assert.equal(r.totals.total, 6)
})

test('今日计划沿用调度顺序，区分顺延和计划外的题目', () => {
  const soon = question('地理', [['2026-12-31', 1]])
  const overdue = question('地理', [['2026-12-29', 1]])
  const repeated = question('地理', [
    ['2026-12-29', 1],
    ['2026-12-30', 2],
  ])
  const done = question('地理', [[today, 4]])
  const state = { ...empty(), questions: [soon, overdue, repeated, done], limit: 3 }
  const r = summarize(state, today)
  assert.equal(r.due, 3)
  assert.equal(r.done, 1)
  assert.equal(r.planned, 2)
  assert.equal(r.deferred, 1)
  assert.deepEqual(r.week.priorities[0].planned, [repeated.id, overdue.id])
  assert.deepEqual(r.week.priorities[0].extra, [soon.id])
  assert.deepEqual(r.byTopic[0].extra, [soon.id, done.id])
  const capped = summarize({ ...state, limit: 1 }, today)
  assert.equal(capped.planned, 0)
  assert.equal(capped.deferred, 3)
  assert.deepEqual(capped.week.priorities[0].planned, [])
  assert.deepEqual(capped.week.priorities[0].extra, [repeated.id, overdue.id, soon.id])
})

test('本周按题去重，多标签不抬高总次数，不同科目的同名标签独立练习', () => {
  const a = {
    ...question('数学', [
      [today, 1],
      [today, 2],
    ]),
    tags: ['标签', ' 标签 ', '第二标签'],
  }
  const b = question('物理', [[today, 1]])
  const c = { ...question('英语', [[today, 1]]), tags: [] }
  const r = summarize({ ...empty(), questions: [a, b, c] }, today)
  assert.equal(r.week.total, 4)
  assert.equal(r.week.reviewed, 3)
  assert.equal(r.week.untagged, 1)
  assert.equal(r.week.priorities.length, 3)
  for (const t of r.week.priorities) {
    assert.equal(t.unresolved, 1)
    assert.deepEqual(t.extra, [t.subject === '数学' ? a.id : b.id])
  }
  assert.deepEqual(summarize({ ...empty(), questions: [c] }, today).week.priorities, [])
  assert.deepEqual(summarize({ ...empty(), questions: [a, b, c] }, '2027-01-04').week.priorities, [])
})

test('本周最多列出三个知识点，先列今天可以按计划练习的项目', () => {
  const todayOnly = ['英语', '物理', '语文', '历史'].map((subject) => question(subject, [[today, 1]]))
  const ready = question('地理', [['2026-12-31', 2]])
  const r = summarize({ ...empty(), questions: [...todayOnly, ready] }, today)
  assert.equal(r.week.priorities.length, 3)
  assert.deepEqual(r.week.priorities[0].planned, [ready.id])
  assert.equal(r.byTopic.length, 5)
})
