/** Keeps THIRD_PARTY_NOTICES.txt in step with the packages and fonts the app ships. */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '..')
const NOTICES = readFileSync(join(ROOT, 'THIRD_PARTY_NOTICES.txt'), 'utf8')

interface Manifest {
  version?: string
  dependencies?: Record<string, string>
}

function manifestAt(...path: string[]): Manifest {
  return JSON.parse(readFileSync(join(ROOT, ...path), 'utf8')) as Manifest
}

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    return entry.isDirectory() ? filesUnder(path) : [path]
  })
}

/** The package a module name belongs to, or null for a relative path, a URL or a Node built-in. */
function packageOf(specifier: string): string | null {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.includes(':')) return null
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

/** Every module that src/ imports by a name, read from import and export lines. */
function importedPackages(): string[] {
  const names: string[] = []
  const code = filesUnder(join(ROOT, 'src')).filter((file) => /\.(?:ts|tsx|mts|mjs|js|jsx)$/.test(file))
  for (const file of code) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const name = packageOf(match[1])
      if (name !== null) names.push(name)
    }
    const lines = text.split(/\r?\n/)
    for (let at = 0; at < lines.length; at++) {
      if (!/^\s*(?:import\b|export\s+(?:type\s+)?(?:\{|\*))/.test(lines[at])) continue
      let statement = lines[at]
      // An import may put one name on each line. Collect until its module name stands there.
      while (!/['"]/.test(statement) && at + 1 < lines.length) statement += `\n${lines[++at]}`
      const found = /\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/.exec(statement)
      const specifier = found?.[1] ?? found?.[2]
      const name = specifier === undefined ? null : packageOf(specifier)
      if (name !== null) names.push(name)
    }
  }
  return names
}

/** Packages in the build: root dependencies, and the devDependencies src/ imports, with what each needs. */
function shippedPackages(): Map<string, string> {
  const shipped = new Map<string, string>()
  const take = (name: string): void => {
    if (shipped.has(name)) return
    const manifest = manifestAt('node_modules', name, 'package.json')
    shipped.set(name, manifest.version ?? '')
    for (const dependency of Object.keys(manifest.dependencies ?? {})) take(dependency)
  }
  for (const dependency of Object.keys(manifestAt('package.json').dependencies ?? {})) take(dependency)
  for (const name of importedPackages()) {
    // Electron is the program the app runs in; its own licence files travel beside it.
    if (name === 'electron') continue
    take(name)
  }
  return shipped
}

/** Package names and versions in the CONTENTS list of the notices. */
function listedPackages(): Map<string, string> {
  const listed = new Map<string, string>()
  for (const line of NOTICES.split(/\r?\n/)) {
    const match = /^- (\S+) (\d[^:\s]*): \S/.exec(line)
    if (match) listed.set(match[1], match[2])
  }
  return listed
}

describe('third-party notices', () => {
  const shipped = shippedPackages()
  const listed = listedPackages()

  it('name every package in the build, with its version', () => {
    const missing = [...shipped].filter(([name]) => !listed.has(name)).map(([name, version]) => `${name} ${version}`)
    expect(missing).toEqual([])
    const wrong = [...shipped].filter(([name, version]) => listed.has(name) && listed.get(name) !== version).map(([name, version]) => `${name} ${version}, not ${listed.get(name)}`)
    expect(wrong).toEqual([])
  })

  it('name no package that is no longer used', () => {
    const unused = [...listed.keys()].filter((name) => !shipped.has(name))
    expect(unused).toEqual([])
  })

  it('name every font file the app carries, and no font that is gone', () => {
    const assets = join(ROOT, 'src/renderer/src/assets')
    const fontFiles = filesUnder(assets).filter((file) => /\.(?:woff2?|ttf|otf)$/i.test(file))
    const faces = filesUnder(assets).filter((file) => file.endsWith('.css')).flatMap((file) => {
      const css = readFileSync(file, 'utf8')
      return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].flatMap((match) => {
        const family = /font-family\s*:\s*['"]([^'"]+)['"]/.exec(match[1])?.[1]
        const src = /url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(match[1])?.[1]
        return family && src ? [{ family, file: basename(src) }] : []
      })
    })
    const declared = new Set(faces.map((face) => face.file))
    expect(fontFiles.filter((file) => !declared.has(basename(file))).map((file) => basename(file))).toEqual([])
    const families = [...new Set(faces.map((face) => face.family))]
    expect(families.filter((family) => !NOTICES.includes(family))).toEqual([])
    const listedFonts = [...NOTICES.matchAll(/^- (.+?) \(font\): /gm)].map((match) => match[1])
    expect(listedFonts.filter((family) => !families.includes(family))).toEqual([])
  })

  it('keep Electron and Chromium notices beside the program', () => {
    expect(NOTICES).toContain('LICENSE.electron.txt')
    expect(NOTICES).toContain('LICENSES.chromium.html')
    expect(existsSync(join(ROOT, 'node_modules/electron/dist/LICENSE'))).toBe(true)
    expect(existsSync(join(ROOT, 'node_modules/electron/dist/LICENSES.chromium.html'))).toBe(true)
    const builder = readFileSync(join(ROOT, 'electron-builder.yml'), 'utf8')
    expect(builder).toMatch(/THIRD_PARTY_NOTICES\.txt/)
    expect(builder).toMatch(/to:\s*licenses\/LICENSE\.txt/)
  })
})
