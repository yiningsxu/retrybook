import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  day,
  addDays,
  blank,
  calendar,
  clock,
  empty,
  ics,
  plan,
  recommend,
  record,
  schedule,
  verify,
} from '../src/model.ts'
const now = '2026-12-30'
const profile = { id: 'a', state: empty(), name: '同学', revision: 1 }
test('北京时间日界线、闰日和每日 ICS 的 UTC 时刻', () => {
  const at = new Date('2026-12-31T16:00:00.000Z')
  assert.equal(day(at), '2027-01-01')
  assert.equal(clock(at), '00:00')
  assert.equal(addDays('2028-02-28', 1), '2028-02-29')
  assert.equal(calendar('2028-02').length % 7, 0)
  assert.match(ics('19:30', now, 'a'), /DTSTART:20261230T113000Z\r\nDURATION:PT20M\r\nRRULE:FREQ=DAILY/)
})
test('当天订正，六阶段，60 天封顶，历史全部保留', () => {
  let q = blank(profile)
  assert.equal(q.next, day())
  const dates = []
  for (const wait of [1, 3, 7, 14, 30, 60, 60]) {
    const from = q.next
    q = record(q, 4, from)
    dates.push(from)
    assert.equal(q.next, addDays(from, wait))
  }
  assert.deepEqual(
    q.history.map((h) => h.date),
    dates,
  )
  assert.equal(q.stage, 6)
})
test('第四阶段的四种评分产生 1、7、14、30 天间隔，阶段分别为 0、3、4、5', () => {
  const q = { ...blank(profile), stage: 4 }
  for (const [i, wait] of [1, 7, 14, 30].entries()) {
    assert.deepEqual(schedule(q, i + 1, now), { next: addDays(now, wait), stage: [0, 3, 4, 5][i] })
  }
})
test('补录当天订正，每日上限、逾期、连续出错、顺延和已做去重', () => {
  const q = { ...blank(profile), wrongDate: '2021-01-01', next: now }
  const late = { ...q, id: 'b', next: '2026-12-29' }
  const hard = { ...q, id: 'c', history: [{ rating: 2 }, { rating: 1 }] }
  const done = record(record({ ...q, id: 'd' }, 4, now), 1, now)
  const s = { ...empty(), questions: [q, hard, late, done], limit: 3 }
  assert.deepEqual(plan(s, now).queue, [late, hard])
  assert.equal(plan(s, now).done, 1)
  assert.equal(plan(s, addDays(now, 1)).due.length, 4)
})
test('知识点有依据才推荐，复用同科同年级同版本的确认记录，保留空错因', () => {
  const q = { ...blank(profile), content: '已知一元二次方程' }
  assert.ok(recommend(q, [])[0].endsWith('一元二次方程'))
  const a = { ...q, content: '完全平方公式' }
  const prev = { ...q, id: 'z', tags: ['完全平方公式'] }
  assert.deepEqual(recommend(a, [prev]), ['完全平方公式'])
  assert.deepEqual(recommend(a, [{ ...prev, grade: '高一' }]), [])
  assert.deepEqual(a.reasons, [])
})
test('拒绝损坏备份和外部图片，导入后关联当前档案', () => {
  const q = { ...blank(profile), content: 'test' }
  assert.equal(verify({ ...empty(), questions: [q] }, 'b').questions[0].studentId, 'b')
  assert.throws(() => verify({ ...empty(), questions: [q, q] }, 'c'))
  assert.throws(() =>
    verify({ ...empty(), questions: [{ ...q, practiceImage: 'https://example.org' }] }, 'c'),
  )
})
test('示例映射测试仅使用人工构造的标识，避免跨版本、跨学期和无依据的教材推荐', async () => {
  const { matchCatalog } = await import('../src/catalog.ts')
  const q = { grade: 'g', term: 't', subject: 's', chapter: 'c', edition: 'e', region: 'r', content: 'token' }
  const entries = [{ ...q, reference: 'test-fixture', keywords: ['token'], topic: 'a' }]
  assert.deepEqual(matchCatalog(q, entries), ['a'])
  for (const key of ['grade', 'term', 'subject', 'chapter', 'edition', 'region', 'content'])
    assert.deepEqual(matchCatalog({ ...q, [key]: 'x' }, entries), [])
  assert.deepEqual(matchCatalog(q, [{ ...entries[0], reference: '' }]), [])
  assert.deepEqual(matchCatalog(q), [])
})
