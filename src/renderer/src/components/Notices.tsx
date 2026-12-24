import { useEffect, useState } from 'react'

/** Small non-blocking notices ("Added: One Piece") shown at the bottom of the window. */

export interface NoticeAction {
  label: string
  run(): void
}

interface Notice {
  id: number
  text: string
  actions: NoticeAction[]
  duration: number
}

const NOTICE_MS = 6000
/** Actionable notices (Undo, Review online info) stay long enough to be used. */
export const ACTION_NOTICE_MS = 12_000
let nextId = 1
const listeners = new Set<(notice: Notice) => void>()

export function showNotice(text: string, actions: NoticeAction[] = []): void {
  const list = actions.filter((action) => action.label && typeof action.run === 'function')
  const notice: Notice = {
    id: nextId++,
    text,
    actions: list,
    // Two or three sentences stay long enough to be read.
    duration: list.length ? ACTION_NOTICE_MS : Math.max(NOTICE_MS, text.length * 55)
  }
  for (const listener of listeners) listener(notice)
}

export function Notices() {
  const [notices, setNotices] = useState<Notice[]>([])

  useEffect(() => {
    const timers = new Set<number>()
    const dismiss = (id: number) => setNotices((list) => list.filter((item) => item.id !== id))
    const add = (notice: Notice) => {
      dismiss(notice.id)
      setNotices((list) => [...list.slice(-3), notice])
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        dismiss(notice.id)
      }, notice.duration)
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
        <p key={notice.id} className="notice" data-testid="notice">
          <span className="notice-text">{notice.text}</span>
          {notice.actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className="notice-action"
              data-testid="notice-action"
              onClick={() => {
                setNotices((list) => list.filter((item) => item.id !== notice.id))
                action.run()
              }}
            >
              {action.label}
            </button>
          ))}
        </p>
      ))}
    </div>
  )
}
