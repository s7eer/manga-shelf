import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { errorCode } from './fs-safe'

/**
 * Where everything is kept that is not in the usual folder; null when it is. Started from the source the app has a folder of
 * its own in the checkout: it leaves the library of the installed app alone, and both can be open at once.
 */
export const ownDataFolder = ({ isPackaged, root, asked }: { isPackaged: boolean; root: string; asked?: string }): string | null =>
  asked ? resolve(asked) : isPackaged ? null : join(root, '.tmp', 'library')

/**
 * Why nothing can be saved in the app's own folder, in words for a message box;
 * null when it can. Everything the app keeps lies there, also the lock that
 * tells whether it is open already: without this check it closed again without
 * a word, as if a second copy had been started.
 */
export function dataFolderProblem(folder: string): string | null {
  const probe = join(folder, `.can-write-${process.pid}`)
  try {
    mkdirSync(folder, { recursive: true })
    writeFileSync(probe, '')
    return null
  } catch (error) {
    console.error('The data folder cannot be written', folder, error)
    return errorCode(error) === 'ENOSPC'
      ? `The drive is full, so Manga Shelf cannot save anything:\n${folder}\n\nFree some space, then open Manga Shelf again.`
      : `Manga Shelf cannot write into its own folder, so nothing you read would be remembered:\n${folder}\n\nCheck that the folder is not read-only and that its drive is connected. A protection program can also stand in the way: allow Manga Shelf there, then open it again.`
  } finally {
    try { unlinkSync(probe) } catch { /* it was never made */ }
  }
}
