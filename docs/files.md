# Files: comics, books, and how they are found

Everything here only reads. The folders of manga and books are never written to.

## What can be opened
| Kind | Files | How |
| --- | --- | --- |
| Pictures | a folder of JPG (also `.jfif`, `.jpe`), PNG, WebP, GIF, AVIF, BMP | `main/pages.ts` |
| Archives | CBZ/ZIP, CBR/RAR, CB7/7Z, CBT/TAR | `main/archive.ts`; in the library all have `kind: 'zip'` |
| PDF | PDF | pdf.js in the window |
| Novels | EPUB 2 and 3, TXT | `main/novel/`; `kind: 'text'`, see `shared/novel.ts` |
| A manga as EPUB | EPUB whose pages are single pictures | read like an archive, in the order of the book |

- **The first bytes decide, not the name** (`kindOfArchive`): many `.cbr` are ZIP files.
- ZIP and tar are read where they lie, and so are RAR and 7z whose pictures are only stored. Packed ones are unpacked once
  into `userData/unpacked` (1 GB, least used out first; names are hashes): RAR by Windows' own `tar.exe`, 7z by `archives/seven-zip.ts`.
- `tar.exe` leaves out pages with Arabic or Japanese names and crashes on them. So `archives/rar.ts` reads the headers itself and gives it a
  copy with numbers for names. It only turns one open file into another (never a path from the archive, no shell), with a limit for size and time.
- Refused in words: passwords, one part of a set, a RAR 4 packed as one block (Windows cannot), PPMd and BZip2 in 7z, more than 4 GB or 5,000 pages.
- Said and not left out: an archive that holds archives has to be unpacked first, and a folder with nothing but TIFF, HEIC or PSD pictures is named among the files that could not be read (`OTHER_PICTURE`).
  Enlarging takes JPG, PNG and WebP; the other pages go into the enlarged copy as they are.
- **The shelf unpacks nothing.** `listPages(…, quietly)` counts pages by their names, and a cover asks for `manga://zip/…/0?alone`: that page only
  (59 ms instead of 0.9 s and 144 MB for a volume of 120 pages). A whole archive is unpacked when somebody reads, enlarges or translates it.

## Names (`shared/chapter-name.ts`)
One reader for files, folders and lists: number, season, volume, part, special. `tests/fixtures/chapter-names.ts` holds more than 330 real names; add one there when a
name is misread. `parseChapterEntries` makes chapters of a folder: a second "Chapter 5" or an "Extra" is a chapter under its own name, nothing is dropped.
- **One name alone cannot always say which number counts**: it is the last in "7 Seeds 12" and the first in "2 Agent 47". So names are read beside those in the same folder:
  what is the same up to a number, and differs in it, counts by that number (`shared/chapter-counter.ts`). Whoever needs numbers or titles of several files calls `readNames`, not `readChapterName`
  for each. If the numbers would still mix up the order the files have on the disk, the first number of each name counts, as in 1.9.3. `FOLDERS` in the same fixtures holds whole folders.
- Digits glued to letters ("JJK12") count when there is nothing else.
- "chapter-1-5" alone is a range. Beside a file of chapter 1 it is chapter 1.5, as sites write halves (`half`).
- **Keys never change** in a library that exists: `keepChapterKeys` goes by the file, also when its number is read better than before.
- Files named as whole volumes ("Berserk v03") stand on the shelf under their number (`buildWholeVolumes`).
- Unfinished downloads: a download folder passes over "Chapter 2 - Incomplete.cbz" too (`isIgnoredDownloadName`), a folder of the person's own only ".part" and the like (`isNeverChapter`).

## Folders (`main/chapter-folder.ts`, `main/folder-sort.ts`)
Chapters at the top, in volume or season folders, a colour edition in a folder of its own, the pictures of one chapter, or many series side by side, up to four folders deep
(site, series, volume, chapter). `sortFolders` says what each folder inside is, by comparing it with the chapters at the top and with the other folders, never with one that was just added:
| It is | when |
| --- | --- |
| a part of the series | it is only called "Volume 2", "Season 1", "001-050", "Extras"; or it goes on counting and no other folder has the same numbers |
| an edition | it holds the same chapters once more, and is called like one ("Color", "Arabic", `isEditionName`) or holds a good part of the series |
| a work of its own | anything else: two folders that both begin at chapter 1, another title in the names, "One Punch Man S2" beside "Naruto", books beside comics |

is only its own chapters when it is looked at again; the other works in its folder are never taken in.

In a **download folder** (`main/download-scan.ts`) series folders and loose files are both read. It can be somebody's ordinary Downloads folder: a group only counts when a name shows a chapter,
a loose PDF or ZIP needs a word for it ("One Piece - Chapter 1100.pdf") or a series of its title in the library ("One Piece - 1101.pdf"), and names that begin like papers of studies
("Lecture", "EE330") never count.
The folder that chapters from sites are saved in is only looked through for those (`scanOwnFolder`), because people choose "Pictures" or a whole drive for it. Such a chapter says in a hidden file where it is from
(`main/saved-chapters.ts`), so it is known again on another PC, and when the folder was moved.
`folder-watch.ts` ends a watch whose folder is gone: Windows repeats that event 280,000 times a second.

## What changes on the disk
- **The file has the last word on its pages.** They are counted once and kept with the library, so that a chapter opens at once (`shared/page-facts.ts`), but a folder can have been half
  full when it was counted, and a file can be replaced by another of the same name. `useChapterInfo` compares as soon as the file has opened, a strip is only laid out from what the file says,
  and page lists are asked for anew each time the reader opens.
- A folder of pictures can still be filled while it is read: at its last page it is looked into once more (`whenWhole`). Only when nothing has come is that the end, and the chapter read.
- The folder of a work is watched with everything in it (`folder-watch.ts`, `inside`). `folder-changes.ts` says which events mean a chapter, and gathers them: it tells after 1.5 seconds of quiet, and in a long
  copy every 8 seconds, but never more often than a tenth of the time a look through that folder takes. The window gets the names of the files that changed, and counts their pages anew.
- A watch only tells of what happens from then on. So `folder-round.ts` compares the names in every folder with the library once after the start, what was read last first (200 works take 0.3 s), and those of one work
  when its page is opened: not every drive tells of changes. Only a folder that holds something else is read again. A file that is still there, but that this version would sort into another work, is no news.
- A look that finds nothing new changes nothing: nothing is saved or drawn again.
- Another folder for a work ("Choose folder…" where its own is not found, "Change folder…" in its settings) is asked about when it does not look like the right one (`shared/moved-work.ts`): it belongs to another
  work, holds less than nine tenths of the chapters, or is called like neither the work nor its old folder. Files alone prove little, for half of all folders hold a "Chapter 1.cbz". Either way there is an Undo, and
  chapters that are not there wait in `series.away`.
- A novel in the library stays one: only books are looked for in its folder (`scanFolder(…, novel)`), whatever comic is put beside them.

## Books (`main/novel/`)
- `epub.ts`: the spine is the text, the contents only name it, so a page they forget belongs to the chapter before it. Protected books are refused in words.
- `blocks.ts` turns XHTML into `NovelBlock`s in one pass; nothing else of a book reaches the window. Notes on another page come under the text.
- `txt.ts`: UTF-8, UTF-16, windows-1256; chapters by headings in Arabic, English and Japanese, or even parts; paragraphs by line or by blank line. An English heading is judged with the line above it:
  in a text that is broken after every seventy letters many lines begin with "part I believed him".
- `files.ts`: a book is a volume, chapter ids come from the place in the book or the heading, so they stay when the file grows.
  A text file for each chapter is a novel without volumes, its chapters named after the files. Beside books, a short text without a number is a note: the dialog names it as left out.
- `shared/chapter-list.ts`: a new or longer book takes its place by volume, the numbers run on, and a cover stays with its book (`joinBooks`, `volumesOfBooks`).
- `shared/same-book.ts`: a book under another name ("Name (1).txt", "Name (complete).epub", "c150" where it said "c100") is the one the library knows: by the names of its chapters, and where
  those are only counted by the name of the file as well. Its chapters keep their keys, so the place, the marks and the bookmarks stay (`keepChapterKeys`), and a longer edition that is added takes the place of the
  shorter one (`withMoreChapters`). A book whose file is gone waits in `series.away` like any chapter, and is not new when it is back.
- `main/novel/doubles.ts`: a book that lies in one folder twice is read once: the EPUB of an EPUB and a TXT of one name, the longer of two editions. Because two translators call their chapters alike, three chapters
  of both are compared letter by letter before a file is left out. It is named among those that were not taken.
- Pictures: `manga://novel/<book>/<name inside>`, only pictures, only books that may be read. Covers are kept as custom covers when the novel is added.

## Adding (`components/AddDialog.tsx`, `main/add-files.ts`)
A folder, files, or a drop anywhere on the window. A folder with many series offers each, and what lies loose beside them under its own name: a one-shot, volumes of another manga, a novel.
Books of several titles in one folder are several novels. "Berserk\Arabic" is offered as "Berserk (Arabic)" and looked up online as Berserk (`lookupTitle`). Auto-import does the same with each new folder.
A work of the same name can take the new chapters instead (`withMoreChapters`): what it has already gets the new file as another edition, and the notice has an Undo.
Whether something is in the library is seen by where its files lie, for all works at once (`placesOf`). Files that cannot be opened are always named.
Chosen files are a series of exactly these files, saved with `downloadSource.layout = 'flat'`. Their folder is never watched or scanned for it: whoever looks
at a work again goes through `state/scan-work.ts`, which knows the difference (`shared/loose-files.ts`).

Tests: `tests/archives`, `chapter-*`, `many-series`, `novel-files`, `add-files`, `folder-deleted`, `folder-changes`, `page-facts`, `moved-work`, `tests/e2e/more-files.mjs`, which makes its own files (`tests/fixtures/archives.ts`, `books.ts`),
and `tests/e2e/folder-life.mjs` for what changes on the disk.
