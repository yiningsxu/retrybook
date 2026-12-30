// Run once for baseline, then only as a documented regression check. No student records.
import oldCases from '../knowledge/blind.json' with { type: 'json' }
import freshCases from '../knowledge/final-eval.json' with { type: 'json' }
const fresh = process.argv.includes('--final')
const questions = fresh ? freshCases : oldCases
import { references, rankLessons } from '../src/curriculum.ts'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
await mkdir('test-results', { recursive: true })
assert.equal(questions.length, 30)
for (const unrestricted of [false, true]) {
  const results = []
  for (const [subject, grade, content, id, page] of questions) {
    const target = references.find(
      (r) => r.book.id === id && r.lesson.page === page && r.book.subject === subject,
    )
    assert.ok(target)
    const hits = rankLessons(
      { subject: unrestricted ? '数学' : subject, grade, content, term: '', chapter: '', edition: '' },
      unrestricted,
    )
    const at = hits.findIndex((h) => h.lesson.id === target.lesson.id)
    const first = hits[0]
    results.push({
      subject,
      grade,
      expected: id + ' p.' + page,
      first: first ? first.book.id + ' p.' + first.lesson.page : null,
      rank: at < 0 ? null : at + 1,
      auto: !!first?.auto,
    })
  }
  const label = unrestricted ? 'infer' : 'specified'
  const count = (fn) => results.filter(fn).length
  const summary = {
    total: results.length,
    top1: count((r) => r.rank === 1),
    top3: count((r) => r.rank && r.rank <= 3),
    auto: count((r) => r.auto),
    autoCorrect: count((r) => r.auto && r.rank === 1),
    pending: count((r) => !r.auto),
  }
  console.log(label, summary)
  console.table(
    [...new Set(results.map((r) => r.subject))].map((subject) => ({
      subject,
      first: count((r) => r.subject === subject && r.rank === 1),
      autoCorrect: count((r) => r.subject === subject && r.auto && r.rank === 1),
      autoWrong: count((r) => r.subject === subject && r.auto && r.rank !== 1),
    })),
  )
  await writeFile(
    'test-results/knowledge-' + (fresh ? 'final-' : '') + label + '.json',
    JSON.stringify({ summary, results }, null, 2),
  )
}
