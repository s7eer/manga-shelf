/** Looks at the PC for light mode (shared/light-mode.ts) and tells the window, before it draws anything, whether it is on. */
import { cpus, totalmem } from 'node:os'
import type { App, IpcMain } from 'electron'
import { isLightChoice, lightMode, type LightChoice, type LightMode, type Machine } from '../shared/light-mode'

/** Windows' own stand-in for a graphics card, which every PC lists. */
const MICROSOFT = 0x1414

async function hasCard(app: App): Promise<boolean | null> {
  try {
    const { gpuDevice } = await app.getGPUInfo('basic') as { gpuDevice?: { vendorId?: number }[] }
    return gpuDevice?.length ? gpuDevice.some((device) => !!device.vendorId && device.vendorId !== MICROSOFT) : null
  } catch {
    return null
  }
}

/** Test hook (development builds only): "4 8 none" stands for 4 processors, 8 GB and no graphics card. */
function pretended(app: App): Machine | null {
  const [processors, memoryGB, card] = (app.isPackaged ? '' : process.env.MANGA_SHELF_MACHINE ?? '').split(' ')
  return processors ? { processors: Number(processors), memoryGB: Number(memoryGB), card: card !== 'none' } : null
}

export function registerLightMode(app: App, ipcMain: IpcMain, setting: { get(): LightChoice; smooth(): boolean; set(choice: LightChoice): void }): void {
  const machine: Machine = pretended(app) ?? { processors: cpus().length, memoryGB: totalmem() / 1024 ** 3, card: null }
  // Usually known long before the window asks; it asks a second time for the case that it was not.
  const looked = machine.card === null ? hasCard(app).then((card) => { machine.card = card }) : Promise.resolve()
  const now = (): LightMode => lightMode(setting.get(), machine, setting.smooth())

  ipcMain.on('light-mode:now', (event) => { event.returnValue = now().on })
  ipcMain.handle('light-mode:get', () => looked.then(now))
  ipcMain.handle('light-mode:set', (_event, choice: unknown) => {
    if (!isLightChoice(choice)) throw new Error('Invalid light mode')
    setting.set(choice)
    return now()
  })
}
