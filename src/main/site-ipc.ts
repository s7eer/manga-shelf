/** IPC for adding, renaming, moving and removing sites. */
import type { IpcMain, WebContents } from 'electron'
import type { SiteCheck, SiteDefinition, SiteInfo } from '../shared/sites'
import type { SiteManager } from './sites'

const describe = (site: SiteDefinition): SiteInfo => ({ id: site.id, name: site.name, baseUrl: site.baseUrl, language: site.language })
const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export function registerSiteIpc(ipcMain: IpcMain, sites: () => SiteManager, changed: () => void): void {
  /** The site found by the last successful check. Only that one can be added: the window never supplies a recipe. */
  let checked: SiteDefinition | null = null
  let running = 0

  ipcMain.handle('sites:check', async (event, address: unknown): Promise<SiteCheck> => {
    const run = ++running
    checked = null
    const sender: WebContents = event.sender
    const result = await sites().check(text(address).slice(0, 500), (step, state) => {
      if (run === running && !sender.isDestroyed()) sender.send('sites:check-step', step, state)
    })
    if (run === running && result.site) checked = result.site
    return result
  })
  ipcMain.handle('sites:add', (_event, name: unknown): SiteInfo => {
    if (!checked) throw new Error('Check the site first.')
    const site = { ...checked, name: text(name).trim().slice(0, 60) || checked.name }
    checked = null
    sites().add(site)
    changed()
    return describe(site)
  })
  ipcMain.handle('sites:move', (_event, id: unknown): SiteInfo => {
    if (!checked) throw new Error('Check the site first.')
    const site = checked
    checked = null
    sites().move(text(id), site)
    changed()
    return describe(site)
  })
  ipcMain.handle('sites:rename', (_event, id: unknown, name: unknown) => { sites().rename(text(id), text(name)); changed() })
  ipcMain.handle('sites:remove', (_event, id: unknown) => { sites().remove(text(id)); changed() })
  ipcMain.handle('sites:restore', (_event, id: unknown) => { sites().restore(text(id)); changed() })
  ipcMain.handle('sites:hidden', () => sites().hidden().map(describe))
}
