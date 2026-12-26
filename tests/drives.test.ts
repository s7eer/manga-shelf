/** Asking for a drive that does not answer takes twenty seconds and one of the four threads that read the pages. */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Drives, makeFolder, nameOfFolder } from '../src/main/drives'
import { isBox } from '../src/shared/chapter-groups'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** Drives that are there answer at once, the others after `slowMs`. */
const network = (there: string[], slowMs = 60) => {
  const asked: string[] = []
  const state = { open: 0, most: 0 }
  const look = async (root: string) => {
    asked.push(root)
    state.most = Math.max(state.most, ++state.open)
    const isThere = there.includes(root)
    await wait(isThere ? 1 : slowMs)
    state.open--
    return isThere
  }
  return { asked, state, look, there }
}
const NAS = '\\\\nas\\manga\\'

describe('asking whether a drive is there', () => {
  it('is one question, however many want to know', async () => {
    const { asked, look } = network([])
    const drives = new Drives(look)
    const answers = await Promise.all(['Works\\One', 'Works\\Two', 'New', 'Downloads'].map((folder) => drives.isThere(NAS + folder)))
    expect(answers).toEqual([false, false, false, false])
    expect(asked).toEqual([NAS])
    // Whoever comes right after hears the same: watching a folder and reading it are two steps.
    expect(await drives.isThere(`${NAS}New`)).toBe(false)
    expect(asked).toEqual([NAS])
  })

  it('is asked anew after a while, and at once when it was there', async () => {
    const { asked, look, there } = network([], 5)
    const drives = new Drives(look, 30)
    expect(await drives.isThere(NAS)).toBe(false)
    there.push(NAS)
    expect(await drives.isThere(NAS)).toBe(false)
    await wait(40)
    expect(await drives.isThere(NAS)).toBe(true)
    there.pop()
    expect(await drives.isThere(NAS)).toBe(false)
    expect(asked).toHaveLength(3)
  })

  it('leaves threads for the pages: three slow ones at a time, one of them with a letter', async () => {
    const { state, look } = network([])
    const drives = new Drives(look)
    await Promise.all(['X:\\', 'Y:\\', 'Z:\\', '\\\\a\\x\\', '\\\\b\\x\\', '\\\\c\\x\\', '\\\\d\\x\\'].map((drive) => drives.isThere(drive)))
    expect(state.most).toBe(3)
  })

  it('does not let a drive that answers quickly wait behind one that does not', async () => {
    const { look } = network(['C:\\', 'F:\\'], 200)
    const drives = new Drives(look)
    await drives.isThere('F:\\Manga')
    const slow = drives.isThere('Z:\\Manga')
    const start = Date.now()
    expect(await drives.isThere('F:\\Downloads')).toBe(true)
    expect(Date.now() - start).toBeLessThan(100)
    expect(await slow).toBe(false)
  })

  it('gives the top of a drive a name, and it is one for anything', () => {
    expect(['Q:\\', 'Q:\\Manga', '\\\\nas\\manga\\'].map(nameOfFolder)).toEqual(['Drive Q', 'Manga', 'manga'])
    expect(['', 'Drive Q', 'Downloads', 'my manga', 'New folder (2)', 'التنزيلات'].map(isBox)).toEqual(Array(6).fill(true))
    expect(['One Piece', 'Shonen Note', 'Berserk', 'Telegram Girl'].map(isBox)).toEqual(Array(4).fill(false))
  })
  it('knows the drives of this computer', async () => {
    const drives = new Drives()
    expect(await drives.isThere(join(tmpdir(), 'nothing', 'here'))).toBe(true)
  })
})

describe('making a folder that somebody chose', () => {
  it('takes the drive itself, which Windows refuses to make again', async () => {
    // Nothing is written: the drive this test runs on is there.
    await expect(makeFolder(parse(process.cwd()).root)).resolves.toBeUndefined()
  })
  it('makes what is not there, and fails where nothing can be made', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-make-'))
    try {
      await makeFolder(join(dir, 'a', 'b'))
      await makeFolder(join(dir, 'a', 'b'))
      expect(existsSync(join(dir, 'a', 'b'))).toBe(true)
      writeFileSync(join(dir, 'file'), 'x')
      await expect(makeFolder(join(dir, 'file'))).rejects.toMatchObject({ code: 'EEXIST' })
      const letter = [...'QRSTUVWXYZ'].find((name) => !existsSync(`${name}:\\`))
      if (process.platform === 'win32' && letter) await expect(makeFolder(`${letter}:\\Manga`)).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
