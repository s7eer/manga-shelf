import { ipcMain } from 'electron'
import { promises as fsp } from 'node:fs'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ClaudeCode, findClaude } from './claude-code'
import { parseEnhanceSource } from './enhance'
import { Translator } from './translate'

export interface TranslateIpcOptions {
  userData: string
  isAllowedFile(path: string): boolean
  /** Development only: a script that answers in place of Claude Code. */
  fake?: string
}

/** Set up chapter translation and its channels. Returns what stops it when the app closes. */
export function registerTranslation(options: TranslateIpcOptions): () => void {
  const directory = join(options.userData, 'translations')
  mkdirSync(directory, { recursive: true })
  const { fake } = options
  // Claude Code runs in this folder of ours: there is no project in it to read.
  const claude = new ClaudeCode(fake ? () => ({ file: process.execPath, args: [fake], env: { ELECTRON_RUN_AS_NODE: '1' } }) : () => findClaude(), directory)
  const translator = new Translator({
    directory,
    claude,
    fileStamp: async (sourceUrl) => {
      const source = parseEnhanceSource(sourceUrl, options.isAllowedFile)
      if (!source) return ''
      const stat = await fsp.stat(source.path)
      return `${stat.size}:${Math.round(stat.mtimeMs)}`
    }
  })
  ipcMain.handle('translate:state', () => translator.state())
  ipcMain.handle('translate:load', (_event, key: unknown) => translator.load(key))
  ipcMain.handle('translate:save', (_event, key: unknown, value: unknown) => translator.save(key, value))
  ipcMain.handle('translate:forget', (_event, key: unknown) => translator.forget(key))
  ipcMain.handle('translate:pages', (_event, request: unknown) => translator.translate(request))
  ipcMain.on('translate:cancel', () => translator.cancel())
  return () => claude.stopAll()
}
