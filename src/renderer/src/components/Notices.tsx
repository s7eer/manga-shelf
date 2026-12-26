import { useEffect, useState } from 'react'
import { isInSight, onSight } from '../state/sight'
import type { NoticeAction } from './notice-action'

/** Small non-blocking notices ("Added: One Piece") shown at the bottom of the window. */

export type { NoticeAction }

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
    /** Came while the window was minimised: they would run out before anybody has seen them. */
    let unseen: Notice[] = []
    const dismiss = (id: number) => setNotices((list) => list.filter((item) => item.id !== id))
    const count = (notice: Notice) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        dismiss(notice.id)
      }, notice.duration)
      timers.add(timer)
    }
    const add = (notice: Notice) => {
      dismiss(notice.id)
      setNotices((list) => [...list.slice(-3), notice])
      if (isInSight()) count(notice)
      else unseen.push(notice)
    }
    listeners.add(add)
    const off = onSight(() => {
      if (!isInSight()) return
      for (const notice of unseen) count(notice)
      unseen = []
    })
    return () => {
      listeners.delete(add)
      off()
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
