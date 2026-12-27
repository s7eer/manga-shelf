import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { isValidSettingsText, mostlyVisible, SettingsStore } from '../src/main/settings-store'
import { matchDownloadSeries, removedNow, wasRemoved } from '../src/shared/download-folders'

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
    store.setDownloadMapping('Silver Road', removedNow())
    expect(wasRemoved('silver road', store.get().downloadMappings)).toBe(true)
    expect(to('Silver Road')).toEqual({ kind: 'none' })
    // "Forget learned matches" is about the questions: what was removed stays out.
    store.clearDownloadMappings()
    expect(Object.keys(new SettingsStore(directory).load().downloadMappings ?? {})).toEqual(['silverroad'])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('how many chapters are kept ahead: the usual number until somebody chooses, and nothing odd is believed', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    expect(store.get()).not.toHaveProperty('keepAhead')
    store.setKeepAhead(0)
    expect(new SettingsStore(directory).load().keepAhead).toBe(0)
    store.setKeepAhead(undefined)
    expect(new SettingsStore(directory).load()).not.toHaveProperty('keepAhead')
    for (const odd of [-1, 2.5, '3', 1000]) {
      writeFileSync(store.file, JSON.stringify({ keepAhead: odd }))
      expect(new SettingsStore(directory).load()).not.toHaveProperty('keepAhead')
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the mark where an anime stopped is on until somebody switches it off', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    expect(store.get()).not.toHaveProperty('animeStops')
    expect(store.setAnimeStops(false).animeStops).toBe(false)
    expect(new SettingsStore(directory).load().animeStops).toBe(false)
    expect(store.setAnimeStops(true)).not.toHaveProperty('animeStops')
    writeFileSync(store.file, JSON.stringify({ animeStops: 'no' }))
    expect(new SettingsStore(directory).load()).not.toHaveProperty('animeStops')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('a different file in place of settings gives way to the newest good copy', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    store.setAutoImportFolder('D:/Inbox')
    store.setLightMode('on')
    const foreign = JSON.stringify({ version: 1, series: [], seriesCount: 0 })
    writeFileSync(store.file, foreign)
    const again = new SettingsStore(directory)
    expect(again.load().autoImportFolder).toBe('D:/Inbox')
    expect(again.takeNotice()).toMatch(/copy/i)
    expect(again.takeNotice()).toBeUndefined()
    const aside = readdirSync(directory).find((name) => name.startsWith('settings.json.corrupt-'))
    expect(aside && readFileSync(join(directory, aside), 'utf8')).toBe(foreign)
    again.setAutoUpdate(false)
    again.setGpuAcceleration(true)
    again.setAutoUpdate(true)
    expect(JSON.parse(readFileSync(`${store.file}.bak3`, 'utf8')).autoImportFolder).toBe('D:/Inbox')
    expect(isValidSettingsText(foreign)).toBe(false)
    expect(isValidSettingsText('{}')).toBe(true)
    expect(isValidSettingsText('{"translator":"later"}')).toBe(true)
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
    store.setTranslatePrefs({ language: 'ar', style: 'saudi', notes: 'أ', font: 'plex', size: 'large' })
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

test('settings of a newer version stay in the file, and are never shown to the window', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    writeFileSync(join(directory, 'settings.json'), JSON.stringify({ gpuAcceleration: true, lightMode: 'auto', secretOfTomorrow: 'QUJDREVGR0g=', voice: { rate: 2 } }))
    const store = new SettingsStore(directory)
    expect(store.load()).toEqual({ gpuAcceleration: true, autoLookupOnline: true, autoUpdate: true, window: undefined })
    store.setAutoLookupOnline(false)
    expect(JSON.stringify(store.get())).not.toContain('QUJDREVGR0g=')
    expect(JSON.parse(readFileSync(store.file, 'utf8'))).toMatchObject({ autoLookupOnline: false, lightMode: 'auto', secretOfTomorrow: 'QUJDREVGR0g=', voice: { rate: 2 } })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('settings that got another shape in a newer version are no damage, and are still there afterwards', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const newer = {
      gpuAcceleration: 'auto', autoImportFolder: ['D:\\New', 'E:\\New'], webDownloadFolder: 'D:\\Saved', upscaleModel: { name: 'x' },
      translate: { style: 'saudi', notes: '', font: 'baloo', size: 'medium', engine: 'new' }, anilistToken: 'QUJDREVGR0hJSktMTU5PUA=='
    }
    for (const name of ['settings.json', 'settings.json.bak']) writeFileSync(join(directory, name), JSON.stringify(newer))
    const store = new SettingsStore(directory)
    expect(store.load()).toMatchObject({ gpuAcceleration: false, webDownloadFolder: 'D:\\Saved', translate: { style: 'saudi' } })
    expect(store.takeNotice()).toBeUndefined()
    expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(false)
    store.setAutoUpdate(false)
    const saved = () => JSON.parse(readFileSync(store.file, 'utf8'))
    expect(saved()).toEqual({ ...newer, autoUpdate: false, autoLookupOnline: true })
    // What is chosen here stands, and the sign-in leaves with the sign-out.
    store.setAutoImportFolder('F:\\Mine')
    store.setAniListTokenBlob(null)
    expect(saved()).toMatchObject({ autoImportFolder: 'F:\\Mine', gpuAcceleration: 'auto' })
    expect(saved()).not.toHaveProperty('anilistToken')
    // Something else altogether is damage.
    writeFileSync(store.file, '[1]')
    expect(new SettingsStore(directory).load().webDownloadFolder).toBe('D:\\Saved')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the folder for downloads is kept with the number of its drive, and auto-import remembers its works when its folder moves', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    const store = new SettingsStore(directory)
    store.load()
    store.setWebDownloadFolder('E:\\Manga', 4711)
    store.setAutoImportFolder('E:\\Manga')
    store.setAutoImportKnown(['old friend'])
    expect(new SettingsStore(directory).load()).toMatchObject({ webDownloadFolder: 'E:\\Manga', webDownloadDrive: 4711 })
    expect(store.setAutoImportFolder('G:\\Manga', true)).toMatchObject({ autoImportFolder: 'G:\\Manga', autoImportKnown: ['old friend'] })
    // Another folder: nothing in it was seen before, and the number of the drive before says nothing about it.
    expect(store.setAutoImportFolder('D:\\New')).not.toHaveProperty('autoImportKnown')
    expect(store.setWebDownloadFolder('\\\\nas\\manga')).not.toHaveProperty('webDownloadDrive')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('signing out leaves no copy of the sign-in, not even in a damaged file that was kept', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  const secret = 'QUJDREVGR0hJSktMTU5PUA=='
  try {
    writeFileSync(join(directory, 'settings.json.corrupt-1700000000000'), `{"anilistToken": "${secret}", "gpuAcc`)
    const store = new SettingsStore(directory)
    store.load()
    store.setAniListTokenBlob(secret)
    store.setAniListAccount('me', 5)
    store.setGpuAcceleration(true)
    const holding = () => readdirSync(directory).filter((name) => readFileSync(join(directory, name), 'utf8').includes(secret))
    expect(holding().length).toBeGreaterThan(2)
    store.setAniListTokenBlob(null)
    store.setAniListAccount(null, null)
    expect(holding()).toEqual([])
    // The copies are still good for everything else.
    writeFileSync(store.file, 'damaged')
    expect(new SettingsStore(directory).load().gpuAcceleration).toBe(true)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('says so once when the settings and every copy of them are damaged', () => {
  const directory = mkdtempSync(join(tmpdir(), 'manga-settings-'))
  try {
    for (const name of ['settings.json', 'settings.json.bak', 'settings.json.bak2']) writeFileSync(join(directory, name), '{"gpuAcc')
    const store = new SettingsStore(directory)
    expect(store.load().gpuAcceleration).toBe(false)
    expect(store.takeNotice()).toMatch(/settings were damaged/i)
    expect(store.takeNotice()).toBeUndefined()
    expect(readdirSync(directory).some((name) => name.startsWith('settings.json.corrupt-'))).toBe(true)
    // Neither the first start nor a recovered file is worth a word.
    const other = mkdtempSync(join(tmpdir(), 'manga-settings-'))
    const first = new SettingsStore(other)
    first.load()
    expect(first.takeNotice()).toBeUndefined()
    first.setGpuAcceleration(true)
    writeFileSync(first.file, '')
    const second = new SettingsStore(other)
    expect(second.load().gpuAcceleration).toBe(true)
    expect(second.takeNotice()).toBeUndefined()
    rmSync(other, { recursive: true, force: true })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
