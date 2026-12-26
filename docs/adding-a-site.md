# Adding or repairing a site

For a site that broke or moved go to [Repairing a site](#repairing-a-site). For a new one there are two ways. Take the first whenever it works: it
is a few lines of data and no code.

| Way | For | What changes |
| --- | --- | --- |
| 1. A recipe | Sites that show their works, chapters and pages in ordinary HTML. Most do. | One entry in `src/shared/site-catalog.ts` |
| 2. A connector | Sites with an interface of their own, chapter lists that come in parts, text that is hidden or scrambled | A file, a test and four lines |

**Not added:** sites that ask "prove you are human" or refuse programs, chapters that are sold or locked, and sites that are mostly
sexually explicit. No way round any of this is accepted. A site whose team wants out is taken out.

You do not have to send code: the form [Add a site](https://github.com/s7eer/manga-shelf/issues/new/choose) takes an address, and the entry from
step 2 below if you have it.

## Try a site

```
npm run try-site -- https://example.com
npm run try-site -- fake-site.com
```

The first line works out how to read a site that the app does not know, and prints its recipe. The second takes a site of the app, by its id or
its host. The third is a made-up site: it shows how it looks when all is well.

It asks for one list, one search, one work, one chapter and one picture.

- **PASS**: a sensible answer.
- **FAIL**: the site answered, and it was read wrong. This is what has to be repaired.
- **NO ANSWER**: the site was silent or refused. That says nothing about the recipe. Try later, or open the site in a browser.
- **MOVED**: its address leads to another one.

Under a FAIL and a NO ANSWER stand the addresses that were asked, and what came: `404`, for example, is a page that is not there.

Ask real sites rarely: one run, then work with what you have seen.

## 1. A recipe

1. In the app: **Sites**, **Add a site**, and paste the address. The app works out the recipe and proves it with a real chapter.
2. Open `sites.json` in the folder of the library (`%APPDATA%\Manga Shelf` for the installed app) and copy the entry of the site.
   `npm run try-site` prints the same.
3. Put it into `SITE_CATALOG` in `src/shared/site-catalog.ts`, under the name its readers know, in Arabic too if it is an Arabic site.
4. `npm test`, then `npm run try-site -- <its host>`.

```ts
{
  id: 'custom:example.com', name: 'Example', baseUrl: 'https://example.com', language: 'en',
  recipe: { render: [], works: 'manga/*', list: '/manga/?page={n}&order=update', search: '/?s={q}' }
}
```

`id` is `custom:` and the host on the day the site is added. It never changes, because what people follow hangs on it. A site that moved gets a
new `baseUrl` and keeps its `id`.

| Field | Meaning |
| --- | --- |
| `works` | What the addresses of works look like: `manga/*`, or `series/#/*` with a number in between |
| `list` | The list of works, newest first, with `{n}` for the page. `null` when only the start page lists works |
| `search` | With `{q}` for the words. `null` when the site has no search that works |
| `render` | The pages (`list`, `search`, `work`, `chapter`) that stay empty until the site's own scripts run. Slow: only when there is no other way |

`SiteRecipe` in `src/shared/sites.ts` lists the other fields, for sites that need more.

## 2. A connector

Read `src/main/sources/base.ts` first. It asks politely (one page at a time, a pause after "too many requests"), knows the other addresses of a
site, and has small helpers for HTML. Never call `fetch` yourself: these rules would be lost.

1. Write `src/main/sources/<site>.ts`. Say at the top how the site works and when you looked at it: whoever repairs it later begins there.
   covers or pages.
3. Add the id to `BUILT_IN_SOURCES` in `src/shared/sources.ts`, an import and an entry in `src/main/sources/index.ts`, and the host to
   `builtInHosts` in `src/main/index.ts`, so that nobody adds the site a second time.
4. `npm run typecheck`, `npm test`, `npm run try-site -- <its id>`.

```ts
/**
 * Paper Boats connector.
 *
 * How the site works (looked at on the live site, December 2026):
 *  - Newest:   GET /latest/{n}            <a class="work" href="/work/{slug}"><img src="…"><b>title</b></a>, 24 on a page
 *  - Search:   GET /search?q={words}      the same cards
 *  - Work:     GET /work/{slug}           <h1>, <p class="about">, <a class="chapter" href="/read/{slug}/{number}">, newest first
 *  - Chapter:  GET /read/{slug}/{number}  one <img class="page"> for each page
 */
import { LookupError } from '../lookup'
import {
  allText, attr, BaseConnector, chapterNumberFromTitle, firstText, isRealImageUrl, stripTags,
  type SourceChapterPages, type SourceConnectorOptions, type SourceInfo, type SourceListing, type SourceMangaDetails, type SourceMangaSummary
} from './base'
import { refusingHumanChecks } from './human-check'

const BASE = 'https://paper-boats.example'

export class PaperBoatsConnector extends BaseConnector {
  readonly info: SourceInfo = { id: 'paper-boats', name: 'Paper Boats', baseUrl: this.home, language: 'en', hasSearch: true }
  /** Where its pictures lie: the site, and its picture server if it has one. */
  readonly imageHostSuffixes = ['paper-boats.example']

  constructor(options: SourceConnectorOptions) {
    super({ ...options, mirrors: options.mirrors ?? [BASE], fetch: refusingHumanChecks(options.fetch) })
  }

  async browse(page: number): Promise<SourceListing> {
    const items = this.works(await this.get(`${this.base}/latest/${page}`))
    return { items, hasMore: items.length >= 24, page }
  }

  async search(query: string): Promise<SourceListing> {
    return { items: this.works(await this.get(`${this.base}/search?q=${encodeURIComponent(query)}`)), hasMore: false, page: 1 }
  }

  async details(url: string): Promise<SourceMangaDetails> {
    const html = await this.get(url)
    const title = firstText(html, /<h1[^>]*>([^<]+)<\/h1>/)
    if (!title) throw new LookupError('not-found')
    const chapters = [...html.matchAll(/<a class="chapter" href="([^"]+)">([^<]+)<\/a>/g)].map(([, href, name]) => ({
      url: new URL(href, url).href, title: name.trim(), number: chapterNumberFromTitle(name.replace(/^chapter/i, '')), dateText: null
    }))
    return {
      sourceId: 'paper-boats', url, title, thumbnail: attr(html.match(/<img class="cover"[^>]*>/)?.[0] ?? '', 'src'),
      latestChapter: chapters[0]?.title ?? null, description: firstText(html, /<p class="about">([^<]+)<\/p>/), author: null, artist: null,
      genres: allText(html, /<a class="genre"[^>]*>([^<]+)<\/a>/g), status: html.includes('<b>Finished</b>') ? 'completed' : 'ongoing', chapters
    }
  }

  async chapterPages(chapterUrl: string): Promise<SourceChapterPages> {
    const html = await this.get(chapterUrl)
    return { chapterUrl, images: [...html.matchAll(/<img class="page"[^>]*>/g)].map(([tag]) => attr(tag, 'src') ?? '').filter(isRealImageUrl) }
  }

  private works(html: string): SourceMangaSummary[] {
    return [...html.matchAll(/<a class="work" href="([^"]+)">([\s\S]*?)<\/a>/g)].map(([, href, card]) => ({
      sourceId: 'paper-boats', url: new URL(href, this.base).href, title: stripTags(card),
      thumbnail: attr(card.match(/<img[^>]*>/)?.[0] ?? '', 'src'), latestChapter: null
    }))
  }
}
```

### What the app expects of it

- Chapters come newest first. `number` is `null` for a special chapter, never a guess.
- A chapter that is sold or opens later has `locked: true`, and asking for its pages ends in `new LookupError('locked')`.
- A work or chapter that is gone ends in `new LookupError('not-found')`. An empty list is an answer and no error.
- `mirrors` holds only addresses that belong to the site today. A name it gave up may belong to somebody else.
- The comments in `src/shared/sources.ts` say what every other field is for. Fill in what the site prints, and leave out the rest.

## Repairing a site

1. `npm run try-site -- <its id or its host>`. The first line that is not PASS shows where to look. Open the address under it in a browser and compare.
2. When all of it is PASS, name the work from the report by its address, and the number of the chapter:
3. Mend what stands beside that line:

   | Line | A site in `src/shared/site-catalog.ts` | A site with a connector in `src/main/sources` |
   | --- | --- | --- |
   | list | `works`, `list` and `home` in its recipe | `browse` |
   | search | `search` in its recipe | `search` |
   | work | `structure.ts`, which reads the pages of all these sites | `details` |
   | pages, picture | `structure.ts` | `chapterPages`, `imageHostSuffixes` |
   | text | `novel-text.ts` | `novelChapter` |

4. Run the same command again, then `npm run typecheck` and `npm test`. `npm run dev` shows the site in the app.

- **A site in the catalog looks different.** `npm run try-site -- <its address> --anew` works out a new recipe. Put it in the place of the old one, and
  keep the `id`, the name and the fields that a comment there explains.
- **A site with a connector looks different.** Bring the made-up pages in its test into the new shape first and see the test fail. Then mend the
  connector, and the comment at its top that says how the site works.
- **It has moved.** The new address becomes the `baseUrl`, or the address at the top of the connector and the host in `builtInHosts`. The `id` stays.
  Apps that are installed already learn of it from the [list of sites](site-list.md).
- **It is gone, or asks for a human check now.** Take it out. What people downloaded stays in their library.
