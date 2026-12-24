# What protects a library

The library is one file, `library.json`, in the app's data folder. It is replaced in one step and read
back after every save (`src/main/fs-safe.ts`), so a crash or a full drive leaves the old one in place.
Everything below is for the other cases: a mistake that is noticed late, another version of the app, a
drive that is not there, a site that means no good.

## The copies

| File | What it is | How many |
| --- | --- | --- |
| `library.json.bak`, `.bak2`, `.bak3` | The last states. They move on at most every ten minutes, and before a work is removed (once for several in a row, or the state from before the first would be pushed out). | 3 |
| `library.day-2026-12-24.json` | As it was before the first change of that day. Days that lie ahead (a wrong clock) count as the oldest. | 14 days, 100 MB in all |
| `library.before-1.10.0.json` | As it was before that version opened it for the first time. | 3 |
| `library.replaced-20261224-034920.json` | As it was when the person went back to an older copy. | As long as the day copies of its time, 40 at most; the last 3 always |
| `library.json.corrupt-1798082414711` | A file that could not be read. Listed once a later version can read it. | 5 |

- A library that was cut off or lost is replaced by the newest copy that can be read, in the order of the table. What
  the person replaced on purpose is left out. One that is **whole** (every letter is there, but its frame makes no
  sense) gives way only to the first three. Otherwise it stays where it is, and the recovery screen offers the older ones.
- Settings, Library, **Go back to an older copy** lists all of them (`src/renderer/src/settings/LibraryCopies.tsx`).
  A copy is chosen by the save it holds, not by its file name: the first three move on while the list is on the screen.
- People look for the right day, one copy after the other. So going back does not move the first three on, and a copy
  that was only looked at is not kept again. What was there before the first step stays.
- Nothing is saved after going back until the window has loaded the copy (`LibraryStore.loadForWindow`), or a
  late change would be written over it.
- A `replaced` file that only a newer version can read is never deleted.
- Failing to make a copy never makes a save fail.
- **Covers belong to the copies too.** One that is replaced is only let go of (`covers/replaced.json`), and deleted once neither the library nor any copy names it: looked at a minute after the last change of a
  cover and after each start (`CoverStore.clear`, `LibraryStore.namesInUse`). A file that cannot be read may name them all. A cover whose file is gone all the same is page 1 on the shelf (`missingCovers`).
- After going back the folders are looked through as after a start (`folder-round.ts`), so chapters that came later are found again.

## Adding something to the library

This version is the old one for every later version, and nobody can repair it afterwards. So:

- The version of the file stays 1. An app that finds a higher one leaves the file where it is and leads to
  the update. Versions up to 1.9.3 call it damaged, so only raise it when an older app must not open the file.
- What this version does not understand is kept and written back (`src/main/library-carry.ts`): fields it does not
  know, new words or shapes in fields it does know (they are read as not set), and works, chapters, editions, bookmarks
  or followed works without something it needs (they are not shown, and a notice says so). Plain JSON only, 1 MB for one
  field and 8 MB for all. What the person sets in the old version stands; a reading place is kept until they read on.
- A new list of records inside a work or chapter is best named in `library-carry.ts` (`Shape`), so that its entries are
  compared one by one. Otherwise the whole list counts as one value.
- A new **word** in a known field is fine. For a new **shape** take a new name: the old version may fill the known field
  with its own, for example a volume split it looked up.
- `inspectStoredLibrary` only looks at the frame. The strict checks are in `problemToSave`: they are for what the window
  hands over, which this version made itself.
- 1.9.3 and older drop what they do not know and call a new word in `readingDirection` or `volumeMapSource` damage. A
  chapter without a kind learns it from its file name (`kindFromName` in `library-store.ts`), so a new kind of file must
  be recognised there.
- `settings.json`, `sites.json` and `reminders.json` follow the same rule (`settings-store.ts`, `site-store.ts`, `calendar/reminder-store.ts`).
  `calendar.json` is only a cache: it can be deleted, and nothing a person chose is in it.

## Folders that are not there

- Nothing in the main process may wait for a folder without `await`. Windows takes twenty seconds to answer for a
  share that is switched off, and the same process serves the pages: `watchFolder` asks before it watches, and
  `src/main/folder-lookout.ts` looks for missing folders every 15 seconds.
- Even with `await` a question holds one of four threads until it is answered, and those four read the pages. Works,
  auto-import and downloads on one computer that is switched off stopped every page for 18 seconds, once a minute. So
  whatever looks at a folder by itself asks `drives.isThere(folder)` first (`src/main/drives.ts`): one question for
  everybody who wants to know, and only a few drives at a time.
- A folder that suddenly holds no chapters counts as missing. Its list, reading places and enlarged pages stay.
- Files are matched by name first, then by chapter number, so a renamed chapter keeps what belongs to it.
- A chapter whose file is gone leaves the list, but what belongs to it waits in `series.away`
  (`src/shared/away-chapters.ts`) until its file or its number returns: folders are copied back file by file. A work that
  was not found takes its list over once all its files are there, or when no new one has come for 8 seconds.

## Sites

- Every request for a site, and every page the hidden browser opens, goes through one check of the real address
  (`src/main/address-guard.ts`): nothing on this computer or in the home network, whatever the name says and
  wherever a redirect leads. A site that somebody added at home on purpose is allowed. So are the addresses VPN
  programs make up for every name (`198.18.0.0/15`, `fc00::/18`), as long as the page used the name.
- Text from a site is counted while it arrives (`src/main/read-up-to.ts`).
- Patterns that read a site work in one pass. `tests/broken-pages.test.ts` feeds them pages that would
  otherwise take seconds or hours; add yours there. A link that is never closed holds the rest of the page: look for
  something in it with `firstBelow` and `firstText`, which stop.
- The hidden browser shows no message boxes, reads from a world of its own and leaves an empty page behind.

## Tests

`tests/library-safety.test.ts`, `library-store.test.ts`, `cover-store.test.ts`, `away-chapters.test.ts`, `drives.test.ts`, `folder-lookout.test.ts`, `address-guard.test.ts`,
`broken-pages.test.ts`, `upscale-safety.test.ts`, and in the real app `tests/e2e/safety-net.mjs`,
`hidden-browser.mjs` and `hardening.mjs`.
