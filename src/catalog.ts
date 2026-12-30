// 此表只存站点自选补充映射。随应用内置的教材索引由 curriculum.ts 加载和检索。
// 一个条目只能对应一个学科、年级、学期和具体版本。留空时不推断任何教材目录。
export type Mapping = {
  subject: string
  grade: string
  term: string
  edition: string
  region?: string
  chapter: string
  topic: string
  keywords: string[]
  reference: string
}
export const mappings: Mapping[] = []
export function matchCatalog(
  q: {
    subject: string
    grade: string
    term: string
    edition: string
    chapter: string
    region: string
    content: string
  },
  items = mappings,
) {
  return items
    .filter(
      (row) =>
        row.reference.trim() &&
        row.edition &&
        row.chapter &&
        row.edition === q.edition &&
        row.grade === q.grade &&
        row.subject === q.subject &&
        row.term === q.term &&
        (!row.region || row.region === q.region) &&
        row.chapter === q.chapter &&
        row.keywords.some((word) => word.trim().length > 1 && q.content.includes(word.trim())),
    )
    .map((row) => row.topic)
}
