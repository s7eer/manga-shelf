/** What Home says of the next chapter of the work in front. Pure, no React. */
import { clockHere, dayHere, dayWords } from '../../../shared/calendar/days'
import type { When } from '../../../shared/calendar/when'

/** "New chapter on Sunday 3 January". "Next" is what its reader opens next, everywhere on Home. Null where nobody names a day. */
export function nextChapterWords(when: When | null, now: number, zone?: string): string | null {
  if (!when?.day || when.state !== 'day' || when.sure === null) return null
  const today = dayHere(now, zone)
  if (when.sure === 'out') return 'A new chapter came out today'
  const day = dayWords(when.day, today)
  if (when.or) return `New chapter ${/^To/.test(day) ? day.toLowerCase() : `on ${day}`} or a week later`
  const sure = when.sure === 'own' || when.sure === 'printed' || when.sure === 'shop' ? '' : 'probably '
  if (when.day !== today) return `New chapter ${sure}${day === 'Tomorrow' ? 'tomorrow' : `on ${day}`}`
  return `New chapter ${sure}today${when.sure !== 'likely' && when.at! > now ? ` from ${clockHere(when.at!, zone)}` : ''}`
}
