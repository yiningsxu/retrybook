import { createCipheriv, createDecipheriv, createHash, createSecretKey, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const maxProfile = 100 * 1024 * 1024
const maxAuth = 16 * 1024
const sessionSeconds = 14 * 86400
const anonymous = { user: null, students: [] }
const missing = '找不到学生档案或没有访问权限。'
const tooLarge = '请求内容过大。每份学生档案最多 100 MiB，请先备份，再精简图片。'
const encryptedMode = 'aes-256-gcm-v1'
const plainDatabase = '当前数据库为明文模式。请将各档案备份迁移到新的加密数据库。'

function dataKey() {
  const path = process.env.SHITI_DATA_KEY_FILE
  if (path === undefined) return null
  if (!isAbsolute(path)) throw new Error('SHITI_DATA_KEY_FILE 必须是绝对路径。')
  const info = statSync(path)
  if (!info.isFile() || info.size !== 32) throw new Error('密钥文件必须恰好包含 32 个原始随机字节。')
  const bytes = readFileSync(path)
  try {
    if (bytes.length !== 32) throw new Error('密钥文件长度异常。')
    return createSecretKey(bytes)
  } finally {
    bytes.fill(0)
  }
}

function seal(key, id, json) {
  if (!key) return json
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  cipher.setAAD(Buffer.from(id))
  const ciphertext = cipher.update(json, 'utf8', 'base64') + cipher.final('base64')
  return JSON.stringify({
    _shitiEncrypted: encryptedMode, iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'), ciphertext,
  })
}

function unseal(key, id, json) {
  const saved = JSON.parse(json)
  if (!key && !Object.hasOwn(saved, '_shitiEncrypted')) return saved
  if (!key || saved._shitiEncrypted !== encryptedMode) throw new Error('档案存储模式不符。')
  const iv = Buffer.from(saved.iv, 'base64')
  if (iv.length !== 12) throw new Error('档案数据不完整。')
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  decipher.setAAD(Buffer.from(id))
  decipher.setAuthTag(Buffer.from(saved.tag, 'base64'))
  const text = decipher.update(saved.ciphertext, 'base64', 'utf8') + decipher.final('utf8')
  return JSON.parse(text)
}

class ClientError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
function requireTrue(condition, status, message) {
  if (!condition) throw new ClientError(status, message)
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function readBody(req, limit = maxAuth) {
  requireTrue(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']), 415, '请提交 JSON 数据。')
  const sizeMessage = limit === maxAuth ? '账号信息过长。' : tooLarge
  requireTrue(!(Number(req.headers['content-length']) > limit), 413, sizeMessage)
  const parts = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    requireTrue(size <= limit, 413, sizeMessage)
    parts.push(chunk)
  }
  let body
  try { body = JSON.parse(Buffer.concat(parts, size).toString('utf8')) } catch {}
  requireTrue(isObject(body), 400, '请求内容无法读取，请重试。')
  return body
}

function checkedName(input) {
  const name = typeof input === 'string' ? input.trim() : ''
  requireTrue(name && name.length <= 64 && [...name].length <= 32 && !/\p{Cc}/u.test(name), 400, '学生昵称需要 1 至 32 个字符。')
  return name
}
function checkedState(input) {
  requireTrue(isObject(input) && !Object.hasOwn(input, '_shitiEncrypted'), 400, '请提供完整的学生档案。')
  let state
  try { state = JSON.stringify(input) } catch {}
  requireTrue(state, 400, '学生档案结构异常。')
  requireTrue(Buffer.byteLength(state) <= maxProfile, 413, tooLarge)
  return state
}
function checkedUsername(input) {
  const username = typeof input === 'string' ? input.trim() : ''
  requireTrue(/^[\p{Script=Han}a-zA-Z0-9_.-]{3,40}$/u.test(username), 400,
    '账号需要 3 至 40 个字符，可用汉字、英文字母、数字、点、下划线和短横线。')
  return username
}

async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  const length = typeof password === 'string' && password.length <= 256 && password.trim() ? [...password].length : 0
  requireTrue(length >= 8 && length <= 128, 400, '密码需要 8 至 128 个字符。')
  const key = await derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  return 'scrypt-v1$' + salt + '$' + key.toString('hex')
}

async function checkPassword(account, password) {
  const hash = account?.password_hash
  const trial = await passwordHash(password, hash?.split('$')[1])
  requireTrue(hash && hash.length === trial.length && timingSafeEqual(Buffer.from(hash), Buffer.from(trial)),
    401, '账号或密码不正确。')
}

const digest = token => createHash('sha256').update(token).digest('hex')

export function createFamily({
  dbPath,
  registration = process.env.SHITI_REGISTRATION !== 'closed',
  secureCookie = process.env.SHITI_SECURE_COOKIE === '1',
}) {
  const key = dataKey()
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 })
    closeSync(openSync(dbPath, 'a', 0o600))
  }
  const db = new DatabaseSync(dbPath)
  try {
    const hasTable = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
    const hadMarker = hasTable.get('family_storage')
    if (!hadMarker && hasTable.get('students')) {
      if (key) throw new Error(plainDatabase)
      if (db.prepare("SELECT 1 FROM students WHERE json_type(state,'$._shitiEncrypted') IS NOT NULL LIMIT 1").get()) {
        throw new Error('加密数据库缺少存储模式记录，请从备份恢复。')
      }
    }
    db.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'))
    transaction(() => {
      const stored = db.prepare('SELECT mode,key_check FROM family_storage WHERE id=1').get()
      // 即使尚无学生，重启时也必须验证原来的模式与密钥。
      if (!stored) {
        if (hadMarker) throw new Error('数据库缺少存储模式记录，请从备份恢复。')
        const check = key ? seal(key, 'shiti-storage-check', '{"version":1}') : null
        db.prepare('INSERT INTO family_storage (id,mode,key_check) VALUES (1,?,?)')
          .run(key ? encryptedMode : 'plain', check)
      } else if (stored.mode === 'plain') {
        if (key) throw new Error(plainDatabase)
      } else {
        if (!key) throw new Error('此家庭数据库已加密，请配置原来的 SHITI_DATA_KEY_FILE。')
        try {
          if (stored.mode !== encryptedMode || unseal(key, 'shiti-storage-check', stored.key_check).version !== 1) {
            throw new Error()
          }
        } catch {
          throw new Error('密钥不匹配或数据库校验记录损坏，已停止启动。')
        }
      }
    })
  } catch (error) {
    db.close()
    throw error
  }

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      db.exec('COMMIT')
      return value
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function addUser(username, hash, studentId = null) {
    requireTrue(!db.prepare('SELECT id FROM users WHERE username=?').get(username), 409, '该账号已被使用。')
    const id = randomUUID()
    db.prepare('INSERT INTO users (id, username, password_hash, student_id, created_at) VALUES (?,?,?,?,?)')
      .run(id, username, hash, studentId, Date.now())
    return id
  }

  function addProfile(ownerId, name, state) {
    const now = Date.now()
    const id = randomUUID()
    db.prepare('INSERT INTO students (id, owner_id, name, state, created_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run(id, ownerId, name, seal(key, id, state), now, now)
  }

  const identify = db.prepare(`
    SELECT u.id, u.username, u.student_id
      FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`)
  const list = db.prepare(`
    SELECT s.id, s.name, s.revision, u.username
      FROM students s LEFT JOIN users u ON u.student_id = s.id
     WHERE s.owner_id = ? OR s.id = ?
     ORDER BY s.created_at, s.rowid`)
  const visible = db.prepare('SELECT 1 FROM students WHERE id = ? AND (owner_id = ? OR id = ?)')
  const getProfile = db.prepare(`
    SELECT id, name, revision, state FROM students WHERE id=? AND (owner_id=? OR id=?)`)

  function session(user) {
    if (!user) return anonymous
    return {
      user: { username: user.username, role: user.student_id ? 'student' : 'owner' },
      students: list.all(user.id, user.student_id),
    }
  }

  // 只按直接连接的地址限流，反向代理应另在入口处限制真实来源。
  const attempts = new Map()
  function rateLimit(address) {
    const now = Date.now()
    if (attempts.size > 2048) {
      for (const [ip, value] of attempts) if (now >= value.until) attempts.delete(ip)
      requireTrue(attempts.size <= 2048, 429, '服务繁忙，请稍后再试。')
    }
    let bucket = attempts.get(address)
    if (!bucket || bucket.until <= now) {
      bucket = { count: 0, until: now + 60000 }
      attempts.set(address, bucket)
    }
    requireTrue(++bucket.count <= 30, 429, '账号操作过于频繁，请一分钟后再试。')
  }

  async function route(req, res) {
    const path = req.url.split('?')[0]
    const method = req.method
    const action = method + ' ' + path
    const secure = secureCookie || req.socket.encrypted
    const cookieName = secure ? '__Host-shiti' : 'shiti_session'
    const raw = req.headers.cookie?.split(';').map(c => c.trim()).find(c => c.startsWith(cookieName + '='))
    const tokenHash = digest(raw?.slice(cookieName.length + 1) || '')
    function setCookie(token) {
      const flags = secure ? '; Secure; Path=/' : '; Path=/api/family'
      res.setHeader('Set-Cookie', cookieName + '=' + token + flags + '; HttpOnly; SameSite=Strict; Max-Age=' +
        (token ? sessionSeconds : 0))
    }
    function authorize(ownerOnly = false) {
      const user = identify.get(tokenHash, Date.now())
      requireTrue(user, 401, '登录已失效，请重新登录。')
      requireTrue(!ownerOnly || user.student_id === null, 403, '只有家长可以管理家庭账号和学生档案。')
      return user
    }
    function profile(user, id) {
      const found = visible.get(id, user.id, user.student_id)
      requireTrue(found, 404, missing)
      return found
    }
    function forgetSession() {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash)
    }
    function signIn(userId) {
      const token = randomBytes(32).toString('base64url')
      const now = Date.now()
      forgetSession()
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now)
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)')
        .run(digest(token), userId, now + sessionSeconds * 1000)
      setCookie(token)
      return session(identify.get(digest(token), now))
    }

    requireTrue(!['same-site', 'cross-site'].includes(req.headers['sec-fetch-site']), 403, '请在本站访问家庭档案。')
    if (action === 'GET /api/family/session') return session(identify.get(tokenHash, Date.now()))
    if (action === 'POST /api/family/logout') {
      forgetSession()
      setCookie('')
      return anonymous
    }
    if (action === 'POST /api/family/register') {
      requireTrue(registration, 403, '此服务已关闭新家庭注册。')
      rateLimit(req.socket.remoteAddress)
      const body = await readBody(req, maxProfile + maxAuth)
      const username = checkedUsername(body.username)
      const name = checkedName(body.name)
      const state = checkedState(body.state)
      const hash = await passwordHash(body.password)
      return transaction(() => {
        const id = addUser(username, hash)
        addProfile(id, name, state)
        return signIn(id)
      })
    }
    if (action === 'POST /api/family/login') {
      rateLimit(req.socket.remoteAddress)
      const body = await readBody(req)
      const username = checkedUsername(body.username)
      const account = db.prepare('SELECT id, password_hash FROM users WHERE username=?').get(username)
      await checkPassword(account, body.password)
      return transaction(() => {
        requireTrue(db.prepare('SELECT 1 FROM users WHERE id=? AND password_hash=?').get(account.id, account.password_hash),
          401, '账号已变更，请重新登录。')
        return signIn(account.id)
      })
    }
    if (action === 'DELETE /api/family/account') {
      const user = authorize(true)
      rateLimit(req.socket.remoteAddress)
      const body = await readBody(req)
      await checkPassword(db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id), body.password)
      transaction(() => db.prepare('DELETE FROM users WHERE id=?').run(authorize(true).id))
      setCookie('')
      return anonymous
    }
    if (action === 'POST /api/family/students') {
      authorize(true)
      const body = await readBody(req, maxProfile + maxAuth)
      const name = checkedName(body.name)
      const state = checkedState(body.state)
      return transaction(() => {
        const user = authorize(true)
        addProfile(user.id, name, state)
        return session(user)
      })
    }

    const match = path.match(/^\/api\/family\/students\/([^/]+)(\/access)?$/)
    requireTrue(match, 404, '没有这个家庭接口。')
    const [, id, access] = match
    const ownerOnly = !!access || method === 'DELETE'
    const user = authorize(ownerOnly)
    if (!access && method === 'GET') {
      const saved = getProfile.get(id, user.id, user.student_id)
      requireTrue(saved, 404, missing)
      return { ...saved, state: unseal(key, saved.id, saved.state) }
    }
    profile(user, id)
    if (access && method === 'PUT') {
      const body = await readBody(req)
      let username, hash
      if (Object.keys(body).length) {
        rateLimit(req.socket.remoteAddress)
        username = checkedUsername(body.username)
        hash = await passwordHash(body.password)
      }
      return transaction(() => {
        // 重查权限，防止上传或校验密码期间登录失效。删除旧账号会立即使全部旧会话失效。
        profile(authorize(true), id)
        db.prepare('DELETE FROM users WHERE student_id=?').run(id)
        if (username) addUser(username, hash, id)
        return session(user)
      })
    }
    requireTrue(!access, 405, '该接口仅支持修改学生登录权限。')
    if (method === 'DELETE') {
      db.prepare('DELETE FROM students WHERE id=? AND owner_id=?').run(id, user.id)
      return session(user)
    }
    if (method === 'PUT') {
      const body = await readBody(req, maxProfile + maxAuth)
      const revision = body.revision
      requireTrue(Number.isSafeInteger(revision) && revision >= 1, 400, '档案版本无效，请重新载入。')
      const name = body.name === undefined ? null : checkedName(body.name)
      const state = checkedState(body.state)
      return transaction(() => {
        const account = authorize()
        profile(account, id)
        const updated = db.prepare(`
          UPDATE students SET state=?, name=coalesce(?,name), revision=revision+1, updated_at=?
           WHERE id=? AND revision=? AND (owner_id=? OR id=?) RETURNING id,name,revision`)
          .get(seal(key, id, state), name, Date.now(), id, revision, account.id, account.student_id)
        requireTrue(updated, 409, '另一台设备已更新该档案。请先备份本次修改，再重新载入。')
        return updated
      })
    }
    throw new ClientError(405, '不支持此操作。')
  }

  let activeUploads = 0
  async function handler(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const upload = req.method !== 'GET' && (Number(req.headers['content-length']) > maxAuth || !req.headers['content-length'])
    if (upload) activeUploads++
    try {
      requireTrue(!upload || activeUploads <= 3, 429, '正在同步其他档案，请稍后重试。')
      const result = await route(req, res)
      res.end(JSON.stringify(result))
    } catch (error) {
      res.removeHeader('Set-Cookie')
      res.statusCode = error instanceof ClientError ? error.status : 500
      if (res.statusCode === 429) res.setHeader('Retry-After', '60')
      if (res.statusCode === 500) console.error('[family]', error.code || error.name)
      res.end(JSON.stringify({ error: error instanceof ClientError ? error.message : '档案操作失败，请稍后再试。' }))
    } finally {
      if (upload) activeUploads--
      if (!req.readableEnded) req.resume()
    }
  }
  handler.close = () => db.close()
  return handler
}
