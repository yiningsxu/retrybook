import Appearance from './Appearance.tsx'
import { useRef, useState } from 'react'
import {
  AlarmClock,
  CalendarPlus,
  Check,
  Cloud,
  Database,
  Download,
  HardDrive,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from 'lucide-react'
import { day, editions, empty, grades, ics, verify, type Profile, type Session, type State } from './model.ts'
import { api, backup, createLocal, download, localSession, removeLocal } from './store.ts'
import { clearDrafts } from './drafts.ts'
import { colors, type Color } from './profile.ts'
import { Field, Modal, Select } from './ui.tsx'
export function exportCalendar(p: Profile, time = p.state.reminder) {
  download('拾题-每日提醒.ics', ics(time, day(), p.id), 'text/calendar;charset=utf-8')
}
type Mode = 'login' | 'register' | 'add' | 'access' | 'close'
type Props = {
  leaveFamily: () => Promise<void>
  session: Session
  p: Profile
  save: (state: State, name?: string) => Promise<boolean>
  notify: (msg: string) => void
  change: (s: Session, id?: string) => Promise<void>
}
export default function Settings({ session, p, save, notify, change, leaveFamily }: Props) {
  const user = session.user,
    owner = user?.role === 'owner'
  const [s, patch] = useState(p.state),
    [name, rename] = useState(p.name)
  const [mode, dialog] = useState<Mode>(),
    [username, login] = useState(''),
    [password, secret] = useState(''),
    [student, nick] = useState(''),
    [agree, accept] = useState(false)
  const [busy, wait] = useState(false),
    [error, alert] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const access = session.students.find((x) => x.id === p.id)?.username
  const open = (m: Mode) => {
    alert('')
    login(m === 'access' ? access || '' : '')
    secret('')
    accept(false)
    nick('')
    dialog(m)
  }
  async function run(action: () => Promise<void>) {
    if (busy) return
    wait(true)
    alert('')
    try {
      await action()
      dialog(undefined)
    } catch (e) {
      ;(mode ? alert : notify)(e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      wait(false)
    }
  }
  async function account() {
    if (!mode) return
    let next: Session
    if (mode === 'add') {
      if (!user) {
        const x = await createLocal(student.trim())
        await change(await localSession(), x.id)
        return
      }
      next = await api('students', 'POST', { name: student, state: empty() })
      await change(next, next.students.at(-1)?.id)
      return
    }
    if (mode === 'access') {
      next = await api('students/' + p.id + '/access', 'PUT', { username, password })
      await change(next, p.id)
      notify('学生登录权限已更新')
      return
    }
    if (mode === 'close') {
      if (!confirm('确认永久删除整个家庭及所有学生数据？此操作无法撤销。')) return
      await api('account', 'DELETE', { password })
      await leaveFamily()
      return
    }
    next = await api(
      mode,
      'POST',
      mode === 'login'
        ? { username, password }
        : { username, password, name: student.trim(), state: empty() },
    )
    await change(next)
    notify('已登录家庭题库')
  }
  async function importData(f: File) {
    if (f.size > 300 * 1024 * 1024) throw new Error('备份超过 300 MB，请分批导出。')
    let data
    try {
      data = JSON.parse(await f.text())
    } catch {
      throw new Error('无法读取备份，请选择拾题导出的 JSON 文件。')
    }
    if (data?.format !== 'shiti-v1') throw new Error('文件不是拾题备份。')
    const state = verify(data.state, p.id)
    const message =
      '将用备份中的 ' +
      state.questions.length +
      ' 道题替换「' +
      p.name +
      '」当前的全部题目、复习记录和设置。' +
      (user ? '原图也会上传到家庭服务器。' : '') +
      '请先导出原数据。确认恢复？'
    if (!confirm(message)) return
    if (await save(state)) {
      clearDrafts({ family: !!user, id: p.id })
      patch(state)
      rename(p.name)
      notify('已恢复备份')
    }
  }
  const titles = {
    login: '登录家庭题库',
    register: '创建家庭账号',
    add: '添加学生档案',
    access: '设置学生登录',
    close: '注销家庭账号',
  }
  return (
    <div className="settings">
      <div className="stack">
        <div className="card stack">
          <h2>
            <Users />
            学生档案
          </h2>
          <div className="row">
            {session.students.map((x) => (
              <button
                key={x.id}
                className={'chip ' + (x.id === p.id ? 'active' : '')}
                onClick={() => run(() => change(session, x.id))}
              >
                {x.name}
              </button>
            ))}
            {user?.role !== 'student' && (
              <button className="link" onClick={() => open('add')}>
                <Plus size={16} />
                添加学生
              </button>
            )}
          </div>
          <div className="fields">
            <Field title="学生昵称">
              <input
                value={name}
                maxLength={32}
                placeholder="不必填写真实姓名"
                onChange={(e) => rename(e.target.value)}
              />
            </Field>
            <Field title="年级">
              <Select
                value={s.grade}
                items={grades}
                label="年级"
                change={(grade) => patch({ ...s, grade })}
              />
            </Field>
            <Field title="所在地区">
              <input
                placeholder="选填，如浙江"
                value={s.region}
                onChange={(e) => patch({ ...s, region: e.target.value })}
              />
            </Field>
            <Field title="默认教材版本">
              <input
                list="editions"
                placeholder="可选填或自定义"
                value={s.edition}
                onChange={(e) => patch({ ...s, edition: e.target.value })}
              />
            </Field>
            <datalist id="editions">
              {editions.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </datalist>
          </div>
          <div className="stack tight">
            <strong>学生标记颜色</strong>
            <div className="row student-palette" role="group" aria-label="学生标记颜色">
              {(Object.keys(colors) as Color[]).map((c) => (
                <button
                  key={c}
                  data-color={c}
                  aria-pressed={(s.color || 'orange') === c}
                  onClick={() => patch({ ...s, color: c })}
                >
                  <span>{(s.color || 'orange') === c && <Check size={15} />}</span>
                  {colors[c]}
                </button>
              ))}
            </div>
          </div>
          <h2>
            <AlarmClock />
            每日复习
          </h2>
          <div className="fields">
            <Field title="每天题量上限">
              <input
                type="number"
                min={1}
                max={200}
                value={s.limit || ''}
                onChange={(e) => patch({ ...s, limit: Number(e.target.value) })}
              />
            </Field>
            <Field title="提醒时间（北京时间）">
              <input
                type="time"
                value={s.reminder}
                onChange={(e) => patch({ ...s, reminder: e.target.value })}
              />
            </Field>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={s.enabled}
              onChange={(e) => patch({ ...s, enabled: e.target.checked })}
            />
            开启应用内提醒
          </label>
          <p className="muted">
            网页打开时提醒，每天一次。关闭网页后可由系统日历提醒，修改时间后请删除旧日程再导入。
          </p>
          <div className="row">
            <button
              className="btn primary"
              onClick={async () => {
                if (!name.trim() || !s.reminder || !Number.isInteger(s.limit) || s.limit < 1 || s.limit > 200)
                  return notify('请填写昵称、提醒时间及 1 到 200 之间的整数题量')
                if (await save(s, name.trim())) notify('设置已保存')
              }}
            >
              <Check size={18} />
              保存设置
            </button>
            <button className="btn" disabled={!s.reminder} onClick={() => exportCalendar(p, s.reminder)}>
              <CalendarPlus size={18} />
              下载日历文件
            </button>
          </div>
        </div>
        <Appearance />
      </div>
      <div className="stack">
        <div className="card stack">
          <h2>
            {user ? <Cloud /> : <HardDrive />}
            {user ? '家庭题库' : '本机题库'}
          </h2>
          {user ? (
            <>
              <p>
                当前账号　{user.username} · {owner ? '家长' : '学生'}
              </p>
              <p className="muted">
                家庭档案通过本站服务器共享。换设备后登录同一账号，刷新可获取最新记录。复习草稿仅在本机当前标签页保存，退出家庭账号后清除。每个学生档案上限
                100 MiB。
              </p>
              {owner && (
                <>
                  <p>
                    {p.name} 的独立登录　{access || '未开启'}
                  </p>
                  <div className="row">
                    <button className="btn small" onClick={() => open('access')}>
                      设置学生登录
                    </button>
                    {access && (
                      <button
                        className="link danger"
                        onClick={() =>
                          run(async () => {
                            if (confirm('关闭该学生的独立登录并退出该学生的全部会话？'))
                              await change(await api('students/' + p.id + '/access', 'PUT', {}), p.id)
                          })
                        }
                      >
                        关闭独立登录
                      </button>
                    )}
                  </div>
                </>
              )}
              <div className="row">
                <button
                  className="btn"
                  onClick={() =>
                    run(async () => {
                      await api('logout', 'POST', {})
                      await leaveFamily()
                    })
                  }
                >
                  <LogOut size={17} />
                  退出登录
                </button>
                {owner && (
                  <button className="link danger" onClick={() => open('close')}>
                    注销家庭账号
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="muted">
                本机档案和未完成的作答仅保存在当前浏览器。清除网站数据可能丢失题库。共用设备时，使用单独的浏览器用户或家庭学生账号。
              </p>
              <div className="row">
                <button className="btn" onClick={() => open('login')}>
                  登录家庭题库
                </button>
                <button className="link" onClick={() => open('register')}>
                  创建家庭账号
                </button>
              </div>
              <small>跨设备使用需连接同一台已部署的服务器。本机题库不会自动上传，可通过备份迁移。</small>
            </>
          )}
        </div>
        <div className="card stack">
          <h2>
            <Database />
            备份与恢复
          </h2>
          <p>
            当前档案共 {p.state.questions.length} 道题、{p.state.papers.length} 份试卷
          </p>
          <p className="muted">
            备份为未加密 JSON，包含原始照片、答案和全部复习记录。未提交的草稿不随备份导出。
          </p>
          <div className="row">
            <button className="btn" onClick={() => backup(p)}>
              <Download size={17} />
              导出备份
            </button>
            <button className="btn" onClick={() => file.current?.click()}>
              <Upload size={17} />
              导入备份
            </button>
            <input
              type="file"
              accept=".json"
              ref={file}
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) run(() => importData(f))
                e.target.value = ''
              }}
            />
          </div>
        </div>
        <div className="card stack">
          <h2>
            <ShieldCheck />
            隐私管理
          </h2>
          <p className="muted">
            识别、去手写和语义检索在本站主机上运行。处理时提交当前题图、公式选区或题干，组卷只提交打印所需内容。不调用第三方
            AI，不用于训练。未满 14 岁请在监护人同意、陪同下使用。
          </p>
          {user?.role !== 'student' && (
            <button
              className="link danger"
              onClick={() =>
                run(async () => {
                  if (!confirm('永久删除「' + p.name + '」的题目、图片及复习历史？请确认已备份。')) return
                  if (user && session.students.length === 1) {
                    const state = empty()
                    if (await save(state, '同学')) {
                      patch(state)
                      rename('同学')
                      notify('已清空题库，保留学生登录权限')
                    }
                    return
                  }
                  if (user) {
                    const updated = await api('students/' + p.id, 'DELETE')
                    clearDrafts({ id: p.id, family: true })
                    await change(updated)
                  } else {
                    await removeLocal(p.id)
                    clearDrafts({ id: p.id, family: false })
                    await change(await localSession())
                  }
                })
              }
            >
              <Trash2 size={16} />
              {user && session.students.length === 1 ? '清空当前题库' : '删除当前学生档案'}
            </button>
          )}
        </div>
      </div>
      {mode && (
        <Modal title={titles[mode]} close={() => dialog(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              run(account)
            }}
          >
            {mode === 'register' && (
              <p className="muted">
                由家长创建，使用昵称即可。家庭中的题目、原图和学习记录会保存在当前站点的服务器上，可由家长导出或删除。
              </p>
            )}
            {mode === 'access' && (
              <p className="muted">该账号只能访问「{p.name}」的题库。更换后，旧账号及其登录状态立即失效。</p>
            )}
            {mode !== 'add' && mode !== 'close' && (
              <Field title="账号">
                <input
                  required
                  minLength={3}
                  maxLength={40}
                  value={username}
                  onChange={(e) => login(e.target.value)}
                  autoComplete="username"
                  placeholder="至少 3 位，无需手机号"
                />
              </Field>
            )}
            {mode !== 'add' && (
              <Field title="密码">
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => secret(e.target.value)}
                  autoComplete={mode === 'login' || mode === 'close' ? 'current-password' : 'new-password'}
                  placeholder="至少 8 位"
                />
              </Field>
            )}
            {(mode === 'add' || mode === 'register') && (
              <Field title="学生昵称">
                <input
                  required
                  maxLength={32}
                  value={student}
                  onChange={(e) => nick(e.target.value)}
                  placeholder="请勿使用真实姓名"
                />
              </Field>
            )}
            {(mode === 'register' || (mode === 'add' && owner)) && (
              <label className="check">
                <input type="checkbox" required checked={agree} onChange={(e) => accept(e.target.checked)} />
                我是学生监护人，同意为管理错题和安排复习保存上述学生数据。
              </label>
            )}
            {error && (
              <p className="danger" role="alert">
                {error}
              </p>
            )}
            <button
              className="btn primary"
              disabled={busy || ((mode === 'add' || mode === 'register') && !student.trim())}
            >
              {titles[mode]}
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}
