# Files: comics, books, and how they are found

Everything here only reads. The folders of manga and books are never written to. How a file opens from the Explorer stands in [opening-files.md](opening-files.md).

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
- A PDF says at its end where everything in it lies. One of more than 64 MB without that end is called incomplete at once (`renderer/src/pdf/large-pdf.ts`): pdf.js would go through the whole
  file, 40 seconds for 200 MB, and with a larger one the window runs out of memory. More than 8 GB is too large.
- Said and not left out: an archive that holds archives has to be unpacked first, and a folder with nothing but TIFF, HEIC or PSD pictures is named among the files that could not be read (`OTHER_PICTURE`).
  Enlarging takes JPG, PNG and WebP; the other pages go into the enlarged copy as they are.
- **PDFs of scanners** hold JPEG 2000, JBIG2 or fax pictures, and some PDFs only name their Japanese font. For both pdf.js has files that it asks for by name; `electron.vite.config.mts` lays them into `out/renderer/pdfjs`
  (1.5 MB). Other fonts that a PDF only names are taken from Windows. The decoders are WebAssembly, which the page's rule forbids. Only the file of the PDF worker is served with a rule that allows it (`policyFor` in
  `main/protocol.ts`), the window never. pdf.js has versions without WebAssembly too, but a JPEG 2000 page of 300 dots per inch takes 3 to 6 seconds with them instead of one.
- **Pages are drawn dot for dot.** The boxes of pages are whole dots of the screen (`reader/layout.ts`), and a page is drawn at just that size, for whatever the browser scales once more loses fine lines and gets
  clouds in its screentones. How a picture is made smaller stands in `pdf/dots.ts`.
- **The shelf unpacks nothing.** `listPages(…, quietly)` counts pages by their names, and a cover asks for `manga://zip/…/0?alone`: that page only
  (59 ms instead of 0.9 s and 144 MB for a volume of 120 pages). A whole archive is unpacked when somebody reads, enlarges or translates it.

## Which pages lie side by side (`shared/spreads.ts`, `shared/page-sides.ts`)
A chapter often begins on the left page of the book. Pairs that are counted from page 1 then put the wrong pages together: drawings run into each other in the middle, and the white of the fold is outside.
1. **A double page in one picture tells.** The single pages before it count back from it, and so do those between two of them, so a page that was put in only disturbs its own row. What is left over is the first
   page of the row.
2. **The margins tell.** Towards the fold the paper stays plain, be it white, grey or black, and drawings run off the outer edge: a page that is plain along its left edge alone lay on the right. `pairsIn` looks for the
   pairs in which the fewest pages lie on the wrong side, and what it takes to let a page stand alone is weighed against that. So the margins tell where there is no double page, find a page that was put in or is missing, and overrule a wide
   picture that a group put at the beginning or the end.
3. Where neither says anything the pairs are counted from page 1.
- **Margins that lead astray count for nothing.** Some scans have lost the paper towards the fold, and all their margins say the opposite. The rows around the double pages show it (`foldSays`), also for the chapters of the work
  that have none (`hasCutScans`). And a double page that lies in two files, with a margin around it, looks like two pages of different leaves: where only such couples speak, they are not believed.
- **What somebody chose goes first.** S, or the button in "Page view", shifts the pairs between the double pages around the open page. A second time they lie as before. The offset for every chapter of a work lets page 1
  stand alone in each of them.
- **Kept with the chapter** (`shared/page-facts.ts`): `sides`, one letter for each page, and `pairedFrom`. Both belong to the file and are gone when it has another number of pages.
- **Nothing moves while somebody reads** (`reader/usePairs.ts`). More can become known at any time, a double page further on or the margin of a page. The pages on the screen stay together until they are turned.
- **Pages tell their side when they are drawn** (`pdf/page-sides.ts`). The others are looked at small, while nothing else is drawn: those of the open chapter (`reader/useFileSides.ts`), then the next chapter, and the
  chapters of the volume that have no double page (`pdf/margin-scan.ts`). No page is opened for this before the first ones are on the screen. Where nothing is known, these are drawn first and then shown.
- **From a site** the pages tell it that are drawn ahead for the turning leaf, and the first ones of the next chapter (`reader/chapter-ahead.ts`). The site is asked for nothing more than before.

## Pages that were scanned the wrong way round (`shared/turned-pages.ts`)
R turns the page under the mouse, or the open one, by a quarter to the right, Shift and R to the left, and so does "Rotate page" in the menu of a page. The notice about it has "Whole chapter" and "Undo"
(`reader/usePageTurning.ts`). A turned page is the page from then on: a tall one on its side is wide and stands alone, and it is copied, saved, made small and translated as it is seen.
- **Kept with the chapter** as `turned`, one digit for each page: how many quarters to the right. Nothing is kept while every page stands as it came. Its length says for how many pages it is, so it also goes along to
  another site, and is gone when the chapter has another number of pages. `widePages` and `sides` stay as the file has them; `seenWide`, `seenSides` and `seenFacts` turn them where they are looked at.
- **Whoever shows a page asks** `pageTurns` (`state/page-turns.ts`), by the address of the chapter. `getPageSize` and what `pageRenderer` draws are as the page is seen, `getFileSize` is as the file has it. A canvas is
  turned while it is drawn (`pdf/draw-turned.ts`, a PDF by pdf.js), a picture that the browser shows itself by `styles/turned.css`. The enhanced copy is made from the page as the file has it.
- **A translation is kept in the places of the file**, so it fits whoever has the same chapter, turned or not. `translate/turned-lines.ts` turns its lines when they are shown and back when they are kept.
- `tests/turned-pages.test.ts`, and `tests/e2e/rotate.mjs` with pages that have another colour in each corner.

## Names (`shared/chapter-name.ts`)
One reader for files, folders and lists: number, season, volume, part, special. `tests/fixtures/chapter-names.ts` holds more than 330 real names; add one there when a
name is misread. `parseChapterEntries` makes chapters of a folder: a second "Chapter 5" or an "Extra" is a chapter under its own name, nothing is dropped.
- **One name alone cannot always say which number counts**: it is the last in "7 Seeds 12" and the first in "2 Agent 47". So names are read beside those in the same folder:
  what is the same up to a number, and differs in it, counts by that number (`shared/chapter-counter.ts`). Whoever needs numbers or titles of several files calls `readNames`, not `readChapterName`
  for each. If the numbers would still mix up the order the files have on the disk, the first number of each name counts, as in 1.9.3. `FOLDERS` in the same fixtures holds whole folders.
- Digits glued to letters ("JJK12") count when there is nothing else. "SP01" is a special, as Kavita names them, and no chapter 1.
- An edition folder is read like any other: "001.cbz" to "020.cbz" are chapters there too (`editionKeys`).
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
| an edition | it holds the same chapters once more, and is called like one ("Color", "Arabic", `isEditionName`) or like a group ("Lamp Scans"), or holds a good part of the series while no other folder does |
| a work of its own | anything else: two folders that both begin at chapter 1, another title in the names, "One Punch Man S2" beside "Naruto", books beside comics. And in a folder for anything ("Downloads", "Manga", the top of a drive: `isBox`) whatever is not called like an edition: the "Chapter 1.cbz" that lies loose there has nothing to do with it |

**Who made a chapter is no title** (`shared/chapter-groups.ts`). Mihon and its like write the group in front: "Lamp Scans_Chapter 1098", "Kitescans_Chapter 1101". Alone that looks like "Naruto_Chapter 12"; in a folder that is called like a
work those in front are groups, where anything can lie they are works. Whoever wants the titles of the files in a folder calls `readNamesIn` with its name.

**What a work is called** (`main/add-files.ts`). Chapters that lie loose go by the title in their names, folders of pictures ("Berserk - Chapter 5") as well as files; a folder without a chapter in its name ("Look Back") is a work.
A folder that is a work gives it its name, but "Downloads" or "مانهوا مترجمة" say nothing: there the title that all chapters share counts. Chosen again, such a folder adds to its works what came since.

A work is handed on by the folder it begins in ("Inkwell (EN)\Naruto"), so a folder with nothing but one folder in it is looked through at any depth. A series that is in the library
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
- **A picture without its end is shown as far as it goes** (`pdf/pictures.ts`). Two missing bytes are enough for `createImageBitmap` to refuse a page that is whole to the eye, and of a WebP the browser shows nothing
  at all. A decoder that is told that more will come hands out the rows it has. Such a page, and one that could not be read, knows its file: while it is on the screen the file is looked at again, soon at first and
  then ever more seldom, and the page is drawn anew when another one lies there (`X-File-Stamp`: its length and its date, for Explorer gives a copy its full length before it fills it). It becomes a cover only
  once its file has stayed the same for four seconds.
- The folder of a work is watched with everything in it (`folder-watch.ts`, `inside`). `folder-changes.ts` says which events mean a chapter, and gathers them: it tells after 1.5 seconds of quiet, and in a long
  copy every 8 seconds, but never more often than a tenth of the time a look through that folder takes. The window gets the names of the files that changed, and counts their pages anew.
- **Nothing is held while the person is in another program** (`restWatches` in `folder-watch.ts`). Windows neither renames nor moves nor ejects anything as long as something in it is held open, and a watch holds its folder:
  the folder "Manga" around the works could not be renamed, nor, most likely, the USB drive be ejected. So all watches of the app end 0.3 s after the window has lost the focus, also those for auto-import and downloads, and
  begin again when it is back. Meanwhile the names in the folders of the twelve works read last are looked at every 20 seconds, auto-import every 15 and downloads every 10.
- A watch only tells of what happens from then on. So `folder-round.ts` compares the names in every folder with the library after the start and whenever the person comes back to the window, what was read last first (200 works take
  0.3 s), and those of one work when its page is opened: not every drive tells of changes. Only a folder that holds something else is read again. A file that is still there, but that this version would sort into another work,
  is no news. Of novels and of the twelve works read last it also sees when a file became another one of the same name.
- **A folder that is renamed or moved takes its watch along and says nothing.** So `watched-folders.ts` asks every 15 seconds whether each is still in its place, and the window asks for the files of a work when it is opened and when
  a chapter did not open (`checkFiles`). Only then is the work called missing, unless its files are found where the app knows them already (`missFiles` in `state/library.tsx`): in another folder of the work, or in a second work that
  auto-import made of them while they were on their way. A work in a download folder has no watch of its own: its files are asked for when that folder holds fewer works than before (`checkWorks`).
- **A work can lie in several folders** (`Series.folders`, `shared/more-folders.ts`). The one that "Add to it" brought is remembered, looked at and watched like the first (`lookAtWork`), stands in the settings of the work, and can be taken out
  there. Files that were chosen one by one bring no folder. While its own folder is empty or gone the others are looked at alone and its chapters stay (`joinLooks`). When everything has come to lie in another one, that is its own (`inOrder`).
- A look that finds nothing new changes nothing: nothing is saved or drawn again.
- Another folder for a work ("Choose folder…" where its own is not found, "Change folder…" in its settings) is asked about when it does not look like the right one (`shared/moved-work.ts`): it belongs to another
  work, holds less than nine tenths of the chapters, or is called like neither the work nor its old folder. Files alone prove little, for half of all folders hold a "Chapter 1.cbz". Either way there is an Undo, and
  chapters that are not there wait in `series.away`.
- A novel in the library stays one: only books are looked for in its folder (`scanFolder(…, novel)`), whatever comic is put beside them.

## Files that were moved (`shared/found-again.ts`, `main/files-gone.ts`)
Nobody thinks of "Change folder…". People move a manga and add it again as they did the first time. So whatever comes in, by "Add", auto-import or a download folder, is first compared with the works
whose own files are not there any more (`fileStates` asks the disk: there, gone, or away with a drive that is not connected).
- The same name and nearly all chapters, or a folder that is gone from a drive that is there: **the work is read from the new place** (`relocateSeries`). It keeps its keys, and with them place, marks and covers;
  chapters that are not there wait in `series.away`.
- Only some chapters, because the drive is unplugged or the rest is still where it was: the new files take the place of those that are gone (`withMoreChapters` and `placeDownloads` with `gone`), and
  everything else stays. A second copy of a file that is there is another edition, as ever.
- The name counts, never the chapters alone: the title, another name of the work or its folder. A novel is known by the names of its chapters too, whatever its file is called now (`same-book.ts`). "Arabic" and "Volume 2" need the folder around them. A name that is only alike counts for a folder that was renamed where it
  lies ("Solo Leveling (Arabic)" in place of "Solo Leveling") and holds hardly more than before: a sequel is longer or shorter. On another drive it is another edition.
- One work that is shown its folder brings those along that lay beside it (`library/move-others.ts`), as far from it as before. Whoever shows the folder around all works is understood too (`placesInside`).
- A drive that sleeps needs seconds to answer. It is waited for, and only where somebody looks at a dialog does it count as not connected after ten (`fileStates`, `inHaste`).
- It is always said, in one notice for all that come in a row (`state/gather.ts`), with an Undo. In the dialog the person can keep both apart.

## Books (`main/novel/`)
- `epub.ts`: the spine is the text, the contents only name it, so a page they forget belongs to the chapter before it. Protected books are refused in words. A page that is named and not in the file keeps its place and
  says so. "Volume 2" that leads to the page of its first chapter gives that chapter's name way; a chapter keeps its name over the "1", "2" in it. A book whose pages hold a picture and a few lines is no comic (`hasWords`).
- `blocks.ts` turns XHTML into `NovelBlock`s in one pass; nothing else of a book reaches the window. It collects only what stands between the chapter's id and the next one's, for whole novels lie on one page.
  A row of short cells is one line ("Level | 12"), also with paragraphs in the cells; a table that only sets the page is not. A link with nothing but a small number in it, raised, in brackets or close behind a word, is a
  footnote (`isReference`): most books do not say so. Notes on another page, or behind other chapters, come under the text; those in the chapter get their number.
- `inline-pictures.ts`: a small picture in the middle of a line becomes the sign it stands for (`alt`; in Japanese and Chinese "〓" where nobody says which), and a drawn first letter its letter: the sentence is whole again.
- `walls.ts`, `withoutFalseHeadings`: for books and sites alike. A chapter that comes as one endless line or heading is cut at the ends of its sentences, because the place in a chapter is a paragraph.
- `txt.ts`: chapters by their headings, or even parts; paragraphs by line, by blank line or by a line that is set in. A text counts as broken after every seventy letters only when its lines end
  where the next word had no room: many who write Arabic set no full stop.
- `alphabets.ts`: UTF-8, UTF-16 and windows-1256, and what was used before for Japanese, Chinese, Korean and Russian. A text is read with each table, and it is the one in which that language's commonest
  letters are common. Measured on 400 KB of text in 25 languages: the right one scores 1.2 to 2.8, a wrong one at most 0.9. French with a few accents looks like Russian without the rule on `beyond`.
- `headings.ts`: an English heading is judged with the line above it: in a text that is broken after every seventy letters many lines begin with "part I believed him". **`isHeading` must stay as it is**: libraries
  know the chapters by the ids it leads to. What people write beyond that ("البارت الأول", "✦ (الفصل الأول) ✦", "제1화") is in `isOtherHeading`. `txt.ts` cuts a file both ways: an id of then still opens
  (`txtChapter`), and after a fresh look the place goes to the chapter that begins in that piece (`was`).
- `files.ts`: a book is a volume, chapter ids come from the place in the book or the heading, so they stay when the file grows.
  A text file for each chapter is a novel without volumes, its chapters named after the files. Beside books, a short text without a number is a note: the dialog names it as left out.
- `shared/chapter-list.ts`: a new or longer book takes its place by volume, the numbers run on, and a cover stays with its book (`joinBooks`, `volumesOfBooks`). While the book is away, its cover waits in `series.awayCovers` under the key of its first chapter.
- `shared/same-book.ts`: a book under another name ("Name (1).txt", "Name (complete).epub", "c150" where it said "c100") is the one the library knows: by the names of its chapters, and where
  those are only counted by the name of the file as well. Its chapters keep their keys, so the place, the marks and the bookmarks stay (`keepChapterKeys`), and a longer edition that is added takes the place of the
  shorter one (`withMoreChapters`). A book whose file is gone waits in `series.away` like any chapter, and is not new when it is back.
- `main/novel/doubles.ts`: a book that lies in one folder twice is read once: the edition that goes further by the numbers of its chapters, and of two that go as far the EPUB. Because two translators call their
  chapters alike, three chapters of both are compared letter by letter before a file is left out. It is named among those that were not taken.
- Pictures: `manga://novel/<book>/<name inside>`, only pictures, only books that may be read. Covers are kept as custom covers when the novel is added.

## Adding (`components/AddDialog.tsx`, `main/add-files.ts`)
A folder, files, or a drop anywhere on the window. A folder with many series offers each, and what lies loose beside them under its own name: a one-shot, volumes of another manga, a novel.
Books of several titles in one folder are several novels. "Berserk\Arabic" is offered as "Berserk (Arabic)" and looked up online as Berserk (`lookupTitle`). Auto-import does the same with each new folder.
Nobody is asked there, so what comes in has to look like something to read (`main/photos-and-papers.ts`): comic archives, files that say a chapter, are counted through or are called like their folder
("One Piece\One Piece 1.pdf"), or pictures counted through from 1. Photos and papers are left out and named in Settings, Library, and looked at again when something is put into them.
When the folder is changed or turned off, works from it that nobody has opened can be removed with one press. Where the folder itself is a work, with nothing in it but volumes and chapters, it comes in as one.
The folder of a chapter or a volume ("One Punch Man\Volume 3\Chapter 5") is offered under the name of its work, and with one press the whole of it instead.
A work that nobody online could be asked about, because there was no connection, AniList was out of order or the app was closed a moment later, waits (`state/waiting-lookups.ts`, kept in the window's own storage)
and is looked up six seconds after the next start, when the connection returns, or a quarter of an hour later. "Undo" beside "Added" takes the work itself back.
A drive that is not connected is one line over the books (`library/AwayWorks.tsx`). Every ten seconds it is looked for under another letter, and one press reads all its works from there.
A work of the same name can take the new chapters instead (`withMoreChapters`): what it has already gets the new file as another edition, and the notice has an Undo.
Whether something is in the library is seen by where its files lie, for all works at once (`placesOf`). Files that cannot be opened are always named.
Chosen files are a series of exactly these files, saved with `downloadSource.layout = 'flat'`. Their folder is never watched or scanned for it: whoever looks
at a work again goes through `state/scan-work.ts`, which knows the difference (`shared/loose-files.ts`).

`tests/e2e/first-day.mjs` plays what somebody new meets on the first day and in the weeks after it; with a number behind it, only that part.

Tests: `tests/archives`, `chapter-*`, `many-series`, `novel-files`, `add-files`, `folder-deleted`, `folder-changes`, `watched-folders`, `more-folders`, `page-facts`, `page-files`, `moved-work`, `found-again`,
`tests/e2e/more-files.mjs`, which makes its own files (`tests/fixtures/archives.ts`, `books.ts`), `tests/e2e/folder-life.mjs` for what changes on the disk, `tests/e2e/moved-works.mjs` for what was moved,
`tests/e2e/reader-pages.mjs` for damaged files, and `page-pairs`, `pairs-kept` and `tests/e2e/page-pairs.mjs` for pages side by side.
