import { ipcRenderer } from 'electron'
import type { TranslationFileApi } from '../shared/translation-file'

/** Translations as files, for the window (main/translation-file-ipc.ts). */
export const translationFiles: TranslationFileApi = {
  keptTranslations: (keys) => ipcRenderer.invoke('translation-file:kept', keys),
  pagesHere: (sourceId, chapterUrl) => ipcRenderer.invoke('translation-file:pages', sourceId, chapterUrl),
  saveTranslationFile: (wish) => ipcRenderer.invoke('translation-file:save', wish),
  showTranslationFile: () => ipcRenderer.send('translation-file:show'),
  openTranslationFile: (path) => ipcRenderer.invoke('translation-file:open', path),
  keepTranslations: (wish) => ipcRenderer.invoke('translation-file:keep', wish),
  removeTranslations: (keys, work, others) => ipcRenderer.invoke('translation-file:remove', keys, work, others)
}
