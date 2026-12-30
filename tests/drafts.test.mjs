import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, empty, day, record } from '../src/model.ts'
import { drafts, putDraft, clearDrafts, clearFamilyDrafts } from '../src/drafts.ts'
import { visits, visit, resetVisits } from '../src/profile.ts'
const a = { id: 'p1', family: false },
  b = { id: 'p2', family: false },
  cloud = { id: 'p1', family: true }
const q = { ...blank({ ...a, state: empty() }), content: '题目 A' }
function fakeStorage() {
  return Object.create({
    getItem(k) {
      return this[k] ?? null
    },
    setItem(k, v) {
      this[k] = v
    },
    removeItem(k) {
      delete this[k]
    },
  })
}
for (const name of ['localStorage', 'sessionStorage'])
  Object.defineProperty(globalThis, name, { configurable: true, value: fakeStorage() })
test('作答草稿不混用本机/家庭或不同学生，也不变更原题', () => {
  assert.ok(putDraft(a, q, '本机'))
  assert.ok(!putDraft(b, q, 'other'))
  assert.equal(drafts(b, [q]).length, 0)
  assert.equal(drafts(cloud, [q]).length, 0)
  assert.equal(q.history.length, 0)
  assert.ok(putDraft(cloud, q, '家庭'))
  assert.equal(drafts(cloud, [q])[0].response, '家庭')
  clearFamilyDrafts()
  assert.equal(drafts(cloud, [q]).length, 0)
  assert.equal(drafts(a, [q])[0].response, '本机')
})
test('修改题目、练习图或评分后不能恢复旧草稿，清空作答不留副本', () => {
  putDraft(a, q, '暂存内容')
  assert.equal(drafts(a, [{ ...q, content: '题目 B' }]).length, 0)
  assert.equal(drafts(a, [{ ...q, practiceImage: '新图' }]).length, 0)
  assert.equal(drafts(a, [record(q, 1, day())]).length, 0)
  assert.equal(drafts(a, [{ ...q, answer: '订正' }]).length, 1)
  assert.ok(putDraft(a, q, ''))
  assert.equal(drafts(a, [q]).length, 0)
  assert.ok(clearDrafts(a))
})
test('切换记录只含授权范围内的 ID 与时间，学生账号不显示切换记录', () => {
  const s = { students: [a, b], user: { role: 'owner', username: 'u' } }
  visit(s, a.id)
  visit(s, b.id)
  assert.deepEqual(
    visits(s).map((x) => x.id),
    ['p2', 'p1'],
  )
  assert.deepEqual(
    visits({ ...s, students: [a] }).map((x) => x.id),
    ['p1'],
  )
  assert.deepEqual(visits({ ...s, user: { role: 'student' } }), [])
  resetVisits(s)
  assert.deepEqual(visits(s), [])
})
