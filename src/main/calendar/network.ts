/**
 * The connection the calendar asks the magazines and MangaUpdates through: the one of the sites, apart from the app's own
 * and past the address guard. A suite without a network, whichever switch it uses for that, keeps the calendar off it too.
 */
import type { CalendarFetch } from './asker'

interface Options {
  /** Development builds only: a server on this computer that plays all of them, each under its name: http://localhost:1/@www.shonenjump.com/... */
  fake?: string
  env: Record<string, string | undefined>
  real: (url: string, init: RequestInit) => Promise<Response>
  local: (url: string, init: RequestInit) => Promise<Response>
}

const OFF = ['MANGA_SHELF_CALENDAR_OFF', 'MANGA_SHELF_ANILIST_OFF', 'MANGA_SHELF_SOURCES_OFF']

export function calendarFetch({ fake, env, real, local }: Options): CalendarFetch {
  return (url, init) => {
    if (fake) return local(url.replace(/^https:\/\//, `${fake}/@`), init)
    if (OFF.some((name) => env[name] === '1')) return Promise.reject(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }))
    return real(url, init)
  }
}
