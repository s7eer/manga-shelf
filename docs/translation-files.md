# Translations as files

One person translates chapters with a plan of their own and saves the translation as a file. Whoever has the same chapters opens it and reads
them in its language (Arabic or English): no plan, no program, no usage. The code is in `src/renderer/src/translation-files/`,
`src/main/translation-files.ts` and `src/shared/translation-file.ts`.

## In the app
- **Save translation…** stands in the options of the readers and in the menu of a translated chapter, **Save translations…** in the "···" menu of
  a work: there one chooses the chapters. All of them go into one file, `Title 307-309 Arabic.mangatranslation` or
  `Title 307-309 English.mangatranslation` (the language of the translation saved).
- **Open translation…** stands in the options of the readers, in the "···" menu of a work, in the note about signing in, and in Settings, Translation. A file that is dropped on the window
  or chosen under Add is opened, too, also while something is being read. One that comes together with its chapters waits until those are on the shelf.
- Chapters with a translation are marked "Arabic" or "English" in the lists, unfinished ones "English 3/20", and of a novel "English 40%" — the mark
  follows the language of the translation the reader is shown (`translationStore.language`). "Remove translation" takes
  one out, wherever it came from. Undo takes back an opening or a removal, and leaves alone what was translated since.
- A file is kept under **its own language**, also when the reader reads in the other one: an English file dropped while Arabic is shown is stored in
  the English place beside the Arabic translation, and switching the language shows it. Opening a file that is not Arabic says so in one short
  sentence: "This is a translation into English." stands at the head of its window and before the notice that says what came of it.

## What is in a file
JSON, with a chapter in each line (`writeTranslationFile`):

| Field | What it is |
|---|---|
| `format`, `version`, `language` | `manga-shelf-translation`, 1, `ar` or `en` |
| `title`, `also`, `anilist` | The work, its other titles, its number at AniList |
| `site` | The site it is read on and the page of the work there |
| `names` | Names in these chapters and how they are written, under the key of the file's language (`arabic` or `english`), with `gender` where known |
| `chapters` | `kind` (`pages` or `text`), `number`, `name`, `url` on a site, and then |
| of a comic | `pages` (how many), `shapes` (width by height of each), `lines` by page: `box` in fractions of the page, and `text` |
| of a novel | `paragraphs` (how many), `text` by paragraph, `marks` (a hash of each original paragraph), `names` |

There is no picture in it, no original text but names and titles, no path, no account, and not which program translated. Every field is written by its
name, so nothing gets in by being part of something else. An address goes along only when it is public (`public-address.ts`).

## Where it belongs (`compare.ts`, `translation-fit.ts`)
1. **The same site.** The address of the chapter says it all, also before anybody opened the chapter here. A site is known by its name in the app or
   by its address, because a site that moved has another one of them for whoever adds it later (`asWrittenHere`). Where the list here has this
   chapter at another address, it is another upload or the site has renamed it: then it has to be opened, so its pages can be compared.
2. **Files, or another site.** The work is found by its page on the site, its AniList number or one of its titles, else the person is asked. Then the
   number of the chapter, the number of its pages and their shapes have to agree, for each edition by itself. The same scan in another size fits. One
   page without words may be another one: groups put their own page there. The same number in another season is another chapter. The pages of a site
   can only be compared while the chapter is open.
3. **Novels** go by the marks of their paragraphs. A book counts its chapters in its own way, so all of them are looked through.

What does not fit is left alone, and the window says which chapter and why. A translation that is here and says something else is only replaced after
a question; pages that are missing in it are added. What is here is read again right before it is written over (`keep.ts`): a chapter can be
translated while the question stands.

Bubbles that were mended lie beside a translation ("Fix this bubble", `src/shared/mends.ts`). A saved file has them in the place of the lines they mend. Where a
file is opened over a chapter with mended bubbles, those stay.

## Whatever comes from somebody else
`readTranslationFile` believes nothing: size and counts have limits (`FILE_LIMITS`), texts are cleaned of control and direction signs, boxes have to
lie inside their page and may cover only so much of it, because what is drawn over a page is kept in memory. It accepts every language of the table
(`LANGUAGE_IDS`); a file whose language is unknown or missing is answered as one made by a newer version. What it gives back has the form of a
translation made here, and is kept in the same place and under the file's language (`translations/` and `translations/names` for Arabic,
`translations/names/en` for English; see `Translator` and `NovelTranslator`). Names go into the book of the file's language, and a corrected name
is written into the chapters of that language only; taking a file out brings back the names of its language, as they were.

A translation of a site's chapter is kept under its language, its address and its number of pages. `translations/places.json` holds that number for chapters
whose translation came out of a file, per language: nobody may have opened them yet, and the lists have to know. It goes into a backup with the translations.

## Changing the format
- A new field keeps `version` as it is. An app that does not know it passes over it, so nothing may depend on it.
- `version` goes up only when an older app would show something wrong. It then says that a newer Manga Shelf made the file.
- Files of version 1 stay readable for good. `tests/translation-file.test.ts` holds one as it is written today.

## Tests
`tests/translation-*.test.ts` (English files, keeping under the file's language and per-language names in `translation-files.test.ts`,
`translation-file.test.ts`, `translation-compare.test.ts`, `translation-keep.test.ts`), and `tests/e2e/translation-files.mjs`: two people with data
folders of their own, one who translates and one who reads, and an `english` part where an English file is saved, opened beside the Arabic one, a name
is corrected in its English book, and switching back shows the Arabic translation untouched.
`MANGA_SHELF_TRANSLATIONS_TO` (a folder) and `MANGA_SHELF_PICK_TRANSLATION` (a file) take the place of the two file windows in development builds.
