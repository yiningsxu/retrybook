import { normal, rankLessons, reference, semester } from './curriculum.ts'
import { hybridRank as v12, type RankedLesson as Prior } from './semantic_v12.ts'
import type { Question } from './model.ts'

type Evidence = {
  cross?: number
  tags?: number[]
  source?: [matches: number, coverage: number, page: number]
}
export type VectorRow = [
  id: string,
  summary: number,
  passage: number,
  concept: number,
  index: number,
  weight: number,
  gap?: number,
  detail?: Evidence,
]
export type Similarity = { rows: VectorRow[] }
export type RankedLesson = Prior & { sourcePage?: number }
type Prompt = Pick<Question, 'subject' | 'grade' | 'content' | 'term' | 'edition' | 'chapter'>
const clip = (x: number, l: number, h: number) => Math.max(l, Math.min(h, x))
const gradeEligible = (g: string) => !g.startsWith('高')
const asLegacy = (semantic: Similarity) => ({
  rows: semantic.rows.map((row) => row.slice(0, 7) as import('./semantic_v12.ts').VectorRow),
})

// Topic selection is restricted to the matched lesson. Neither a page match nor a high
// chapter score implies that a particular one of several neighbouring concepts was tested.
function conceptOf(text: string, topics: string[], preferred: string | undefined, row: VectorRow) {
  if (topics.length === 1) return { topic: topics[0], needsTopicCheck: false }
  const [, , , cosine, index, , margin = 0, details] = row
  const logits = details?.tags
  const strongest = logits ? Math.max(...logits) : 0
  const choices = topics
    .map((topic, i) => {
      const token = normal(topic)
      const named = text.includes(token) && token.length >= 2
      const literal = named ? Math.min(2.6, token.length * 0.45) : 0
      const explicit = topic === preferred ? 1.65 : 0
      const dense = i === index ? 0.62 + Math.min(0.9, margin * 6) : 0
      const verification = logits?.length === topics.length ? 0.36 * clip(logits[i] - strongest, -7, 0) : 0
      const affinity =
        token.length < 3
          ? 0
          : Math.max(
              0,
              ...token
                .split(/[和与、的（）]/)
                .map((x) => (x.length >= 2 && text.includes(x) ? Math.min(x.length * 0.15, 0.75) : 0)),
            )
      return {
        topic,
        index: i,
        score: literal + explicit + dense + verification + affinity,
        direct: named || explicit > 0,
      }
    })
    .sort((a, b) => b.score - a.score)
  const first = choices[0]
  const agreement = logits && first.index === index && strongest === logits[first.index]
  const decisive =
    first.direct ||
    (first.score - choices[1].score >= 0.7 && (agreement || (cosine >= 0.2 && margin >= 0.02)))
  return { topic: first.topic, needsTopicCheck: !decisive }
}

export function hybridRank(q: Prompt, anySubject: boolean, semantic?: Similarity): RankedLesson[] {
  const text = normal(q.content.slice(0, 6000))
  if (!semantic?.rows?.length || !gradeEligible(q.grade) || text.length < 4) return v12(q, anySubject)
  const previous = v12(q, anySubject, asLegacy(semantic))
  if (!semantic.rows.some((row) => row[7]?.cross != null || row[7]?.source)) return previous
  if (
    /^(?:答题|选择|试题|例题|请|注意|正确|题目|答案|作答|题干|根据|的|在|是|什么|下列|叙述|按要求|下图|如图|所示|阴影|部分|完成|空白处|内容|合理|填空|结果|要求|有误|各题|选项|中|面积|求|计算|[0-9，:；。、？（）()])+$/u.test(
      text,
    )
  )
    return previous
  const rules = new Map(rankLessons(q, anySubject).map((r) => [r.lesson.id, r]))
  const candidates = []
  const english =
    (q.content.match(/[a-z]{3,}/gi)?.length || 0) >= 5 && (q.content.match(/[一-龥]/g)?.length || 0) < 13
  for (const row of semantic.rows) {
    const [id, summary, passage, concept, , weight, , detail] = row
    const ref = reference(id)
    if (!ref || ![summary, passage, concept, weight].every(Number.isFinite)) continue
    const { book: b, lesson: l } = ref
    if (!anySubject && b.subject !== q.subject) continue
    if (q.edition && q.edition !== b.edition && q.edition !== b.edition + '（' + b.revision + '）') continue
    if (q.term && semester(b) && semester(b) !== q.term) continue
    if (q.chapter && !normal(l.chapter + ' ' + l.section).includes(normal(q.chapter))) continue
    const hit = rules.get(id)
    const cos = 0.3 * summary + 0.45 * passage + 0.25 * concept
    const lexical = cos + 0.15 * Math.log1p(Math.max(0, weight))
    const strong = !!hit?.auto && hit.score >= 19
    const [count, fraction, page] = detail?.source || [0, 0, 0]
    const exact = count >= 3 && fraction >= 0.46 && page >= l.pdf && page <= b.pages
    const partial = count >= 2 && fraction >= 0.19
    if (!hit && !partial && lexical < 0.24) continue
    const confirmed = Number.isFinite(detail?.cross)
    const delta = 0.041 * clip((confirmed ? detail!.cross! : -7) + 5, -4, 7)
    const prior =
      (b.grade === q.grade ? 0.051 : 0) +
      (english && b.subject === '英语' ? 0.09 : 0) +
      (b.subject === q.subject ? 0.003 : 0)
    const rule = hit ? Math.min(hit.score, 16) * 0.01 + (hit.auto ? 0.05 : 0) + (strong ? 0.4 : 0) : 0
    const provenance = exact ? 1.4 + fraction : partial ? 0.28 * fraction + 0.12 : 0
    const score = lexical + delta + prior + rule + provenance
    const clues = hit ? [...hit.clues] : []
    if (exact) clues.unshift('题干与本册 PDF 第 ' + page + ' 页多处文字吻合')
    else if (partial) clues.push('教材连续词组相似')
    if (confirmed && detail!.cross! >= -3.5) clues.push('题干与课节联合评估')
    if (cos >= 0.16) clues.push('课文语义相近')
    if (weight >= 2.0) clues.push('教材用词相近')
    candidates.push({
      ...ref,
      row,
      cos,
      score,
      hit,
      clues: [...new Set(clues)],
      exact,
      partial,
      sourcePage: exact ? page : undefined,
      lexical,
      strong,
      weight,
    })
  }
  candidates.sort(
    (a, b) =>
      b.score - a.score || Number(a.book.revision === '较早版本') - Number(b.book.revision === '较早版本'),
  )
  const winner = candidates[0]
  if (!winner || winner.score < 0.38) return previous
  const next = candidates[1]
  const margin = winner.score - (next?.score ?? 0.28)
  const agreed = winner.lesson.id === previous[0]?.lesson.id
  const priorAuto = !!previous[0]?.auto
  const unique = winner.exact && !next?.exact
  const differentEdition =
    !q.term &&
    previous.some(
      (r) =>
        r.book.subject === winner.book.subject &&
        r.book.revision !== winner.book.revision &&
        ((r.lesson.chapter.includes('反比例函数') && winner.lesson.chapter.includes('反比例函数')) ||
          r.topic === winner.hit?.topic),
    )
  const oldAmbiguity =
    !priorAuto &&
    !!previous[1] &&
    previous[0].book.revision !== previous[1].book.revision &&
    previous[0].book.subject === previous[1].book.subject
  const certainty = winner.strong || winner.exact || (margin >= 0.045 && winner.lexical >= 0.25)
  const accepted =
    unique ||
    (agreed && priorAuto && certainty) ||
    (!differentEdition &&
      !oldAmbiguity &&
      margin >= 0.12 &&
      winner.score >= 0.57 &&
      winner.lexical >= 0.3 &&
      (winner.partial ||
        (winner.weight >= 2.4 && winner.cos >= 0.13) ||
        (winner.cos >= 0.32 && winner.weight >= 1)))
  return candidates.slice(0, 5).map(({ book, lesson, clues, row, hit, sourcePage, score }, i) => ({
    book,
    lesson,
    clues,
    sourcePage,
    score,
    auto: i === 0 && accepted,
    ...conceptOf(text, lesson.topics, hit?.topic, row),
  }))
}
