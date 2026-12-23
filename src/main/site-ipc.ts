/** IPC for adding, renaming, moving and removing sites. */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { IpcMain, WebContents } from 'electron'
import type { SiteCheck, SiteDefinition, SiteInfo } from '../shared/sites'
import type { SiteManager } from './sites'

/** Addresses of this computer or a home network: a site never lives there. */
export function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 6) {
    const mapped = /::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1]
    return mapped ? isPrivateAddress(mapped) : /^(?:::1?$|f[cd]|fe[89ab])/i.test(address)
  }
  const [a, b] = address.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || a >= 224
}

export async function isPublicHost(host: string): Promise<boolean> {
  try {
    const found = await lookup(host, { all: true })
    return found.length > 0 && found.every((entry) => !isPrivateAddress(entry.address))
  } catch {
    // Not found: the check itself reports the site as unreachable.
    return true
  }
}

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
