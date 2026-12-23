#!/usr/bin/env node
// Builds src/main/data/porn-titles.json: works whose purpose is pornography, by MangaDex's own
// "pornographic" rating. Violent and mature works (Berserk, Monster) are rated otherwise and stay.
// Only short hashes of the names are stored. Run again now and then: node scripts/build-porn-list.mjs
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const API = 'https://api.mangadex.org/manga'
const PAGES = 100 // 100 works each: the API answers at most 10 000 per question
/** Must match nameKey() in src/main/content-filter.ts. */
const nameKey = (name) => name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const hash = (key) => createHash('sha256').update(key).digest('hex').slice(0, 12)

async function names(query, pages) {
  const works = []
  for (let page = 0; page < pages; page++) {
    const url = `${API}?limit=100&offset=${page * 100}&${query}`
    let json = null
    for (let attempt = 0; attempt < 5 && !json; attempt++) {
      const response = await fetch(url, { headers: { 'User-Agent': 'MangaShelf/1.0' } }).catch(() => null)
      if (response?.ok) json = await response.json()
      else await new Promise((done) => setTimeout(done, 2000 * (attempt + 1)))
    }
    if (!json) throw new Error(`MangaDex did not answer page ${page}`)
    for (const { attributes } of json.data) works.push([attributes.title, ...attributes.altTitles].flatMap((entry) => Object.values(entry)).map(nameKey).filter((key) => key.length >= 5))
    if (json.data.length < 100) break
    await new Promise((done) => setTimeout(done, 260))
  }
  return works
}

const rating = (...values) => values.map((value) => `contentRating%5B%5D=${value}`).join('&')
const order = 'order%5BfollowedCount%5D=desc'
const porn = []
// Webtoons are asked for by language, so the many doujinshi do not crowd them out.
for (const language of ['ko', 'zh', 'zh-hk', 'ja', 'en']) {
  const found = await names(`${rating('pornographic')}&${order}&originalLanguage%5B%5D=${language}`, language === 'ja' ? 60 : PAGES)
  console.log(language, found.length)
  porn.push(...found)
}
const clean = await names(`${rating('safe', 'suggestive', 'erotica')}&${order}`, PAGES)
console.log('ordinary works', clean.length)
// A name shared with an ordinary work is never used against it.
const keep = new Set(clean.flat())
const hashes = [...new Set(porn.flat().filter((key) => !keep.has(key)).map(hash))].sort()
const file = resolve(import.meta.dirname, '../src/main/data/porn-titles.json')
mkdirSync(resolve(file, '..'), { recursive: true })
writeFileSync(file, JSON.stringify({ source: 'MangaDex contentRating=pornographic', built: new Date().toISOString().slice(0, 10), hashes: hashes.join('') }))
console.log(`${porn.length} works, ${hashes.length} names, ${(hashes.length * 12 / 1024).toFixed(0)} KB`)
