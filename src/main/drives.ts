/**
 * Whether a drive or a share on the network is there at all.
 *
 * Windows takes twenty seconds to say that a computer on the network is switched
 * off, and until then each question holds one of the four threads that also read
 * the pages. The works, the auto-import folder and the download folders may all lie
 * on the same one: asked side by side, they stopped every page for 18 seconds, once a
 * minute. So whoever wants to look at a folder asks here first. Each drive is asked
 * once for everybody who wants to know, and only a few that are slow at a time.
 */
import { promises as fsp } from 'node:fs'
import { basename, parse, resolve } from 'node:path'

/** The root a path lies on, as "f:\" or "\\nas\manga\". */
export const driveOf = (path: string): string => parse(resolve(path)).root.toLowerCase()
export const isShare = (drive: string): boolean => drive.startsWith('\\\\')
/** What a folder is called. The top of a drive has no name, and a work must not be called "". */
export const nameOfFolder = (path: string): string => basename(path) || `Drive ${path.replace(/[^\p{L}\p{N}]+/gu, '').toUpperCase()}`

/** A drive that only refuses to be looked at is there; its folders are asked themselves. */
const isThereOnDisk = (root: string): Promise<boolean> =>
  fsp.stat(root).then((stat) => stat.isDirectory(), (error: NodeJS.ErrnoException) => /^E(?:PERM|ACCES)$/.test(error.code ?? ''))

/** Drives with a letter answer at once, as a rule, and do not wait behind the network. A share that is there need not wait behind one that is not. */
const AT_ONCE = { letters: 1, shares: 2 }
/** Who asks again within this time gets the same "no". */
const NO_COUNTS_MS = 10_000
const QUICK_MS = 1000

export class Drives {
  private readonly open = new Map<string, Promise<boolean>>()
  private readonly said = new Map<string, number>()
  /** They have answered quickly before, so they need not stand in line. */
  private readonly quick = new Set<string>()
  private readonly line: { drive: string; ask: () => void }[] = []
  private readonly asking = { letters: 0, shares: 0 }

  constructor(private readonly look: (root: string) => Promise<boolean> = isThereOnDisk, private readonly noCountsMs = NO_COUNTS_MS) {}

  /** Is the drive there on which this path lies? */
  isThere(path: string): Promise<boolean> {
    const drive = driveOf(path)
    const open = this.open.get(drive)
    if (open) return open
    const since = Date.now() - (this.said.get(drive) ?? Number.NEGATIVE_INFINITY)
    if (since >= 0 && since < this.noCountsMs) return Promise.resolve(false)
    const answer = new Promise<boolean>((done) => {
      this.line.push({ drive, ask: () => void this.ask(drive, parse(resolve(path)).root).then(done) })
    })
    this.open.set(drive, answer)
    this.next()
    return answer
  }

  /** Lets as many ask as may, in the order they came. */
  private next(): void {
    for (const waiting of [...this.line]) {
      const kind = isShare(waiting.drive) ? 'shares' : 'letters'
      if (!this.quick.has(waiting.drive) && this.asking[kind] >= AT_ONCE[kind]) continue
      this.line.splice(this.line.indexOf(waiting), 1)
      waiting.ask()
    }
  }

  private async ask(drive: string, root: string): Promise<boolean> {
    const kind = isShare(drive) ? 'shares' : 'letters'
    this.asking[kind]++
    const start = Date.now()
    const there = await this.look(root).catch(() => false)
    this.asking[kind]--
    this.open.delete(drive)
    if (there && Date.now() - start < QUICK_MS) this.quick.add(drive)
    else this.quick.delete(drive)
    if (there) this.said.delete(drive)
    else this.said.set(drive, Date.now())
    this.next()
    return there
  }
}

/** Everybody in the app asks the same ones. */
export const drives = new Drives()

/**
 * Makes a folder somebody chose, unless it is there. It can be the drive itself ("E:\", as with a USB stick): Windows
 * refuses to make that with the very words it has for a folder nobody may write into.
 */
export async function makeFolder(path: string): Promise<void> {
  await fsp.mkdir(path, { recursive: true }).catch(async (error: unknown) => {
    if (!(await fsp.stat(path).then((stat) => stat.isDirectory(), () => false))) throw error
  })
}
