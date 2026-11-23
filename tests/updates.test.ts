import { EventEmitter } from 'node:events'
import type { UpdateCheckResult } from 'electron-updater'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isPortable, UPDATE_INTERVAL_MS, UPDATE_STARTUP_DELAY_MS, Updates } from '../src/main/updates'

const info = {
  version: '2.0.0',
  files: [],
  path: 'update.exe',
  sha512: 'test',
  releaseDate: '2026-11-23'
}

function setup(options: { portable?: boolean; automatic?: boolean; disabled?: boolean } = {}) {
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn<() => Promise<UpdateCheckResult | null>>().mockResolvedValue({
      isUpdateAvailable: true, updateInfo: info, versionInfo: info
    }),
    downloadUpdate: vi.fn<() => Promise<string[]>>().mockResolvedValue([]),
    install: vi.fn().mockReturnValue(true)
  })
  const onChange = vi.fn()
  const updates = new Updates({
    currentVersion: '1.0.0',
    portable: options.portable ?? false,
    automatic: options.automatic ?? true,
    updater: options.disabled ? undefined : updater,
    onChange
  })
  return { updates, updater, onChange }
}

afterEach(() => vi.useRealTimers())

describe('updates', () => {
  it('checks, shows rounded download progress and becomes ready on the downloaded event', async () => {
    const { updates, updater, onChange } = setup()
    updater.downloadUpdate.mockImplementationOnce(async () => {
      updater.emit('download-progress', { percent: 41.7 })
      updater.emit('download-progress', { percent: 42.1 }) // Same display value.
      updater.emit('update-downloaded', info)
      return ['update.exe']
    })
    await updates.check(true)
    expect(onChange.mock.calls.map(([snapshot]) => snapshot.status)).toEqual([
      { kind: 'checking' },
      { kind: 'downloading', percent: 0 },
      { kind: 'downloading', percent: 42 },
      { kind: 'ready', version: '2.0.0', dismissed: false }
    ])
    expect(updates.get().currentVersion).toBe('1.0.0')
    expect(updater.install).not.toHaveBeenCalled()
    await updates.check(true)
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('reports an up-to-date version and skips the download', async () => {
    const { updates, updater } = setup()
    updater.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: false, updateInfo: info, versionInfo: info })
    await updates.check(true)
    expect(updates.get().status.kind).toBe('up-to-date')
    expect(updater.downloadUpdate).not.toHaveBeenCalled()
  })

  it.each([false, true])('uses the requested restart mode (%s) on quit, including after Later', async (restart) => {
    const { updates, updater } = setup()
    expect(updates.installOnQuit(restart)).toBe(false)
    await updates.check(true)
    updater.emit('update-downloaded', info)
    updates.dismiss()
    expect(updates.get().status).toMatchObject({ kind: 'ready', dismissed: true })
    expect(updater.install).not.toHaveBeenCalled()
    expect(updates.installOnQuit(restart)).toBe(true)
    expect(updater.install).toHaveBeenCalledOnce()
    expect(updater.install).toHaveBeenCalledWith(true, restart)
  })

  it('keeps background failures quiet and shows a friendly reason for manual checks', async () => {
    const { updates, updater } = setup()
    updater.checkForUpdates.mockRejectedValue(new Error('net::ERR_INTERNET_DISCONNECTED'))
    await updates.check(false)
    expect(updates.get().status).toEqual({ kind: 'idle' })
    await updates.check(true)
    expect(updates.get().status).toEqual({
      kind: 'failed',
      message: 'Could not connect to the update server. Check your internet connection and try again.'
    })
  })

  it('shares an in-flight check and reports its failure if the user clicks Check now', async () => {
    const { updates, updater } = setup()
    updater.checkForUpdates.mockImplementationOnce(async () => { throw new Error('secret server details') })
    const background = updates.check(false)
    await updates.check(true)
    await background
    expect(updater.checkForUpdates).toHaveBeenCalledOnce()
    expect(updates.get().status).toMatchObject({ kind: 'failed', message: expect.not.stringContaining('secret') })
  })

  it('reports download failures only after a manual check', async () => {
    const { updates, updater } = setup()
    updater.downloadUpdate.mockRejectedValue(new Error('Checksum mismatch'))
    await updates.check(false)
    expect(updates.get().status.kind).toBe('idle')
    await updates.check(true)
    expect(updates.get().status).toMatchObject({ kind: 'failed', message: expect.stringContaining('Could not download') })
  })

  it('only announces a new version in portable mode and remembers Later for that version', async () => {
    const { updates, updater } = setup({ portable: true })
    await updates.check(true)
    expect(updates.get().status).toEqual({ kind: 'available', version: '2.0.0', dismissed: false })
    expect(updater.downloadUpdate).not.toHaveBeenCalled()
    expect(updates.installOnQuit(true)).toBe(false)
    updates.dismiss()
    await updates.check(false)
    expect(updates.get().status).toMatchObject({ kind: 'available', dismissed: true })
    updater.checkForUpdates.mockResolvedValueOnce({
      isUpdateAvailable: true, updateInfo: { ...info, version: '2.1.0' }, versionInfo: info
    })
    await updates.check(false)
    expect(updates.get().status).toMatchObject({ kind: 'available', version: '2.1.0', dismissed: false })
  })

  it('detects the portable executable from the environment', () => {
    expect(isPortable({ PORTABLE_EXECUTABLE_DIR: 'C:\\Manga' })).toBe(true)
    expect(isPortable({ PORTABLE_EXECUTABLE_DIR: '' })).toBe(false)
    expect(isPortable({})).toBe(false)
  })

  it('waits at startup, runs every six hours, and cancels timers when turned off', async () => {
    vi.useFakeTimers()
    const { updates, updater } = setup()
    updater.checkForUpdates.mockResolvedValue({ isUpdateAvailable: false, updateInfo: info, versionInfo: info })
    updates.start()
    updates.start()
    await vi.advanceTimersByTimeAsync(UPDATE_STARTUP_DELAY_MS - 1)
    expect(updater.checkForUpdates).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS)
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2)
    updates.setAutomatic(false)
    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS)
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2)
    await updates.check(true)
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(3)
    updates.setAutomatic(true)
    await vi.advanceTimersByTimeAsync(UPDATE_STARTUP_DELAY_MS)
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(4)
    updates.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('never schedules automatic checks in an unsupported build or when opted out', async () => {
    vi.useFakeTimers()
    const disabled = setup({ disabled: true })
    const optedOut = setup({ automatic: false })
    disabled.updates.start()
    optedOut.updates.start()
    expect(vi.getTimerCount()).toBe(0)
    await disabled.updates.check(true)
    expect(disabled.updater.checkForUpdates).not.toHaveBeenCalled()
    expect(disabled.updates.get().status.kind).toBe('disabled')
  })
})
