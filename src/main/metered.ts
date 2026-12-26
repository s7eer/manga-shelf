/**
 * Whether Windows calls the connection "metered": a phone's hotspot, a modem with a card, or a network somebody marked so
 * in the settings of Windows. What nobody has asked for is not fetched over one (keep-ahead.ts).
 *
 * Electron and its window do not know it. Windows' own PowerShell does, in 0.2 seconds, so it is asked when something is
 * about to be fetched: once for a quarter of an hour, and anew soon after the PC came into another network.
 */
import { execFile } from 'node:child_process'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'

const GOOD_MS = 15 * 60_000
/** The addresses of the PC are looked at no more often than this: it takes 3 ms, in which nothing else happens. */
const LOOK_MS = 10_000
const LONGEST_MS = 15_000
/** The kind of cost (1 = none, 2 = a fixed volume, 3 = by volume), whether it is a foreign network, and whether the volume is used up. */
const QUESTION = '$p = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]::GetInternetConnectionProfile();'
  + " if ($p) { $c = $p.GetConnectionCost(); '{0} {1} {2}' -f [int]$c.NetworkCostType, $c.Roaming, $c.OverDataLimit } else { 'none' }"

/** One question, always the same, to a program of Windows by its full path. No window is shown for it. */
export function askWindows(): Promise<string> {
  const windows = /^[A-Za-z]:\\[^"<>|?*]*$/.test(process.env.SystemRoot ?? '') ? process.env.SystemRoot! : 'C:\\Windows'
  const program = join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise((resolve, reject) => {
    execFile(program, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', QUESTION], { windowsHide: true, timeout: LONGEST_MS, maxBuffer: 64 * 1024 }, (error, answer) => (error ? reject(error) : resolve(answer.trim())))
  })
}

/** Is every byte counted there? An answer nobody understands says nothing. */
export function isCounted(answer: string): boolean {
  const [, cost, roaming, over] = /^([0-3]) (True|False) (True|False)$/.exec(answer.trim()) ?? []
  return cost === '2' || cost === '3' || roaming === 'True' || over === 'True'
}

/** The addresses this PC has now: with others it is in another network. */
const addresses = (): string => Object.entries(networkInterfaces())
  .flatMap(([name, all = []]) => all.filter(({ internal }) => !internal).map(({ address }) => `${name} ${address}`)).sort().join()

export interface MeteredOptions {
  ask?: () => Promise<string>
  /** Names the network the PC is in. */
  place?: () => string
  now?: () => number
}

export class Metered {
  private last: { asked: number; looked: number; place: string; answer: Promise<boolean> } | null = null
  private readonly ask: () => Promise<string>
  private readonly place: () => string
  private readonly now: () => number

  constructor({ ask = askWindows, place = addresses, now = Date.now }: MeteredOptions = {}) {
    this.ask = ask
    this.place = place
    this.now = now
  }

  /** Without an answer it is not: nobody said so. */
  isMetered(): Promise<boolean> {
    const now = this.now()
    const { last } = this
    if (last && Math.abs(now - last.looked) < LOOK_MS) return last.answer
    const place = this.place()
    if (last?.place === place && Math.abs(now - last.asked) < GOOD_MS) {
      last.looked = now
      return last.answer
    }
    const answer = this.ask().then(isCounted, () => false)
    this.last = { asked: now, looked: now, place, answer }
    return answer
  }
}
