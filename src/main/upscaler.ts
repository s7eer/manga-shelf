import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, promises as fsp } from 'node:fs'
import { constants as osConstants, setPriority, tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'
import type {
  UpscaleFileResult,
  UpscaleJob,
  UpscaleJobResult,
  UpscaleOutputFormat,
  UpscaleProgress,
  UpscalerModel,
  UpscalerScale,
  UpscalerStatus
} from '../shared/types'
import { plainEnding } from '../shared/scan-rules'
import { renamePatiently } from './flushed'

export const UPSCALER_EXE = 'realesrgan-ncnn-vulkan.exe'
export const DEFAULT_UPSCALER_MODEL: UpscalerModel = 'realesr-animevideov3'
export const DEFAULT_UPSCALER_SCALE: UpscalerScale = 2

const MODEL_SCALES: Record<UpscalerModel, readonly UpscalerScale[]> = {
  'realesr-animevideov3': [2, 3, 4],
  'realesrgan-x4plus-anime': [4]
}
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp'])
const MAX_FILES = 5000
const CAPTURED_OUTPUT = 32 * 1024
/** In development `npm run fetch-tools` brings both (docs/upscaler.md). */
const MISSING_TOOL = 'The upscaler is missing. Install Manga Shelf again. A virus scanner may have removed it.'
const MISSING_MODELS = 'The upscaler’s models are missing or damaged. Install Manga Shelf again.'
const NO_VULKAN = 'The graphics card of this PC cannot sharpen pages: it offers no Vulkan. A newer driver from NVIDIA, AMD or Intel may help, unless the card is very old.'
/** Windows found no vulkan-1.dll, and ended the tool before its first line. */
const DLL_NOT_FOUND = 0xC0000135

// ---------------------------------------------------------------------------
// PNG probe image (no native image library needed)

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let value = n
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    table[n] = value >>> 0
  }
  return table
})()

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(data.length, 0)
  header.write(type, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])), 0)
  return Buffer.concat([header, data, crc])
}

/** Minimal 8-bit RGB PNG encoder used for the probe image and the e2e smoke test. */
export function encodePng(
  width: number,
  height: number,
  pixel: (x: number, y: number) => readonly [number, number, number]
): Buffer {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('Invalid PNG size.')
  }
  const stride = width * 3 + 1
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const row = y * stride
    raw[row] = 0 // no filter
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y)
      const offset = row + 1 + x * 3
      raw[offset] = r
      raw[offset + 1] = g
      raw[offset + 2] = b
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // truecolour
  header[10] = 0
  header[11] = 0
  header[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

// ---------------------------------------------------------------------------
// Real-ESRGAN stderr parsing

/**
 * Real-ESRGAN prints "12.34%" lines (sometimes separated by \r) while a page
 * is processed. The parser tolerates arbitrary chunk boundaries and repeated
 * values, and never reports a percentage twice in a row.
 */
export class ProgressParser {
  private tail = ''
  private last = -1

  push(chunk: string): number[] {
    if (!chunk) return []
    const lines = (this.tail + chunk).split(/[\r\n]+/)
    this.tail = lines.pop() ?? ''
    if (this.tail.length > 4096) this.tail = this.tail.slice(-256)
    return this.read(lines)
  }

  /** Parse a trailing percentage that arrived without a newline. */
  flush(): number[] {
    const tail = this.tail
    this.tail = ''
    return this.read([tail])
  }

  private read(lines: string[]): number[] {
    const values: number[] = []
    for (const line of lines) {
      const match = /(\d{1,3}(?:\.\d+)?)\s*%\s*$/.exec(line)
      if (!match) continue
      const value = Math.min(100, Math.max(0, Number(match[1])))
      if (!Number.isFinite(value) || value <= this.last) continue
      this.last = value
      values.push(value)
    }
    return values
  }
}

export function parseGpuName(log: string): string | undefined {
  for (const line of log.split(/[\r\n]+/)) {
    const match = /^\s*\[\d+\s+([^\]]+?)\]\s+queue[CGST]/.exec(line)
    if (!match) continue
    const name = match[1].trim()
    if (/basic render|software|llvmpipe/i.test(name)) continue
    return name
  }
  return undefined
}

function lastErrorLine(log: string): string | null {
  const lines = log
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (/^\d{1,3}(?:\.\d+)?%$/.test(line)) continue
    if (/^\[\d+\s+.*\]/.test(line)) continue
    return line.length > 240 ? `${line.slice(0, 237)}…` : line
  }
  return null
}

/** Turn the tool's stderr into a reason a person can act on. */
export function describeUpscalerFailure(log: string, code: number | null): string {
  // Node gives the codes of Windows with a sign or without one.
  const ended = code === null ? 0 : code >>> 0
  if (ended === DLL_NOT_FOUND || /vkCreateInstance|no vulkan|vulkan.*(?:not|fail)|failed to find.*vulkan/i.test(log)) return NO_VULKAN
  if (/invalid gpu|no gpu|gpu.*not found/i.test(log)) return 'The graphics card could not be opened. Restart the PC, or update its driver.'
  if (/find_blob|\.param|\.bin|model.*(?:not|fail|load)/i.test(log)) return MISSING_MODELS
  if (/invalid scale/i.test(log)) return 'This upscaler model does not support the chosen scale.'
  const detail = lastErrorLine(log)
  if (detail) return `The upscaler failed: ${detail}`
  return ended >= 0xC0000000 ? `The upscaler stopped (0x${ended.toString(16).toUpperCase()}). A newer driver for the graphics card often helps.` : `The upscaler failed (exit code ${code ?? 'unknown'}).`
}

/** The tool did not even begin. */
const describeNoStart = (error: Error): string =>
  `The upscaler could not start (${(error as NodeJS.ErrnoException).code ?? error.message}). A virus scanner may be blocking it: allow Manga Shelf there.`

// ---------------------------------------------------------------------------
// Paths

export function isPathInside(directory: string, candidate: string): boolean {
  const rel = relative(resolve(directory), resolve(candidate))
  return rel.length > 0 && !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * The tool dies (0xC0000409) when the *folder* it writes to has letters outside
 * Windows' old code page: a work called رواية or 漫画, or a user name in Arabic.
 * It reads from such folders, and starts in them, without trouble.
 */
export const isPlainPath = (path: string): boolean => /^[\x20-\x7e]+$/.test(path)

/** What a crash left behind in the app's own place for temporary pages: folders with our names that nothing has touched for a day. */
async function clearOldFolders(root: string): Promise<void> {
  const yesterday = Date.now() - 24 * 60 * 60_000
  for (const name of await fsp.readdir(root).catch(() => [] as string[])) {
    if (!/^(?:pages|probe)-[A-Za-z0-9]{6}$/.test(name)) continue
    const folder = join(root, name)
    // lstat: a link with such a name is not ours, and nothing is deleted through it.
    const stat = await fsp.lstat(folder).catch(() => null)
    if (stat?.isDirectory() && stat.mtimeMs < yesterday) await fsp.rm(folder, { recursive: true, force: true }).catch(() => {})
  }
}

/** Moves a finished page, also to another drive; it appears under its name only when it is whole. */
async function movePage(from: string, to: string): Promise<void> {
  try {
    await renamePatiently(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    const partial = `${to}.partial`
    try {
      await fsp.copyFile(from, partial)
      await renamePatiently(partial, to)
    } finally {
      await fsp.rm(partial, { force: true }).catch(() => {})
    }
    await fsp.rm(from, { force: true }).catch(() => {})
  }
}

export interface UpscalerLocation {
  directory: string
  executable: string
  modelsDir: string
}

/** vendor/realesrgan in development, resources/realesrgan when packaged. */
export function resolveUpscalerLocation(options: {
  isPackaged: boolean
  appPath: string
  resourcesPath: string
}): UpscalerLocation {
  const directory = options.isPackaged
    ? join(options.resourcesPath, 'realesrgan')
    : join(options.appPath, 'vendor', 'realesrgan')
  return {
    directory,
    executable: join(directory, UPSCALER_EXE),
    modelsDir: join(directory, 'models')
  }
}

export interface PreparedUpscaleFile {
  input: string
  target: string
  temp: string
  format: 'png' | 'jpg' | 'webp'
  scale: UpscalerScale
}

export interface PreparedUpscaleJob {
  id: string
  outputDir: string
  model: UpscalerModel
  scale: UpscalerScale
  files: PreparedUpscaleFile[]
  /** Reader work: jumps the queue, ignores the reading pause, batches pages in one run. */
  interactive: boolean
}

function formatFor(extension: string): 'png' | 'jpg' | 'webp' {
  if (extension === '.jpg' || extension === '.jpeg') return 'jpg'
  if (extension === '.webp') return 'webp'
  return 'png'
}

const OUTPUT_FORMATS = new Set<UpscaleOutputFormat>(['png', 'jpg', 'webp'])

/**
 * Structural validation for an untrusted IPC request. It rejects anything that
 * could make the engine write outside the job's output folder, before any
 * process is started.
 */
export function validateUpscaleJob(raw: unknown): PreparedUpscaleJob {
  if (typeof raw !== 'object' || raw === null) throw new Error('Invalid upscale request.')
  const job = raw as Partial<UpscaleJob>

  if (typeof job.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(job.id)) {
    throw new Error('Invalid upscale job id.')
  }
  const model = job.model ?? DEFAULT_UPSCALER_MODEL
  const scales = Object.hasOwn(MODEL_SCALES, model) ? MODEL_SCALES[model] : undefined
  if (!scales) throw new Error('Unknown upscaler model.')
  const scale = job.scale ?? DEFAULT_UPSCALER_SCALE
  const own = job.scales
  if (own !== undefined && (!Array.isArray(own) || own.length !== job.inputs?.length)) throw new Error('Every page needs a scale.')
  if (![scale, ...(own ?? [])].every((value) => scales.includes(value))) {
    throw new Error(
      model === 'realesrgan-x4plus-anime'
        ? 'The anime x4 model only supports a 4× scale.'
        : 'The anime video model supports 2×, 3× or 4× scale.'
    )
  }

  if (job.format !== undefined && !OUTPUT_FORMATS.has(job.format)) throw new Error('Unknown output format.')

  if (typeof job.outputDir !== 'string' || !job.outputDir || job.outputDir.includes('\0') || !isAbsolute(job.outputDir)) {
    throw new Error('Choose an absolute output folder.')
  }
  const outputDir = resolve(job.outputDir)

  if (!Array.isArray(job.inputs) || job.inputs.length === 0) throw new Error('Add at least one page to upscale.')
  if (job.inputs.length > MAX_FILES) throw new Error(`Too many pages (the limit is ${MAX_FILES}).`)

  const files: PreparedUpscaleFile[] = []
  const seenInputs = new Set<string>()
  const seenNames = new Set<string>()
  for (const value of job.inputs) {
    if (typeof value !== 'string' || !value || value.includes('\0') || !isAbsolute(value)) {
      throw new Error('Every page needs an absolute path.')
    }
    const input = resolve(value)
    const inputKey = input.toLowerCase()
    if (seenInputs.has(inputKey)) throw new Error(`${basename(input)} is listed twice.`)
    seenInputs.add(inputKey)

    const ending = extname(input)
    const extension = plainEnding(ending)
    if (!IMAGE_EXTENSIONS.has(extension)) {
      throw new Error(`${basename(input)} is not a PNG, JPG or WebP image.`)
    }
    const format = job.format ?? formatFor(extension)
    const name = basename(input)
    const outputName = job.format ? `${name.slice(0, name.length - ending.length)}.${format}` : name
    if (seenNames.has(outputName.toLowerCase())) {
      throw new Error(`Two pages share the file name ${outputName}. Rename one, or upscale them in separate jobs.`)
    }
    seenNames.add(outputName.toLowerCase())

    const target = resolve(outputDir, outputName)
    if (!isPathInside(outputDir, target) || dirname(target) !== outputDir) {
      throw new Error('The output folder is not safe to write to.')
    }
    if (target.toLowerCase() === inputKey) {
      throw new Error('Choose an output folder other than the one holding the original pages.')
    }
    files.push({
      input,
      target,
      temp: join(outputDir, `.manga-shelf-${process.pid}-${job.id}-${files.length}.partial.${format}`),
      format,
      scale: own?.[files.length] ?? scale
    })
  }

  return { id: job.id, outputDir, model, scale, files, interactive: job.interactive === true }
}

// ---------------------------------------------------------------------------
// Process helper

interface ProcessResult {
  code: number | null
  stdout: string
  stderr: string
  spawnError: Error | null
  timedOut: boolean
  aborted: boolean
}

function runProcess(
  executable: string,
  args: string[],
  options: {
    timeoutMs?: number
    signal?: AbortSignal
    onStderr?: (chunk: string) => void
    env?: Record<string, string>
  }
): Promise<ProcessResult> {
  return new Promise((resolvePromise) => {
    if (options.signal?.aborted) {
      resolvePromise({ code: null, stdout: '', stderr: '', spawnError: null, timedOut: false, aborted: true })
      return
    }

    let child: ChildProcess
    try {
      child = spawn(executable, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        ...(options.env ? { env: { ...process.env, ...options.env } } : {})
      })
      // Keep the GPU job below the reader/window in the scheduler so page turns stay smooth.
      if (child.pid) {
        try {
          setPriority(child.pid, osConstants.priority.PRIORITY_BELOW_NORMAL)
        } catch {
          // Not supported on every platform; the job still runs.
        }
      }
    } catch (error) {
      resolvePromise({
        code: null,
        stdout: '',
        stderr: '',
        spawnError: error instanceof Error ? error : new Error(String(error)),
        timedOut: false,
        aborted: false
      })
      return
    }

    let stdout = ''
    let stderr = ''
    let spawnError: Error | null = null
    let timedOut = false
    let aborted = false
    let done = false
    let timeout: NodeJS.Timeout | undefined
    let hardKill: NodeJS.Timeout | undefined

    const append = (current: string, chunk: string) => {
      const next = current + chunk
      return next.length > CAPTURED_OUTPUT ? next.slice(-CAPTURED_OUTPUT) : next
    }

    const finish = (code: number | null) => {
      if (done) return
      done = true
      if (timeout) clearTimeout(timeout)
      if (hardKill) clearTimeout(hardKill)
      options.signal?.removeEventListener('abort', onAbort)
      resolvePromise({ code, stdout, stderr, spawnError, timedOut, aborted })
    }

    const stop = () => {
      if (done) return
      try {
        child.kill()
      } catch {
        // Already gone.
      }
      hardKill = setTimeout(() => {
        if (done || !child.pid) return
        if (process.platform === 'win32') {
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
            windowsHide: true,
            stdio: 'ignore'
          })
          killer.on('error', () => {})
          killer.unref()
        } else {
          try {
            child.kill('SIGKILL')
          } catch {
            // Already gone.
          }
        }
      }, 4000)
      hardKill.unref()
    }

    function onAbort(): void {
      aborted = true
      stop()
    }

    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      stdout = append(stdout, chunk)
    })
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      stderr = append(stderr, chunk)
      options.onStderr?.(chunk)
    })
    child.on('error', (error) => {
      spawnError = error
      finish(null)
    })
    child.on('close', (code) => finish(code))

    options.signal?.addEventListener('abort', onAbort, { once: true })
    if (options.signal?.aborted) onAbort()
    if (options.timeoutMs) {
      timeout = setTimeout(() => {
        timedOut = true
        stop()
      }, options.timeoutMs)
      timeout.unref()
    }
  })
}

// ---------------------------------------------------------------------------
// Engine

export interface UpscalerEngineOptions {
  executable: string
  modelsDir?: string
  /** Test seam: extra args placed before the Real-ESRGAN arguments (a script run by node). */
  executableArgs?: string[]
  /** Test seam: extra environment for the tool (e.g. ELECTRON_RUN_AS_NODE for a fake engine). */
  env?: Record<string, string>
  tempDir?: string
  probeTimeoutMs?: number
  fileTimeoutMs?: number
  onProgress?: (progress: UpscaleProgress) => void
}

interface QueuedJob {
  prepared: PreparedUpscaleJob
  controller: AbortController
  resolve: (result: UpscaleJobResult) => void
  reject: (error: Error) => void
}

interface ActiveJob extends QueuedJob {
  cancelRequested: boolean
}

/** Unique, file-system-safe name of a page in a batch folder (the tool names outputs <stem>.<format>). */
const stagedName = (index: number, input: string, extension: string): string => {
  const stem = basename(input, extname(input)).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)
  return `p${index}-${stem}${extension}`
}

/** Of a picture it cannot open the tool only says so, and ends as if all were well. */
const cannotOpen = (log: string): boolean => /decode image .* failed/i.test(log)

const success = (fraction: number) => Math.round(fraction * 1000) / 10
const overallPercent = (index: number, filePercent: number, count: number) =>
  count <= 0 ? 100 : success((index + Math.min(100, Math.max(0, filePercent)) / 100) / count)

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Serialises Real-ESRGAN jobs (one process at a time), streams progress, and
 * keeps every write inside the job's output folder. Never import Electron here:
 * the e2e smoke test runs this module directly under Node.
 */
export class UpscalerEngine {
  private readonly executable: string
  private readonly modelsDir: string
  private readonly executableArgs: string[]
  private readonly env: Record<string, string> | undefined
  private readonly tempDir: string
  private readonly probeTimeoutMs: number
  private readonly fileTimeoutMs: number
  private readonly onProgress: ((progress: UpscaleProgress) => void) | undefined

  private queue: QueuedJob[] = []
  private active: ActiveJob | null = null
  /** Reader job run between two pages of the active chapter job. */
  private foreground: ActiveJob | null = null
  private pumping = false
  private paused = false
  private cachedStatus: UpscalerStatus | null = null
  private cachedAt = 0
  private detecting: Promise<UpscalerStatus> | null = null
  private readonly cleared = new Set<string>()

  constructor(options: UpscalerEngineOptions) {
    this.executable = options.executable
    this.modelsDir = options.modelsDir ?? join(dirname(options.executable), 'models')
    this.executableArgs = options.executableArgs ?? []
    this.env = options.env
    this.tempDir = options.tempDir ?? join(tmpdir(), 'manga-shelf-upscale')
    this.probeTimeoutMs = options.probeTimeoutMs ?? 60_000
    this.fileTimeoutMs = options.fileTimeoutMs ?? 10 * 60_000
    this.onProgress = options.onProgress
  }

  /** Checks the executable, models and a real 16×16 GPU run. Success is cached. */
  async detectUpscaler(): Promise<UpscalerStatus> {
    if (this.cachedStatus && Date.now() - this.cachedAt < 5 * 60_000) return this.cachedStatus
    // A job is running, so the tool works: never start a second process just to probe.
    if (this.active || this.foreground) return this.cachedStatus ?? { available: true }
    if (this.detecting) return this.detecting
    this.detecting = this.probe()
    try {
      const status = await this.detecting
      if (status.available) {
        this.cachedStatus = status
        this.cachedAt = Date.now()
      }
      return status
    } finally {
      this.detecting = null
    }
  }

  private async probe(): Promise<UpscalerStatus> {
    try {
      const stat = await fsp.stat(this.executable)
      if (!stat.isFile()) throw new Error('not a file')
    } catch {
      return { available: false, reason: MISSING_TOOL }
    }
    if (!this.hasModel(DEFAULT_UPSCALER_MODEL, DEFAULT_UPSCALER_SCALE)) {
      return { available: false, reason: MISSING_MODELS }
    }

    let scratch: string | null = null
    try {
      scratch = await this.plainFolder()
      const input = join(scratch, 'probe.png')
      const output = join(scratch, 'probe-out.png')
      await fsp.writeFile(input, encodePng(16, 16, (x, y) => [x * 16, y * 16, (x + y) * 8]))
      const run = await runProcess(this.executable, [...this.executableArgs, ...this.args(input, output, DEFAULT_UPSCALER_MODEL, DEFAULT_UPSCALER_SCALE)], {
        timeoutMs: this.probeTimeoutMs,
        env: this.env
      })
      const log = `${run.stdout}\n${run.stderr}`
      if (run.spawnError) return { available: false, reason: describeNoStart(run.spawnError) }
      if (run.timedOut) {
        return { available: false, reason: 'The upscaler did not respond in time. Check your graphics driver and try again.' }
      }
      if (run.code !== 0) return { available: false, reason: describeUpscalerFailure(log, run.code) }
      const written = await fsp.stat(output).catch(() => null)
      if (!written || written.size === 0) {
        return { available: false, reason: 'The upscaler ran but produced no image. Check your graphics driver.' }
      }
      return { available: true, gpuName: parseGpuName(log) }
    } catch (error) {
      return { available: false, reason: `The upscaler could not be tested: ${messageOf(error)}` }
    } finally {
      if (scratch) await fsp.rm(scratch, { recursive: true, force: true }).catch(() => {})
    }
  }

  /** A new folder the tool can write to: among the app's temporary files, or in the one folder of every PC whose name is plain. */
  private async plainFolder(): Promise<string> {
    const roots = [this.tempDir, join(process.env.PUBLIC ?? 'C:\\Users\\Public', 'Manga Shelf')].filter(isPlainPath)
    let last: unknown = new Error('no folder with a plain name')
    for (const root of roots) {
      try {
        await fsp.mkdir(root, { recursive: true })
        if (!this.cleared.has(root)) await clearOldFolders(root)
        this.cleared.add(root)
        return await fsp.mkdtemp(join(root, 'pages-'))
      } catch (error) {
        last = error
      }
    }
    throw last
  }

  private args(input: string, output: string, model: UpscalerModel, scale: UpscalerScale, format?: 'png' | 'jpg' | 'webp'): string[] {
    return [
      '-i',
      input,
      '-o',
      output,
      '-n',
      model,
      '-s',
      String(scale),
      '-m',
      this.modelsDir,
      '-f',
      format ?? (output.endsWith('.webp') ? 'webp' : output.endsWith('.jpg') || output.endsWith('.jpeg') ? 'jpg' : 'png')
    ]
  }

  private hasModel(model: UpscalerModel, scale: UpscalerScale): boolean {
    const stem = model === 'realesr-animevideov3' ? `${model}-x${scale}` : model
    return existsSync(join(this.modelsDir, `${stem}.param`)) && existsSync(join(this.modelsDir, `${stem}.bin`))
  }

  /**
   * Queues a job. Rejects invalid requests and duplicate ids; resolves with the
   * finished job (including per-page errors), after all pages have been tried.
   */
  start(raw: unknown): Promise<UpscaleJobResult> {
    let prepared: PreparedUpscaleJob
    try {
      prepared = validateUpscaleJob(raw)
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
    if (
      this.active?.prepared.id === prepared.id ||
      this.foreground?.prepared.id === prepared.id ||
      this.queue.some((job) => job.prepared.id === prepared.id)
    ) {
      return Promise.reject(new Error(`An upscale job with the id "${prepared.id}" is already running.`))
    }
    return new Promise((resolvePromise, rejectPromise) => {
      const queued: QueuedJob = {
        prepared,
        controller: new AbortController(),
        resolve: resolvePromise,
        reject: rejectPromise
      }
      if (prepared.interactive) {
        // Reader work goes before chapter jobs, after other reader work.
        const firstChapterJob = this.queue.findIndex((job) => !job.prepared.interactive)
        if (firstChapterJob === -1) this.queue.push(queued)
        else this.queue.splice(firstChapterJob, 0, queued)
      } else {
        this.queue.push(queued)
      }
      void this.pump()
    })
  }

  /** Kills the active process or drops the queued job. Returns false for unknown ids. */
  cancel(id: string): boolean {
    if (this.foreground && this.foreground.prepared.id === id) {
      this.foreground.cancelRequested = true
      this.foreground.controller.abort()
      return true
    }
    if (this.active && this.active.prepared.id === id) {
      this.active.cancelRequested = true
      this.active.controller.abort()
      return true
    }
    const index = this.queue.findIndex((job) => job.prepared.id === id)
    if (index === -1) return false
    const [queued] = this.queue.splice(index, 1)
    this.emit({
      id,
      phase: 'cancelled',
      fileIndex: 0,
      fileCount: queued.prepared.files.length,
      file: null,
      fileProgress: 0,
      progress: 0
    })
    queued.resolve({ id, cancelled: true, files: [] })
    return true
  }

  /** Stops everything; used when the app quits so no upscaler outlives it. */
  cancelAll(): void {
    const queued = this.queue.splice(0)
    for (const job of queued) {
      this.emit({
        id: job.prepared.id,
        phase: 'cancelled',
        fileIndex: 0,
        fileCount: job.prepared.files.length,
        file: null,
        fileProgress: 0,
        progress: 0
      })
      job.resolve({ id: job.prepared.id, cancelled: true, files: [] })
    }
    for (const running of [this.foreground, this.active]) {
      if (!running) continue
      running.cancelRequested = true
      running.controller.abort()
    }
  }

  /**
   * Pause between pages (never kills the page in flight). Used while the reader
   * is rendering so the GPU job does not compete with page turns.
   */
  setPaused(paused: boolean): void {
    this.paused = paused
  }

  isPaused(): boolean {
    return this.paused
  }

  /**
   * Resolves once the job is allowed to start another page (or was cancelled).
   * Reader jobs are never paused. A chapter job lets queued reader jobs run first
   * (no tool process is running between two pages, so there is still only one).
   */
  private async waitWhilePaused(job: ActiveJob): Promise<void> {
    if (job.prepared.interactive) return
    while (!job.controller.signal.aborted) {
      await this.runForegroundJobs()
      if (!this.paused || job.controller.signal.aborted) return
      await new Promise((resolveWait) => setTimeout(resolveWait, 150))
    }
  }

  private async runForegroundJobs(): Promise<void> {
    while (this.queue[0]?.prepared.interactive) {
      const next = this.queue.shift()!
      this.foreground = { ...next, cancelRequested: false }
      try {
        next.resolve(await this.runJob(this.foreground))
      } catch (error) {
        next.reject(error instanceof Error ? error : new Error(String(error)))
      } finally {
        this.foreground = null
      }
    }
  }

  private async pump(): Promise<void> {
    if (this.pumping || this.active || this.queue.length === 0) return
    this.pumping = true
    const next = this.queue.shift()!
    this.active = { ...next, cancelRequested: false }
    try {
      next.resolve(await this.runJob(this.active))
    } catch (error) {
      next.reject(error instanceof Error ? error : new Error(String(error)))
    } finally {
      this.active = null
      this.pumping = false
      if (this.queue.length) void this.pump()
    }
  }

  private async runJob(job: ActiveJob): Promise<UpscaleJobResult> {
    if (isPlainPath(job.prepared.outputDir)) return this.runPages(job, job.prepared.outputDir)
    // Pages are made in a plain folder and moved from there. Without one the tool is tried as it is, and says itself what is wrong.
    const plain = await this.plainFolder().catch(() => null)
    try {
      return await this.runPages(job, plain ?? job.prepared.outputDir)
    } finally {
      if (plain) await fsp.rm(plain, { recursive: true, force: true }).catch(() => {})
    }
  }

  /** `workDir` is where the tool writes; every page moves to its place in the output folder when it is whole. */
  private async runPages(job: ActiveJob, workDir: string): Promise<UpscaleJobResult> {
    const { prepared } = job
    const files = prepared.files.map((file) => ({ ...file, temp: join(workDir, basename(file.temp)) }))
    const results: UpscaleFileResult[] = []
    const isCancelled = () => job.cancelRequested || job.controller.signal.aborted
    const final = (phase: 'done' | 'cancelled' | 'failed', progress: number, error?: string): UpscaleJobResult => {
      this.emit({
        id: prepared.id,
        phase,
        fileIndex: Math.max(0, Math.min(files.length - 1, results.length - (phase === 'done' ? 0 : 1))),
        fileCount: files.length,
        file: null,
        fileProgress: phase === 'done' ? 100 : 0,
        progress,
        ...(error ? { error } : {})
      })
      return {
        id: prepared.id,
        cancelled: phase === 'cancelled',
        files: results,
        ...(error ? { error } : {})
      }
    }

    if (!existsSync(this.executable)) return final('failed', 0, MISSING_TOOL)
    if (!files.every((file) => this.hasModel(prepared.model, file.scale))) {
      return final('failed', 0, MISSING_MODELS)
    }
    try {
      await fsp.mkdir(prepared.outputDir, { recursive: true })
      const stat = await fsp.stat(prepared.outputDir)
      if (!stat.isDirectory()) throw new Error('not a folder')
    } catch (error) {
      return final('failed', 0, `Could not create the output folder: ${messageOf(error)}`)
    }

    // Reader pages share one tool run (the model loads once); anything it did not
    // write goes through the normal one-page-at-a-time path below.
    const batched = prepared.interactive && files.length > 1 && files.every((file) => file.scale === prepared.scale) ? await this.runBatch(job, workDir) : new Set<number>()

    for (let index = 0; index < files.length; index++) {
      if (isCancelled()) break
      if (batched.has(index)) {
        results.push({ input: files[index].input, output: files[index].target, ok: true })
        continue
      }
      await this.waitWhilePaused(job)
      if (isCancelled()) break
      const file = files[index]
      const base = { id: prepared.id, fileIndex: index, fileCount: files.length, file: file.input }
      this.emit({ ...base, phase: 'running', fileProgress: 0, progress: overallPercent(index, 0, files.length) })

      const found = await fsp.stat(file.input).catch(() => null)
      if (!found?.isFile() || found.size === 0) {
        const error = `${basename(file.input)} is missing or empty.`
        results.push({ input: file.input, output: null, ok: false, error, ...(found?.isFile() ? { unreadable: true } : {}) })
        this.emit({
          ...base,
          phase: 'file-error',
          fileProgress: 0,
          progress: overallPercent(index + 1, 0, files.length),
          error
        })
        continue
      }

      let error: string | null = null
      let unreadable = false
      let interrupted = false
      let lastPercent = 0
      // One retry per page: a crashed tool run must not lose the whole chapter.
      for (let attempt = 0; attempt < 2; attempt++) {
        if (isCancelled()) {
          interrupted = true
          break
        }
        if (attempt > 0) {
          this.emit({
            ...base,
            phase: 'running',
            fileProgress: 0,
            progress: overallPercent(index, 0, files.length),
            attempt
          })
        }
        await fsp.rm(file.temp, { force: true }).catch(() => {})
        const parser = new ProgressParser()
        lastPercent = 0
        const report = (percent: number) => {
          lastPercent = percent
          this.emit({ ...base, phase: 'running', fileProgress: percent, progress: overallPercent(index, percent, files.length) })
        }
        const run = await runProcess(
          this.executable,
          [...this.executableArgs, ...this.args(file.input, file.temp, prepared.model, file.scale)],
          {
            timeoutMs: this.fileTimeoutMs,
            signal: job.controller.signal,
            env: this.env,
            onStderr: (chunk) => {
              for (const percent of parser.push(chunk)) report(percent)
            }
          }
        )
        for (const percent of parser.flush()) report(percent)

        if (isCancelled() || run.aborted) {
          interrupted = true
          break
        }

        error = null
        if (run.spawnError) error = describeNoStart(run.spawnError)
        else if (run.timedOut) error = `${basename(file.input)} took too long to upscale.`
        else if (run.code !== 0) error = describeUpscalerFailure(`${run.stdout}\n${run.stderr}`, run.code)

        if (!error) {
          const written = await fsp.stat(file.temp).catch(() => null)
          if (!written || written.size === 0) {
            unreadable = cannotOpen(`${run.stdout}\n${run.stderr}`)
            error = unreadable ? `${basename(file.input)} is damaged, or no picture.` : 'The upscaler finished without writing an image.'
          }
        }
        if (!error) break
        await fsp.rm(file.temp, { force: true }).catch(() => {})
        if (unreadable) break
      }

      if (interrupted) {
        await fsp.rm(file.temp, { force: true }).catch(() => {})
        break
      }

      if (!error) {
        try {
          await movePage(file.temp, file.target)
        } catch (renameError) {
          error = `Could not save the upscaled page: ${messageOf(renameError)}`
        }
      }

      if (error) {
        await fsp.rm(file.temp, { force: true }).catch(() => {})
        results.push({ input: file.input, output: null, ok: false, error, ...(unreadable ? { unreadable } : {}) })
        this.emit({
          ...base,
          phase: 'file-error',
          fileProgress: lastPercent,
          progress: overallPercent(index + 1, 0, files.length),
          error
        })
        continue
      }

      results.push({ input: file.input, output: file.target, ok: true })
      this.emit({
        ...base,
        phase: 'file-done',
        fileProgress: 100,
        progress: overallPercent(index + 1, 0, files.length),
        output: file.target
      })
    }

    if (isCancelled()) return final('cancelled', overallPercent(results.length, 0, files.length))
    const succeeded = results.filter((result) => result.ok).length
    if (succeeded === 0) {
      const detail = results[0]?.error ?? 'The upscaler produced no output.'
      const error = files.length === 1 ? detail : `Every page failed to upscale. ${detail}`
      return final('failed', 100, error)
    }
    return final('done', 100)
  }

  /**
   * Folder mode: copy the pages into a scratch folder inside the work folder,
   * run the tool once for all of them, and publish every page it wrote.
   * Returns the indexes that are done. Never throws.
   */
  private async runBatch(job: ActiveJob, workDir: string): Promise<Set<number>> {
    const { prepared } = job
    const files = prepared.files
    const done = new Set<number>()
    const format = files[0].format
    if (files.some((file) => file.format !== format)) return done
    const stage = join(workDir, `.manga-shelf-batch-${process.pid}-${prepared.id}`)
    const inputDir = join(stage, 'in')
    const outputDir = join(stage, 'out')
    const isCancelled = () => job.cancelRequested || job.controller.signal.aborted
    try {
      await fsp.rm(stage, { recursive: true, force: true })
      await fsp.mkdir(inputDir, { recursive: true })
      await fsp.mkdir(outputDir, { recursive: true })
      const staged: number[] = []
      for (let index = 0; index < files.length; index++) {
        const extension = plainEnding(extname(files[index].input))
        try {
          await fsp.copyFile(files[index].input, join(inputDir, stagedName(index, files[index].input, extension)))
          staged.push(index)
        } catch {
          // Missing page: the per-page path reports it.
        }
      }
      if (staged.length < 2 || isCancelled()) return done
      this.emit({
        id: prepared.id,
        phase: 'running',
        fileIndex: 0,
        fileCount: files.length,
        file: files[staged[0]].input,
        fileProgress: 0,
        progress: 0
      })
      const run = await runProcess(
        this.executable,
        [...this.executableArgs, ...this.args(inputDir, outputDir, prepared.model, prepared.scale, format)],
        { timeoutMs: this.fileTimeoutMs * staged.length, signal: job.controller.signal, env: this.env }
      )
      if (isCancelled() || run.aborted) return done
      for (const index of staged) {
        const staged = stagedName(index, files[index].input, '')
        const written = join(outputDir, `${staged}.${format}`)
        const stat = await fsp.stat(written).catch(() => null)
        if (!stat?.isFile() || stat.size === 0) continue
        try {
          await movePage(written, files[index].target)
        } catch {
          continue
        }
        done.add(index)
        this.emit({
          id: prepared.id,
          phase: 'file-done',
          fileIndex: index,
          fileCount: files.length,
          file: files[index].input,
          fileProgress: 100,
          progress: overallPercent(done.size, 0, files.length),
          output: files[index].target
        })
      }
      return done
    } catch {
      return done
    } finally {
      await fsp.rm(stage, { recursive: true, force: true }).catch(() => {})
    }
  }

  private emit(progress: UpscaleProgress): void {
    try {
      this.onProgress?.(progress)
    } catch {
      // A broken listener must never stop the job.
    }
  }
}
