# The reading place, the way back, small pictures

## The place

**Reading moves the place, looking does not.** Nobody is asked which of the two it is.

- **Reading** is turning, scrolling, and going on into the next chapter. With N too, when no more than the last four pages are left out, or the last tenth of
  a strip or a text: they often only say who made it. The place follows at once.
- **A look** is any other chapter (from a list, with N or P, a bookmark, a new chapter on Home, back over the first page), and a page more than 40 away in
  one file, which can be a whole volume. The place stays where it is, also on Home.
- **After a minute of reading there in one go** the place goes along; in a novel after two. N from chapter to chapter is one go.
- **Inside a chapter** the place goes along with a jump to a nearby page (at most 40 pages, or a twentieth of a strip or text); a farther jump in the same file is a look.
- **The place that was left is kept beside it** until reading comes to it, or, when it lies behind, goes on into the next chapter. From look to look the
  first one stays, so nobody loses chapter 818 by looking into three others.
- **A chapter that was only opened** (the first press on a new work) is not worth keeping: the next one that is opened takes its place.

What counts as reading in one go (`shared/whereabouts.ts`):

| | Pages turned | Pages scrolled | A strip | Text |
|---|---|---|---|---|
| Needed | 60 s | 60 s | 60 s | 120 s |
| One window counts at most (somebody may have gone away) | 30 s | 30 s | 15 s | 90 s |
| A window that goes by faster is not read | 1.5 s | 1 s | 0.5 s | 10 s |

Two windows may go by faster all the same. With more than that the time begins anew, as it does with every jump.

## The way back

"Back to chapter 818, page 4", with a red point: in the bar of the reader (`reader/WayBackButton.tsx`), where Backspace does the same, and beside the white
button on the page of the work, also while another volume is chosen there. It is there only while somebody is somewhere else.

- After a jump inside the chapter it is "Back to page 4", in a strip and a novel "Back to 35%": the number the reader showed there.
- A chapter that was read to its end leads to the one after it. When nothing is left to read, there is no button.
- Whoever comes back finds the way to what they left as well. After no more than a look it is there for a minute, else until the next chapter begins.
  After N over the last pages it leads back to them for a minute.
- One page over the first one, in the chapter before, there is no button: the next turn is the way back.
- The chapter of the place opens at the place, from every list of chapters (its row says "Page 4" there) and with N and P.

`Whereabouts` (`shared/whereabouts.ts`) holds these rules and nothing else: it is told what is on the screen and when, and says what the library keeps (`kept`)
and where the way back leads (`offer`). It holds two places at most. One of them is the main one, and the library does not keep which, for it can be told: what
lies further on is the main one, and what lies behind only when chapters were left out on the way from there. `reader/useWhereabouts.ts` joins it to the library
for all three readers. Whoever sends the reader somewhere calls `jump` before anything is shown there; what reaches `at` without a jump counts as reading.
If the chapter does not open, `failed` clears that jump. Choosing it again still opens at the saved page. The
words are made in `shared/way-back.ts`.

**In the library** the place is `progress[id]`, with two fields that 1.9.6 and older do not know: `other`, the place beside it, and `glance`, a chapter that was
only opened. Older versions show the place and write both back until somebody reads on (`library-carry.ts`). Marks by hand move `other` like the place
(`shared/marks.ts`), and it goes along when a download becomes a work of files. Whatever gives chapters new keys has to change `other.chapterKey` too.
A reader writes a place once (`keep` in `useWhereabouts.ts`): what something else has made of it since then stands.

**The page of a work** pulls out the volume the reader was opened from. Once reading has gone on into another volume, it is that one (`next` in the route).

## Small pictures

Over the slider stands what it would go to: the pages that lie open together there, or in a strip what the window would show. **All pages** (G, or a press on
the page number in the bar) shows the whole chapter as it lies open; a strip in parts of one size, because its pictures are cut anywhere.

- `reader/minis.ts` makes them only while somebody wants to see them, two at a time and one in light mode. A page that is drawn already is taken from there, and
  a turn of the page goes before all of them (`pageRenderer.small`).
- They are kept as JPEG files of about 20 KB for the open chapter and the one before it.
- **The slider never asks a site for anything.** Pages of a site that are not on this computer are only named. All pages does ask, two at a time behind the pages
  of the reader itself (`picture-line.ts`), only for what is in view, and stops when it is closed.
- A picture of more than 60 million dots (20 in light mode) is not opened for a small one: a dark sheet with its number stays.
- The numbers are pure and in `reader/page-grid.ts`: value and place on the slider, the parts of a strip, the arrows in the grid.

`reader/useChapterPages.tsx` puts all of it together for files and sites. A novel has its contents and its search instead.

When a panel over the page is closed, the keyboard goes back to where it was (`reader/keyboard-place.ts`), but not to a button that was pressed with the mouse:
the bars stay on the screen as long as one of their buttons has it.

## Tests

`tests/whereabouts.test.ts` (the rules, also with random presses), `tests/reader-pages.test.ts` (the numbers), and `tests/e2e/finding-ones-way.mjs` in the built
app. Its pages have a colour each, so a small picture can be told by it, and a clock that is put forward does the reading.
