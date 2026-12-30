import { cn, day, uid, type Options, type Paper, type Question } from './model.ts'

export const maxQuestions = 100
export const variants = { student: '学生卷', parent: '家长答案', combined: '合订版' } as const
export type Variant = keyof typeof variants

export function defaultOptions(today: string): Options {
  return {
    title: cn(today) + '错题复习卷',
    space: 'medium',
    showTags: false,
    showSource: false,
    answers: false,
  }
}

export function batches(queue: Question[]) {
  return Array.from({ length: Math.ceil(queue.length / maxQuestions) }, (_, i) =>
    queue.slice(i * maxQuestions, (i + 1) * maxQuestions),
  )
}

// An edition belongs to the same practice session. Do not persist another set of answers or images.
export function paperFor(papers: Paper[], qs: Question[], settings: Options, today: string): Paper {
  const ids = qs.map((q) => q.id)
  const options = { ...settings, title: settings.title.trim() || '错题复习卷', answers: false }
  const same = papers.find(
    (p) =>
      p.ids.length === ids.length &&
      p.options.title === options.title &&
      p.options.space === options.space &&
      p.options.showTags === options.showTags &&
      p.options.showSource === options.showSource &&
      day(new Date(p.createdAt)) === today &&
      p.ids.every((id, i) => id === ids[i]),
  )
  return same ?? { id: uid(), createdAt: new Date().toISOString(), ids, options }
}

export function face(q: Question) {
  const imageOnly = q.display === 'image' && !!q.practiceImage
  const textOnly = q.display === 'text' && !!q.content.trim()
  return {
    subject: q.subject,
    type: q.type,
    display: q.display,
    ...(imageOnly ? {} : { content: q.content }),
    ...(textOnly ? {} : { practiceImage: q.practiceImage }),
  }
}

// These whitelists are also the source of the live preview. Never send a complete question.
export function paperSpec(qs: Question[], settings: Options, variant: Variant) {
  const student = variant === 'student' || variant === 'combined'
  const answers = variant === 'parent' || variant === 'combined'
  const options = {
    title: settings.title.trim() || '错题复习卷',
    space: settings.space,
    showTags: student && settings.showTags,
    showSource: student && settings.showSource,
    answers,
    variant,
  }
  const questions = qs.map((q) => ({
    ...(student ? face(q) : { subject: q.subject, type: q.type }),
    ...(options.showSource ? { source: q.source } : {}),
    ...(options.showTags || answers ? { tags: q.tags } : {}),
    ...(answers ? { answer: q.answer, solution: q.solution, reasons: q.reasons } : {}),
  }))
  return { options, questions }
}
