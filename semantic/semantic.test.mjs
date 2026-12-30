import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { searchLessons, closeSemantic, semanticReady } from './index.mjs'
import { hybridRank } from '../src/semantic.ts'
import { rankLessons, references, reference } from '../src/curriculum.ts'
after(closeSemantic)
const q = {
  subject: '物理',
  grade: '八年级',
  content: '小雨站在竖直的穿衣镜前2米处，向镜子走近0.5米。此时她和自己的像相距多少米？',
  term: '',
  edition: '',
  chapter: '',
}
test('本机索引覆盖全部课节，三种相似度与目标课节有效', async () => {
  assert.ok(semanticReady())
  const rows = await searchLessons(q.content)
  assert.equal(rows.length, references.length)
  assert.equal(new Set(rows.map((row) => row[0])).size, rows.length)
  for (const [id, s, d, t, index, weight] of rows) {
    assert.ok(reference(id).lesson.topics[index])
    assert.ok([s, d, t, weight].every(Number.isFinite) && weight >= 0)
  }
  const result = hybridRank(q, true, { rows })
  assert.equal(result[0].lesson.section, '第3节 平面镜成像')
  assert.equal(result[0].auto, true)
  assert.deepEqual(hybridRank({ ...q, grade: '高三' }, false, { rows }), [])
  assert.deepEqual(hybridRank({ ...q, edition: '苏教版' }, false, { rows }), [])
  assert.ok(hybridRank({ ...q, term: '下学期' }, false, { rows }).every((r) => r.book.volume !== '上册'))
})
test('并发题干不会串题，关闭工作进程后可重新加载', async () => {
  const prompt = '平桥村的小伙伴们看戏时并不尽兴，为什么“我”长大后仍然怀念那一夜？'
  const [a, b, c] = await Promise.all([q.content, prompt, q.content].map(searchLessons))
  assert.deepEqual(a, c)
  assert.notDeepEqual(a, b)
  assert.match(
    hybridRank({ ...q, content: prompt, subject: '语文' }, false, { rows: b })[0].lesson.section,
    /社戏/,
  )
  closeSemantic()
  assert.deepEqual(await searchLessons(q.content), a)
})
test('明确版本冲突保留待确认，缺失模型时可回到原有匹配', async () => {
  const input = { ...q, subject: '数学', content: '反比例函数的图象和性质' }
  assert.equal(hybridRank(input, false, { rows: await searchLessons(input.content) })[0].auto, false)
  const saved = process.env.SHITI_SEMANTIC
  try {
    process.env.SHITI_SEMANTIC = 'off'
    await assert.rejects(searchLessons(q.content), /关键词/)
    assert.deepEqual(hybridRank(q, false), rankLessons(q))
  } finally {
    if (saved === undefined) delete process.env.SHITI_SEMANTIC
    else process.env.SHITI_SEMANTIC = saved
  }
})
