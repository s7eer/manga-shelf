import { spawn } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Windows brings a program that can unpack RAR: tar.exe (bsdtar), since 2018.
 * It is only ever asked one thing: to turn an archive that it reads from an
 * open file into an unpacked ZIP that it writes to another open file. So it
 * never creates a file of its own, and a name inside the archive ("../../x",
 * "C:\x", a link) has nothing to act on. No shell, a full path, a time limit
 * and a size limit: 44 KB can unpack to 300 MB in half a second.
 */
const ARGUMENTS = ['-cf', '-', '--format', 'zip', '--options', 'zip:compression=store', '@-']

export type TarResult = 'done' | 'failed' | 'missing' | 'too-large' | 'too-slow'

const systemRoot = (): string => (/^[A-Za-z]:\\[^"<>|?*]*$/.test(process.env.SystemRoot ?? '') ? process.env.SystemRoot! : 'C:\\Windows')
export const tarPath = (): string => join(systemRoot(), 'System32', 'tar.exe')

export interface TarLimits {
  /** The result may grow to this many bytes. */
  bytes: number
  ms: number
}

/** Unpacks the archive `source` into the ZIP `target`. Both are files of ours. */
export async function tarToZip(source: string, target: string, limits: TarLimits, program = tarPath()): Promise<TarResult> {
  const input = await fsp.open(source, 'r')
  try {
    const output = await fsp.open(target, 'w')
    try {
      return await run(program, input.fd, output.fd, target, limits)
    } finally {
      await output.close()
    }
  } finally {
    await input.close()
  }
}

function run(program: string, input: number, output: number, target: string, limits: TarLimits): Promise<TarResult> {
  return new Promise((resolve) => {
    let ended: TarResult | null = null
    const child = spawn(program, ARGUMENTS, { stdio: [input, output, 'ignore'], windowsHide: true, cwd: tmpdir(), env: { SystemRoot: systemRoot() } })
    const stop = (reason: TarResult) => { ended ??= reason; child.kill() }
    const slow = setTimeout(() => stop('too-slow'), limits.ms)
    const watch = setInterval(() => {
      fsp.stat(target).then(({ size }) => { if (size > limits.bytes) stop('too-large') }, () => {})
    }, 100)
    const quit = () => { child.kill() }
    process.once('exit', quit)
    const finish = (result: TarResult) => {
      clearTimeout(slow)
      clearInterval(watch)
      process.off('exit', quit)
      resolve(ended ?? result)
    }
    child.once('error', () => finish('missing'))
    child.once('close', (code) => finish(code === 0 ? 'done' : 'failed'))
  })
}

/** Two archives with one letter in each, to learn whether the program knows the format at all. */
const SAMPLES = [
  'UmFyIRoHAM+QcwAADQAAAAAAAACplHQAgCEAAQAAAAEAAAACQ7636ACImVkdMAEAIAAAAGFhxD17AEAHAA==',
  'UmFyIRoHAQDFGjMyAwEAAKuCQBYOAgIBBAEgQ7636AAAAWFhGbI6NQMFAAA='
]
let knowsRar: Promise<boolean> | undefined

/**
 * Can the Windows of this PC open RAR? Found out once, and only when a chapter
 * could not be opened: then it is either the archive or the PC.
 */
export function canOpenRar(directory = tmpdir(), program = tarPath()): Promise<boolean> {
  knowsRar ??= (async () => {
    const folder = await fsp.mkdtemp(join(directory, 'manga-shelf-rar-'))
    try {
      for (const [index, sample] of SAMPLES.entries()) {
        const source = join(folder, `${index}.rar`)
        await fsp.writeFile(source, Buffer.from(sample, 'base64'))
        if (await tarToZip(source, join(folder, `${index}.zip`), { bytes: 1024 * 1024, ms: 10_000 }, program) !== 'done') return false
      }
      return true
    } finally {
      await fsp.rm(folder, { recursive: true, force: true }).catch(() => {})
    }
  })().catch(() => false)
  return knowsRar
}
