/** The page of all sites for the window. */
import type { IpcMain } from 'electron'
import { MOST_WORKS, readFeedAsk, type Feed } from '../../shared/feed'
import { isSourceId } from '../../shared/sources'
import type { FeedService } from './service'

export function registerFeed(ipcMain: IpcMain, feed: () => FeedService): void {
  ipcMain.handle('feed:get', (_event, ask: unknown, count: unknown, until: unknown): Promise<Feed> =>
    feed().feed(readFeedAsk(ask), typeof count === 'number' && count > 0 ? Math.min(MOST_WORKS, Math.ceil(count)) : 0, typeof until === 'number' && until >= 0 ? until : undefined))
  ipcMain.handle('feed:refresh', (_event, sites: unknown) => feed().refresh(Array.isArray(sites) ? sites.filter(isSourceId) : undefined))
}
