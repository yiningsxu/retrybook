import { test } from 'node:test'
import assert from 'node:assert/strict'
import { books, reference, references, rankLessons, semester } from '../src/curriculum.ts'
import { blank, empty, verify } from '../src/model.ts'
const math = { subject: '数学', grade: '七年级', edition: '', term: '', chapter: '' }
const hits = (content, fields = {}) => rankLessons({ ...math, content, ...fields })
const catalogTest = books.length ? test : test.skip

if (!books.length) {
  test('未配置教材也可以手动标记知识点，且不会误报教材关联', () => {
    assert.deepEqual(hits('用配方法解方程 x² + 6x + 5=0'), [])
    assert.deepEqual(references, [])
    const q = { ...blank({ id: 'source', state: empty() }), content: '解方程', tags: ['配方法'] }
    const saved = verify({ ...empty(), questions: [q] }, 'dest').questions[0]
    assert.deepEqual(saved.tags, ['配方法'])
    assert.equal(saved.lessonId, undefined)
  })
}

catalogTest('完整课节索引保持册次、版本、印刷页和 PDF 页一一可查', () => {
  assert.equal(books.length, 45)
  assert.equal(
    books.reduce((n, b) => n + b.pages, 0),
    6674,
  )
  assert.equal(new Set(books.map((b) => b.sha)).size, 45)
  assert.equal(books.filter((b) => !b.grade).length, 2)
  assert.ok(books.filter((b) => !b.grade).every((b) => b.subject === '人文地理'))
  assert.equal(new Set(references.map((r) => r.lesson.id)).size, 942)
  assert.equal(new Set(references.map((r) => r.book.id + '@' + r.lesson.chapter)).size, 280)
  assert.equal(
    references.reduce((n, r) => n + r.lesson.topics.length, 0),
    2348,
  )
  for (const b of books)
    for (const [i, l] of b.lessons.entries()) {
      assert.ok(l.pdf > 0 && l.pdf <= b.pages)
      assert.ok(l.page > 0 && l.page <= l.pdf)
      assert.ok(l.section && l.chapter && l.topics.every((t) => t.trim()))
      assert.equal(reference(l.id).book, b)
      assert.equal(reference(l.id).lesson, l)
      if (i) assert.ok(b.lessons[i - 1].pdf <= l.pdf)
    }
})
catalogTest('识别形式化输入、方程、函数、全等与勾股，跨年级保留课本版本和定位', () => {
  for (const [text, code, topic] of [
    ['解下列一元一次方程：$2x-5=9$', '5.2', '解一元一次方程'],
    ['用代入消元法解方程组', '10.2', '代入消元法'],
    ['求一组数据的中位数', '24.1', '中位数'],
    ['用配方法解方程 x² + 6x + 5=0', '25.2', '配方法'],
    ['解下列一元二次方程 $x^{2}+5x+6=0$', '25.2', '解一元二次方程'],
    ['一元二次方程有两个不等实数根，求参数范围', '25.2', '根的判别式'],
    ['直角三角形两条直角边分别为6和8，求斜边长', '20.1', '勾股定理'],
    ['已知抛物线 y=x²-4x+1，求顶点坐标', '26.2', '抛物线的顶点与对称轴'],
    ['求锐角 A 的余弦值', '28.1', '余弦'],
    ['请证明三角形全等', '14.2', '三角形全等的判定'],
  ]) {
    const h = hits(text)[0]
    assert.ok(h?.auto && h.lesson.section.startsWith(code + ' '), text)
    assert.equal(h.topic, topic)
  }
  assert.deepEqual(hits('求抛物线顶点坐标', { grade: '高一' }), [])
  assert.deepEqual(hits('求抛物线顶点坐标', { edition: '北师大版' }), [])
  assert.deepEqual(hits('解一元二次方程', { subject: '英语' }), [])
})
catalogTest('教材修订冲突、无证据、缺少课节信息时不擅自确定', () => {
  const same = hits('已知反比例函数，图象经过(1,2)，求表达式', { grade: '九年级' })
  assert.ok(same.some((x) => x.book.id === '01-11') && same.some((x) => x.book.id === '01-12'))
  assert.equal(same[0].auto, false)
  for (const [term, book] of [
    ['上学期', '01-11'],
    ['下学期', '01-12'],
  ]) {
    const filtered = hits('反比例函数的图象和性质', { term, grade: '九年级' })
    assert.equal(filtered[0].book.id, book)
    assert.equal(semester(filtered[0].book), term)
  }
  for (const s of [
    '',
    '  ',
    '请选择正确答案',
    '已知如图，求阴影部分的面积。',
    '计算 1 + 2 = ?',
    '按要求完成下列各题',
  ])
    assert.ok(!hits(s)[0]?.auto)
  assert.ok(!hits('It was invented in 1905.', { subject: '英语', grade: '九年级' })[0]?.auto)
})
test('关联元数据随档案导入，旧档案无需迁移，损坏标签被拒绝', () => {
  const q = { ...blank({ id: 'source', state: empty() }), content: '三角形' }
  assert.equal(verify({ ...empty(), questions: [q] }, 'dest').questions[0].id, q.id)
  const lesson = references[0]?.lesson ?? { id: '0123456789abcdef', topics: ['三角形'] }
  const next = { ...q, lessonId: lesson.id, lessonTags: [lesson.topics[0]], tags: [lesson.topics[0]] }
  assert.equal(verify({ ...empty(), questions: [next] }, 'dest').questions[0].lessonId, lesson.id)
  assert.throws(() => verify({ ...empty(), questions: [{ ...next, lessonId: 123 }] }, 'dest'))
  assert.throws(() => verify({ ...empty(), questions: [{ ...next, tags: [] }] }, 'dest'))
})
catalogTest('英语词边界和电路问题不被相似词误导', () => {
  const context = { ...math, content: 'Listen! The girls ___ (sing) now.' }
  assert.equal(rankLessons(context, true)[0].book.subject, '英语')
  assert.ok(
    !rankLessons({ ...context, content: 'What is the cost of a book?' }, true).some(
      (r) => r.book.subject === '数学' && r.auto,
    ),
  )
  assert.equal(
    hits('两条并联支路都测出了电流，请求干路电流。', { subject: '物理' })[0].topic,
    '并联电路的电流规律',
  )
  assert.equal(hits('求平方差公式的展开结果。')[0].topic, '平方差公式')
})
