import { cn, day, clock, type Session } from './model.ts'
export const colors = { orange: '橘子橙', green: '松叶绿', blue: '湖水蓝', purple: '丁香紫' }
export type Color = keyof typeof colors
export const validColor = (value: unknown): value is Color =>
  typeof value === 'string' && Object.hasOwn(colors, value)
type Visit = { id: string; at: number }
// IDs only, never profile names or answers. Render only from the current authorised list.
const storage = (s: Session) => (s.user ? sessionStorage : localStorage)
const name = (s: Session) => (s.user ? 'shiti:family:recent' : 'shiti:local:recent')
export function visits(s: Session): Visit[] {
  if (s.user?.role === 'student') return []
  try {
    const known = new Set(s.students.map((x) => x.id))
    const data = JSON.parse(storage(s).getItem(name(s)) || '[]')
    return Array.isArray(data)
      ? data
          .filter((x) => x && known.has(x.id) && Number.isFinite(x.at) && x.at > 0 && x.at <= Date.now())
          .slice(0, 8)
      : []
  } catch {
    return []
  }
}
export function visit(s: Session, id: string) {
  if (s.user?.role === 'student') return
  try {
    const list = visits(s)
    if (list[0]?.id !== id) list.unshift({ id, at: Date.now() })
    storage(s).setItem(name(s), JSON.stringify(list.slice(0, 8)))
  } catch {}
}
export function resetVisits(s: Session) {
  try {
    storage(s).removeItem(name(s))
  } catch {}
}
export function visitTime(at: number) {
  const d = new Date(at)
  return (day(d) === day() ? '今天' : cn(day(d))) + ' ' + clock(d)
}
