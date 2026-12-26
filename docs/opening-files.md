# Opening files from the Explorer

A comic, a book or a folder that is given to the program opens in the reader at once. Nothing joins the library before "Keep on the shelf" is pressed. The files are
only read. What can be opened stands in [files.md](files.md).

## From the Explorer to the page

| Step | Where |
| --- | --- |
| The files on the command line. A second start hands them to the first through `requestSingleInstanceLock` and ends. | `main/opened/command-line.ts`, `opened-files.ts` |
| **Windows starts the program once for each file** that is opened with one press (up to 15). Starts that lie less than 600 ms apart are one opening, whenever they get through. What is opened after that does not wait for a slow drive of the opening before it. | `OpenedFiles.give`, `take` |
| Each file is looked at: is it there, may it be read, can it be opened? The rest become works by their titles, as in the dialog for adding (`main/add-files.ts`). | `look-at-files.ts` |
| The window takes the result: it asks at the start, and when it is told that something came. While a backup is restored it waits. | `renderer/src/opened/OpenedFiles.tsx` |

- **The first work opens, the others are offered** in the bar of the reader ("2 more"). A folder with several works goes to the dialog for adding: nobody said which one to read.
- **The other comics of the same title in the folder come along** as the chapters before and after, so the next one is a page further. In a folder for everything (Downloads, the
  desktop, a drive, the folder of Telegram) only a title in the name counts: "Chapter 12.cbz" stays alone there.
- **A file that is in the library opens there**, at its page. One that lies in the folder of a work and is not known yet is looked for first.
- A finished translation ([translation-files.md](translation-files.md)) is no work: the window of translation files gets it. One that is given together with its chapter waits for that.
- A picture opens with the pictures beside it, at that page, whatever else lies there. "Berserk\Chapter 5" full of pictures is a chapter of Berserk. A file that is another edition of a chapter ("ch4-color.pdf") opens as that edition.
- A restart from Settings opens nothing (`wordsWithoutFiles`): by itself Electron would give the new start the same files again.
- `isAllowedFile` lets the window read what was given and what came along, besides the library, and nothing else.

## A work that is only open

The three readers take their work from `useLibrary` and write into it. `OpenedReader.tsx` lays a library over the real one for the page of the reader: this work is in it as well,
and places, marks and choices go to the work instead of `library.json`. Its id begins with `opened:` (`isOnlyOpened`). What needs the library is not offered: a cover, an enlarged copy.

**The place belongs to the file** and is kept in `opened.json` in the app's data folder (`main/opened/opened-places.ts`, `shared/opened.ts`): page, marks, bookmarks, direction and view, for
the 1,000 files read last. So it is found whether the file is opened alone, with others or with its folder, and also when the file came into the library later in another way. A comic of another
size is another file; one that was moved is known by its name and size. `opened.json` can be deleted: then everything opens at its beginning.

## Keep on the shelf

`keep-work.ts` adds the work as the dialog does: into the work of its name, or as a new one that is looked up online. A work of the library whose files were moved is read from here from then
on (`state/found-again.ts`). A new one keeps the name it has in the reader. A folder that is called like the work and holds nothing else is kept as a folder, so chapters that come later are
found; "To read" is not. A file in Windows' folder for temporary files is not offered for the shelf: it is gone soon.

Whichever way the file came into the library, the reader goes on there with the place, the marks and the look (`move-in.ts`), and the page on the screen stays as it is. The place the work had in
the library before is the way back (`shared/whereabouts.ts`). Whoever leaves the reader before the work has come loses nothing (`onTheWay`). Undo gives the library its old place back, and the
file is read on without it.

## What cannot be opened

A file that is gone, empty, held by another program, of another kind, or on a drive that is not there is named with the reason, and "Try again" looks once more. An archive that is damaged or
has a password, and a PDF without its end, say so in the reader. When only some of the files fail, the others open and a notice names the rest. A computer on the network that does not answer
is given up after 20 seconds; at the start the library shows after four of them.

## The installer

`build/installer.nsh` puts Manga Shelf into the list under "Open with" for each kind of file, for the user or the machine as it is installed:

- `Software\Classes\MangaShelf.File\shell\open\command` says how a file is opened.
- `Software\Classes\.cbz\OpenWithProgids` and the like get one value, `MangaShelf.File`.

A finished translation is the app's own kind of file: `Software\Classes\.mangatranslation` names Manga Shelf, so a double click opens it. For all others, which program opens a file by itself is neither read nor written. `fileAssociations` of electron-builder would replace that program, so it is not used. Removing the app takes these entries
back, and an update removes and writes them. The portable app has none.

`tests/installer.test.ts` plays the script on a registry that is only a map. What only a real installation shows, after a change of the script:

1. "Open with" lists Manga Shelf once for `.cbz`, `.pdf`, `.zip` and `.txt`, and a double click opens the PDF, the ZIP and the text with the same program as before. Windows itself may ask
   once for each kind, as after any new program; the program used so far stands first there and stays.
2. Several files that are marked and opened together come up as one opening, and the window comes to the front, also when it was minimized.
3. "Always" for `.cbz` still holds after an update.
4. After removing the app it is gone from the list, and `reg query HKCU\Software\Classes /f MangaShelf /s` finds nothing (`HKLM` when it was installed for everybody).

Tests: `tests/opened-files`, `opened-gathering`, `opened-places`, `installer`, and `tests/e2e/open-files.mjs`, which starts the built app as Windows does.
