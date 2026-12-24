# Files: comics, books, and how they are found

Everything here only reads. The folders of manga and books are never written to.

## What can be opened
| Kind | Files | How |
| --- | --- | --- |
| Pictures | a folder of JPG, PNG, WebP, GIF, AVIF | `main/pages.ts` |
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
- **The shelf unpacks nothing.** `listPages(…, quietly)` counts pages by their names, and a cover asks for `manga://zip/…/0?alone`: that page only
  (59 ms instead of 0.9 s and 144 MB for a volume of 120 pages). A whole archive is unpacked when somebody reads, enlarges or translates it.

## Names (`shared/chapter-name.ts`)
One reader for files, folders and lists: number, season, volume, part, special. `tests/fixtures/chapter-names.ts` holds 308 real names; add one there when a
name is misread. `parseChapterEntries` makes chapters of a folder: a second "Chapter 5" or an "Extra" is a chapter under its own name, nothing is dropped.
**Keys never change** in a library that exists: `keepChapterKeys` goes by the file, also when its number is read better than before.
Files named as whole volumes ("Berserk v03") stand on the shelf under their number (`buildWholeVolumes`).

## Folders (`main/chapter-folder.ts`)
Chapters at the top, in volume or season folders, a colour edition in a folder of its own, or the pictures of one chapter. A folder inside whose chapters have the
same numbers is an edition; one that goes on counting is part of the series; anything else is a work of its own.
In a **download folder** (`main/download-scan.ts`) series folders and loose files are both read. A group only counts when a name shows a chapter:
"Homework 3.pdf" does not. `folder-watch.ts` ends a watch whose folder is gone: Windows repeats that event 280,000 times a second.

## Books (`main/novel/`)
- `epub.ts`: the spine is the text, the contents only name it, so a page they forget belongs to the chapter before it. Protected books are refused in words.
- `blocks.ts` turns XHTML into `NovelBlock`s in one pass; nothing else of a book reaches the window. Notes on another page come under the text.
- `txt.ts`: UTF-8, UTF-16, windows-1256; chapters by headings in Arabic, English and Japanese, or even parts; paragraphs by line or by blank line.
- `files.ts`: a book is a volume, chapter ids come from the place in the book or the heading, so they stay when the file grows.
  A text file for each chapter is a novel without volumes, its chapters named after the files. Beside books, a short text without a number is a note: the dialog names it as left out.
- `shared/chapter-list.ts`: a new or longer book takes its place by volume, the numbers run on, and a cover stays with its book (`joinBooks`, `volumesOfBooks`).
- Pictures: `manga://novel/<book>/<name inside>`, only pictures, only books that may be read. Covers are kept as custom covers when the novel is added.

## Adding (`components/AddDialog.tsx`, `main/add-files.ts`)
A folder, files, or a drop anywhere on the window. A folder with many series offers each. A work of the same name can take the new chapters instead.
Chosen files are a series of exactly these files, saved with `downloadSource.layout = 'flat'`. Their folder is never watched or scanned for it: whoever looks
at a work again goes through `state/scan-work.ts`, which knows the difference (`shared/loose-files.ts`).

Tests: `tests/archives`, `chapter-*`, `novel-files`, `add-files`, `folder-deleted`, and `tests/e2e/more-files.mjs`, which makes its own files (`tests/fixtures/archives.ts`, `books.ts`).
