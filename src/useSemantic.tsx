import { useEffect, useRef, useState } from 'react'
import { BookOpen, RefreshCw, ScanSearch } from 'lucide-react'
import type { Similarity } from './semantic.ts'

const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
type Data = { text: string; result?: Similarity; failed?: boolean }
export function useSemantic(content: string, enabled: boolean) {
  const [data, save] = useState<Data>()
  const [requested, request] = useState({ text: '', version: 0 })
  const [busy, setBusy] = useState(false)
  const running = useRef<AbortController | undefined>(undefined)
  const current = data?.text === content ? data : undefined
  const run =
    enabled &&
    content.trim().length >= 4 &&
    content.length <= 6000 &&
    !current &&
    (local || requested.text === content)
  useEffect(() => {
    if (!run) {
      setBusy(false)
      return
    }
    const signal = new AbortController()
    running.current = signal
    const start = window.setTimeout(
      async () => {
        setBusy(true)
        const timer = window.setTimeout(() => signal.abort('timeout'), 14000)
        try {
          const r = await fetch('/api/semantic', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: content }),
            signal: signal.signal,
          })
          if (!r.ok) throw new Error()
          const result = await r.json()
          if (!Array.isArray(result?.rows) || !result.rows.length) throw new Error()
          if (!signal.signal.aborted) save({ text: content, result })
        } catch {
          if (!signal.signal.aborted || signal.signal.reason === 'timeout')
            save({ text: content, failed: true })
        } finally {
          clearTimeout(timer)
          if (running.current === signal) setBusy(false)
        }
      },
      local && requested.text !== content ? 430 : 0,
    )
    return () => {
      clearTimeout(start)
      signal.abort()
      if (running.current === signal) running.current = undefined
    }
  }, [content, run, requested.version])
  function seed(text: string, result?: Similarity | null) {
    running.current?.abort()
    setBusy(false)
    save(result?.rows?.length ? { text, result } : result === null ? { text, failed: true } : undefined)
  }
  function retry() {
    save(undefined)
    request((s) => ({ text: content, version: s.version + 1 }))
  }
  const status =
    enabled && content.trim().length >= 4 && content.length <= 6000 ? (
      <div className="semantic-status" aria-live="polite">
        {current?.result ? (
          <>
            <ScanSearch size={14} />
            语义与关键词匹配
          </>
        ) : busy ? (
          <>
            <RefreshCw size={14} className="photo-spin" />
            正在检索教材…
          </>
        ) : current?.failed ? (
          <>
            <BookOpen size={14} />
            语义服务不可用，已用关键词匹配<button onClick={retry}>重试</button>
          </>
        ) : !local ? (
          <>
            <button onClick={retry}>启用语义匹配</button>仅将当前题干发至本站
          </>
        ) : null}
      </div>
    ) : null
  return { semantic: current?.result, status, seed }
}
