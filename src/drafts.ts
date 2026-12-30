import type { Question } from './model.ts'

// Drafts never enter the sync payload, review history or exported backup.
// Family drafts live only in this browser tab, until logout or loss of the session.
type Draft = {
  id: string
  prompt: string
  created: string
  last: string
  response: string
  at: number
  custom?: string[]
}
export type DraftSpace = { id: string; family: boolean }
const familyPrefix = 'shiti:draft:family:'
const key = (p: DraftSpace) => (p.family ? familyPrefix : 'shiti:draft:local:') + p.id
function storage(p: DraftSpace) {
  return p.family ? sessionStorage : localStorage
}
const last = (q: Question) => q.history.at(-1)?.at || ''
// Compare the prompt as well as its history. A second device can edit an existing
// question without changing its ID or attempt timestamp. Keep images out of drafts.
const versions = new WeakMap<Question, string>()
function version(q: Question) {
  const known = versions.get(q)
  if (known) return known
  let n = 0
  for (const part of [q.content, q.practiceImage, q.display]) {
    n = (Math.imul(n, 31) + part.length) | 0
    for (let i = 0; i < part.length; i++) n = (Math.imul(n, 31) + part.charCodeAt(i)) | 0
  }
  const stamp = String(n)
  versions.set(q, stamp)
  return stamp
}
function read(p: DraftSpace): Draft[] {
  try {
    const raw = JSON.parse(storage(p).getItem(key(p)) || '[]')
    if (!Array.isArray(raw)) return []
    return raw.filter(
      (d) =>
        d &&
        typeof d.response === 'string' &&
        d.response.length &&
        typeof d.id === 'string' &&
        Number.isFinite(d.at) &&
        (!d.custom || (Array.isArray(d.custom) && d.custom.every((v: unknown) => typeof v === 'string'))),
    )
  } catch {
    return []
  }
}
function write(p: DraftSpace, all: Draft[]) {
  try {
    if (all.length) storage(p).setItem(key(p), JSON.stringify(all))
    else storage(p).removeItem(key(p))
    return true
  } catch {
    return false
  }
}
export function drafts(p: DraftSpace, questions: Question[]) {
  const byId = new Map(questions.map((q) => [q.id, q]))
  return read(p).filter((d) => {
    const q = byId.get(d.id)
    return (
      q && q.studentId === p.id && d.created === q.createdAt && d.last === last(q) && d.prompt === version(q)
    )
  })
}
export function putDraft(p: DraftSpace, q: Question, response: string, custom?: string[]) {
  if (q.studentId !== p.id) return false
  const rest = read(p).filter((d) => d.id !== q.id)
  if (response)
    rest.unshift({
      id: q.id,
      prompt: version(q),
      created: q.createdAt,
      last: last(q),
      at: Date.now(),
      response,
      custom,
    })
  return write(p, rest)
}
export function clearDrafts(p: DraftSpace, ids?: string[]) {
  return write(p, ids ? read(p).filter((d) => !ids.includes(d.id)) : [])
}
export function clearFamilyDrafts() {
  try {
    for (const name of Object.keys(sessionStorage))
      if (name.startsWith(familyPrefix)) sessionStorage.removeItem(name)
  } catch {
    /* browser has disabled storage */
  }
}
