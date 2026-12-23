import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

/**
 * The person's own Claude Code, used as it is: this module finds the installed
 * program, asks it whether it is signed in, and runs it for one question. The
 * sign-in belongs to Claude Code. Nothing here reads, stores or passes on an
 * account, a password or a token.
 */

export interface ClaudeCommand {
  file: string
  /** Arguments that come before ours (tests run a script through Node). */
  args: string[]
  env?: Record<string, string>
}

export interface ClaudeRun {
  code: number | null
  stdout: string
  stderr: string
  cancelled: boolean
}

const MAX_OUTPUT = 32 * 1024 * 1024

/** Where the official installers put the program, then PATH. */
export function claudeCandidates(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const name = process.platform === 'win32' ? 'claude.exe' : 'claude'
  const found = [join(home, '.local', 'bin', name)]
  if (env.APPDATA) found.push(join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', name))
  if (env.LOCALAPPDATA) found.push(join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', name))
  for (const folder of (env.PATH ?? env.Path ?? '').split(delimiter)) if (folder) found.push(join(folder, name))
  return [...new Set(found)]
}

export function findClaude(candidates = claudeCandidates(), exists: (path: string) => boolean = existsSync): ClaudeCommand | null {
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

export class ClaudeCode {
  private running = new Set<ChildProcess>()

  constructor(private readonly locate: () => ClaudeCommand | null, private readonly cwd: string) {}

  installed(): boolean {
    return this.locate() !== null
  }

  /** Is the program signed in? Null when it is not installed. */
  async signedIn(): Promise<boolean | null> {
    if (!this.installed()) return null
    const result = await this.run(['auth', 'status'], '', 20_000)
    try {
      return (JSON.parse(result.stdout) as { loggedIn?: unknown }).loggedIn === true
    } catch {
      return false
    }
  }

  run(args: string[], input: string, timeoutMs: number, signal?: AbortSignal): Promise<ClaudeRun> {
    const command = this.locate()
    if (!command) return Promise.reject(new Error('Claude Code is not installed.'))
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { resolve({ code: null, stdout: '', stderr: '', cancelled: true }); return }
      const child = spawn(command.file, [...command.args, ...args], {
        cwd: this.cwd, env: { ...claudeEnv(), ...command.env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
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
      child.stdout.setEncoding('utf8').on('data', (text: string) => { if (stdout.length < MAX_OUTPUT) stdout += text })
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
