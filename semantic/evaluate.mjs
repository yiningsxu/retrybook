// Paired evaluation on the same synthetic typed prompts. No lesson identifiers reach the matcher.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { rankLessons, references } from '../src/curriculum.ts'
import { hybridRank } from '../src/semantic.ts'
import { searchLessons, closeSemantic } from './index.mjs'
const base = new URL('../', import.meta.url)
const held = process.argv.includes('--holdout')
const read = async (name) => readFile(new URL(name, base))
const hash = (x) => createHash('sha256').update(x).digest('hex')
const separate = process.argv.includes('--topics')
const data = await read(
  separate
    ? 'knowledge/upgrade-topic-check.json'
    : held
      ? 'knowledge/upgrade-holdout.json'
      : 'knowledge/final-eval.json',
)
const cases = JSON.parse(data)
const tagFile = held ? await read('knowledge/upgrade-holdout-tags.json') : null
const tags = separate ? cases.map((row) => row[5]) : tagFile ? JSON.parse(tagFile) : []
if (separate) {
 assert.equal(hash(data),'fdeb9f93a36bfad9a448a88995ca3bb1645abe1cee49bf559323134eadb6014b')
 assert.equal(cases.length,30)
 const prior=[]
 for(const name of ['languages-cases','humanities-cases','science-cases','blind','final-eval','upgrade-holdout'])prior.push(...JSON.parse(await read('knowledge/'+name+'.json')))
 assert.equal(new Set(cases.map(r=>r[3]+':'+r[4])).size,30)
 for(const c of cases)assert.ok(c[5]?.length&&!prior.find(r=>r[3]===c[3]&&r[4]===c[4]||r[2]===c[2]))
}
if (held) {
  assert.equal(hash(data), 'e269ccbd49013ce0f5c34e9da02880842118ff8f177bac45abbd73d177971444')
  assert.equal(cases.length, 60)
  assert.equal(hash(tagFile), 'd87a4b3de9838a750bd110a3ffae377496485fa11a9ac8595fd08d9936b1ec9b')
  assert.equal(tags.length, 60)
  const prior = []
  for (const name of ['languages-cases', 'humanities-cases', 'science-cases', 'blind', 'final-eval'])
    prior.push(...JSON.parse(await read('knowledge/' + name + '.json')))
  assert.equal(new Set(cases.map((r) => r[3] + ':' + r[4])).size, 60)
  for (const c of cases) assert.ok(!prior.find((r) => (r[3] === c[3] && r[4] === c[4]) || r[2] === c[2]))
}
const matches = [],
  latencies = []
function info(hits, id) {
  const rank = hits.findIndex((r) => r.lesson.id === id)
  return {
    rank: rank === -1 ? null : rank + 1,
    first: hits[0]?.lesson.id || null,
    auto: hits[0]?.auto === true,
    topic: hits[0]?.topic || null,
    needsTopicCheck: !!hits[0]?.needsTopicCheck,
  }
}
try {
  for (const [i, [subject, grade, text, b, page]] of cases.entries()) {
    const ground = references.find(
      (r) => r.book.id === b && r.book.subject === subject && r.lesson.page === page,
    )
    assert.ok(ground)
    if (held || separate) assert.ok(tags[i].every((t) => ground.lesson.topics.includes(t)))
    const start = performance.now()
    const rows = await searchLessons(text)
    latencies.push(Math.round(performance.now() - start))
    assert.equal(rows.length, 942)
    for (const multi of [false, true]) {
      const q = {
        subject: multi ? '数学' : subject,
        grade,
        content: text,
        term: '',
        edition: '',
        chapter: '',
      }
      const id = ground.lesson.id
      matches.push({
        subject,
        i,
        multi,
        id,
        before: info(rankLessons(q, multi), id),
        after: info(hybridRank(q, multi, { rows }), id),
      })
    }
  }
} finally {
  closeSemantic()
}
const scores = []
for (const multi of [false, true]) {
  const rows = matches.filter((r) => r.multi === multi)
  for (const method of ['before', 'after']) {
    const count = (f) => rows.filter((r) => f(r[method])).length
    scores.push({
      subject: multi ? '自动推断' : '指定学科',
      method,
      n: rows.length,
      top1: count((x) => x.rank === 1),
      top3: count((x) => x.rank && x.rank <= 3),
      automatic: count((x) => x.auto),
      correctAuto: count((x) => x.auto && x.rank === 1),
      wrongAuto: count((x) => x.auto && x.rank !== 1),
      pending: count((x) => !x.auto),
      ...(held || separate
        ? {
            tagN: rows.filter((r) => tags[r.i].length).length,
            exactLessonAndTag: rows.filter((r) => r[method].rank === 1 && tags[r.i].includes(r[method].topic))
              .length,
            autoLessonAndTag: rows.filter(
              (r) =>
                r[method].auto &&
                !r[method].needsTopicCheck &&
                r[method].rank === 1 &&
                tags[r.i].includes(r[method].topic),
            ).length,
          }
        : {}),
    })
  }
}
const warm = latencies.slice(1).sort((a, b) => a - b)
const time = {
  cold: latencies[0],
  median: warm[Math.floor(warm.length * 0.5)],
  p95: warm[Math.floor(warm.length * 0.95)],
}
console.table(scores)
console.log('semantic request ms', time)
await mkdir(new URL('test-results/', base), { recursive: true })
await writeFile(
  new URL(
    'test-results/' + (separate ? 'topic-check' : held ? 'holdout' : 'development') + '-semantic.json',
    base,
  ),
  JSON.stringify(
    {
      dataSHA256: hash(data),
      tagsSHA256: tagFile ? hash(tagFile) : undefined,
      rulesSHA256: hash(await read('src/curriculum.ts')),
      hybridSHA256: hash(await read('src/semantic.ts')),
      scores,
      time,
      matches,
    },
    null,
    2,
  ),
)
