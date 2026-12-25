/**
 * Some suites read a real manga folder. It is no part of the project: whoever runs them names their own, in tests/e2e/local.json,
 * which git leaves alone, or in MANGA_SHELF_TEST_BOOKS and MANGA_SHELF_TEST_COVERS. It is only read, never changed.
 *
 *   { "books": "D:/Manga/A work", "covers": "D:/Manga/Its covers" }
 *
 * "books" holds one work as ch1.pdf to ch179.pdf with ch31.5.pdf and ch37-color.pdf, "covers" its volumes as vol01.jpg, vol02.jpg ...
 * Without them these suites are skipped, and run-all.mjs says so.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const file = resolve(import.meta.dirname, 'local.json')
const own = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
export const BOOKS = process.env.MANGA_SHELF_TEST_BOOKS ?? own.books ?? ''
export const COVERS = process.env.MANGA_SHELF_TEST_COVERS ?? own.covers ?? ''

/** The folder, or the end of the suite. */
export function needed(folder, what = 'a real manga folder') {
  if (folder && existsSync(folder)) return folder
  console.log(`SKIP  this suite needs ${what} (tests/e2e/books.mjs)`)
  process.exit(0)
}
