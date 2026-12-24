import { spawn, type ChildProcess } from 'node:child_process'

/**
 * An AI program the person installed and signed in to themselves (Claude Code,
 * Codex), run for one question at a time. The sign-in belongs to that program:
 * nothing here reads, stores or passes on an account, a password or a token.
 */

export interface AiCommand {
  file: string
  /** Arguments that come before ours (tests run a script through Node). */
  args: string[]
  env?: Record<string, string>
}

export interface AiRun {
  code: number | null
  stdout: string
  stderr: string
  cancelled: boolean
}

const MAX_OUTPUT = 32 * 1024 * 1024

export class AiProgram {
  private running = new Set<ChildProcess>()

  constructor(
    private readonly locate: () => AiCommand | null,
    private readonly cwd: string,
    /** The environment to run in, without settings that would send the question elsewhere. */
    private readonly environment: () => NodeJS.ProcessEnv
  ) {}

  installed(): boolean {
    return this.locate() !== null
  }

  /** `onOutput` hears what the program prints while it is still running. */
  run(args: string[], input: string, timeoutMs: number, signal?: AbortSignal, onOutput?: (text: string) => void): Promise<AiRun> {
    const command = this.locate()
    if (!command) return Promise.reject(new Error('The program is not installed.'))
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { resolve({ code: null, stdout: '', stderr: '', cancelled: true }); return }
      const child = spawn(command.file, [...command.args, ...args], {
        cwd: this.cwd, env: { ...this.environment(), ...command.env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
      })
      this.running.add(child)
      let stdout = ''
      let stderr = ''
      let cancelled = false
      const stop = (): void => { cancelled = true; child.kill() }
      const timer = setTimeout(() => { stderr += '\ntimed out'; child.kill() }, timeoutMs)
      signal?.addEventListener('abort', stop, { once: true })
      const settle = (): void => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
        this.running.delete(child)
      }
      child.stdout.setEncoding('utf8').on('data', (text: string) => {
        if (stdout.length >= MAX_OUTPUT) return
        stdout += text
        onOutput?.(text)
      })
      child.stderr.setEncoding('utf8').on('data', (text: string) => { if (stderr.length < 20_000) stderr += text })
      child.on('error', (error) => { settle(); reject(error) })
      child.on('close', (code) => { settle(); resolve({ code, stdout, stderr, cancelled }) })
      // The program may end before it has read everything (signed out): that shows in its answer.
      child.stdin.on('error', () => {})
      child.stdin.end(input)
    })
  }

  /** Stop everything (the app is closing). */
  stopAll(): void {
    for (const child of this.running) child.kill()
  }
}

/** The JSON lines a program printed; anything else in between is skipped. */
export const jsonLines = (text: string): Record<string, unknown>[] => text.split('\n').flatMap((line) => {
  try {
    const value: unknown = JSON.parse(line)
    return value && typeof value === 'object' && !Array.isArray(value) ? [value as Record<string, unknown>] : []
  } catch { return [] }
})
