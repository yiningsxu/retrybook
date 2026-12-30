import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { createFamily } from './index.mjs'

// 测试进程只允许使用临时生成的密钥，绝不读取部署环境中的真实密钥。
delete process.env.SHITI_DATA_KEY_FILE

const password = '测试用随机口令🌙123'
const state = {
  settings: { grade: '初三', reminder: '19:30' },
  questions: [{
    id: 'q1', content: '求 x 的值', originalImage: 'data:image/png;base64,abc',
    practiceImage: 'data:image/png;base64,def', reviews: [{ date: '2026-10-20', result: 2 }],
  }],
  papers: [{ id: 'p1', ids: ['q1'] }],
}
const credentials = username => ({ username, password })
const profile = (username, name = '小舟') => ({ ...credentials(username), name, state })

async function serve(t, options = {}) {
  const handler = createFamily({ dbPath: ':memory:', ...options })
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    server.close()
    server.closeAllConnections()
    handler.close()
  }
  t.after(close)
  const base = 'http://127.0.0.1:' + server.address().port + '/api/family'
  async function request(method, path, data, cookie = '', status = 200, headers = {}) {
    const response = await fetch(base + path, {
      method, headers: { cookie, 'content-type': 'application/json', ...headers },
      body: typeof data === 'string' ? data : JSON.stringify(data),
    })
    const json = await response.json()
    assert.ok([status].flat().includes(response.status), response.status + ' ' + method + ' ' + path + ' ' + (json.error || ''))
    assert.equal(response.headers.get('cache-control'), 'no-store')
    if (response.status >= 400) assert.match(json.error, /[\u4e00-\u9fff]/u)
    const setCookie = response.headers.get('set-cookie')
    return { json, status: response.status, setCookie, cookie: setCookie?.split(';')[0] }
  }
  const session = async cookie => (await request('GET', '/session', undefined, cookie)).json
  return { request, session, close }
}

test('验证输入、跨站请求、登录限制、无账号访问及关闭注册', async t => {
  const { request, session } = await serve(t)
  assert.deepEqual(await session(''), { user: null, students: [] })
  await request('GET', '/students/abc', undefined, '', 401)
  await request('POST', '/register', profile('abc'), '', 403, { 'sec-fetch-site': 'cross-site' })
  await request('POST', '/register', profile('abc'), '', 415, { 'content-type': 'text/plain' })
  await request('POST', '/register', '{', '', 400)
  await request('POST', '/register', { ...profile('abc'), password: 'short' }, '', 400)
  await request('POST', '/register', profile('a b'), '', 400)
  await request('POST', '/register', profile('abc', '  '), '', 400)
  await request('POST', '/register', { ...profile('abc'), state: [] }, '', 400)
  await request('POST', '/login', { padding: 'a'.repeat(20000) }, '', 413)
  await request('POST', '/login', credentials('abc'), '', 401)
  const closed = await serve(t, { registration: false })
  await closed.request('POST', '/register', profile('abc'), '', 403)
})

test('多设备同步、版本冲突、重启恢复、退出及会话过期', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'shiti-family-test-'))
  t.after(() => rmSync(directory, { force: true, recursive: true }))
  const dbPath = join(directory, 'data', 'test.sqlite')
  const first = await serve(t, { dbPath, secureCookie: true })
  const owner = await first.request('POST', '/register', profile('父母ABC'))
  assert.match(owner.setCookie, /HttpOnly/)
  assert.match(owner.setCookie, /SameSite=Strict/)
  assert.match(owner.setCookie, /; Secure/)
  assert.equal(owner.json.user.role, 'owner')
  assert.equal(owner.json.students.length, 1)
  const [{ id, revision }] = owner.json.students
  const path = '/students/' + id
  const record = (await first.request('GET', path, undefined, owner.cookie)).json
  assert.deepEqual(record, { id, revision, name: '小舟', state })
  await first.request('POST', '/register', profile('父母abc'), '', 409)
  await first.request('POST', '/login', { username: '父母ABC', password: 'incorrect' }, '', 401)
  const other = await first.request('POST', '/login', credentials('父母ABC'))
  assert.notEqual(other.cookie, owner.cookie)
  const nextState = structuredClone(state)
  nextState.questions[0].reviews.push({ date: '2026-10-21', result: 4 })
  const saved = await first.request('PUT', path, { revision, name: '新昵称', state: nextState }, other.cookie)
  assert.deepEqual(saved.json, { id, revision: revision + 1, name: '新昵称' })
  await first.request('PUT', path, record, owner.cookie, 409)
  await first.request('PUT', path, { state: {} }, owner.cookie, 400)
  await first.request('PUT', path, { revision: revision + 1, state: null }, owner.cookie, 400)
  first.close()
  const second = await serve(t, { dbPath, secureCookie: true })
  const persisted = await second.request('GET', path, undefined, owner.cookie)
  assert.deepEqual(persisted.json, { id, revision: revision + 1, name: '新昵称', state: nextState })
  await second.request('POST', '/logout', {}, owner.cookie)
  assert.equal((await second.session(owner.cookie)).user, null)
  assert.equal((await second.session(other.cookie)).user.role, 'owner')
  const db = new DatabaseSync(dbPath)
  const user = db.prepare('SELECT * FROM users').get()
  assert.ok(!JSON.stringify(user).includes(password))
  assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n, 1)
  db.exec('UPDATE sessions SET expires_at=0')
  db.close()
  assert.equal((await second.session(other.cookie)).user, null)
  await second.request('GET', path, undefined, other.cookie, 401)
})

test('家庭之间及同一家庭的学生之间隔离，撤销权限与级联删除', async t => {
  const { request, session } = await serve(t)
  const parent = await request('POST', '/register', profile('家长A'))
  const other = await request('POST', '/register', profile('家长B'))
  const first = '/students/' + parent.json.students[0].id
  const second = await request('POST', '/students', { name: '小雨', state: {} }, parent.cookie)
  const sibling = '/students/' + second.json.students.find(s => s.name === '小雨').id
  const access = first + '/access'
  for (const [method, path, body] of [
    ['GET', first], ['PUT', first, { state, revision: 1 }], ['DELETE', first], ['PUT', access, {}],
  ]) await request(method, path, body, other.cookie, 404)

  await request('PUT', access, credentials('学生A'), parent.cookie)
  const child = await request('POST', '/login', credentials('学生A'))
  assert.deepEqual(child.json.user, { username: '学生A', role: 'student' })
  assert.equal(child.json.students.length, 1)
  assert.equal(child.json.students[0].id, parent.json.students[0].id)
  assert.equal(child.json.students[0].username, '学生A')
  for (const [method, path, body, status] of [
    ['GET', sibling, undefined, 404],
    ['PUT', sibling, { name: '改名', state, revision: 1 }, 404],
    ['DELETE', first, undefined, 403],
    ['POST', '/students', { name: '小月', state }, 403],
    ['PUT', access, {}, 403],
    ['DELETE', '/account', { password }, 403],
  ]) await request(method, path, body, child.cookie, status)

  const newState = { ...state, papers: [] }
  await request('PUT', first, { state: newState, revision: 1 }, child.cookie)
  assert.deepEqual((await request('GET', first, undefined, parent.cookie)).json.state, newState)
  await request('PUT', access, credentials('家长B'), parent.cookie, 409)
  assert.equal((await session(child.cookie)).user.username, '学生A')
  await request('PUT', access, credentials('学生A'), parent.cookie)
  assert.equal((await session(child.cookie)).user, null)
  const replacement = await request('POST', '/login', credentials('学生A'))
  await request('PUT', access, {}, parent.cookie)
  assert.equal((await session(replacement.cookie)).user, null)
  await request('POST', '/login', credentials('学生A'), '', 401)
  await request('PUT', access, credentials('学生A'), parent.cookie)
  const fresh = await request('POST', '/login', credentials('学生A'))
  await request('DELETE', first, undefined, parent.cookie)
  assert.equal((await session(fresh.cookie)).user, null)
  assert.equal((await session(parent.cookie)).students.length, 1)
  await request('PUT', sibling + '/access', credentials('学生B'), parent.cookie)
  const child2 = await request('POST', '/login', credentials('学生B'))
  await request('DELETE', '/account', { password: 'wrong password' }, parent.cookie, 401)
  await request('DELETE', '/account', { password }, parent.cookie)
  assert.equal((await session(parent.cookie)).user, null)
  assert.equal((await session(child2.cookie)).user, null)
  assert.deepEqual(await session(other.cookie), other.json)
  await request('POST', '/login', credentials('家长A'), '', 401)
  await request('POST', '/login', credentials('学生B'), '', 401)
})

test('并发提交同一版时仅一个成功，大图内容完整保留', async t => {
  const { request } = await serve(t)
  const owner = await request('POST', '/register', profile('Parent'))
  const device = await request('POST', '/login', credentials('parent'))
  const [{ id, revision }] = owner.json.students
  const data = { state: { originalImage: 'data:image/jpeg;base64,' + 'x'.repeat(2 * 1024 * 1024) }, revision }
  const path = '/students/' + id
  const updates = await Promise.all([
    request('PUT', path, data, owner.cookie, [200, 409]),
    request('PUT', path, data, device.cookie, [200, 409]),
  ])
  assert.deepEqual(updates.map(r => r.status).sort(), [200, 409])
  const saved = (await request('GET', path, undefined, device.cookie)).json
  assert.equal(saved.revision, revision + 1)
  assert.equal(saved.state.originalImage, data.state.originalImage)
})

test('账号请求超过每分钟限制后返回 429', async t => {
  const { request } = await serve(t)
  for (let i = 0; i < 30; i++) await request('POST', '/login', {}, '', 400)
  await request('POST', '/login', {}, '', 429)
})

function isolatedKeys(t) {
  const dir = mkdtempSync(join(tmpdir(), 'shiti-storage-test-'))
  const dbPath = join(dir, 'data', 'family.sqlite')
  t.after(() => {
    delete process.env.SHITI_DATA_KEY_FILE
    rmSync(dir, {recursive:true,force:true})
  })
  const makeKey = (filename, size=32) => {
    const path = join(dir,filename)
    writeFileSync(path, randomBytes(size), {mode:0o600})
    return path
  }
  return {dbPath,makeKey,dir}
}

test('只接受绝对路径的 32 字节密钥，空加密库也验证密钥', t => {
  const {dbPath,makeKey,dir} = isolatedKeys(t)
  for (const path of ['', 'relative.key', dir, makeKey('short',31), makeKey('long',33), join(dir,'absent')]) {
    process.env.SHITI_DATA_KEY_FILE = path
    assert.throws(()=>createFamily({dbPath}))
  }
  const key = makeKey('key')
  process.env.SHITI_DATA_KEY_FILE = key
  createFamily({dbPath}).close()
  delete process.env.SHITI_DATA_KEY_FILE
  assert.throws(()=>createFamily({dbPath}),/已加密/)
  process.env.SHITI_DATA_KEY_FILE = makeKey('other')
  assert.throws(()=>createFamily({dbPath}),/不匹配/)
  process.env.SHITI_DATA_KEY_FILE = key
  createFamily({dbPath}).close()
})

test('旧明文库保持可读，启用密钥时拒绝原地转换', async t => {
  const {dbPath,makeKey} = isolatedKeys(t)
  const first = await serve(t,{dbPath})
  const owner = await first.request('POST','/register',profile('明文用户'))
  first.close()
  const legacy = new DatabaseSync(dbPath)
  legacy.exec('DROP TABLE family_storage')
  legacy.close()
  const key = makeKey('new')
  process.env.SHITI_DATA_KEY_FILE = key
  assert.throws(()=>createFamily({dbPath}),/明文模式/)
  delete process.env.SHITI_DATA_KEY_FILE
  const second = await serve(t,{dbPath})
  const path = '/students/'+owner.json.students[0].id
  assert.deepEqual((await second.request('GET',path,undefined,owner.cookie)).json.state,state)
  await second.request('PUT',path,{revision:1,state:{_shitiEncrypted:'unknown'}},owner.cookie,400)
  second.close()
  process.env.SHITI_DATA_KEY_FILE = key
  assert.throws(()=>createFamily({dbPath}),/明文模式/)
})

test('加密档案能跨重启读写，密钥、档案身份和认证标签均受校验', async t => {
  const {dbPath,makeKey} = isolatedKeys(t)
  const key = makeKey('key')
  process.env.SHITI_DATA_KEY_FILE = key
  const first = await serve(t,{dbPath})
  const owner = await first.request('POST','/register',profile('加密用户'))
  const {id,revision} = owner.json.students[0]
  const path = '/students/'+id
  const db = new DatabaseSync(dbPath)
  t.after(()=>db.close())
  const read = () => db.prepare('SELECT state FROM students WHERE id=?').get(id).state
  const original = JSON.parse(read())
  assert.equal(original._shitiEncrypted,'aes-256-gcm-v1')
  assert.equal(Buffer.from(original.iv,'base64').length,12)
  assert.equal(Buffer.from(original.tag,'base64').length,16)
  assert.ok(!read().includes(state.questions[0].content))
  assert.ok(!read().includes('data:image/png'))
  await first.request('PUT',path,{state,revision},owner.cookie)
  const current = read()
  assert.notEqual(JSON.parse(current).iv,original.iv)
  assert.deepEqual((await first.request('GET',path,undefined,owner.cookie)).json.state,state)
  const other = await first.request('POST','/students',{name:'小线',state:{}},owner.cookie)
  const sibling = other.json.students.find(s=>s.id!==id).id
  first.close()
  delete process.env.SHITI_DATA_KEY_FILE
  assert.throws(()=>createFamily({dbPath}),/已加密/)
  process.env.SHITI_DATA_KEY_FILE = makeKey('other')
  assert.throws(()=>createFamily({dbPath}),/不匹配/)
  process.env.SHITI_DATA_KEY_FILE = key
  const second = await serve(t,{dbPath})
  assert.deepEqual((await second.request('GET',path,undefined,owner.cookie)).json.state,state)
  const replace = db.prepare('UPDATE students SET state=? WHERE id=?')
  replace.run(current,sibling)
  await second.request('GET','/students/'+sibling,undefined,owner.cookie,500)
  replace.run(JSON.stringify({...JSON.parse(current),tag:randomBytes(16).toString('base64')}),id)
  await second.request('GET',path,undefined,owner.cookie,500)
  replace.run(JSON.stringify(state),id)
  await second.request('GET',path,undefined,owner.cookie,500)
  replace.run(current,id)
  assert.deepEqual((await second.request('GET',path,undefined,owner.cookie)).json.state,state)
})
