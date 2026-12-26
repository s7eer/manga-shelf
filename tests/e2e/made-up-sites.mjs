// The sites of the suites, as somebody has them among their own: made up all of them, each read in another way.
// launchApp({ sites: [HAZELWOOD] }) writes them down before the app starts. What they answer, every suite says itself.
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const site = (id, name, host, language, recipe) => ({ id, name, baseUrl: `https://${host}`, language, recipe: { render: [], list: null, search: null, ...recipe } })

/** Comics in the theme that most sites have. Its chapters come in pages of their own. */
export const HAZELWOOD = site('hazelwood', 'Hazelwood', 'hazelwood.example', 'ar', {
  works: 'manga/*', list: '/manga/page/{n}/', search: '/?s={q}&post_type=wp-manga', popular: { at: '/manga/?m_orderby=trending' }, chapters: { at: '{url}/ajax/chapters/?t={n}', send: '' }
})
/** Comics, some of them made for reading downwards. */
export const NORTHWIND = site('northwind', 'Northwind', 'northwind.example', 'en', { works: 'series/*', list: '/series?page={n}', search: '/find?q={q}' })
/** Novels: the chapters of a work are asked for a volume at a time, and each lies under its number. */
export const LARKSPUR = site('larkspur', 'Larkspur — روايات البرسيم', 'larkspur.example', 'ar', {
  works: 'series/*', novels: true, list: '/series/?order=update&paged={n}', search: '/?s={q}&post_type=series', more: { at: '/', apart: true },
  chapters: { at: '/wp-admin/admin-ajax.php?action=volume_chapters&nonce={@data-volume-nonce}&series={@data-volume-series}&page={n}', chapter: '/?p={@data-chapter-id}' }
})
/** What Larkspur calls a chapter, beside its number. */
export const larkName = (number) => ['العودة', 'الوصول', 'الرصيف', 'المطر', 'القنديل', 'الرسالة', 'العاصفة', 'المفتاح', 'الجسر', 'النافذة', 'السوق', 'الخريطة'][number % 12]
/** Novels, on a site that answers with data. */
export const MAPLE_CLUB = site('maple-club', 'Maple Club — نادي القيقب', 'maple-club.example', 'ar', {
  works: 'novel/*', novels: true, list: 'https://api.{host}/novels?page={n}', search: 'https://api.{host}/novels?search={q}&page={n}', more: { at: 'https://api.{host}/chapters/newest', apart: true },
  work: 'https://api.{host}/novels/{2}', chapters: { at: 'https://api.{host}/chapters/{2}?page={n}', chapter: '{url}/{@number}' }, pages: 'https://api.{host}/chapters/{2}/{3}',
  data: { title: 'arabic|english', names: 'english', cover: 'poster', state: 'state', latest: 'count', work: 'novel' }
})
/** Comics and novels side by side, with what is read of them in the script of each page. */
export const LOTUS = site('lotus', 'Lotus — مانجا اللوتس', 'lotus.example', 'ar', {
  works: 'series/*', alsoNovels: true, list: '/series?page={n}', novelList: '/series?seriesType=NOVEL&page={n}', search: '/series?searchTerm={q}&page={n}', more: { at: '/' }, searchWords: 'latin', rawNames: true
})

/** Knows works by their names in every language, which chapters are in which volume, and a cover of each volume (knowing-site.mjs). */
export const INKWELL = site('inkwell', 'Inkwell — المحبرة', 'inkwell.example', 'multi', {
  works: 'title/*', list: 'https://api.{host}/works?limit=20&offset={0+20}', search: 'https://api.{host}/works?title={q}&limit=20&offset={0+20}', find: 'https://api.{host}/works?title={q}&limit=10', openly: true, everyName: true, sureKinds: true,
  data: { title: 'names.main', names: 'names.main,names.others', aniList: 'anilist', year: 'since' },
  volumes: { at: 'https://api.{host}/works/{2}/volumes?language=en', also: 'https://api.{host}/works/{2}/volumes', covers: 'https://api.{host}/covers?work={2}&limit=100&offset={0+100}', cover: 'https://uploads.{host}/covers/{2}/{@file}', small: 'https://uploads.{host}/covers/{2}/{@file}.512.jpg' }
})

/** Somebody's own list of sites. One that is there already stays. */
export function haveSites(userData, sites) {
  const file = join(userData, 'sites.json')
  if (!existsSync(file)) writeFileSync(file, JSON.stringify({ version: 1, sites }))
}
