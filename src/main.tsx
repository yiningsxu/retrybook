/// <reference types="vite/client" />
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  Bell,
  BookOpen,
  CalendarDays,
  Camera,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Cloud,
  HardDrive,
  House,
  LibraryBig,
  Printer,
  RefreshCw,
  Settings as Gear,
  WifiOff,
  X,
} from 'lucide-react'
import Library from './Library.tsx'
import Home, { Reminders } from './Home.tsx'
import { Detail, Entry, Notebook } from './Notebook.tsx'
import Settings from './Settings.tsx'
import Review from './Review.tsx'
import Papers from './Papers.tsx'
import Reports from './Reports.tsx'
import { Modal } from './ui.tsx'
import {
  clock,
  cn,
  day,
  empty,
  plan,
  type Paper,
  type Profile,
  type Question,
  type Session,
  type State,
} from './model.ts'
import { api, backup, loadStudent, localSession, writeStudent } from './store.ts'
import { drafts, clearDrafts, clearFamilyDrafts } from './drafts.ts'
import { visit, visits, visitTime, resetVisits } from './profile.ts'
import './style.css'
import './appearance.css'

const links = [
  ['home', '首页', House],
  ['book', '我的错题本', BookOpen],
  ['review', '今日复习', RefreshCw],
  ['papers', '组卷打印', Printer],
  ['report', '学习报告', ChartNoAxesCombined],
  ['library', '教材知识库', LibraryBig],
  ['settings', '个人设置', Gear],
] as const
type Page = (typeof links)[number][0] | 'entry'
const titles = {
  home: '学习首页',
  book: '我的错题本',
  review: '今日复习',
  papers: '组卷打印',
  report: '学习报告',
  library: '教材知识库',
  settings: '个人设置',
  entry: '录入错题',
}
const hashPage = () => links.find(([id]) => '#' + id === location.hash)?.[0] || 'home'
type Route = { page: Page; photo?: boolean; file?: File; edit?: Question; paper?: Paper; ids?: string[] }
function App() {
  const [recent, displayVisits] = useState<{ id: string; at: number }[]>([])
  const [p, profile] = useState<Profile>(),
    [session, setSession] = useState<Session>({ user: null, students: [] })
  const [route, show] = useState<Route>({ page: hashPage() })
  const [pageKey, rerender] = useState(0)
  const [today, setDay] = useState(day()),
    [message, toast] = useState(''),
    [fatal, stop] = useState('')
  const [modal, dialog] = useState<'help' | 'switch' | 'reminder'>(),
    [detail, view] = useState<Question>()
  const [failed, fail] = useState<{ msg: string; p: Profile }>()
  const [offline, connection] = useState(!navigator.onLine)
  const [dirty, setDirty] = useState(false),
    lock = useRef(false),
    switching = useRef(false)
  const { page, ids } = route
  const timeout = useRef(0)
  function notify(msg: string) {
    toast(msg)
    clearTimeout(timeout.current)
    timeout.current = window.setTimeout(() => toast(''), 2600)
  }
  function go(page: Page, extra: Partial<Route> = {}, force = false) {
    if (lock.current) return
    if (!force && dirty && !confirm('离开后未保存的修改将丢失，确认离开？')) return
    toast('')
    setDirty(false)
    view(undefined)
    dialog(undefined)
    show({ page, ...extra })
    rerender((x) => x + 1)
    const target = '#' + page
    if (location.hash !== target) history.pushState({}, '', target)
    window.scrollTo(0, 0)
  }
  function add(photo: boolean, file?: File) {
    go('entry', { photo, file })
  }
  useEffect(() => {
    const navigate = () => {
      if (dirty && !confirm('离开后未保存的修改将丢失，确认离开？')) {
        history.pushState({}, '', '#' + page)
        return
      }
      go(hashPage(), {}, true)
    }
    const paste = (e: ClipboardEvent) => {
      if (modal || detail || page === 'entry' || !['home', 'book'].includes(page)) return
      const img = Array.from(e.clipboardData?.files || []).find((f) => f.type.startsWith('image/'))
      if (img) {
        e.preventDefault()
        add(true, img)
      }
    }
    const unload = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('popstate', navigate)
    window.addEventListener('paste', paste)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('popstate', navigate)
      window.removeEventListener('paste', paste)
      window.removeEventListener('beforeunload', unload)
    }
  }, [modal, detail, page, dirty])
  async function leaveFamily() {
    profile(undefined)
    setSession({ user: null, students: [] })
    fail(undefined)
    displayVisits([])
    clearFamilyDrafts()
    go('settings', {}, true)
    try {
      localStorage.setItem('family-mode', 'no')
      sessionStorage.removeItem('shiti:family:recent')
      await change(await localSession(), localStorage.getItem('local-id') || '', true)
    } catch (e) {
      stop((e as Error).message)
    }
  }
  async function change(s: Session, id?: string, initial = false) {
    if (switching.current || lock.current) throw new Error('请等待上一次操作完成。')
    switching.current = true
    try {
      if (s.user && !s.students.length && s.user.role === 'owner')
        s = await api('students', 'POST', { name: '同学', state: empty() })
      const next = await loadStudent(s, id)
      if (!s.user || (session.user && s.user.username !== session.user.username)) clearFamilyDrafts()
      localStorage.setItem('family-mode', s.user ? 'yes' : 'no')
      if (!s.user || (session.user && session.user.username !== s.user.username))
        sessionStorage.removeItem('shiti:family:recent')
      if (!initial && s.students.length > 1 && p?.id !== next.id) visit(s, next.id)
      displayVisits(visits(s))
      profile(next)
      setSession(s)
      fail(undefined)
      stop('')
      if (!initial) {
        const sameSpace = s.user?.username === session.user?.username
        const to = sameSpace && page !== 'entry' && page !== 'review' ? page : 'settings'
        go(to, {}, true)
      }
    } finally {
      switching.current = false
    }
  }
  async function init() {
    try {
      if (localStorage.getItem('family-mode') === 'yes') {
        const session = await api('session')
        if (session.user) {
          await change(session, localStorage.getItem('family-id') || '', true)
          return
        }
        go('settings')
        notify('家庭登录已过期，请在设置中重新登录')
      }
      await change(await localSession(), localStorage.getItem('local-id') || '', true)
    } catch (e) {
      stop((e as Error).message)
    }
  }
  useEffect(() => {
    void init()
    const update = () => connection(!navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  useEffect(() => {
    const tick = () => {
      const date = day()
      setDay(date)
      if (
        !p ||
        !p.state.enabled ||
        clock() < p.state.reminder ||
        page === 'review' ||
        page === 'entry' ||
        modal ||
        detail ||
        document.hidden ||
        document.querySelector('dialog[open]')
      )
        return
      const key = 'reminded-' + p.id
      if (localStorage.getItem(key) !== date && plan(p.state, date).queue.length) {
        localStorage.setItem(key, date)
        dialog('reminder')
      }
    }
    const timer = setInterval(tick, 20000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [p, page, modal, detail, today])
  if (fatal)
    return (
      <div className="startup card stack">
        <h2>题库暂时无法打开</h2>
        <p>{fatal}</p>
        <button className="btn primary" onClick={init}>
          重试
        </button>
        <button
          className="btn"
          onClick={() =>
            localSession()
              .then((s) => change(s, localStorage.getItem('local-id') || ''))
              .catch((e) => stop(e.message))
          }
        >
          使用本机题库
        </button>
      </div>
    )
  if (!p)
    return (
      <div className="startup">
        <img src="/logo.svg" width="55" alt="拾题" />
        <p>正在打开题库…</p>
      </div>
    )
  async function save(state: State, name = p!.name) {
    if (lock.current || switching.current) return false
    lock.current = true
    const candidate = { ...p!, name, state }
    try {
      const next = await writeStudent(candidate, !!session.user)
      const updatedById = new Map(state.questions.map((q) => [q.id, q]))
      const changed = p!.state.questions.filter((q) => {
        const updated = updatedById.get(q.id)
        return (
          !updated ||
          updated.content !== q.content ||
          updated.practiceImage !== q.practiceImage ||
          updated.history.length !== q.history.length
        )
      })
      if (changed.length)
        clearDrafts(
          { id: p!.id, family: !!session.user },
          changed.map((q) => q.id),
        )
      profile(next)
      setSession({
        ...session,
        students: session.students.map((s) =>
          s.id === next.id ? { ...s, name, revision: next.revision } : s,
        ),
      })
      setDirty(false)
      return true
    } catch (e) {
      fail({ p: candidate, msg: (e as Error).message })
      return false
    } finally {
      lock.current = false
    }
  }
  async function remove(ids: string[]) {
    if (!confirm('确定删除 ' + ids.length + ' 道题及其图片、复习记录？此操作无法撤销。')) return false
    const ok = await save({ ...p!.state, questions: p!.state.questions.filter((q) => !ids.includes(q.id)) })
    if (ok) {
      view(undefined)
      notify('错题已删除')
    }
    return ok
  }
  const paper = (ids: string[]) => go('papers', { ids })
  const practice = (ids: string[]) => go('review', { ids })
  const heading =
    page === 'entry'
      ? route.edit
        ? '编辑错题'
        : route.photo
          ? '拍照录题'
          : '手动录入'
      : route.paper
        ? '纸质复习回录'
        : titles[page]
  const icp = import.meta.env.VITE_ICP_NUMBER
  const space = { id: p.id, family: !!session.user }
  const { queue } = plan(p.state, today),
    ready = queue.length
  const outstanding = page === 'home' ? drafts(space, p.state.questions)[0] : undefined
  const resume = outstanding
    ? () => {
        if (!outstanding.custom && queue[0]?.id === outstanding.id) return go('review')
        const rest =
          outstanding.custom ?? (queue.some((q) => q.id === outstanding.id) ? queue.map((q) => q.id) : [])
        go('review', { ids: [outstanding.id, ...rest.filter((id) => id !== outstanding.id)] })
      }
    : undefined
  const link = ([id, label, Icon]: (typeof links)[number]) => (
    <button className={page === id ? 'active' : ''} key={id} onClick={() => go(id)}>
      <Icon size={21} />
      {label}
      {id === 'review' && ready > 0 && <b>{ready}</b>}
    </button>
  )
  const device = session.user ? '家庭模式' : '本机模式'
  const family = !!session.user
  const date = (
    <span className="date">
      <CalendarDays size={16} />
      {cn(today, true)}&ensp;星期{'日一二三四五六'[new Date(today + 'T00:00:00Z').getUTCDay()]}
    </span>
  )
  return (
    <>
      <aside className="sidebar">
        <button className="brand" onClick={() => go('home')}>
          <img src="/logo.svg" alt="" />
          拾题
        </button>
        <nav>{links.slice(0, 6).map(link)}</nav>
        <div className="side-foot">
          <nav>
            {link(links[6])}
            <button onClick={() => dialog('help')}>
              <CircleHelp size={21} />
              使用帮助
            </button>
          </nav>
          <button className="device" onClick={() => go('settings')}>
            {family ? <Cloud /> : <HardDrive />}
            <span>
              <b>{device}</b>
              <small>{family ? '数据保存在家庭服务器' : '数据保存在此设备'}</small>
            </span>
            <ChevronRight size={15} />
          </button>
        </div>
      </aside>
      <main className={'page-' + page}>
        <div className="container">
          <header className="top">
            <div className="row">
              {page === 'entry' && (
                <button aria-label="返回" className="icon" onClick={() => go('book')}>
                  <ArrowLeft />
                </button>
              )}
              <h1>{heading}</h1>
              {page === 'home' && date}
            </div>
            <div className="tools">
              <button className="icon" aria-label="每日提醒" onClick={() => dialog('reminder')}>
                <Bell size={22} />
                {ready > 0 && <b />}
              </button>
              <button
                aria-label={'切换学生 · ' + p.name + ' · ' + p.state.grade}
                data-color={p.state.color || 'orange'}
                className="user"
                onClick={() => dialog('switch')}
              >
                <span className="avatar">
                  <img src="/logo.svg" alt="" />
                </span>
                <span className="student-id">
                  <b>{p.name}</b>
                  <small>{p.state.grade}</small>
                </span>
                <ChevronDown size={16} />
              </button>
            </div>
          </header>
          {offline && (
            <p className="hint offline">
              <WifiOff size={17} />
              {family
                ? '已断网，家庭题库需要联网才能保存。'
                : '已断网，可以继续本机录入和复习。识别和组卷需连接本站。'}
            </p>
          )}
          <div
            key={p.id + pageKey}
            onChangeCapture={() => {
              if (page === 'entry') setDirty(true)
            }}
          >
            {page === 'home' && (
              <Home
                practice={practice}
                resume={resume}
                p={p}
                today={today}
                add={add}
                go={go}
                open={view}
                remind={() => dialog('reminder')}
              />
            )}
            {page === 'entry' && (
              <Entry
                p={p}
                markDirty={() => setDirty(true)}
                save={save}
                notify={notify}
                original={route.edit}
                photo={!!route.photo}
                firstFile={route.file}
                family={family}
                finish={() => go('book', {}, true)}
                again={() => go('entry', { photo: true }, true)}
                manual={() => go('entry', { photo: false }, true)}
                cancel={() => go('book')}
              />
            )}
            {page === 'book' && <Notebook p={p} open={view} add={add} paper={paper} remove={remove} />}
            {page === 'settings' && (
              <Settings
                p={p}
                session={session}
                save={save}
                notify={notify}
                change={change}
                leaveFamily={leaveFamily}
              />
            )}
            {page === 'library' && (
              <Library
                initialGrade={p.state.grade}
                questions={p.state.questions}
                see={view}
                practice={practice}
                paper={paper}
              />
            )}
            {page === 'report' && <Reports state={p.state} today={today} practice={practice} paper={paper} />}
            {page === 'review' && (
              <Review
                space={space}
                risk={setDirty}
                state={p.state}
                today={today}
                save={save}
                custom={ids}
                paper={route.paper}
                home={() => go('home')}
                print={() => go('papers')}
                add={() => add(true)}
                notify={notify}
              />
            )}
            {page === 'papers' && (
              <Papers
                p={p}
                today={today}
                initial={ids || []}
                save={save}
                recall={(paper) => go('review', { paper })}
                notify={notify}
              />
            )}
          </div>
          {icp && (
            <footer className="registration">
              <a href="https://beian.miit.gov.cn/" rel="noreferrer" target="_blank">
                {icp}
              </a>
            </footer>
          )}
        </div>
      </main>
      {page !== 'entry' && (
        <nav className="mobile-nav">
          {links.slice(0, 2).map(link)}
          <button className="mobile-camera" onClick={() => add(true)}>
            <span>
              <Camera size={23} />
            </span>
            拍照录题
          </button>
          {links.slice(2, 4).map(link)}
        </nav>
      )}
      {detail && (
        <Detail
          q={detail}
          close={() => view(undefined)}
          edit={() => go('entry', { edit: detail })}
          remove={() => remove([detail.id])}
          practice={() => go('review', { ids: [detail.id] })}
        />
      )}
      {modal === 'switch' && (
        <Modal title="学习档案" close={() => dialog(undefined)}>
          <p className="muted">
            {device}　{session.user?.username}
          </p>
          {session.students.map((x) => (
            <button
              className={'btn between ' + (x.id === p.id ? 'current' : '')}
              key={x.id}
              onClick={async () => {
                if (x.id === p.id) return dialog(undefined)
                if (lock.current || switching.current) return
                if (dirty && !confirm('切换后未保存的修改会丢失，确定切换？')) return
                try {
                  await change(session, x.id)
                } catch (e) {
                  dialog(undefined)
                  notify((e as Error).message)
                }
              }}
            >
              {x.name}
              {p.id === x.id && <Check size={18} />}
            </button>
          ))}
          {recent.length > 0 && session.students.length > 1 && (
            <details className="profile-log">
              <summary>
                本机切换记录 <ChevronDown size={16} />
              </summary>
              {recent.map((x) => (
                <div key={x.id + x.at} className="between">
                  <span>{session.students.find((y) => y.id === x.id)?.name}</span>
                  <small>{visitTime(x.at)}</small>
                </div>
              ))}
              <button
                className="link"
                onClick={() => {
                  resetVisits(session)
                  displayVisits([])
                }}
              >
                清除切换记录
              </button>
            </details>
          )}
          <button className="btn" onClick={() => go('settings')}>
            <Gear size={18} />
            个人设置与学生管理
          </button>
          <button className="btn" onClick={() => go('library')}>
            <LibraryBig size={18} />
            教材知识库
          </button>
          <button className="btn" onClick={() => go('report')}>
            <ChartNoAxesCombined size={18} />
            学习报告
          </button>
          <button className="link" onClick={() => dialog('help')}>
            使用帮助
          </button>
        </Modal>
      )}
      {modal === 'help' && (
        <Modal title="开始使用拾题" close={() => dialog(undefined)}>
          <h3>1　收录一道题</h3>
          <p>
            用相机拍摄或粘贴截图，框选题目，遮住答案，再核对文字并填写知识点。配有教材索引时，可核对或改选系统匹配的课节。含图形时，复习展示请选择题图。也可以直接手动录入。
          </p>
          <h3>2　每天复习</h3>
          <p>
            新题当天订正，先作答再核对。作答会自动暂存，选择掌握程度才计入复习记录。连续独立熟练完成后，间隔依次为
            1、3、7、14、30、60 天。未完成的题目自动保留。
          </p>
          <h3>3　打印和回录</h3>
          <p>
            在组卷打印中一键下载今日学生卷，家长答案可单独打印。纸笔作答后，在已生成的试卷中点「回录结果」，按原题号打分。
          </p>
          <h3>4　保护学习记录</h3>
          <p>在个人设置中备份数据，或由家长创建家庭账号。手机可通过浏览器菜单将拾题添加到主屏幕。</p>
          <button className="btn primary" onClick={() => go('settings')}>
            个人设置
          </button>
        </Modal>
      )}
      {modal === 'reminder' && (
        <Reminders p={p} today={today} close={() => dialog(undefined)} edit={() => go('settings')} />
      )}
      {failed && (
        <Modal title="尚未保存" close={() => fail(undefined)}>
          <p>{failed.msg}</p>
          <button className="btn" onClick={() => backup(failed.p)}>
            导出本次修改的备份
          </button>
          <button className="btn primary" onClick={() => fail(undefined)}>
            返回继续编辑
          </button>
        </Modal>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
          <button onClick={() => toast('')} aria-label="关闭消息">
            <X size={16} />
          </button>
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
if ('serviceWorker' in navigator && location.port !== '5173')
  navigator.serviceWorker.register('/sw.js').catch(() => {})
