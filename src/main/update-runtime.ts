import { app, shell } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'js-yaml'
import { NsisUpdater } from 'electron-updater'
import type { UpdateSnapshot } from '../shared/types'
import { writeTextDurablySync } from './fs-safe'
import { Updates } from './updates'

function genericUrl(raw: unknown, allowLoopback = false): URL | null {
  if (typeof raw !== 'string') return null
  try {
    const url = new URL(raw)
    if (url.username || url.password || url.hash) return null
    if (url.protocol === 'https:' || (allowLoopback && url.protocol === 'http:' && url.hostname === '127.0.0.1')) return url
  } catch {
    // A malformed feed is treated as unavailable.
  }
  return null
}

function releasePageFromConfig(config: unknown): string | null {
  if (!config || typeof config !== 'object') return null
  const { provider, owner, repo, url } = config as Record<string, unknown>
  if (provider === 'generic') {
    const releasePage = genericUrl(url)
    if (!releasePage) return null
    releasePage.search = ''
    return releasePage.href
  }
  if (provider !== 'github' || typeof owner !== 'string' || typeof repo !== 'string') return null
  if (owner === 'YOUR-GITHUB-OWNER' || repo === 'YOUR-GITHUB-REPO') return null
  if (!/^[\w-]+$/.test(owner) || !/^[\w.-]+$/.test(repo) || repo === '.' || repo === '..') return null
  return `https://github.com/${owner}/${repo}/releases/latest`
}

export interface UpdateRuntime {
  updates: Updates
  openRelease(): Promise<void>
}

export function createUpdateRuntime(options: {
  userData: string
  automatic: boolean
  portable: boolean
  onChange(snapshot: UpdateSnapshot): void
}): UpdateRuntime {
  const { userData, automatic, portable, onChange } = options
  const currentVersion = app.getVersion()
  const testFeed = !app.isPackaged && process.env.MANGA_SHELF_USER_DATA
    ? genericUrl(process.env.MANGA_SHELF_TEST_UPDATE_FEED, true)
    : null
  const testMode = testFeed?.protocol === 'http:'
  let releasePage: string | null = null
  let updater: NsisUpdater | undefined
  let startupDelayMs: number | undefined

  if (process.platform === 'win32' && (app.isPackaged || testMode)) {
    try {
      const configPath = testMode ? join(userData, 'test-app-update.yml') : join(process.resourcesPath, 'app-update.yml')
      releasePage = testMode ? testFeed.href : releasePageFromConfig(load(readFileSync(configPath, 'utf8')))
      if (releasePage) {
        const nsis = new NsisUpdater()
        nsis.logger = null
        nsis.autoDownload = false
        nsis.autoInstallOnAppQuit = false
        nsis.disableWebInstaller = true

        // Preserve electron-updater's providers, hashing and streaming download. Its dedicated
        // session uses net.fetch's session-scoped equivalent, so the HTTPS restriction also applies to redirects.
        const session = nsis.netSession
        session.webRequest.onBeforeRequest({ urls: ['http://*/*'] }, ({ url }, done) => {
          done({ cancel: !testMode || new URL(url).origin !== testFeed.origin })
        })
        const fetchUpdate = (request: Request) => {
          const asset = /\.(exe|blockmap)$/i.test(new URL(request.url).pathname)
          return session.fetch(request, {
            bypassCustomProtocolHandlers: true,
            credentials: 'omit',
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(asset ? 15 * 60_000 : 15_000)])
          })
        }
        session.protocol.handle('https', fetchUpdate)
        if (testMode) {
          session.protocol.handle('http', fetchUpdate)
          nsis.forceDevUpdateConfig = true
          nsis.updateConfigPath = configPath
          nsis.setFeedURL({ provider: 'generic', url: testFeed.href })
          nsis.disableDifferentialDownload = true
          nsis.install = (_silent, restart) => {
            writeTextDurablySync(join(userData, 'test-update-install.json'), JSON.stringify({ restart }))
            // The fake installer records the request and leaves the test app closed.
            return true
          }
          const delay = Number(process.env.MANGA_SHELF_TEST_UPDATE_STARTUP_MS)
          if (Number.isFinite(delay) && delay >= 0) startupDelayMs = delay
        }
        updater = nsis
      }
    } catch {
      // Missing or malformed packaging metadata leaves the app usable offline.
    }
  }
  const unavailableReason = app.isPackaged
    ? 'Update checks are not set up in this version.'
    : 'Update checks are available in a packaged build.'
  const updates = new Updates({ currentVersion, automatic, portable, updater, unavailableReason, startupDelayMs, onChange })

  return {
    updates,
    async openRelease() {
      if (!releasePage || updates.get().status.kind !== 'available') return
      try {
        await shell.openExternal(releasePage)
      } catch {
        throw new Error('Could not open the release page. Try again in a moment.')
      }
    }
  }
}
