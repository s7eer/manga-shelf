# Recipes

A recipe says how a site is read. It is a few lines of data: where the works are, the list, the search, and what this site does in another way than
most. It holds no code, and nothing in it is run. "Add a site" works one out from the address alone and proves it with a real chapter. This page is
for the sites where that is not enough.

```json
{
  "render": [], "works": "works/*", "list": "/works?page={n}", "search": "/find?q={q}",
  "chapters": { "at": "/works/{2}/all-chapters" }, "pages": "{url}/images"
}
```

`works`, `list`, `search` and `render` are always there. Everything else is left out where a site does not need it.
[Adding a site](adding-a-site.md) shows how one is written and tried. The comments at `SiteRecipe` in `src/shared/sites.ts` say what each field means.

## Addresses

An address begins with `/` and lies on the site, or it begins with `https://` and a name below that of the site: `https://api.{host}/works`. One that
leads to another site is not asked. What is in braces is filled in:

| | Stands for |
| --- | --- |
| `{n}` | The page: 1, 2, 3 |
| `{0+20}` | Where a page begins, on a site that counts works: 0, 20, 40 |
| `{q}` | The words of a search |
| `{url}` | The address of the work, or of the chapter, without a slash at its end |
| `{1}`, `{2}` … | The parts of that address between its slashes. `{slug}` is the last one |
| `{@name}` | What the page of the work says under this name: an attribute like `data-id`, a value in its scripts, or a field of its data |
| `{ids}` | The numbers of several works or chapters. `ids[]={ids}` is written once for each |
| `{host}` | The name of the site |

## Lists

| Field | What it says |
| --- | --- |
| `works` | What the addresses of works look like: `works/*`, or `series/#/*` with a number or signs in between |
| `list` | All works, the last change first. `null` when only the start page has some |
| `home` | The page that lists works, when it is not `/` |
| `firstPage` | The number of the first page, when it is not 1 |
| `search`, `index` | The search. Without one: a page or a map (`.xml`) with every work, whose names are searched here |
| `find` | Another search, for one work by its whole name, the likeliest first. Only where `search` has another order |
| `everyName` | It knows works by their names in every language, and says them all. A name typed in Arabic is looked for there first |
| `searchWords` | `plain`: signs are orders there, so only words are sent. `latin`: it only knows Latin letters |
| `more` | The newest works, where another page says more of them than `list` does: `{ "at": "/", "under": "Latest updates" }` |
| `about` | The same works once more, with the kind and the genres that the newest list leaves out |
| `newest` | The words over the newest works on the start page, for a site whose catalog has another order. They come first, the catalog after them |
| `popular` | What is read most, in the same form as `more` |
| `dated` | `false` when the list goes by name and prints no times: what stands on it is no news |
| `zone` | How the clock of the site stands, when its lists name moments without a zone: `+03:00` |

`more` and `popular` are lists: `at` is the address, `under` the words over that part of the page. `byViews` puts all pages of a list in the order of how
often each work was read. `apart` says that the list has other works than `list`, which then begins at its start behind it. A list in data can name
only the numbers of what it lists: `works` is where the works of such a list of chapters are asked for, `chapters` where the newest chapters of
such a list of works are.

## Works and chapters

| Field | What it says |
| --- | --- |
| `render` | Kinds of page that stay empty until the site's own scripts run: `list`, `search`, `work` or `chapter` (read in a hidden browser) |
| `chapters` | Where the chapters are, when the page of the work does not have all of them. `at` is the address. `send` is what goes along, for a site that wants them asked for with POST. `else` is asked when `at` has none. `chapter` is the address of each chapter, when the list has none that lasts: `/?p={@data-chapter-id}` |
| `pages` | Where the pages or the text of a chapter are, when they are not on its own page |
| `novels` | Everything there is a novel |
| `alsoNovels`, `novelList` | It has comics and novels, and the list with its novels alone |
| `comicsOnly` | It has novels that cannot be read here: they are left out |
| `kind` | What a work is, where the site does not say it |
| `sureKinds` | It tells manga from manhwa and manhua. Many sites write "manga" on everything, so without this that word proves nothing |
| `tiny`, `full`, `coverAt` | How the large cover is made out of the address of a tiny one, and where covers lie that a list does not name |
| `nameMark` | A word that the site writes behind the names of its works |
| `rawNames` | It writes `:` in its addresses as it is |

A long list of chapters is asked for a few pages at a time and kept. After that its first page is enough, and once a day all of it is read again.

## Sites that answer with data

Some sites have an address that answers with JSON. Lists, works, chapters and pages are found in it by what stands there, as on a page. `work` is the
address of one work, and `data` names what is called something else than usual:

```json
{
  "render": [], "works": "novel/*", "novels": true, "list": "https://api.{host}/novels?page={n}", "search": "https://api.{host}/novels?q={q}",
  "work": "https://api.{host}/novels/{2}",
  "chapters": { "at": "https://api.{host}/novels/{2}/chapters?page={n}", "chapter": "{url}/{@number}" },
  "pages": "https://api.{host}/novels/{2}/chapters/{3}",
  "data": { "title": "arabic|english", "cover": "poster.large", "genres": "genre.name" }
}
```

| In `data` | Means |
| --- | --- |
| `about.title` | A field in a field. Lists on the way are gone through |
| `arabic\|english` | The first of them that is there |
| `links[type=cover].file` | Only the entries that say this |
| `ours,theirs` | One after the other |

`src/main/sources/data-names.ts` has the usual names. `pageAt` makes the address of a page when the data only names files:
`{@server}/{@chapter.folder}/{@file}`. `steady` is for pictures that come from another server from time to time: from there on their address stays the same.
`openly` tells the site the name of this app, for sites that ask programs for theirs.

## Volumes and their covers

A manga of the library stands on the shelf in volumes. Some sites know which chapters are in which volume, and have a cover of each. `volumes` says where:

```json
"volumes": {
  "at": "https://api.{host}/works/{2}/volumes?language=en", "also": "https://api.{host}/works/{2}/volumes",
  "covers": "https://api.{host}/works/{2}/covers?page={n}",
  "cover": "https://pictures.{host}/{2}/{@file}", "small": "https://pictures.{host}/{2}/small/{@file}",
  "volume": "about.volume", "language": "about.language", "file": "about.picture"
}
```

| Field | What it says |
| --- | --- |
| `at`, `also` | The volumes with the numbers of their chapters: `{ "volumes": { "1": { "chapters": { "1": …, "2": … } } } }`, or as lists. Both are asked, and the fuller answer counts |
| `covers` | The list of covers: a volume can have one in each language |
| `cover`, `small` | Where such a cover lies, `{@file}` being what the list names, and a smaller copy of it. Without `cover` the list has the address itself |
| `volume`, `language`, `file` | What the list of covers calls these things, where that is not usual |

The work is found by its name, or by its number at AniList (`aniList` in `data`). It is asked for when a series is added, when chapters have outgrown its volumes, and by the
buttons in its settings, which are only there with such a site. `src/main/volume-lookup.ts` asks and keeps the answers.

## What no recipe can do

- Get past a sign-in, a human check, a price or a ban. A chapter that is locked stays locked.
- Use a list, a search or a list of chapters that the `robots.txt` of the site closes to programs. The app looks there before it takes a site.
- Reach another site, or this computer and its network. The address of a picture is looked at as well.
- Run anything. A field that is wrong is left out, and the rest counts.
