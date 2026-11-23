import { _electron as electron } from 'playwright'
import electronPath from 'electron'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '../..')
export const SHOTS = resolve(ROOT, '.tmp/shots')
mkdirSync(SHOTS, { recursive: true })

/** Electron must not inherit ELECTRON_RUN_AS_NODE from an editor/remote shell. */
export function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

/** Launch the built app (out/) with an isolated userData folder. */
export async function launchApp({ userData = resolve(ROOT, '.tmp/userdata'), fresh = false, pick, env = {} } = {}) {
  if (fresh) rmSync(userData, { recursive: true, force: true })
  mkdirSync(userData, { recursive: true })
  const app = await electron.launch({
    executablePath: electronPath,
    args: [ROOT],
    env: cleanEnv({
      MANGA_SHELF_USER_DATA: userData,
      // Every suite stays off the real AniList API unless it points at a fake server.
      MANGA_SHELF_ANILIST_OFF: '1',
      // Same for MangaDex: no real API unless a suite supplies a fake server.
      MANGA_SHELF_MANGADEX_OFF: '1',
      ...(pick ? { MANGA_SHELF_PICK: pick } : {}),
      ...env,
      ELECTRON_RENDERER_URL: ''
    })
  })
  const page = await app.firstWindow()
  page.on('console', (msg) => { if (msg.type() === 'error' || msg.type() === 'warning') console.log(`[renderer ${msg.type()}]`, msg.text()) })
  page.on('pageerror', (error) => console.log('[pageerror]', error.message))
  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}

export async function launchPrototype() {
  const app = await electron.launch({ executablePath: electronPath, args: [resolve(ROOT, 'tests/e2e/prototype-main.cjs')], env: cleanEnv() })
  const page = await app.firstWindow()
  await page.waitForLoadState('load')
  return { app, page }
}

export const shot = (page, name) => page.screenshot({ path: resolve(SHOTS, `${name}.png`) })
