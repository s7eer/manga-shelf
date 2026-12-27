/**
 * What the window keeps in its own storage, sorted by whether somebody would miss it on a new PC. tests/backup-parts.test.ts
 * fails when a name stands in neither list: whoever adds one says here where it belongs.
 */
import type { WindowChoices } from '../../../shared/backup'
import { chosenIn } from '../../../shared/chosen'
import { readNovelPrefs } from '../novel/prefs'

/** For a backup. A name with a dot at its end stands for all that begin with it. */
export const KEPT_CHOICES: readonly string[] = ['manga-shelf.novel', 'manga-shelf:library', 'manga-shelf:sites-choice', 'manga-shelf.web-work.', 'manga-shelf:volume-checks', 'manga-shelf:translate-anyway', 'manga-shelf:translate-anyway:en', 'manga-shelf:translate-next']
/** Looked at or loaded again by itself. */
export const PASSING_NOTES: readonly string[] = ['manga-shelf:key-art', 'manga-shelf:site-art', 'manga-shelf:pictures', 'manga-shelf:cover-shapes', 'manga-shelf:sites-visit', 'manga-shelf:site-stories', 'manga-shelf.work-pages', 'manga-shelf:work-places', 'manga-shelf:work-facts', 'manga-shelf.gone-pages', 'manga-shelf:lookups-waiting', 'manga-shelf:work-colour']

/** Several things under one name, and how they are before anybody chose: of these only what was chosen here stays. Without a usual one all of it does. */
const TOGETHER: Record<string, object> = {
  'manga-shelf.novel': readNovelPrefs(null), 'manga-shelf:library': { kind: null, sort: 'read' },
  // By work.
  'manga-shelf:volume-checks': {},
  // Names of works.
  'manga-shelf:translate-anyway': [],
  'manga-shelf:translate-anyway:en': []
}

const isKept = (key: string): boolean => KEPT_CHOICES.some((name) => (name.endsWith('.') ? key.startsWith(name) : key === name))

export function windowChoices(): WindowChoices {
  try {
    return Object.fromEntries(Object.keys(localStorage).filter(isKept).map((key) => [key, localStorage.getItem(key) ?? '']))
  } catch {
    return {}
  }
}

/** The choices of a backup, where nothing was chosen here. Each is read by the page it belongs to when the window loads again. */
export function takeChoices(choices: WindowChoices): void {
  for (const [key, value] of Object.entries(choices)) {
    if (!isKept(key)) continue
    try {
      const own = localStorage.getItem(key)
      if (own === null) localStorage.setItem(key, value)
      else if (Array.isArray(TOGETHER[key])) localStorage.setItem(key, JSON.stringify([...new Set([...JSON.parse(own) as unknown[], ...JSON.parse(value) as unknown[]])]))
      else if (TOGETHER[key]) localStorage.setItem(key, JSON.stringify({ ...JSON.parse(value) as object, ...chosenIn(JSON.parse(own) as object, TOGETHER[key]) }))
    } catch { /* The usual choice, as at the first start. */ }
  }
}
