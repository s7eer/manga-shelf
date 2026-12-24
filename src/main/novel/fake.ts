import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import type { NovelText } from '../../shared/novel'
import type { LookupResult } from '../../shared/online'
import type { NovelParts } from '../novel-ipc'

/**
 * Tests only: a folder of JSON files, one NovelText each, answers in place of book files and sites
 * (MANGA_SHELF_FAKE_NOVEL). A chapter's file is named by its id, or by the end of its address. Without
 * a folder there is nothing here, and the real parts stay as they are.
 */
export function fakeNovels(folder: string | undefined): Partial<Pick<NovelParts, 'readFile' | 'readSite'>> {
  if (!folder) return {}
  const read = async (id: string): Promise<LookupResult<NovelText>> => {
    try {
      return { ok: true, value: JSON.parse(await fsp.readFile(join(folder, `${id.replace(/[^\w.-]/g, '_')}.json`), 'utf8')) as NovelText }
    } catch {
      return { ok: false, error: 'not-found', message: 'This chapter could not be read. The book may have been moved.' }
    }
  }
  return {
    readFile: (_path, id) => read(id),
    readSite: (_sourceId, url) => read(url.split('/').filter(Boolean).pop() ?? '')
  }
}
