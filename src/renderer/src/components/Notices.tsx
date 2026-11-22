import { useEffect, useState } from 'react'

/** Small non-blocking notices ("Added: One Piece") shown at the bottom of the window. */

interface Notice {
  id: number
  text: string
}

const NOTICE_MS = 6000
let nextId = 1
const listeners = new Set<(notice: Notice) => void>()

export function showNotice(text: string): void {
  const notice = { id: nextId++, text }
  for (const listener of listeners) listener(notice)
}

export function Notices() {
  const [notices, setNotices] = useState<Notice[]>([])

  useEffect(() => {
    const timers = new Set<number>()
    const add = (notice: Notice) => {
      setNotices((list) => [...list.slice(-3), notice])
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        setNotices((list) => list.filter((item) => item.id !== notice.id))
      }, NOTICE_MS)
      timers.add(timer)
    }
    listeners.add(add)
    return () => {
      listeners.delete(add)
      for (const timer of timers) window.clearTimeout(timer)
    }
  }, [])

  return (
    <div className="notices" role="status" aria-live="polite">
      {notices.map((notice) => (
        <p key={notice.id} className="notice" data-testid="notice">{notice.text}</p>
      ))}
    </div>
  )
}
