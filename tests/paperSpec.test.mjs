import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, day, addDays, empty, plan, record, verify } from '../src/model.ts'
import { batches, defaultOptions, paperFor, paperSpec } from '../src/paperSpec.ts'

const today = day()
const profile = { id: 'student_001', state: empty(), name: '匿名测试', revision: 1 }
const q = {
  ...blank(profile),
  subject: '数学',
  type: '计算题',
  content: 'STEM_ONLY',
  practiceImage: 'PRIVATE_UNUSED_CROP',
  answer: 'ANSWER',
  solution: 'SOLUTION',
  tags: ['TAG'],
  reasons: ['REASON'],
  source: 'SOURCE',
  reflection: 'PRIVATE_REFLECTION',
  originalImage: 'PRIVATE_ORIGINAL',
  wrongAnswer: 'PRIVATE_WRONG',
  history: [{ response: 'PRIVATE_HISTORY' }],
}
const options = defaultOptions(today)
test('首页与快捷学生卷采用同一今日计划，已做题占用限额，不偷偷补入到期题', () => {
  const late = { ...q, id: 'late', next: addDays(today, -1) }
  const done = record({ ...q, id: 'done' }, 4, today)
  const state = { ...empty(), questions: [q, done, late], limit: 2 }
  const daily = plan(state, today)
  assert.deepEqual(daily.due, [late, q])
  assert.deepEqual(batches(daily.queue), [[late]])
  assert.deepEqual(batches(plan({ ...state, limit: 1 }, today).queue), [])
  const qs = Array.from({ length: 175 }, (_, i) => ({ ...q, id: String(i) }))
  const split = batches(qs)
  assert.deepEqual(
    split.map((batch) => batch.length),
    [100, 75],
  )
  assert.deepEqual(split.flat(), qs)
})

test('学生版请求只发送选择的题面，旧版 answers 不能附带答案或批注', () => {
  const spec = paperSpec(
    [q, { ...q, display: 'image', content: 'PRIVATE_OCR', practiceImage: 'CLEAN_CROP' }],
    { ...options, answers: true },
    'student',
  )
  assert.equal(spec.options.answers, false)
  const body = JSON.stringify(spec)
  assert.match(body, /STEM_ONLY.*CLEAN_CROP/)
  assert.doesNotMatch(body, /PRIVATE|student_001|ANSWER|SOLUTION|TAG|SOURCE|REASON/)
  const optional = JSON.stringify(paperSpec([q], { ...options, showTags: true, showSource: true }, 'student'))
  assert.match(optional, /TAG/)
  assert.match(optional, /SOURCE/)
  assert.doesNotMatch(optional, /PRIVATE|ANSWER|SOLUTION|REASON/)
})

test('独立答案省去题面和照片，合订版包含练习区和核对信息，所有版本都剔除原始隐私字段', () => {
  const parent = JSON.stringify(paperSpec([q], { ...options, showSource: true }, 'parent'))
  const combined = JSON.stringify(paperSpec([q], options, 'combined'))
  assert.doesNotMatch(parent, /STEM_ONLY|SOURCE|practiceImage/)
  assert.match(combined, /STEM_ONLY/)
  for (const body of [parent, combined]) {
    assert.doesNotMatch(body, /PRIVATE|student_001/)
    for (const word of ['TAG', 'ANSWER', 'SOLUTION', 'REASON']) assert.ok(body.includes(word))
  }
})

test('同一日同一套卷无论版本只记一份，兼容旧档案，调整顺序与换日分别处理', () => {
  const qs = [blank(profile), blank(profile)].map((q, i) => ({ ...q, content: String(i) }))
  const paper = paperFor([], qs, options, today)
  const legacy = { ...paper, options: { ...options, answers: true } }
  const state = verify({ ...empty(), questions: qs, papers: [legacy] }, profile.id)
  for (const variant of ['parent', 'student', 'combined']) {
    const current = paperFor(state.papers, qs, paperSpec(qs, options, variant).options, today)
    assert.equal(current.id, paper.id)
    assert.deepEqual(
      current.ids,
      qs.map((q) => q.id),
    )
  }
  assert.notEqual(paperFor([paper], qs.toReversed(), options, today).id, paper.id)
  assert.notEqual(paperFor([paper], qs, options, addDays(today, 1)).id, paper.id)
})
