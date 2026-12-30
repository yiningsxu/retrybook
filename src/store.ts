import { empty, uid, verify, type Session, type Profile, type Student, type State } from './model.ts'
let db: IDBDatabase
async function database() {
  if (db) return db
  db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('shiti', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('profiles', { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(new Error('无法打开本机题库，请允许浏览器使用网站储存。'))
  })
  return db
}
async function localWrite(id: string, p?: Profile) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('profiles', 'readwrite'),
      store = tx.objectStore('profiles')
    const req = store.get(id)
    req.onsuccess = () => {
      if (!p) {
        store.delete(id)
        return
      }
      if ((req.result?.revision || 0) !== p.revision - 1) {
        reject(new Error('其他页面已经更新档案，请备份后重新载入。'))
        tx.abort()
        return
      }
      store.put(p)
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(new Error('保存失败，请检查本机可用空间或浏览器权限。'))
  })
}
export async function api(path: string, method = 'GET', payload?: object) {
  let res
  try {
    res = await fetch('/api/family/' + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    })
  } catch {
    throw new Error('无法连接家庭服务，请检查网络后重试。')
  }
  const result = await res.json().catch(() => ({ error: '家庭服务返回异常，请稍后再试。' }))
  if (!res.ok || result.error) throw new Error(result.error || '操作未完成。')
  return result
}
export async function localSession(): Promise<Session> {
  const db = await database()
  const list = await new Promise<Student[]>((resolve, reject) => {
    const rows: Student[] = []
    const req = db.transaction('profiles').objectStore('profiles').openCursor()
    req.onsuccess = () => {
      const c = req.result
      if (!c) return resolve(rows)
      const { name, revision, id } = c.value
      rows.push({ id, name, revision })
      c.continue()
    }
    req.onerror = () => reject(new Error('无法加载本机档案。'))
  })
  if (!list.length) list.push(await createLocal('同学'))
  return { user: null, students: list }
}
export async function createLocal(name: string, state = empty()) {
  const id = uid()
  const p = { name, id, revision: 1, state: verify(state, id) }
  await localWrite(id, p)
  return { name, id, revision: 1 }
}
export const removeLocal = (id: string) => localWrite(id)
export async function loadStudent(s: Session, student?: string): Promise<Profile> {
  const { id } = s.students.find((p) => p.id === student) || s.students[0]
  let p: Profile
  if (s.user) p = await api('students/' + id)
  else {
    const db = await database()
    p = await new Promise<Profile>((resolve, reject) => {
      const req = db.transaction('profiles').objectStore('profiles').get(id)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(new Error('档案读取失败。'))
    })
  }
  if (!p) throw new Error('档案已被移除，请刷新。')
  verify(p.state, p.id)
  localStorage.setItem(s.user ? 'family-id' : 'local-id', p.id)
  return p
}
export async function writeStudent(p: Profile, family: boolean) {
  const next = { ...p, revision: p.revision + 1 }
  if (family) await api('students/' + p.id, 'PUT', { revision: p.revision, name: p.name, state: p.state })
  else await localWrite(p.id, next)
  return next
}
export function download(name: string, data: Blob | string, type = 'application/json') {
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
export function backup(p: Profile, state: State = p.state) {
  download('拾题-' + p.name + '-备份.json', JSON.stringify({ format: 'shiti-v1', name: p.name, state }))
}
