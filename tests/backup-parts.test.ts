/**
 * "One file that holds everything" stays true only when somebody thinks of the backup whenever the app begins to keep
 * something new. So this reads the sources: every file in the data folder and every name in the window's storage has to
 * stand on one of two lists, what is in a backup and what is left out on purpose.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COVERS, LEFT_OUT, PARTS, TEXT_FOLDERS, TRANSLATED } from '../src/main/backup/parts'
import { KEPT_CHOICES, PASSING_NOTES } from '../src/renderer/src/state/window-choices'

const SOURCE = resolve(__dirname, '../src')
const read = (folder: string): { file: string; text: string }[] =>
  readdirSync(join(SOURCE, folder), { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file)).map((file) => ({ file, text: readFileSync(join(SOURCE, folder, file), 'utf8') }))

/** Not in the data folder at all: beside the tool that enlarges pages, and in the folder of Windows for what lasts a moment. */
const ELSEWHERE = new Set(['models', 'manga-shelf-rar-'])
/** Names inside folders that are on a list already. */
const INSIDE: Record<string, string> = { names: 'translations', mends: 'translations', novels: 'translations', read: 'novel-texts', saved: 'novel-texts', lists: 'novel-texts', pictures: 'novel-texts' }

describe('what the app keeps', () => {
  it('in its data folder is in a backup, or left out on purpose', () => {
    const known = new Set([...Object.values(PARTS), COVERS, ...TEXT_FOLDERS.map((folder) => folder.split('/')[0]), TRANSLATED.split('/').pop()!, ...Object.keys(LEFT_OUT)])
    const found = read('main').flatMap(({ file, text }) => [...text.matchAll(/join\(\s*(?:userData(?:Path)?|(?:this\.)?(?:options\.)?(?:userData|directory))\s*,\s*'([^']+)'/g)].map(([, name]) => ({ file, name })))
    // The pattern still finds what it should: these are the files everybody knows.
    expect(found.map(({ name }) => name)).toEqual(expect.arrayContaining(['library.json', 'settings.json', 'sites.json', 'reminders.json', 'covers', 'translations', 'calendar.json', 'thumbnails']))
    const unknown = found.filter(({ name }) => !known.has(name) && !known.has(INSIDE[name]) && !ELSEWHERE.has(name)).map(({ file, name }) => `${name} (src/main/${file.replace(/\\/g, '/')})`)
    expect(unknown, 'Would a person miss this on a new PC? Then it belongs in PARTS (src/main/backup/parts.ts) and in save.ts and bring-back.ts; if not, in LEFT_OUT, with the reason').toEqual([])
  })

  it('in the storage of the window is in a backup, or only noted in passing', () => {
    const found = read('renderer/src').flatMap(({ file, text }) => (file.endsWith('window-choices.ts') ? [] : [...text.matchAll(/['"`](manga-shelf[.:][^'"`]+)['"`]/g)].map(([, name]) => ({ file, name }))))
    expect(found.length).toBeGreaterThan(5)
    const known = new Set([...KEPT_CHOICES, ...PASSING_NOTES])
    expect(found.filter(({ name }) => !known.has(name)).map(({ file, name }) => `${name} (${file})`), 'Did a person choose this? Then it belongs in KEPT_CHOICES (src/renderer/src/state/window-choices.ts); if not, in PASSING_NOTES').toEqual([])
    // Nothing goes into the storage under a name that is made up on the spot.
    const direct = read('renderer/src').flatMap(({ file, text }) => [...text.matchAll(/localStorage\.setItem\(([^,]+),/g)].map(([, name]) => `${name} (${file})`)).filter((name) => !/^(?:KEY|KEY_PREFIX \+ workUrl|PAGES_KEY|key) /.test(name))
    expect(direct).toEqual([])
  })

  it('of a work, a place in it and a folder is known to the rules that put two libraries together', () => {
    const known: Record<string, string> = {
      Series: 'id title rootPath volumeMap volumeMapSource volumesByNumber spreadOffset readingDirection chapters away editions folders aliases newChapters chaptersAt askedEarlier downloadSource addedAt preferredVariants customCovers awayCovers anilist web workKind view',
      Chapter: 'key number label file kind absolutePath kept volume variants pageCount widePages sides pairedFrom turned', Variant: 'name file kind pageCount widePages sides pairedFrom turned absolutePath',
      Progress: 'chapterKey page share variant updatedAt glance other',
      AppSettings: 'autoImportFolder downloadFolders webDownloadFolder upscaleOutputFolder weeklyBackupFolder'
    }
    const types = readFileSync(join(SOURCE, 'shared/types.ts'), 'utf8')
    const unknown = Object.entries(known).flatMap(([name, fields]) => {
      const [, body = ''] = new RegExp(`export interface ${name}(?: extends \\w+)? \\{([\\s\\S]*?)\\n\\}`).exec(types) ?? []
      const found = [...body.matchAll(/^  (\w+)\??:/gm)].map(([, field]) => field).filter((field) => name !== 'AppSettings' || /folder/i.test(field))
      expect(found.length, `the pattern finds the fields of ${name}`).toBeGreaterThan(0)
      return found.filter((field) => !fields.split(' ').includes(field)).map((field) => `${name}.${field}`)
    })
    expect(unknown, 'A path belongs in placesIn and Settler.moved (src/main/backup/places.ts), or in foldersIn (join-settings.ts). A choice belongs in choicesOf (join-library.ts), which says whose counts. Then name it here').toEqual([])
  })

  it('and no list speaks of something the app has long forgotten', () => {
    const main = read('main').filter(({ file }) => !file.endsWith('parts.ts')).map(({ text }) => text).join('\n')
    expect(Object.keys(LEFT_OUT).filter((name) => !main.includes(`'${name}'`))).toEqual([])
  })
})
