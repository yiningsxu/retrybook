import { normal, rankLessons, reference, semester, type Match } from './curriculum.ts'
import type { Question } from './model.ts'

export type VectorRow = [
  id: string,
  summary: number,
  passage: number,
  topic: number,
  topicIndex: number,
  lexical: number,
  topicGap?: number,
]
type Prompt = Pick<Question, 'subject' | 'grade' | 'content' | 'term' | 'edition' | 'chapter'>
export type RankedLesson = Match & { needsTopicCheck?: boolean }
export type Similarity = { rows: VectorRow[] }

// Combine independent local evidence. Similarities are not probabilities.
// Only the site worker reads the local model and index. No user data in that index.
export function hybridRank(q: Prompt, anySubject: boolean, semantic?: Similarity): RankedLesson[] {
  const base = rankLessons(q, anySubject)
  if (!semantic?.rows?.length || q.grade.startsWith('高') || normal(q.content).length < 4) return base
  const rule = new Map(base.map((h) => [h.lesson.id, h]))
  const options = []
  const english = q.content.match(/[a-z]{3,}/gi)?.length || 0
  const longEnglish = english >= 5 && (q.content.match(/[一-龥]/g)?.length || 0) < 13
  for (const [id, summary, passage, concept, index, weight, topicGap = 0] of semantic.rows) {
    const ref = reference(id)
    if (!ref || ![summary, passage, concept, weight].every(Number.isFinite)) continue
    const { book: b, lesson: l } = ref
    if (!anySubject && b.subject !== q.subject) continue
    if (q.edition && q.edition !== b.edition && q.edition !== b.edition + '（' + b.revision + '）') continue
    if (q.term && semester(b) && q.term !== semester(b)) continue
    if (q.chapter && !normal(l.chapter + ' ' + l.section).includes(normal(q.chapter))) continue
    const hit = rule.get(id)
    const cosine = 0.3 * summary + 0.45 * passage + 0.25 * concept
    if (!hit && weight < 1.0 && cosine < 0.28) continue
    const evidence = cosine + 0.15 * Math.log1p(weight)
    if (!hit && evidence < 0.27) continue
    const rubric = hit ? Math.min(hit.score, 16) * 0.01 + (hit.auto ? 0.05 : 0) : 0
    const strong = hit?.auto && hit.score >= 19
    const score =
      evidence +
      rubric +
      (b.grade === q.grade ? 0.035 : 0) +
      (longEnglish && b.subject === '英语' ? 0.06 : 0) +
      (strong ? 0.5 : 0)
    const clues = hit ? [...hit.clues] : []
    if (cosine >= 0.16) clues.push('课文语义相近')
    if (weight >= 2.0) clues.push('教材用词相近')
    const topic = hit?.topic || ((concept >= 0.14 || l.topics.length === 1) && l.topics[index]) || l.section
    options.push({
      ...ref,
      topic,
      score,
      clues: [...new Set(clues)],
      weight,
      cosine,
      hit,
      concept,
      index,
      topicGap,
      auto: false,
    })
  }
  options.sort((a, b) => b.score - a.score)
  const first = options[0]
  if (!first) return base
  const next = options[1]
  const gap = first.score - (next?.score ?? 0.25)
  const matchesPrior = base[0]?.lesson.id === first.lesson.id
  const ambiguousEdition =
    !q.term &&
    base.some(
      (h) =>
        h.book.subject === first.book.subject &&
        h.book.revision !== first.book.revision &&
        (h.topic === first.topic ||
          (h.lesson.chapter.includes('反比例函数') && first.lesson.chapter.includes('反比例函数'))),
    )
  const definite = !!(matchesPrior && base[0]?.auto)
  const ungroundedInequality =
    !first.hit &&
    first.lesson.chapter.includes('不等式') &&
    !/不等|至少|至多|最多|最少|低于|超过|高于|少于|大于|小于|[<>≥≤]/.test(q.content)
  if (!definite && first.score < 0.36) return base
  first.auto =
    !!definite ||
    (!ambiguousEdition &&
      gap >= 0.07 &&
      ((first.cosine >= 0.16 && first.weight >= 2.2 && first.score >= 0.46) ||
        (first.cosine >= 0.37 && gap >= 0.115 && first.weight >= 1.2) ||
        (first.weight >= 8 && first.score >= 0.48 && first.cosine >= 0.12)))
  // A competing strong rule and a different semantic winner need manual resolution.
  if ((!matchesPrior && base[0]?.auto) || ungroundedInequality) first.auto = false
  // An instruction like “write the chemical equation” need not identify the experiment.
  if (first.topic === '化学方程式' && next && next.weight > first.weight && next.weight > 5)
    first.auto = false
  if (!first.hit && first.cosine < 0.19 && first.weight < 5) first.auto = false
  if (!first.hit && first.lesson.topics.length > 1 && first.topic === first.lesson.section) first.auto = false
  if (ambiguousEdition && !definite) first.auto = false
  if (
    !q.content.trim() ||
    /^(?:按要求|请选择|请根据|如图所示|如图|请计算)?(?:完成|写出|求|计算)?(?:下列|各题|正确|答案|选项|图中|阴影部分|面积|的|[。？：，\s])+$/u.test(
      q.content,
    )
  )
    return base
  return options
    .slice(0, 5)
    .map(({ book, lesson, topic, score, clues, auto, concept, index, topicGap, hit }) => {
      // Lesson titles and generic OCR labels should not masquerade as granular concepts.
      // Rank concepts only after the lesson has been selected, preserving its prior confidence.
      const explicit = hit && lesson.topics.includes(hit.topic)
      const suggested = explicit ? hit.topic : lesson.topics[index] || topic
      const needsTopicCheck = !explicit && lesson.topics.length > 1 && (concept < 0.14 || topicGap < 0.018)
      return { book, lesson, topic: suggested, score, clues, auto, needsTopicCheck }
    })
}
