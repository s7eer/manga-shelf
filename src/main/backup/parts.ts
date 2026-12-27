import type { Series } from '../../shared/types'
import { COVER_NAME } from '../covers'

export const coverFiles = ({ customCovers, awayCovers }: Series): string[] => [...Object.values(customCovers ?? {}), ...Object.values(awayCovers ?? {})]

/**
 * What a backup is made of: the only list of it. Its parts are called and lie as in the app's data folder, so the data
 * folder of a version that made no backups can be read the same way (source.ts), and whoever unpacks a backup by hand
 * finds what he expects.
 */

/** The form of the file. Only raise it when an older app must not open it: parts it does not know are passed over anyway. */
export const FORMAT = 1
export const APP = 'Manga Shelf'

export const PARTS = {
  /** What this is, which version made it, and when. */
  about: 'backup.json',
  library: 'library.json',
  settings: 'settings.json',
  /** What the window keeps by itself (state/window-choices.ts). */
  choices: 'window.json',
  sites: 'sites.json',
  reminders: 'reminders.json',
  saved: 'saved-chapters.json',
  /** The table of known works, where somebody has one (feed/known-works.ts): the app cannot get it again. */
  known: 'known-works.json',
  /** The library once more, as far from the first as it can be: whatever is damaged or cut off, one of them is whole. */
  again: 'again/library.json'
} as const

export const COVERS = 'covers'
/** Whose translation each file is, told so that it is true on every PC (translation-places.ts). */
export const TRANSLATED = 'translations/places.json'
/** Names books (Arabic, then English), translated chapters of comics, the lines that were mended in them, translated chapters of novels. A file is called by a hash of what it belongs to. */
export const TEXT_FOLDERS = ['translations/names', 'translations/names/en', 'translations', 'translations/mends', 'translations/novels'] as const
export const KEPT_TEXT = /^[a-f0-9]{40}\.json$/
export const isCover = (name: string): boolean => name.startsWith(`${COVERS}/`) && COVER_NAME.test(name.slice(COVERS.length + 1))

/** The largest each part may be. A file from somewhere may say anything of itself. */
export const MOST = { library: 256 * 1024 * 1024, part: 32 * 1024 * 1024, text: 16 * 1024 * 1024, cover: 25 * 1024 * 1024 } as const

/**
 * What else lies in the data folder and is left out on purpose, with the reason. tests/backup-parts.test.ts reads the
 * sources and fails when the app keeps something that is neither here nor above: then somebody has to say whether a
 * person would miss it on a new PC.
 */
export const LEFT_OUT: Record<string, string> = {
  'calendar.json': 'asked for again',
  'anime.json': 'asked for again',
  'anilist-cache.json': 'asked for again',
  'volume-lookup.json': 'asked for again',
  'chapter-numbers.json': 'learned again from the sites',
  'feed.json': 'the newest series of the sites are asked for again',
  'most-read.json': 'asked for again',
  'site-lists.json': 'what the kept lists of sites say is asked for again; their addresses are among the sites',
  'anilist-sync.json': 'made anew from the read marks once somebody signs in',
  'source-downloads.json': 'what still waits to be downloaded',
  'keep-ahead.json': 'which chapters could not be had ahead of their reader',
  'upscale-jobs.json': 'what still waits to be enlarged',
  'weekly-backup.json': 'which backups were made on this PC',
  'opened.json': 'places in files that are not in the library',
  'test-app-update.yml': 'only for tests',
  'test-update-install.json': 'only for tests',
  thumbnails: 'drawn again',
  'open-book': 'drawn again',
  'enhance-cache': 'made again',
  unpacked: 'made again',
  'web-pictures': 'loaded again',
  'web-chapters': 'loaded again',
  'novel-texts': 'downloaded chapters of novels are loaded again, as those of manga are',
  'sample.json': 'the page that shows the lettering, from the next translated chapter'
}
