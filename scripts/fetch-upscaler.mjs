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

function report() {
  const exe = readFileSync(exePath)
  const models = join(dest, 'models')
  const modelNames = existsSync(models) ? readdirSync(models).filter((name) => name.endsWith('.param')) : []
  if (!modelNames.length) throw new Error('Extracted build has no models/ folder. Remove vendor/ and run again.')
  console.log(`\nReal-ESRGAN ${VERSION} is installed at ${dest}`)
  console.log(`exe SHA-256:  ${sha256(exe)}`)
  console.log(`models:       ${modelNames.map((name) => name.replace(/\.param$/, '')).join(', ')}`)
}

if (existsSync(exePath) && !force) {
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
  // Windows 10+ ships bsdtar, which reads zip archives.
  console.log('Extracting with tar…')
  execFileSync('tar', ['-xf', zipPath, '-C', staging], { stdio: 'inherit' })
} catch (error) {
  throw new Error(`tar could not extract ${zipPath}. ${error instanceof Error ? error.message : error}`)
}

// The release zip contains one top-level folder; copy its contents flat into vendor/realesrgan.
const foundExe = findFile(staging, EXE)
if (!foundExe) throw new Error(`The archive did not contain ${EXE}.`)
const extractedRoot = dirname(foundExe)
if (!existsSync(join(extractedRoot, 'models'))) throw new Error('The archive has no models/ folder next to the executable.')

rmSync(dest, { recursive: true, force: true })
mkdirSync(dest, { recursive: true })
cpSync(extractedRoot, dest, { recursive: true })
rmSync(staging, { recursive: true, force: true })
rmSync(zipPath, { force: true })

if (!existsSync(exePath)) throw new Error(`Extraction finished but ${exePath} is missing.`)
console.log(`Extracted ${mb(statSync(exePath).size)} executable.`)
report()
