/** IPC for adding, renaming, moving and removing sites. */
import type { IpcMain, WebContents } from 'electron'
import type { SiteCheck, SiteDefinition, SiteInfo } from '../shared/sites'
import type { SiteManager } from './sites'
import { siteOrigin } from './sources/detect-site'

const describe = ({ id, name, baseUrl, language }: SiteDefinition): SiteInfo => ({ id, name, baseUrl, language })
const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export function registerSiteIpc(ipcMain: IpcMain, sites: () => SiteManager, changed: () => void): void {
  /** The site found by the last successful check, and the address it was asked for. Only that one can be added: the window never supplies a recipe. */
  let checked: { site: SiteDefinition; asked: string } | null = null
  let running = 0

  ipcMain.handle('sites:check', async (event, address: unknown, moving: unknown): Promise<SiteCheck> => {
    const run = ++running
    checked = null
    const sender: WebContents = event.sender
    const typed = text(address).slice(0, 500)
    const result = await sites().check(typed, (step, state) => {
      if (run === running && !sender.isDestroyed()) sender.send('sites:check-step', step, state)
    }, text(moving))
    if (run === running && result.site) checked = { site: result.site, asked: siteOrigin(typed) ?? result.site.baseUrl }
    return result
  })
  ipcMain.handle('sites:add', (_event, name: unknown): SiteInfo => {
    if (!checked) throw new Error('Check the site first.')
    const { site, asked } = checked, named = { ...site, name: text(name).trim().slice(0, 60) || site.name }
    checked = null
    const { id, move } = sites().add(named, asked)
    changed()
    return { ...describe({ ...named, id }), ...(move ? { former: move.former } : {}) }
  })
  ipcMain.handle('sites:move', (_event, id: unknown): SiteInfo => {
    if (!checked) throw new Error('Check the site first.')
    const { site } = checked
    checked = null
    sites().move(text(id), site, true)
    changed()
    return describe(site)
  })
  ipcMain.handle('sites:rename', (_event, id: unknown, name: unknown) => { sites().rename(text(id), text(name)); changed() })
  ipcMain.handle('sites:remove', (_event, id: unknown) => { sites().remove(text(id)); changed() })
  ipcMain.handle('sites:removed', () => sites().removed().map(describe))
  ipcMain.handle('sites:restore', (_event, id: unknown) => { sites().restore(text(id)); changed() })
}
