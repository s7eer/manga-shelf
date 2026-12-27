import { existsSync, promises as fsp, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { TranslateReply, TranslatorState } from '../shared/translate'
import { AiProgram, jsonLines, type AiCommand, type AiRun } from './ai-program'
import { replyFrom, type Engine, type Refusal, type TextEngine } from './translate-engine'
import { answerSchema, chatgptMessage, chatgptPrompt, codexArgs, type Question, type TextQuestion } from './translate-prompt'

/** Translating with the person's own ChatGPT plan, through the Codex program they installed. */

const TARGETS = [['codex-win32-x64', 'x86_64-pc-windows-msvc'], ['codex-win32-arm64', 'aarch64-pc-windows-msvc']] as const

/** The Codex app keeps its program in a folder named after the build: the newest one first. */
function appBuilds(root: string): string[] {
  try {
    return readdirSync(root).map((name) => join(root, name, 'codex.exe'))
      .flatMap((file) => { try { return [{ file, at: statSync(file).mtimeMs }] } catch { return [] } })
      .sort((a, b) => b.at - a.at).map(({ file }) => file)
  } catch {
    return []
  }
}

/** Where the official installers put the program itself (never the .cmd starter), then PATH, then the Codex app's own. */
export function codexCandidates(env: NodeJS.ProcessEnv = process.env, builds: (root: string) => string[] = appBuilds): string[] {
  const name = process.platform === 'win32' ? 'codex.exe' : 'codex'
  const found: string[] = []
  if (env.LOCALAPPDATA) found.push(join(env.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin', name))
  if (env.APPDATA) {
    const modules = join(env.APPDATA, 'npm', 'node_modules', '@openai')
    for (const [packageName, target] of TARGETS) {
      for (const root of [join(modules, 'codex', 'node_modules', '@openai', packageName), join(modules, packageName)]) {
        found.push(join(root, 'vendor', target, 'bin', name))
      }
    }
  }
  if (env.LOCALAPPDATA) found.push(join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', name))
  for (const folder of (env.PATH ?? env.Path ?? '').split(delimiter)) if (folder) found.push(join(folder, name))
  if (env.LOCALAPPDATA) found.push(...builds(join(env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin')))
  return [...new Set(found)]
}

export function findCodex(candidates = codexCandidates(), exists: (path: string) => boolean = existsSync): AiCommand | null {
  const file = candidates.find((path) => exists(path))
  return file ? { file, args: [] } : null
}

/** This app's environment, without settings that would use a paid key or another address than the sign-in. */
export function codexEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    !/^(OPENAI_|CODEX)/i.test(key) || key.toUpperCase() === 'CODEX_HOME'))
}

export class Codex implements Engine, TextEngine {
  private readonly program: AiProgram

  constructor(locate: () => AiCommand | null, cwd: string) {
    this.program = new AiProgram(locate, cwd, codexEnv)
  }

  /** Ready only with a ChatGPT sign-in: with an API key every page would be billed on its own. */
  async state(): Promise<TranslatorState> {
    if (!this.program.installed()) return 'not-installed'
    const { stdout, stderr } = await this.program.run(['login', 'status'], '', 20_000)
    return /logged in using chatgpt/i.test(`${stdout} ${stderr}`) ? 'ready' : 'signed-out'
  }

  ask(question: Question, timeoutMs: number, signal: AbortSignal): Promise<TranslateReply> {
    return this.run({ system: chatgptPrompt(question), schema: answerSchema(question.language), message: chatgptMessage(question) }, question.tiles.map((tile) => tile.jpeg),
      (answer) => readTiles(answer, question), timeoutMs, signal)
  }

  askText<T>(question: TextQuestion, read: (answer: unknown) => T | null, timeoutMs: number, signal: AbortSignal): Promise<T | Refusal> {
    return this.run(question, [], read, timeoutMs, signal)
  }

  private async run<T>({ system, schema, message }: TextQuestion, pictures: Uint8Array[], read: (answer: unknown) => T | null, timeoutMs: number, signal: AbortSignal): Promise<T | Refusal> {
    if (!this.program.installed()) return { ok: false, reason: 'not-installed', message: 'Codex is not installed on this computer.' }
    // Codex reads pictures, instructions and the answer's shape from files.
    const folder = await fsp.mkdtemp(join(tmpdir(), 'manga-shelf-'))
    try {
      const files = { instructions: join(folder, 'instructions.txt'), schema: join(folder, 'answer.json') }
      const images = pictures.map((_picture, index) => join(folder, `${String(index + 1).padStart(2, '0')}.jpg`))
      await Promise.all([
        fsp.writeFile(files.instructions, system, 'utf8'),
        fsp.writeFile(files.schema, JSON.stringify(schema), 'utf8'),
        ...pictures.map((picture, index) => fsp.writeFile(images[index], picture))
      ])
      return readCodex(await this.program.run(codexArgs(files, images), message, timeoutMs, signal), read)
    } finally {
      await fsp.rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    }
  }

  stopAll(): void { this.program.stopAll() }
}

const messageOf = (event: Record<string, unknown>): string => {
  const said = event.message ?? (event.error as { message?: unknown } | undefined)?.message
  return typeof said === 'string' ? said : ''
}

/** Boxes come on a 0-1000 scale of each page. */
const readTiles = (answer: unknown, question: Pick<Question, 'tiles' | 'language'>): TranslateReply | null =>
  replyFrom(answer, question.tiles.map(() => ({ width: 1000, height: 1000 })), question.language)

/** The pages of a finished run, or why there are none. */
export const readCodexRun = (run: AiRun, question: Pick<Question, 'tiles' | 'language'>): TranslateReply => readCodex(run, (answer) => readTiles(answer, question))

/** What a finished run says: the answer, or why there is none. */
export function readCodex<T>(run: AiRun, read: (answer: unknown) => T | null): T | Refusal {
  if (run.cancelled) return { ok: false, reason: 'cancelled', message: 'Translation stopped.' }
  const events = jsonLines(run.stdout)
  const answers = events.flatMap((event) => {
    const item = event.item as { type?: unknown; text?: unknown } | undefined
    return event.type === 'item.completed' && item?.type === 'agent_message' ? [item.text] : []
  })
  const reply = read(answers.at(-1))
  if (reply) return reply
  // Only what ended the run counts: notes along the way (a retry, an unknown setting) are errors too.
  const failed = events.filter((event) => event.type === 'turn.failed').at(-1) ?? events.filter((event) => event.type === 'error').at(-1)
  const said = `${failed ? messageOf(failed) : ''} ${run.stderr}`
  if (/usage limit|limit reached|rate limit|429/i.test(said)) return { ok: false, reason: 'limit', message: 'Your ChatGPT usage limit is reached for now.' }
  if (/model is not supported|newer version of codex|model.*(not (found|exist|available)|does not exist)/i.test(said)) {
    return { ok: false, reason: 'failed', message: 'ChatGPT did not accept the translation model. It needs a paid plan (Plus or higher) and an up-to-date Codex.' }
  }
  if (/401|not logged in|sign in|log ?in again|refresh token/i.test(said)) return { ok: false, reason: 'signed-out', message: 'Codex is not signed in.' }
  if (/timed out/.test(run.stderr)) return { ok: false, reason: 'failed', message: 'ChatGPT took too long to answer. Try again.' }
  return { ok: false, reason: 'failed', message: 'ChatGPT did not return a translation. Try again.' }
}
