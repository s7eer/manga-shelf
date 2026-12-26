# The backup: one file that holds everything

`library-safety.md` is about copies inside the app's data folder. They lie on the drive that can die. This is about
the other case: a new PC, or a Windows that does not start any more.

- Settings, Library, **Backup**: "Save…" writes one file where the person wants it, "Restore…" reads one.
- **Weekly backup**: off until a folder is chosen. Then one at once and one every seven days; the last three stay.
- "Restore a backup…" also stands on the first page of an empty app and on the recovery screen, and a file that is
  dropped on the window is opened.

## The file

`Manga Shelf 2026-12-24.mangashelf` is a plain ZIP (`src/main/backup/zip-writer.ts`), so nobody ever needs this app to get
at what is in it. It is not called `.zip`: in a folder that is watched, the covers in it would become a comic. Its parts
are named and lie as in the data folder. `src/main/backup/parts.ts` is the only list of them.

| Part | What it is |
| --- | --- |
| `backup.json` | That it is one, its form (`format: 1`), the version that made it, when, and which accounts were connected |
| `library.json`, once more at the end as `again/library.json` | Works, places, marks, bookmarks, followed works, new chapters |
| `settings.json`, `window.json` | Settings, and what the window keeps by itself (`state/window-choices.ts`) |
| `sites.json`, `reminders.json`, `saved-chapters.json` | Own sites and the addresses of lists that are kept, bells, downloaded chapters of sites |
| `known-works.json` | The table of known works, where somebody has one ([feed.md](feed.md)) |
| `translations/…` | Names books, translated chapters, and the bubbles that were mended in them. They cost the person's own AI usage, so they are not "made again" |
| `covers/…` | Only those the library names |

- **Never in it:** sign-ins and keys, the AniList account, the place of the window, and any setting or field of a site this
  version does not know: it could be a secret of a later one. The person is told which accounts to connect again.
- **Left out:** manga and books, everything that is loaded or drawn again, and what waits to be downloaded (`LEFT_OUT`, with the reasons).
- The library stands in it first and last. Every part has its size and checksum in front of it, so a file that was cut
  off is read from the front (`source.ts`) and still gives back everything before the cut.
- Raise `FORMAT` only when an older app must not open the file: it then leads to the update. Parts an app does not know are passed over anyway.
  `tests/fixtures/backup-1.ts` is a file of the first kind. It is never made anew: people have such files.

## Saving (`save.ts`)

Too little room is said before anything is written. Then the file is written beside its place as `~name.tmp`, flushed, read
back to the last byte with its checksums, and put in place in one step. Until then an older file of that name is untouched.
Nothing holds more than one part in memory, and the weekly one leaves the drive to others in between (`gently`).
After a power cut Windows can leave a cover or a translation that has its size and nothing in it. Such a file is not saved (it is counted as one that could not be
read, or it would push the good one out week by week), and restoring puts the good one in its place.

`weekly.ts` notes in `weekly-backup.json` which files it made. Only those are ever deleted: the fourth once a newer one is whole, and on a
full drive the oldest, as long as another one stays. It looks 45 seconds after the start and then every hour. A folder that is not there is tried again; after three weeks without a backup the
app says so, at most once a week. An empty app makes none: it would push the good ones out.

## Restoring (`bring-back.ts`)

Looking changes nothing. Then, in this order: covers, names books and translations, which take long and which nobody sees without
their work; the library, in one step (`LibraryStore.bringIn`, what was there is kept as a `replaced` copy first); then settings,
sites, reminders and the list of downloaded chapters. Whatever waits for a drive comes before the library and nothing after it, so
an app that is closed too early shows that nothing was brought back. When the library cannot be written, the covers are taken away again. A small part that fails is named in the notice. The window
saves nothing meanwhile (`replaceLibrary`), so the dialog stays until everything is loaded anew.

**It adds and never removes** (`join-library.ts`). A work is the same by its id, its address on a site without the host, its folder or files, or, only when
its folder is not on this PC, by its name together with half of its chapters. Of a work both know, the further place counts, marks and
bookmarks are put together, what was chosen here stays and gaps are filled. `lostBy` compares before and after, and refuses a result that holds less.
Settings follow the same rule, choice by choice: only what differs from the first start was chosen (`join-settings.ts`, `chosenIn`).

**Folders** (`places.ts` are the rules, `find-places.ts` looks). Without a question: the same path, another drive letter, the folder of the new
Windows user, beside works that are here. For the rest the person shows one folder, and every work is looked for in it. A folder
is known by its name **and** the chapters in it, never by one of them alone. One that is only called "Manga" or "Volume 2" is known by files that say their work ("One Punch Man 12.cbz").
What is not found stands on the shelf as "Folder not found" and waits for its drive, or for somebody to show its folder. Whoever copies
the manga later restores the same file once more: a work that is here, and whose folder is not, gets the one that is found then, and
so do the download folders and the auto-import folder.
A path to a computer on the internet loses its beginning when the file is opened (`atHome` in `open.ts`). A file from a stranger can
name any, and Windows would introduce itself there as soon as the app looks for the folder.

**Older and newer.** 1.9.5 and before make no such file, but their data folder is as good: choose its `library.json`, and what lies beside it is taken along. From a newer
version everything this one knows is taken over, and what it does not know of the library is kept for the update, as with any library file. It follows its work and its chapters to
the id and the keys they have here (`worksOf`).

## Translations on another PC

A translation is kept under the whole path of its chapter and the date of the file. Neither is the same on another PC, or after
a folder was moved. `translations/places.json` therefore also notes the last folder, the file name, the number of pages and
the size (`src/main/translation-places.ts`): with those a chapter is found again, and another file of the same name is not
taken for it. Those that were translated before there were such notes are looked up when a backup is made.

## Something new that the app keeps

`tests/backup-parts.test.ts` reads the sources and fails when a file in the data folder, or a name in the window's storage, is on no
list. Ask: would a person miss it on a new PC?

- Yes: name it in `PARTS` or `TEXT_FOLDERS`, write it in `save.ts`, and let the part of the app it belongs to take it in
  (`bringIn`, as all of them have): what is here stays, what is missing is added.
- No: name it in `LEFT_OUT` with the reason. For the window: `KEPT_CHOICES` or `PASSING_NOTES`.
- A new field in the library, in a site or in the settings comes along by itself. A path has to be known to `Settler`, and a new choice of a
  work to `choicesOf` (`join-library.ts`): it says which one counts when both libraries have the work. The same test asks about every new
  field of a work, a chapter and a place, and about every new folder in the settings.
- A new secret in the settings is not in `AppSettings`, like the two that are there. Its name should end with `Key` or hold `token`, `secret` or `password`: that alone keeps it out.

## Tests

`tests/backup-*.test.ts`, `translation-places.test.ts`, `window-choices.test.ts`, and in the real app `tests/e2e/backup.mjs`
(`node tests/e2e/backup.mjs 3` runs one part). The windows of Windows for choosing a file are answered by the suite.
`MANGA_SHELF_BACKUP_EVERY_MS` shortens the week.
