import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { readPage, type TranslateReply, type TranslatorState } from '../shared/translate'
import { AiProgram, jsonLines, type AiCommand, type AiRun } from './ai-program'
import { AnswerStream } from './answer-stream'
import { claudeArgs, claudeMessage, claudeText, claudeTextArgs, type Question, type TextQuestion } from './translate-prompt'
import { replyFrom, type AnswerListener, type Engine, type Refusal, type TextEngine, type WrittenPage } from './translate-engine'

/** Translating with the person's own Claude Code, used as it is. */

/** Where the official installers put the program, then PATH. */
export function claudeCandidates(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const name = process.platform === 'win32' ? 'claude.exe' : 'claude'
  const found = [join(home, '.local', 'bin', name)]
  if (env.APPDATA) found.push(join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', name))
  if (env.LOCALAPPDATA) found.push(join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', name))
  for (const folder of (env.PATH ?? env.Path ?? '').split(delimiter)) if (folder) found.push(join(folder, name))
  return [...new Set(found)]
}

export function findClaude(candidates = claudeCandidates(), exists: (path: string) => boolean = existsSync): AiCommand | null {
  const file = candidates.find((path) => exists(path))
  return file ? { file, args: [] } : null
}

/**
 * The environment for the program: this app's own, without settings that would
 * send the question to another account, address or paid key than the sign-in.
 */
export function claudeEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    !/^(ANTHROPIC_|CLAUDE)/i.test(key) || key.toUpperCase() === 'CLAUDE_CONFIG_DIR'))
}

const NOT_INSTALLED: Refusal = { ok: false, reason: 'not-installed', message: 'Claude Code is not installed on this computer.' }

export class ClaudeCode implements Engine, TextEngine {
  private readonly program: AiProgram

  constructor(locate: () => AiCommand | null, cwd: string) {
    this.program = new AiProgram(locate, cwd, claudeEnv)
  }

  async state(): Promise<TranslatorState> {
    if (!this.program.installed()) return 'not-installed'
    const result = await this.program.run(['auth', 'status'], '', 20_000)
    try {
      return (JSON.parse(result.stdout) as { loggedIn?: unknown }).loggedIn === true ? 'ready' : 'signed-out'
    } catch {
      return 'signed-out'
    }
  }

  async ask(question: Question, timeoutMs: number, signal: AbortSignal, onPage?: (page: WrittenPage) => void): Promise<TranslateReply> {
    if (!this.program.installed()) return NOT_INSTALLED
    if (!onPage) return readClaudeRun(await this.program.run(claudeArgs(question), claudeMessage(question), timeoutMs, signal), question)
    let answer = new AnswerStream()
    const listen = claudePieces((piece) => {
      if (piece === null) { answer = new AnswerStream(); return }
      for (const page of answer.read(piece).flatMap((entry) => readPage(entry, question.tiles, question.language) ?? [])) onPage(page)
    })
    return readClaudeRun(await this.program.run([...claudeArgs(question, true), '--include-partial-messages'], claudeMessage(question), timeoutMs, signal, listen), question)
  }

  async askText<T>(question: TextQuestion, read: (answer: unknown) => T | null, timeoutMs: number, signal: AbortSignal, listen?: AnswerListener): Promise<T | Refusal> {
    if (!this.program.installed()) return NOT_INSTALLED
    const args = claudeTextArgs(question)
    if (!listen) return readClaude(await this.program.run(args, claudeText(question), timeoutMs, signal), read)
    return readClaude(await this.program.run([...args, '--include-partial-messages'], claudeText(question), timeoutMs, signal, claudePieces(listen)), read)
  }

  stopAll(): void { this.program.stopAll() }
}

/** Takes what Claude Code prints, in pieces of any size, and passes on what it has written of its answer so far. */
export function claudePieces(listen: AnswerListener): (output: string) => void {
  let rest = ''
  return (output) => {
    const end = output.lastIndexOf('\n')
    if (end < 0) { rest += output; return }
    const lines = rest + output.slice(0, end)
    rest = output.slice(end + 1)
    for (const { type, event } of jsonLines(lines)) {
      const inner = type === 'stream_event' ? event as { type?: unknown; delta?: { partial_json?: unknown } } | undefined : undefined
      if (inner?.type === 'message_start') listen(null)
      else if (typeof inner?.delta?.partial_json === 'string') listen(inner.delta.partial_json)
    }
  }
}

/** The pages of a finished run, or why there are none. */
export const readClaudeRun = (run: AiRun, question: Pick<Question, 'tiles' | 'language'>): TranslateReply =>
  readClaude(run, (answer) => replyFrom(answer, question.tiles, question.language))

/** What a finished run says: the answer, or why there is none. */
export function readClaude<T>(run: AiRun, read: (answer: unknown) => T | null): T | Refusal {
  if (run.cancelled) return { ok: false, reason: 'cancelled', message: 'Translation stopped.' }
  const events = jsonLines(run.stdout)
  const result = events.find((event) => event.type === 'result')
  if (result && result.is_error !== true) {
    const reply = read(result.structured_output || result.result)
    if (reply) return reply
  }
  const said = `${typeof result?.result === 'string' ? result.result : ''} ${run.stderr}`
  const limited = events.some((event) => event.type === 'rate_limit_event' && (event.rate_limit_info as { status?: unknown } | undefined)?.status === 'rejected')
  if (/log ?in|logged out|sign in|authenticat|401/i.test(said)) return { ok: false, reason: 'signed-out', message: 'Claude Code is not signed in.' }
  if (limited || /limit reached|usage limit|rate limit|429/i.test(said)) return { ok: false, reason: 'limit', message: 'Your Claude usage limit is reached for now.' }
  if (/timed out/.test(run.stderr)) return { ok: false, reason: 'failed', message: 'Claude took too long to answer. Try again.' }
  return { ok: false, reason: 'failed', message: 'Claude did not return a translation. Try again.' }
}
