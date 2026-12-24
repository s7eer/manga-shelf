/**
 * A page names the NEXT day. On that day itself it often names the one after it already, and what comes today would be gone
 * from the calendar. So a printed day that has come since is kept beside the new one. Pure.
 */
import { startInTokyo, type Day } from './days'
import type { PageRead } from './pages'

export interface CameAndNext { came?: Day; next?: Day | null }

/** The last day that was printed and has come, after its page was read again. `hour`: when its chapters are there, in Japan. */
export function cameOf(before: CameAndNext | null | undefined, fresh: CameAndNext, now: number, hour = 0): Day | undefined {
  if (fresh.came) return fresh.came
  const day = before?.next
  // One that was moved before it came did not come.
  return day && day !== fresh.next && startInTokyo(day, hour) <= now ? day : before?.came
}

/** The same for every magazine and every work on a page. */
export function withCame(before: PageRead | null | undefined, fresh: PageRead, now: number): PageRead {
  if (!before) return fresh
  for (const [id, read] of Object.entries(fresh.issues)) {
    const old = before.issues[id]
    // A page that names the issue on sale knows it better.
    const came = read.issue || !old ? undefined : cameOf({ came: old.issue, next: old.next }, read, now)
    if (came) read.issue = came
  }
  for (const [key, work] of Object.entries(fresh.own)) {
    const came = cameOf(before.own[key], work, now, before.own[key]?.hour)
    if (came) work.came = came
  }
  return fresh
}
