#!/usr/bin/env node
// Downloads and unpacks the official Real-ESRGAN ncnn Vulkan Windows build.
// The binary lives in vendor/ (git-ignored) and ships as an extraResource.
// Run `npm run fetch-tools` once per checkout; pass --force to re-download.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const VERSION = '20220424'
const URL = 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-windows.zip'
const EXE = 'realesrgan-ncnn-vulkan.exe'
/** The names and hashes of all its files, in one hash. The program goes into everybody's installer, so a download that differs is not used. */
const CONTENT = 'c78b238aecee4db6354ca84a562ac4cb782eaafdc1bb4d6aa82e8096ec222ac8'

const root = resolve(import.meta.dirname, '..')
const vendor = join(root, 'vendor')
const dest = join(vendor, 'realesrgan')
const exePath = join(dest, EXE)
const zipPath = join(vendor, `.realesrgan-${VERSION}.zip`)
const staging = join(vendor, '.realesrgan-extract')
const force = process.argv.includes('--force')

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const mb = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`

function findFile(directory, name) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) {
      const hit = findFile(full, name)
      if (hit) return hit
    } else if (entry.name.toLowerCase() === name.toLowerCase()) {
      return full
    }
  }
  return null
}

const filesIn = (folder, at = '') => readdirSync(join(folder, at), { withFileTypes: true })
  .flatMap((entry) => (entry.isDirectory() ? filesIn(folder, `${at}${entry.name}/`) : `${at}${entry.name}`))
const contentOf = (folder) => sha256(filesIn(folder).sort().map((name) => `${name} ${sha256(readFileSync(join(folder, name)))}`).join('\n'))

function report() {
  const exe = readFileSync(exePath)
  const modelNames = readdirSync(join(dest, 'models')).filter((name) => name.endsWith('.param'))
  console.log(`\nReal-ESRGAN ${VERSION} is installed at ${dest}`)
  console.log(`exe SHA-256:  ${sha256(exe)}`)
  console.log(`models:       ${modelNames.map((name) => name.replace(/\.param$/, '')).join(', ')}`)
}

if (existsSync(exePath) && !force) {
  const content = contentOf(dest)
  if (content !== CONTENT) throw new Error(`The files in ${dest} are not those of Real-ESRGAN ${VERSION} (${content}). Run again with --force.`)
  console.log('Real-ESRGAN is already installed (use --force to re-download).')
  report()
  process.exit(0)
}

console.log(`Downloading Real-ESRGAN ${VERSION}…`)
console.log(URL)
const response = await fetch(URL, { redirect: 'follow' })
if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} ${response.statusText}`)
const zip = Buffer.from(await response.arrayBuffer())
if (zip.length < 1024 * 1024) throw new Error(`Download looks truncated (${zip.length} bytes).`)
const zipHash = sha256(zip)
console.log(`Downloaded ${mb(zip.length)}`)
console.log(`zip SHA-256:  ${zipHash}`)

mkdirSync(vendor, { recursive: true })
rmSync(staging, { recursive: true, force: true })
mkdirSync(staging, { recursive: true })
writeFileSync(zipPath, zip)

try {
  // The tar of Windows reads zip archives. That of Git, which comes first in its own shell, does not, and takes "C:" for another computer.
  console.log('Extracting with tar…')
  execFileSync(process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', zipPath, '-C', staging], { stdio: 'inherit' })
} catch (error) {
  throw new Error(`tar could not extract ${zipPath}. ${error instanceof Error ? error.message : error}`)
}

// The release zip contains one top-level folder; copy its contents flat into vendor/realesrgan.
const foundExe = findFile(staging, EXE)
if (!foundExe) throw new Error(`The archive did not contain ${EXE}.`)
const extractedRoot = dirname(foundExe)
if (!existsSync(join(extractedRoot, 'models'))) throw new Error('The archive has no models/ folder next to the executable.')
const content = contentOf(extractedRoot)
if (content !== CONTENT) {
  rmSync(staging, { recursive: true, force: true })
  rmSync(zipPath, { force: true })
  throw new Error(`This download is not Real-ESRGAN ${VERSION} as Manga Shelf ships it (${content}), so it is not used.`)
}

rmSync(dest, { recursive: true, force: true })
mkdirSync(dest, { recursive: true })
cpSync(extractedRoot, dest, { recursive: true })
rmSync(staging, { recursive: true, force: true })
rmSync(zipPath, { force: true })

if (!existsSync(exePath)) throw new Error(`Extraction finished but ${exePath} is missing.`)
console.log(`Extracted ${mb(statSync(exePath).size)} executable.`)
report()
