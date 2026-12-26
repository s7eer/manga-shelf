# Where the anime stopped

In a manga, manhwa or manhua that has an anime the app marks the chapter at which the anime stopped, and more quietly the ones where its earlier
seasons did. Novels have no such mark: their own volumes and chapters are counted in too many ways.

It is known from **MangaUpdates**. An entry there has two short texts, written by hand: from where the anime tells the story, and how far.

> Vol 8, Chap 63 (S1) / Vol 16, Chap 137 (S2) / Vol 21, Chap 181 Page 14 (S3)

`src/shared/anime-stop.ts` reads them, and `tests/fixtures/anime-texts.json` has 55 of them as they were in December 2026.

## Which end counts

Every season, part of a season, film and telling of the story has an end of its own, with its name. **The one furthest on in the manga is where the anime
stops:** nothing behind it was ever animated. All others are earlier ends.

| The text says | It counts as |
|---|---|
| "1999", "2011", "2024 S2": the story was told twice | Two ends. Whoever has seen only one of them finds its mark by its name. |
| "Abridged", "Skips Chap 38", "with changes" | An end like any other: the text names the chapter that is reached. |
| "Chap 160 (Movie) Skips Chap 152-158" | An end at 151. When most of the ten chapters before an end were left out, the anime jumped there: whoever reads on goes on before the gap. |
| "Diverges into original ending" | An end at the chapter it names. There the anime leaves the manga. |
| "Chap 29 (2003 EP 34)" | An end that is called by its episode, and not the end of that season. |
| "Chap 78 (S4 EP1)" as the last end | The anime was further than the manga when this was written. Where nothing says that it left the manga there, no end is called the last one. |
| "Chap 280 (Gantz:O)": a film that begins at 238, after a series that ended at 91 | An end, but not where the anime stops: more than ten chapters before it were never shown. |
| "Mostly original", "not canon" | No end: such a season has a story of its own. The anime is not said to stop before it either. |
| A film that ends where a season does | Nothing. It tells that season again. |
| "As of EP 1180" | The anime still runs, and was at this chapter with that episode. |
| "TBA", or a season that has a beginning and no end | A season nobody has written down yet. As soon as it has begun, no end is called the last one any more. Until then the anime stops where the text says. |
| "Vol 9" without a chapter | The same. A volume is no place in a list of chapters. |
| "Chap 62-63" | The later one. "Chap 0-9" is a chapter of a prologue, and is not read. |

**Texts can be behind.** So where the last end is a season, AniList is asked which series and films there are. When more series have been shown than the
text speaks of, or a film came after the last of them that it does not name, the anime goes on: every known end is an earlier one, and none is called the
last. This can say too little, for a film that only sums a season up. Where the last end is a film, only a series that began after every film
says so. Where it is a telling with a name of its own, such as "Brotherhood", nobody knows which entry of AniList that is, and the text is believed.

A season can be made for the web alone, so what AniList calls an ONA counts as a series from four episodes of a quarter of an hour on.

An anime that goes on has one more end, at chapter `Infinity`. No list has that chapter, so whoever draws the marks needs no rule for it.

## In which chapter of a list

`src/shared/anime-places.ts` looks for each end in the list that is open. **A wrong place is worse than none**, so an end stands nowhere

- when the list does not have its chapter. No earlier end takes its place;
- when the numbers fall or many of them are there twice: the list counts anew and does not say where;
- when a webtoon counts by seasons in one place and goes on without a break in the other. "Season 2, chapter 110" is found in a list that names the seasons,
  or on a page that has this season alone ("Tower of God S2");
- when the files are whole volumes: volume 63 is not chapter 63.

A chapter that is there in pieces (181.1, 181.2) ends with the last of them, and the page is forgotten. One-Punch Man has other numbers on the web than in the
volumes: it has no mark (`COUNTED_TWICE` in `src/main/anime/service.ts`).

## Which entry is the work

Between a work and its entry stands AniList's number.

1. A work of the library that is linked to AniList has it. Any other is looked for by its names: in the table of works that ships with the app
   (`feed.md`), then by a search at AniList, where only a sure match counts (`anilist.md`). The word "manga" on a site is no proof, "manhwa" is.
2. What the page says must not contradict it: a manhwa is no manga, a finished work of 100 chapters does not have 300, and a name in Japanese or Korean has
   to be the same one.
3. The entry at MangaUpdates has to bear its name in its own language, or its name in our letters and the year (`isSameWork`, as for the Calendar).

## What is asked, and when

Nothing at the start. The question comes when the page of a work or one of its chapters is opened, only while "Look up new series online" and Settings,
Reading, "Where the anime stopped" are on.

| Who | How many questions | How often |
|---|---|---|
| MangaUpdates | One, or two for a new work. Up to eight when several entries have to be looked at | After 30 days; after a week while the anime goes on; after two weeks when nothing was found |
| AniList | One, and one more for a name that the table does not know | The same |

- The questions wait in the same line as those of the Calendar (`src/main/calendar/asker.ts`). When the Calendar knows the entry number, the app skips the search and reads the entry once if the text is missing or out of date.
- AniList takes one question every two seconds. The one of the page itself goes first: the page takes its shape by it.
- At most 120 works in a day. After three failures in a row nobody is asked for ten minutes.
- An old answer is shown at once and the new one at the next visit, so nothing changes while somebody looks at it.
- `anime.json` in the app's data folder keeps the answers. It can be deleted.

## In the window

```tsx
const stop = useAnimeStop({ series })              // the library: an end stands at the key of a chapter
const stop = useAnimeStop({ series, site })        // a site: it stands at an address, also while `site` is still null
```

`stop.ends` rise by chapter. Only an end with `at` is drawn, and only the last of all of them may be called the place where the anime stops.
