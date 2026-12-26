# One page out of all sites

Every site lists its newest works and most of them what is read most. The gatherer (`src/main/feed/`) makes one page of all these lists: each work
once, with every site that has it, the well known ones or the newest first, and without cheap and explicit works. The window only asks for it
(`src/shared/feed.ts`).

## For the window

| Call | What it does |
|---|---|
| `feed(ask, count, until?)` | The first `count` works for this choice of order, kind, language and sites. It answers at once with what is here; sites that are due are asked meanwhile. The first count can be as large as the page likes. A larger one after it means that somebody scrolls on: then the sites are asked for one more page each, where that is needed. `until` says how far back somebody has scrolled: in the new order with it only the sites are asked whose lists end later than that. |
| `onFeedChanged(listener)` | Something came. Ask for the feed again, with the same count. |
| `refreshFeed(sites?)` | Asks every site again, or these alone, and puts the page in order anew when they have answered. |

- **The order that was given stays.** Works only change what they say, and what is new comes behind them. The page is put in order anew when the sites
  have answered and nobody has scrolled yet (the count is still the first one), when it is opened again after ten minutes, and after `refreshFeed`.
- A work opens at its first place. `known: false` is a work of which only the name and the cover are known; its kind follows when somebody knows it.
- `time` is the day a work stands under, also on a site that prints no times; `latestAt` is only what a site says itself. Without a `time` nobody can tell when it came: in the new order such works are only there where sites are chosen, behind all others; in the popular order they stand anywhere. `fame` is how well known it is:
  5 and more for what everybody reads, 1.5 for what nobody knows.
- `id` is the same tomorrow. `seriesId` is the series of the library that is this work, under whichever of its names.
- `art` is the wide picture AniList has of a work, where it was asked about it.
- `sites` says who is still being asked and who is silent, and why; `others` names the silent ones that are not part of the choice. `works` is empty at the very first start until half of the sites have answered, or two seconds have passed.
- `unsorted` says that fewer than two thirds of the works are known, and there is no table. Then the page keeps none of them behind the others.

## What is known of a work, and who is asked

The first of these that knows it:

1. **The site's own list**: kind, genres, other names, a mark for adults, a rating.
2. **What was learned** (`LearnedWorks` in `known-works.ts`): AniList is asked for the works on the page by name, first the ones that are read most on a site, then
   from the first one of the page on. That costs one of its thirty questions a minute for each, so it goes on in the background, one every four seconds, and only while somebody looks at
   the page. An answer is kept for 30 days, "not found" for 7. It has every name of a work, so two sites that call it differently have one work from then on. Only what bears
   one of the names counts, and among works of one name a harmless one comes before one for adults. A work of which only an Arabic name is known is not asked for.
3. **AniList** by number, once it is known: fifty works in one question, first those it has the last word about (see below), then from the first one
   of the page on, at most 150 a minute, each once a week.
4. **MangaUpdates** by name: only works on the page that nobody else knows, one question every two seconds, sixty a day, only while somebody looks at
   the page. An answer is kept for 30 days, "not found" for 7. It has hardly any of the novels, so it is not asked about them.

A work is looked up by its title; by the title without what sites add ("[Remake]", "(WAN)", "S2"); by the other names its site prints and the one in its address.
Another kind on the site is another work.

**A table of one's own.** Whoever has a file `known-works.json` in the data folder has all of that at once: which work goes by which name, its kind, rating, mark and readers. Then AniList is
not asked by name. The app has no such file and gets none. `src/main/feed/known-format.ts` says how it is packed: names are only short hashes in it. A backup takes it along.

The last two are only asked while "Look up new series online" is on. What goes out are names and numbers of works from the lists of the sites, never
anything of the library.

## What never stands on the page (`kept-out.ts`)

A search still finds works left out for these reasons, except what the site's own list calls explicit (Hentai, Smut, and the like), which is left out everywhere. A work that somebody follows or reads is never left out (`own.ts`). In this order:

- **Stays**, whatever a site calls it: rated "erotica" with Gore, a mark of 8.5 or more, and no love story. That is Berserk and Vagabond.
- **Out**: the site says Hentai or Smut; the blocked titles of `content-filter.ts`; rated "pornographic", or any other "erotica"; adult on AniList;
  Hentai, Smut or Adult on MangaUpdates.
- **Out**: the site says or marks Adult, except where the work is known to be safe. That is Goodnight Punpun.
- **Stays**: only suggestive, and two sites have it among their most read.
- **Out**: the site says Ecchi, unless the work has 40,000 readers on AniList and is not called so there (Dandadan); "suggestive" with a harem,
  children or a family, and a mark under 8.5 or none; Ecchi on AniList with fewer than 40,000 readers there.

A rating comes from a site that rates its works, from the table, or from AniList: "suggestive" where it says Ecchi, else "safe".

**A work that is only suggestive, with a mark under 8.5 and on no two lists of the most read, waits for AniList** a second or two: nobody sees something
for a moment that is taken away again. It does not wait where AniList cannot be asked.

"Mature", "18+", violence and love stories never count. **A name alone never condemns a work**: where a harmless work
has the same name, the site's genres count and not the table.

## Each work once (`works.ts`)

- Two entries are one work when both are known under one number, or when one bears the title or another name of the other. Other names count from six
  letters on (three signs of Chinese or Japanese): "TQL" is many works.
- A comic and a novel are never one work. Neither are two of different kinds, but "manga" is no proof: many sites write it on everything.
- Two works of one site are only joined by the same title or number. The newest of them is opened; one in colour or in another language only where there
  is nothing else.
- Something by a fan has the names of the work it is about: it only goes by its own title.
- The page is put together anew from all lists, in the order of the sites. So the result is the same whoever answers first.
- **Where it opens**: where it is being read, else in the chosen language, else where the newest chapter is. Among the newest works that is the one that
  came last, among the popular ones the one with the highest number.
- **On a site with many languages** a work stands under every language it has chapters in. Among the newest ones a work in both Arabic and English counts as an English one:
  such sites get few Arabic chapters.
- Its title is what most of its sites call it.

## The two orders (`arrange.ts`)

**Popular**, the highest number first:

| | |
|---|---|
| Readers | log10 of their number, on AniList or in the table. Korean and Chinese works in a table count four times (`LOST`). Unknown: 100 readers |
| Mark | mark − 8.5, not under −1.5. Unknown: −0.5 |
| Most read on the sites | +0.3 for each site that has it among its first forty, and up to +0.3 for its best place there |
| Newest chapter | −0.1 for each day since it came, for twelve days at most: what is new has an order of its own |

Nobody counts the readers of novels: there the lists of their own sites decide, from about 5 for the first place down to 2, and 1.5 for one that is on none. Without a table that holds for
comics as well: a work stands where the lists put it, or higher once its readers are known.

**New**: the newest chapter first. Works nobody knows stand behind the others of the same page, because they can turn out to be anything; when their kind
is found it is filled in, and nothing moves.

**What counts as new** (`site-lists.ts`):

- **Only a chapter that everybody can read.** A site that sells its newest chapters names them first; the lists give the newest open one and its time, and say
  `sold` when others are waiting. Where all that are named are sold, the work has no chapter and no time.
- **A chapter that opened** still has the day on which it was put up for sale. When a site names a later chapter than at the last look and gives it an older
  day than that look, it came between the two. Such a work has no `latestAt`.
- **Sites that print no times:** on the first look their list is spread over two days, as far as those of the others reach back. From then on a chapter came
  between two looks when its work moved up in the list or names another chapter. Left out of this are works that a sold chapter brought up, and those
  without a chapter where the others have one.
- **A guess never goes before a time that a site names.** It only counts where it stands for a later chapter than every site with a time has. A chapter that
  was seen to change between two looks is no guess.
- **An old chapter that is put up anew** is no news of a work that ten thousand people or more follow: chapter 13 of "Yotsuba to!".
- **A list that goes by name** (`dated: false` in the recipe of a site) says nothing about time: its works stand among the popular ones, and where the site
  is chosen.

## Asking the sites (`service.ts`)

- All sites side by side, each with one request after the other. Only the ones that can have something for the choice: no site of novels for manga, no
  English one for Arabic.
- The first page again after ten minutes, the most read works once a day (`most-read.ts` keeps them). A site that did not answer rests for two minutes, one that asked for a pause for
  fifteen, one that keeps programs out for an hour.
- **A silent site holds up nobody and loses nothing.** The page is put in order when all have answered, when none has for 2.5 seconds, or after 12.
- **Further pages** are asked for when somebody scrolls on and comes near the end: one page of each site for every larger count. Among the newest works only
  from the sites whose list ends above that place: a site with fifty new chapters an hour needs them long before one with two a day. After two rounds
  without a work that fits there are no more.
- On a site with a catalog in another order (`newest` in its recipe) only the first page says what is new.

## Numbers when a list names none

A site's lists name the newest chapter of each work; where one names none, the app keeps the newest chapter it met anywhere for that
address with its day and shows it there (`src/main/feed/chapter-numbers.ts`), a list's own number always wins, and a sold chapter never
counts. For a work that stands on the screen for 1.5 seconds and still has none, it asks the page of the work once, one request at a
time per site, 2.5 seconds apart and behind other requests, at most 60 works a site a day, never while a chapter is open, a download
runs, the window is not in front or the site rests. When somebody opens a work of the site or looks for one there, the question is called
off and put again later. The `robots.txt` of the site is read before the first question of a day, also for what it says to this app by name
(`src/main/feed/number-rules.ts`). A site that answers a work and its chapters as data at two addresses is not asked at all.
A failed work is not asked again that day, and two failures in a row, a refusal or a human check end the site until tomorrow. An answer is kept in `chapter-numbers.json` in the app's data folder (at most 5,000 works,
the oldest first, written at most once in ten seconds, safe to delete and left out of backups) and asked for again after seven days
only when the work stands on the screen again.

## On the disk

`feed.json` in the app's data folder holds the lists, the answers of AniList and MangaUpdates, what was learned of works, and how many questions were asked today. The page stands
there at once at the next start, also without a connection. The file can be thrown away at any time.

## Tests

`tests/feed-*.test.ts` and `tests/known-works.test.ts` play made-up sites (`tests/feed-play.ts`): order of answers, silent sites, a start without a
connection, scrolling, limits over several days. `tests/e2e/all-sites.mjs` does the same through the app.
