import assert from 'node:assert/strict'
import fs from 'node:fs'
import { references, rankLessons } from '../src/curriculum.ts'
const groups = ['languages', 'humanities', 'science']
for (const group of groups) {
  const list = JSON.parse(fs.readFileSync(new URL('../knowledge/' + group + '-cases.json', import.meta.url)))
  const summary = {}
  for (const [subject, grade, content, id, page] of list) {
    const expected = references.find(
      (r) => r.book.id === id && r.lesson.page === page && r.book.subject === subject,
    )
    assert.ok(expected, content)
    const target = expected.lesson.id
    const hits = rankLessons({ subject, grade, content, edition: '', chapter: '', term: '' })
    const first = hits[0]
    const at = hits.findIndex((h) => h.lesson.id === target)
    const row = (summary[subject] ??= { n: 0, first: 0, top3: 0, auto: 0, autoCorrect: 0 })
    row.n++
    if (at === 0) row.first++
    if (at >= 0 && at < 3) row.top3++
    if (first?.auto) {
      row.auto++
      if (at === 0) row.autoCorrect++
    }
    if (at !== 0)
      console.log(
        subject,
        content.slice(0, 50),
        '期望',
        id,
        page,
        expected.lesson.section,
        '实际',
        first?.auto ? '自动' : '待确认',
        first?.lesson.section,
        first?.clues,
        '位次',
        at + 1,
      )
  }
  console.table(summary)
}
