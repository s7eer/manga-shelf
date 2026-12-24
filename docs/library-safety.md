# What protects a library

The library is one file, `library.json`, in the app's data folder. It is replaced in one step and read
back after every save (`src/main/fs-safe.ts`), so a crash or a full drive leaves the old one in place.
Everything below is for the other cases: a mistake that is noticed late, another version of the app, a
drive that is not there, a site that means no good.

## The copies

| File | What it is | How many |
| --- | --- | --- |
| `library.json.bak`, `.bak2`, `.bak3` | The last states. They move on at most every ten minutes, and always before a work is removed. | 3 |
| `library.day-2026-12-24.json` | As it was before the first change of that day. | 14 days, 100 MB in all |
| `library.before-1.10.0.json` | As it was before that version opened it for the first time. | 3 |
| `library.replaced-20261224-034920.json` | As it was when the person went back to an older copy. | 3 |

- A damaged library is replaced by the newest copy that can be read, in the order of the table. The last
  kind is left out: the person put it away on purpose.
- Settings, Library, **Go back to an older copy** lists all of them (`src/renderer/src/settings/LibraryCopies.tsx`).
  Nothing is saved after going back until the window has loaded the copy (`LibraryStore.loadForWindow`), or a
  late change would be written over it.
- Failing to make a copy never makes a save fail.

## Adding something to the library

- The version of the file stays 1. An app that finds a higher one leaves the file where it is and leads to
  the update. Versions up to 1.9.3 call it damaged, so only raise it when an older app must not open the file.
- Fields this version does not know are kept and written back (`src/main/library-carry.ts`): of the library, the
  reader settings, a work, its site and AniList entry, a chapter, its editions, a bookmark and a followed work.
  Plain JSON only, 1 MB for one field and 8 MB for all. Fields inside a **reading place** are not kept.
- 1.9.3 and older drop what they do not know, also chapter kinds. A chapter without a kind learns it from its
  file name (`kindFromName` in `library-store.ts`), so a new kind of file must be recognised there.
- The normalizer decides what is known. A field it reads needs no other list.

## Folders that are not there

- Nothing in the main process may wait for a folder without `await`. Windows takes seconds to answer for a
  share that is switched off, and the same process serves the pages: `watchFolder` asks before it watches, and
  `src/main/folder-lookout.ts` looks for missing folders every 15 seconds, one question for each drive.
- A folder that suddenly holds no chapters counts as missing. Its list, reading places and enlarged pages stay.
- Files are matched by name first, then by chapter number, so a renamed chapter keeps what belongs to it.

## Sites

- Every request for a site, and every page the hidden browser opens, goes through one check of the real address
  (`src/main/address-guard.ts`): nothing on this computer or in the home network, whatever the name says and
  wherever a redirect leads. A site that somebody added at home on purpose is allowed.
- Text from a site is counted while it arrives (`src/main/read-up-to.ts`).
- Patterns that read a site work in one pass. `tests/broken-pages.test.ts` feeds them pages that would
  otherwise take seconds or hours; add yours there.
- The hidden browser shows no message boxes, reads from a world of its own and leaves an empty page behind.

## Tests

`tests/library-safety.test.ts`, `library-store.test.ts`, `folder-lookout.test.ts`, `address-guard.test.ts`,
`broken-pages.test.ts`, `upscale-safety.test.ts`, and in the real app `tests/e2e/safety-net.mjs`,
`hidden-browser.mjs` and `hardening.mjs`.
