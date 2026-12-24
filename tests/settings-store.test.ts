import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { mostlyVisible, SettingsStore } from '../src/main/settings-store'
import { matchDownloadSeries, REMOVED_WORK, wasRemoved } from '../src/shared/download-folders'

test('settings load with defaults and survive atomic updates', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    expect(store.load()).toEqual({ gpuAcceleration: false, autoLookupOnline: true, autoUpdate: true, window: undefined })
    store.setGpuAcceleration(true)
    store.setWindow({ x: 140, y: 90, width: 1000, height: 720, maximized: true })
    expect(new SettingsStore(directory).load()).toEqual({
      gpuAcceleration: true,
      autoLookupOnline: true, autoUpdate: true,
      window: { x: 140, y: 90, width: 1000, height: 720, maximized: true }
    })
    expect(readdirSync(directory).sort()).toEqual(['settings.json', 'settings.json.bak'])
    expect(readdirSync(directory).some((name) => name.endsWith('.tmp'))).toBe(false)
    expect(JSON.parse(readFileSync(store.file, 'utf8')).gpuAcceleration).toBe(true)
    // The backup is the previous good copy.
    expect(JSON.parse(readFileSync(`${store.file}.bak`, 'utf8'))).toEqual({ gpuAcceleration: true, autoLookupOnline: true, autoUpdate: true })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('a choice for a downloaded work is remembered under its whole name, in any script', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    store.setDownloadMapping('طريق الفضة 2', 'silver')
    store.setDownloadMapping('مدينة الضباب 2', 'fog')
    store.setDownloadMapping('Tokyo Ghoul:re', 're')
    const { downloadMappings } = new SettingsStore(directory).load()
    const library = [{ id: 'silver', title: 'a', rootPath: '' }, { id: 'fog', title: 'b', rootPath: '' }, { id: 're', title: 'c', rootPath: '' }]
    const to = (name: string) => matchDownloadSeries(name, library, downloadMappings)
    // Only the "2" of both names used to count, so the second choice replaced the first.
    expect(to('طريق الفضة 2')).toEqual({ kind: 'mapped', seriesId: 'silver' })
    expect(to('مدينة الضباب 2')).toEqual({ kind: 'mapped', seriesId: 'fog' })
    expect(to('tokyo ghoul re')).toEqual({ kind: 'mapped', seriesId: 're' })
    store.setDownloadMapping('Silver Road', REMOVED_WORK)
    expect(wasRemoved('silver road', store.get().downloadMappings)).toBe(true)
    expect(to('Silver Road')).toEqual({ kind: 'none' })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('a damaged settings file falls back to its backup', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.setGpuAcceleration(true)
    store.setWindow({ x: 140, y: 90, width: 1000, height: 720, maximized: false })
    store.setGpuAcceleration(true) // second save of the full settings → .bak has the window too
    expect(JSON.parse(readFileSync(`${store.file}.bak`, 'utf8')).gpuAcceleration).toBe(true)
    writeFileSync(store.file, '{"gpuAcceleration": tr')
    expect(new SettingsStore(directory).load()).toEqual({
      gpuAcceleration: true,
      autoLookupOnline: true, autoUpdate: true,
      window: { x: 140, y: 90, width: 1000, height: 720, maximized: false }
    })
    expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the automatic online lookup is on by default and can be turned off', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    expect(store.load().autoLookupOnline).toBe(true)
    expect(store.setAutoLookupOnline(false).autoLookupOnline).toBe(false)
    expect(new SettingsStore(directory).load().autoLookupOnline).toBe(false)
    expect(JSON.parse(readFileSync(store.file, 'utf8')).autoLookupOnline).toBe(false)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('pre-updater settings default to automatic checks and persist an opt-out', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    writeFileSync(store.file, '{"gpuAcceleration":true,"autoLookupOnline":false}')
    expect(store.load()).toMatchObject({ gpuAcceleration: true, autoLookupOnline: false, autoUpdate: true })
    store.setAutoUpdate(false)
    expect(new SettingsStore(directory).load()).toMatchObject({
      gpuAcceleration: true, autoLookupOnline: false, autoUpdate: false
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('invalid saved geometry cannot be restored', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    writeFileSync(join(directory, 'settings.json'), JSON.stringify({
      gpuAcceleration: true,
      window: { x: 10.5, y: 0, width: 1000, height: 720, maximized: true }
    }))
    expect(new SettingsStore(directory).load()).toEqual({ gpuAcceleration: true, autoLookupOnline: true, autoUpdate: true, window: undefined })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('saved bounds need half their area on one display', () => {
  const workAreas = [
    { x: 0, y: 0, width: 1000, height: 800 },
    { x: 1000, y: 0, width: 1000, height: 800 }
  ]
  expect(mostlyVisible({ x: 1100, y: 100, width: 800, height: 600 }, workAreas)).toBe(true)
  expect(mostlyVisible({ x: 650, y: 500, width: 800, height: 600 }, workAreas)).toBe(false)
  expect(mostlyVisible({ x: 3000, y: 100, width: 800, height: 600 }, workAreas)).toBe(false)
})

test('a missing settings file is restored from its valid backup instead of defaults', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    store.setGpuAcceleration(true)
    expect(existsSync(`${store.file}.bak`)).toBe(true)
    rmSync(store.file)

    const reloaded = new SettingsStore(directory)
    expect(reloaded.load()).toEqual({ gpuAcceleration: true, autoLookupOnline: true, autoUpdate: true, window: undefined })
    expect(existsSync(store.file)).toBe(true)
    expect(JSON.parse(readFileSync(store.file, 'utf8')).gpuAcceleration).toBe(true)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('a zero-length settings file recovers a window from its backup', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    store.setWindow({ x: 140, y: 90, width: 1000, height: 720, maximized: false })
    // A second save makes the window itself the verified backup generation.
    store.setGpuAcceleration(true)
    writeFileSync(store.file, '')

    expect(new SettingsStore(directory).load()).toEqual({
      gpuAcceleration: false,
      autoLookupOnline: true, autoUpdate: true,
      window: { x: 140, y: 90, width: 1000, height: 720, maximized: false }
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the encrypted AniList token is stored but never returned with the settings', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    store.setAniListClientId('12345')
    store.setAniListAccount('Test Otaku', 7)
    store.setAniListTokenBlob('YW5pbGlzdC1lbmNyeXB0ZWQtdG9rZW4=')
    const reloaded = new SettingsStore(directory)
    reloaded.load()
    expect(reloaded.get()).toEqual({
      gpuAcceleration: false,
      autoLookupOnline: true,
      autoUpdate: true,
      anilistClientId: '12345',
      anilistUserName: 'Test Otaku',
      anilistUserId: 7,
      window: undefined
    })
    expect(reloaded.anilistTokenBlob()).toBe('YW5pbGlzdC1lbmNyeXB0ZWQtdG9rZW4=')
    expect(reloaded.hasAniListToken()).toBe(true)
    reloaded.setAniListTokenBlob(null)
    reloaded.setAniListAccount(null, null)
    expect(JSON.parse(readFileSync(store.file, 'utf8'))).toEqual({
      gpuAcceleration: false,
      autoLookupOnline: true,
      autoUpdate: true,
      anilistClientId: '12345'
    })
    expect(() => reloaded.setAniListTokenBlob('not base64!')).toThrow()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('settings keep at most three backup generations', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    store.setGpuAcceleration(true)
    store.setAutoImportFolder('C:\\inbox')
    store.setUpscaleModel('animevideov3')
    store.setGpuAcceleration(false)
    const backups = readdirSync(directory).filter((name) => name.startsWith('settings.json.bak')).sort()
    expect(backups).toEqual(['settings.json.bak', 'settings.json.bak2', 'settings.json.bak3'])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the encrypted ComicVine key is stored but never returned with the settings', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    expect(store.hasComicVineKey()).toBe(false)
    store.setComicVineKeyBlob('ZW5jcnlwdGVkLWJ5dGVz')
    store.setGpuAcceleration(true)
    const reloaded = new SettingsStore(directory)
    expect(reloaded.load()).toEqual({ gpuAcceleration: true, autoLookupOnline: true, autoUpdate: true, window: undefined })
    expect(reloaded.hasComicVineKey()).toBe(true)
    expect(reloaded.comicVineKeyBlob()).toBe('ZW5jcnlwdGVkLWJ5dGVz')
    reloaded.setComicVineKeyBlob(null)
    expect(JSON.parse(readFileSync(store.file, 'utf8'))).toEqual({ gpuAcceleration: true, autoLookupOnline: true, autoUpdate: true })
    expect(() => reloaded.setComicVineKeyBlob('not base64!')).toThrow()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('translation choices and the screen to upscale for survive a restart, and nonsense is dropped', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    store.setTranslatePrefs({ style: 'saudi', notes: 'أ', font: 'plex', size: 'large' })
    store.setUpscaleFor(2160)
    const reloaded = new SettingsStore(directory).load()
    expect(reloaded.translate).toEqual({ style: 'saudi', notes: 'أ', font: 'plex', size: 'large' })
    expect(reloaded.upscaleFor).toBe(2160)
    store.setUpscaleFor(null)
    expect(new SettingsStore(directory).load().upscaleFor).toBeUndefined()
    writeFileSync(store.file, JSON.stringify({ translate: { style: 'x', font: 3 }, upscaleFor: 7 }))
    const odd = new SettingsStore(directory).load()
    expect(odd.translate).toEqual({ style: 'balanced', notes: '', font: 'baloo', size: 'medium' })
    expect(odd.upscaleFor).toBeUndefined()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
