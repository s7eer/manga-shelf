# Novels: reading, translation, reading aloud

A novel is a series whose chapters have `kind: 'text'` (`src/shared/novel.ts`). Its text comes as `NovelText` from a book file or a site
(see `docs/files.md` and `src/main/sources/`); from there on everything is in `src/renderer/src/novel/`.

## The page (`NovelReader.tsx`)
- One column. Chapters follow each other in it (`useFlow.ts`): the next one is fetched before its end comes into view, the one before joins above
  when somebody scrolls back, and one more than three windows away is let go of.
- **The place** is the paragraph at a line under the top bar, saved as `Progress.page`. `useColumn.ts` holds it there whatever happens above it: larger
  letters, the other language, a part of a translation, a picture, a chapter that comes or goes. It measures in the text and not in the window, so
  scrolling at the same time does no harm. The browser's own scroll anchoring is off for this container: do not turn it on, things would move twice.
  One thing the browser does all the same: when the text gets shorter than the place is deep (the chapter above is let go of, smaller letters), it pulls
  the page to the new end before anybody is asked. `stood` in `useColumn.ts` remembers where the page was, and the correction starts from there.
  Every save writes the whole library, so the place goes in at most every eight seconds, and once more when the window closes. For that last time it is
  said through `state/last-words.ts`: a `beforeunload` listener of the reader runs after the library's own, which has written the file by then.
- Of a novel on a site the next three texts are fetched ahead, with their pictures, so it can be read on without a connection (`src/main/keep-ahead.ts`).
- **A chapter that is not there yet** (N, the contents, Resume): the page goes to its name at once, with bones or the reason why it did not come, and to
  the place itself as soon as the text arrives. Whoever scrolled or went elsewhere meanwhile is left alone. Going to a chapter that failed asks for it
  again; one above the page that failed is asked for again after 20 seconds at the earliest. What is saved until then is the last place in a chapter that opened.
- A chapter of nothing but pictures counts them as its paragraphs (`laid.ts`), so it has a place and an end like any other.
  A picture comes from a book, from a site, or stands in the text itself as a `data:` address (`isPictureInText`; the novels of some sites do that).
- A chapter is cut into groups of 40 paragraphs (`laid.ts`). In long chapters only the groups near the window are drawn, the others are empty boxes of
  their height. A chapter whose end was on screen is saved at its last paragraph, so "Resume" goes on with the next one (`useKeepPlace.ts`).
- The contents go by book file, by the volumes a site names (`Chapter.volume`), by a known split, or by hundreds (`contents.ts`).
- A held arrow runs at an even pace (`glide.ts`) and a held Space goes on step by step (`useNovelKeys.ts`); every other key does its work once, however long it is held.
  The listeners for the wheel are passive on purpose: one that is not would make every turn of it wait for the window's thread.
- Paper, letters, lines and column are one choice for every novel, kept in this window's storage (`usePrefs.ts`), not in the library file.
  `faces.ts` takes the first good Naskh face that Windows has and sets it so large that an alef is as tall as in Times New Roman.
- What people say, and the messages of a "system" in brackets, is drawn brighter than the telling (`inline.ts`). Which way a paragraph runs is decided there too (`wayOf`): in a book in two languages every second line is a guest; a translated paragraph runs the way of the reader's language (`direction` in its row), so an English translation is left to right and the Arabic one right to left.
- Pictures get a light ground on dark papers, once they are there: maps are often black lines on nothing. Under any other picture nobody sees it.
- The search field moves the page only for somebody who types or asks for a place (`shownHit` in `search.ts`), not when it opens, the next chapter begins or Arabic arrives.
- The number of a chapter is the one its name says (`calledNumber` in `shared/chapter-name.ts`). `Chapter.number` of a book is only its place in the row: 15 for "Chapter 1" of the second volume, 0.01 for a prologue.
- Time left goes by the person's own pace (`pace.ts`), learned from whole minutes of reading, one for each writing direction.
- Lit words (find, the sentence being read) use the CSS highlight API: the paragraphs themselves are never drawn again for it.

## Translation (`translated.ts`, `src/main/novel/translate.ts`)
- The same programs, sign-in, choice and names book as for manga (`src/main/translate.ts`), for the reader's language: Arabic or English, from the row
  in `src/shared/languages/`. One request after the other, from the paragraph on screen on, each with the names, the six paragraphs of that language
  before it, and about 250 words of what comes after it: "the captain" may only be called "she" there, and the language has to know it before. A part has
  about 1,800 words and up to 160 paragraphs (`NOVEL_PART`), so most chapters of web novels go whole and have no seam at all. Tried with 150 paragraphs
  and 2,900 words in one answer: nothing was left out, and the end was as good as the start.
- **Paragraphs are shown while they are being written.** Claude Code hands its answer over in pieces (`--include-partial-messages`): `claudePieces` finds
  them, `answer-stream.ts` reads each paragraph once its object is closed, `novel:arrival` brings it to the page. So the paragraphs come before the names
  in the answer (the novel schema of the row, `novelSchema`), and the instructions say that somebody is waiting: without that line Claude thought for
  20 seconds before a chapter with a "system". The first paragraph is there 2 to 4 seconds after T, before it were 17 to 30. A part that is stopped, or
  cut off by a limit, keeps what arrived; a wrong answer takes it back before it is asked for again. ChatGPT only answers at the end: its first part has
  600 words (`WRITES_ALONG`). Each answer has its words and names under the row's key (`arabic` or `english`).
- **Who is a man and who is a woman** is kept in the names book beside the name (`gender`), and with it who says "I" in the telling (`teller`). Without
  it the same captain was a man in one part and a woman in the next, and a chapter without a "she" was written around her ("then a hand of Iskel's
  pressed the knife into mine"). It is what the story said last; the page of the names does not show it.
- Words in italics go along between `<i>` and `</i>` (`withItalics`). Arabic has none: a thought or a line of writing comes back in «», a stressed word
  in other words, and a whole paragraph in italics keeps its look instead. English keeps `<i>` and `</i>` round the words that take the place of those
  in italics and for nothing else (`quotes` in the English row); `readNovelAnswer` and `cleanEnglish` keep those tags and strip every other tag, and
  `withItalicTags` in `inline.ts` draws them slanted. An original with no italics comes back without any.
- The Arabic instructions (`prompt.ts`, from the Arabic row) are the ones that did best on the same paragraphs of several chapters, compared blind. The rule
  to read each sentence like an Arab editor who does not know the original did most for the prose (preferred 13 times of 15), and costs nothing.
  "Without planning or weighing it" in the line about waiting took that away again (5 against 4); "give every sentence its care when you come to it"
  does not (12 against 1). Change a line there only with such a comparison. The English row has its own rules for the prose, the punctuation and the names.
- Every paragraph goes and comes back with its number. An answer that leaves one out is asked for once more, then it is a plain error.
- The text of a book is data: it goes through standard input as JSON, never into the instructions or onto a command line.
- A chapter with more than 4,000 words to go is only kept that far ahead of the reader (`parts.ts`). The next chapter is prepared once half of this one
  was read in the reader's language: one chapter, never while another is under way, not after something went wrong.
- Kept in `userData/translations/novels`, one file for each chapter and language (the mark of a file is a hash of `[language, chapter]`), with a mark of
  every original paragraph: when a site changes its text, the paragraphs that stayed keep their translation and only the others are asked for. The file
  goes by the place of the book; Arabic and English lie side by side and never mix. When the library knows a chapter in another file than before (moved,
  renamed, a longer edition, an Undo of these), its translations of both languages go along (`shared/moved-texts.ts`, `state/carry-there.ts`).
- **Already in the reader's language?** The book or site says so (`text.lang`, or the site's language code), or the file or folder name says it
  (`already-there.ts`, `isNovelAlready`): for English `english`, `eng`, `[en]`, `(en)`, never Latin letters alone; for Arabic Arabic letters or names.
- Names are shown on the novel's page (`components/NamesBook.tsx`, the same one as for manga), in the book of the reader's language: `names` in
  `userData/translations/names` for Arabic, `names/en` for English. A correction by
  hand stays, and chapters translated before are shown with it (`shared/respell.ts`). Short names are words as well: Hu is "هو", which is "he".
  `shared/name-places.ts` looks into the book itself: in a paragraph that does not say the name, such a word is left alone. The book holds 3,000 names; a
  request only carries those its part is about (`namesIn` in `names-to-send.ts`). When an answer writes one of them otherwise, it is corrected at the end of the
  part (`src/main/novel/one-spelling.ts`). A novel and its manga have one book for each language, also under two titles that share a name. Another title
  in Series settings takes the names along.
- A chapter that does not open can be looked for on other novel sites, and the novel read there from then on.

## Reading aloud (`speaker.ts`, `useVoice.ts`, `useReadAloud.ts`)
- The window's own `speechSynthesis`, sentence by sentence, in the language the paragraph is shown in: `langOf` in `NovelReader.tsx` gives a translated
  paragraph the language of its translation, so an English translation is read with an English voice and an Arabic one with an Arabic voice.
  `speaker.ts` knows neither page nor browser and is tested alone.
- Windows "reads" a text without a fitting voice in no time and reports no error, so a voice is looked for first. The list of voices is read when the
  app starts: after adding one in Windows the app has to be restarted. `novel:speech-settings` opens that page of the settings and nothing else.
- An end without a beginning (sound off) stops the reading instead of racing through the book.
- Another chapter from the contents, N or P takes the voice along (`Speaker.go`), also when that chapter is still on its way; while paused it only moves.
  Moving about inside the text leaves the voice where it is. The chapter it reads in is never let go of.

## Tests
`tests/novel-reader`, `novel-voice`, `novel-translate`, `tests/language-english.test.ts` (English answers, schema, cleaning and italics) and
`tests/e2e/novel-reader.mjs` with voices that only report. Its books are real EPUB files, written from blocks by `tests/e2e/novel-fixtures.mjs`; both
languages come from a stand-in for Claude Code (`tests/fixtures/fake-claude.mjs`, its novel answers in `fake-novel.mjs`). Its `english` part translates an
Arabic chapter into English, sees it left to right and read with an English voice, corrects an English name, and switches back to Arabic to find the Arabic
translation untouched.

## Not built
Emphasis inside an Arabic translated paragraph (the translator says it in words; English keeps the original's italics), showing or correcting who is a man and who is a woman, a dictionary, notes, one list of all bookmarks, translated chapter names in the contents.
