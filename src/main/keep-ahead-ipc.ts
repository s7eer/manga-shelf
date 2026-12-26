/** Puts the keeper of the next chapters (keep-ahead.ts) into the app: the sites and their pictures, the drive, Windows, and what the window may say. */
import type { IpcMain } from 'electron'
import { KEEP_AHEAD, type AheadState } from '../shared/keep-ahead'
import type { SourceId } from '../shared/sources'
import type { AppSettings } from '../shared/types'
import { KeepAhead, type AheadAnswer, type KeepAheadOptions } from './keep-ahead'
import { Metered } from './metered'
import type { SiteTexts } from './novel/site-texts'
import type { PageLists } from './page-lists'
import type { PictureStore } from './picture-store'
import type { SavedChapters } from './saved-chapters'
import { picturesIn } from './sources/novel-text'
import type { SourceService } from './sources/service'

export interface KeepAheadApp {
  service: SourceService
  store: PictureStore
  lists: PageLists
  saved: SavedChapters
  texts: SiteTexts
  settings(): AppSettings
  /** undefined = the usual number. */
  choose(count: number | undefined): AppSettings
  /** There is some connection. */
  online(): boolean
  /** Test hook of development builds: stands in for what Windows says of the connection. */
  metered?: () => boolean | undefined
  tell(state: AheadState): void
}

export function registerKeepAhead(ipcMain: IpcMain, app: KeepAheadApp, options: KeepAheadOptions): KeepAhead {
  const { service, store, lists, saved, texts } = app
  const windows = new Metered()
  const names = (images: string[]): string[] => images.map((url) => service.pictureName(url))
  const novel = async (sourceId: SourceId, url: string): Promise<AheadAnswer> => {
    const answer = await service.novelChapter(sourceId, url)
    return answer.ok ? { ok: true, images: picturesIn(answer.value), text: true } : { ok: false, error: answer.error }
  }
  const keeper = new KeepAhead({
    count: () => app.settings().keepAhead ?? KEEP_AHEAD,
    known: ({ sourceId, url, text }) => service.pagesHere(sourceId, url, text),
    ask: async ({ sourceId, url, text }) => {
      if (text) return novel(sourceId, url)
      const pages = await service.chapterPages(sourceId, url, { fresh: true, ahead: true })
      if (!pages.ok) return { ok: false, error: pages.error }
      // A site with comics and novels says of a chapter what nobody had said of the work.
      return pages.value.text ? novel(sourceId, url) : { ok: true, images: pages.value.images }
    },
    isSaved: ({ url, text }) => (text ? texts.isSaved(url) : saved.isHere(url)),
    sizes: (images) => store.sizes(names(images)),
    fetch: ({ sourceId, url }, image, signal) => service.fetchAhead(sourceId, url, image, signal),
    hold: (images, chapters) => {
      lists.hold(chapters)
      return store.hold(names(images))
    },
    room: async () => (await store.stats()).capBytes,
    busy: service.busy,
    online: app.online,
    isMetered: async () => app.metered?.() ?? windows.isMetered(),
    changed: app.tell
  }, options)

  ipcMain.handle('keep-ahead:state', () => keeper.state())
  ipcMain.handle('keep-ahead:choose', (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Invalid choice')
    const settings = app.choose(on ? undefined : 0)
    keeper.chosen()
    return settings
  })
  return keeper
}
