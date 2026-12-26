/** The backup that is made by itself: every seven days, the last three stay, and nobody is left to believe in one that is not made. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BackupError } from '../src/main/backup/source'
import { WeeklyBackups, type WeeklyOptions } from '../src/main/backup/weekly'

const dirs: string[] = []
const fresh = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-weekly-')); dirs.push(dir); return dir }
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const DAY = 24 * 60 * 60_000
const START = new Date(2026, 11, 1, 20, 0).getTime()

function made(extra: Partial<WeeklyOptions> = {}) {
  const directory = fresh()
  const target = join(fresh(), 'Copies')
  mkdirSync(target)
  const clock = { now: START }
  let folder: string | null = null
  let count = 0
  const options: WeeklyOptions = {
    directory, folder: () => folder, setFolder: (path) => { folder = path }, isWorthIt: () => true, now: () => clock.now,
    save: async (path) => { count++; writeFileSync(path, `backup ${count}`); return { path, bytes: 9, left: 0 } }, ...extra
  }
  const again = (): WeeklyBackups => new WeeklyBackups(options)
  return { directory, target, clock, options, weekly: again(), again, inside: () => readdirSync(target).sort(), text: (name: string) => readFileSync(join(target, name), 'utf8'), folder: () => folder }
}
const name = (day: string, more = ''): string => `Manga Shelf 2026-${day}${more}.mangashelf`

describe('the weekly backup', () => {
  it('is made at once in the folder that was chosen, and then every seven days', async () => {
    const { weekly, target, clock, inside, again } = made()
    expect(weekly.state()).toEqual({ folder: null, last: null, problem: null })
    expect(await weekly.due()).toBeNull()
    expect(await weekly.choose(target)).toEqual({ folder: target, last: { at: START, bytes: 9 }, problem: null })
    expect(inside()).toEqual([name('12-01')])
    clock.now = START + 6.9 * DAY
    await weekly.due()
    expect(inside()).toHaveLength(1)
    clock.now = START + 7 * DAY
    // Also when the app was closed in between.
    await again().due()
    expect(inside()).toEqual([name('12-01'), name('12-08')])
    expect(again().state().last).toEqual({ at: clock.now, bytes: 9 })
  })

  it('keeps its last three, and touches nothing it has not made here', async () => {
    const { weekly, target, clock, inside } = made()
    const others = ['Manga Shelf 2020-01-01.mangashelf', name('12-15'), 'photo.jpg']
    for (const other of others) writeFileSync(join(target, other), 'not mine')
    await weekly.choose(target)
    for (let week = 1; week <= 5; week++) { clock.now = START + week * 7 * DAY; await weekly.due() }
    // On the 15th there was a file of that name already, of another PC.
    expect(inside()).toEqual([...others, name('12-22'), name('12-29'), 'Manga Shelf 2027-01-05.mangashelf'].sort())
    expect(readFileSync(join(target, name('12-15')), 'utf8')).toBe('not mine')
  })

  it('makes room for the new one with the older ones, but never with the last', async () => {
    let room = Infinity
    const { weekly, target, clock, inside, options } = made()
    const save = options.save
    options.save = async (path, more) => { if (readdirSync(target).length >= room) throw new BackupError('The backup needs 90 MB, and 10 MB are free there. Choose another drive, or free some space.'); return save(path, more) }
    await weekly.choose(target)
    for (const week of [1, 2]) { clock.now = START + week * 7 * DAY; await weekly.due() }
    room = 2
    clock.now = START + 21 * DAY
    await weekly.due()
    expect(inside()).toEqual([name('12-15'), name('12-22')])
    room = 1
    clock.now = START + 28 * DAY
    await weekly.due()
    expect(inside()).toEqual([name('12-22')])
    expect(weekly.state()).toMatchObject({ last: { at: START + 21 * DAY }, problem: expect.stringMatching(/90 MB/) })
  })

  it('waits for a folder that is not there, and says so when that lasts', async () => {
    const { weekly, target, clock, again } = made()
    await weekly.choose(target)
    rmSync(target, { recursive: true })
    const say = async (days: number): Promise<string | null> => { clock.now = START + days * DAY; return again().due() }
    expect(await say(8)).toBeNull()
    expect(again().state()).toMatchObject({ last: { at: START }, problem: expect.stringMatching(/not there/) })
    expect(await say(20)).toBeNull()
    expect(await say(22)).toMatch(/^Your weekly backup could not be made since December 1/)
    // Not every hour, and not at every start.
    expect(await say(23)).toBeNull()
    expect(await say(30)).toMatch(/since December 1/)
    mkdirSync(target)
    expect(await say(30.1)).toBeNull()
    expect(again().state()).toMatchObject({ last: { at: clock.now }, problem: null })
    expect(readdirSync(target)).toEqual([name('12-31')])
  })

  it('is not made of an empty library: the good ones would be pushed out', async () => {
    let works = 1
    let looks = 0
    const { weekly, target, clock, inside } = made({ isWorthIt: () => { looks++; return works > 0 } })
    await weekly.choose(target)
    // Asked every hour, and the library is only read when it is time.
    for (let hour = 1; hour <= 5; hour++) { clock.now = START + hour * 60 * 60_000; await weekly.due() }
    expect(looks).toBe(0)
    works = 0
    for (let week = 1; week <= 5; week++) { clock.now = START + week * 7 * DAY; expect(await weekly.due()).toBeNull() }
    expect(inside()).toEqual([name('12-01')])
    expect(weekly.state().problem).toBeNull()
  })

  it('leaves everything as it was when the chosen folder does not work', async () => {
    const { weekly, target, options, folder, inside } = made()
    await weekly.choose(target)
    const save = options.save
    options.save = async () => { throw new BackupError('no') }
    const other = fresh()
    await expect(weekly.choose(other)).rejects.toThrow('no')
    expect(folder()).toBe(target)
    expect(weekly.state().last).not.toBeNull()
    options.save = save
    await weekly.choose(other)
    // What was made in the first folder stays there: it belongs to the person now.
    expect(inside()).toEqual([name('12-01')])
    expect(weekly.stop()).toEqual({ folder: null, last: null, problem: null })
    expect(readdirSync(other)).toEqual([name('12-01')])
  })

  it('goes by a clock that was set back, and clears away what an earlier try left behind', async () => {
    const { weekly, target, clock, inside } = made()
    clock.now = START + 900 * DAY
    await weekly.choose(target)
    clock.now = START
    writeFileSync(join(target, `~${name('11-20')}.tmp`), 'half')
    writeFileSync(join(target, '~mine.tmp'), 'not ours')
    await weekly.due()
    expect(inside()).toEqual([name('12-01'), 'Manga Shelf 2029-05-19.mangashelf', '~mine.tmp'].sort())
  })

  it('is made once, however often somebody asks', async () => {
    const { weekly, target, inside, options } = made()
    let open = 0
    let most = 0
    const save = options.save
    options.save = async (path, more) => { most = Math.max(most, ++open); await new Promise((done) => { setTimeout(done, 20) }); const answer = await save(path, more); open--; return answer }
    await weekly.choose(target)
    rmSync(join(target, name('12-01')))
    writeFileSync(join(options.directory, 'weekly-backup.json'), '{"broken')
    const fresh = new WeeklyBackups(options)
    await Promise.all([fresh.due(), fresh.due(), fresh.due()])
    expect(most).toBe(1)
    expect(inside()).toEqual([name('12-01')])
    expect(existsSync(join(options.directory, 'weekly-backup.json'))).toBe(true)
  })
})
