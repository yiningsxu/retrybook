import { useState } from 'react'
import { Monitor, Sun, Moon, TextCursorInput } from 'lucide-react'

const modes = { light: '浅色', dark: '深色', system: '跟随系统' }
const sizes = { standard: '标准', large: '大号', extra: '特大' }
type Mode = keyof typeof modes
type Size = keyof typeof sizes
const preference = matchMedia('(prefers-color-scheme: dark)')
let mode: Mode = 'light'
let size: Size = 'standard'
try {
  const current = JSON.parse(localStorage.getItem('shiti:appearance') || '{}')
  if (typeof current?.mode === 'string' && Object.hasOwn(modes, current.mode)) mode = current.mode as Mode
  if (typeof current?.size === 'string' && Object.hasOwn(sizes, current.size)) size = current.size as Size
} catch {
  /* fall back to the original notebook palette */
}
function apply() {
  const dark = mode === 'dark' || (mode === 'system' && preference.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.dataset.reading = size
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#191b19' : '#fafaf8')
}
apply()
preference.addEventListener?.('change', apply)
export default function Appearance() {
  const [selected, setMode] = useState(mode)
  const [reading, setSize] = useState(size)
  const [error, setError] = useState(false)
  function change(next: Mode, font: Size) {
    setMode(next)
    mode = next
    setSize(font)
    size = font
    apply()
    try {
      localStorage.setItem('shiti:appearance', JSON.stringify({ mode, size }))
      setError(false)
    } catch {
      setError(true)
    }
  }
  return (
    <section className="card stack appearance">
      <div className="between wrap">
        <h2>
          <TextCursorInput />
          外观与阅读
        </h2>
        <small>仅在本机生效 · 自动保存</small>
      </div>
      <div className="display-select" role="group" aria-label="界面模式">
        {(Object.keys(modes) as Mode[]).map((k) => {
          const Icon = k === 'light' ? Sun : k === 'dark' ? Moon : Monitor
          return (
            <button key={k} aria-pressed={k === selected} onClick={() => change(k, reading)}>
              <Icon size={17} />
              {modes[k]}
            </button>
          )
        })}
      </div>
      <div className="stack tight">
        <strong>阅读字号</strong>
        <div className="display-select" role="group" aria-label="阅读字号">
          {(Object.keys(sizes) as Size[]).map((k) => (
            <button key={k} aria-pressed={k === reading} onClick={() => change(selected, k)}>
              {sizes[k]}
            </button>
          ))}
        </div>
        <div className="type-preview">示例　解方程 3x + 5 = 20。</div>
        <small>调整题干、解答和笔记的字号。原始题图和打印版式保持不变。</small>
      </div>
      {error && (
        <span className="danger" role="alert">
          浏览器未能保存偏好，本次设置只在当前页面有效。
        </span>
      )}
    </section>
  )
}
