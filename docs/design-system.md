# Design system

Every screen is put together from the same few values and parts, so a new page or a later change
looks like the rest of the app. The values live in `src/renderer/src/styles/system.css`, the shared
parts in `src/renderer/src/styles/parts.css`.

`tests/design-system.test.ts` reads every stylesheet and fails when one brings a value of its own:
a colour, a text size, a corner, a step of space or a length of movement. If a screen really needs
something new, add it to `system.css` with a name that says what it is for, then use the name.

## Rules

- **Only plates lean.** What can be pressed or chosen leans by `--lean`. Text, covers and pages stay
  straight. Tight groups (switchers, menus) keep straight plates: leaning ones would cut into each other.
- **Red is your place.** Where reading stopped, what is on, what went wrong. Never decoration, never
  the colour of a link, never what something turns into when it is pointed at (unless it removes something).
- **White is the next step.** One white button on a screen: what most people came to do.
- **Covers carry the colour.** The app itself stays black, grey and white.
- **Say what it does.** Buttons are verbs. An error says what happened and gives the way out.
- **Say no more than that.** No sentence that explains how something works, repeats its title, or reassures: "your files are only read" stands once, in Settings, Library.
  Where a fact comes from is said once, in Settings, About. What is only good to know goes into the tooltip, or nowhere.
- **One name for one thing.** A part of a work is called by `partName` everywhere (shelf, readers, menus): a webtoon has "Chapters 11–20" and no volumes.
  What somebody put in by hand "is in your library"; what came by itself was "Added". Both have a button that opens it.
- **Names keep their side.** An Arabic name inside an English line goes in `<bdi>`, or through `apart` (`shared/apart.ts`) where the line is one piece of text.
  Without it the numbers behind the name jump to its other side.
- **Escape closes what is open first**: a menu, the options, a note that asks for something. Then it leaves fullscreen, then the reader.

## Values

| For | Names |
| --- | --- |
| Colour | by purpose: `--bg`, `--surface`, `--raised`, `--edge`, `--line`; words `--text`, `--soft`, `--muted`, `--dim`; `--red`, `--leaf` (new, ready), `--gold` (waiting for you) |
| Type | `--t-small` 12, `--t-note` 13, `--t-plate` 14, `--t-body` 15, `--t-name` 17, `--t-head` 24, and the ones that follow the window: `--t-title` (a page), `--t-hero` (the work on Home), `--t-cover` (printed on a cover) |
| Weight | 400, 500, 600, 700 |
| Space | `--s1` to `--s7`: 4, 8, 12, 16, 24, 32, 48. Hairlines of 1 or 2px, and whole areas of 60px and up, are written out |
| Corners | `--r-press` 4 (what is pressed, covers), `--r-hold` 8 (cards, fields), `--r-frame` 12 (banners, dialogs), `--r-round` |
| Motion | `--quick` .15s (colour), `--move` .35s (things that shift), `--settle` .6s (pages and books), all with `--ease`. Movement that never ends, such as a loading bar, sets its own pace |

`--display` (Dela Gothic One) is for the names of pages and works only. Everything else is `--font`.

## Parts

| Part | Class | Use it for |
| --- | --- | --- |
| Plate | `.button` (white, the next step), `.reader-control` (everything else; `.small`, `.danger`) | anything that is pressed |
| Switcher | `.switcher` | one of a few short words |
| Choice | `.set-choice` | one of several that need a word of explanation |
| Switch | `.switch` | on and off |
| Field | `.field` | typing one line, with what belongs to it at its end |
| Mark | `.mark` (`.is-new`, `.is-here`) | a word on or beside a work |
| Work | `.works` > `.work` (`.is-first` = four places large) | a cover and its name; `.work-blank` stands in while there is no picture, with `.is-printed` and the whole name when none will come |
| Row | `.row` | a work in a line |
| Section | `.section`, `.section-top` | a heading, with something at its end |
| State | `.source-state` | nothing here, did not work |
| Bone | `.bone` | the shape of what is loading |
| Waiting page | `.page-waiting` | a page of the reader that is on its way: a dark sheet with its number, or why it did not come |
| Menu | `components/MenuButton.tsx`, `components/PopMenu.tsx` | a few choices at a button, or where the right mouse button was pressed: a chapter, a page of the reader. There is no other kind of menu |
| Two pages | `components/PagePeek.tsx` (`.peek`) | one page of a chapter in small, or the words of a paragraph, so that somebody sees whether it is the right one |
| Strip | `.strip` > `.panel` | choosing one of several places by its picture; `.is-add` at its end stays in view |

A work card is `components/WorkCard.tsx`; do not draw another one. A cover from a site is `components/SitePicture.tsx`,
which asks for a fitting size and stops loading when it leaves the page.

## Light mode

On a PC with little to spare the root element carries `data-light` and `styles/light.css` takes away soft shadows, filters and
movement. It works by itself for everything that uses `--quick`, `--move` and `--settle` and for every `box-shadow`; a line
drawn with `box-shadow` has to be named there to stay. Movement made in code asks `prefersReducedMotion()`, scrolling to
something takes `scrollBehavior()`. Settings calls it "For slower PCs": "light" would promise white pages.

## Home, the front page of the day
Chosen on 2026-12-24 out of three clickable designs. Two rules set everything on it:

- **What can be read now stands large; what is still ahead is a line in the list.**
- **A number to look through is a chapter that is open to its reader; a solid white one is not yet.**

| Part | Where | What to know |
|---|---|---|
| The book in front | `home/Lead.tsx` | The name is set as large as the window allows (`setName`), the picture begins just past it, and its face stands in the gap before the book. A novel, or a work that was not started, shows its closed book. |
| The wall | `home/Wall.tsx` | `wallOf` shares out the space; `sideOf` puts the number on the side where the fewest faces would be covered. Two numbers never stand side by side, also not across the two columns (`sidesOf` gets a whole row): 848 and 73 were read as 84,873, so from some book on all show their picture first. A new chapter that can be read now comes first. A name keeps its room before the place and the date do. |
| What came out | `home/home-news.ts` | Seven days, one line for each work, from sites and from folders. A press goes on from the reader's own place, so it spoils nothing. |
| The library | `library/LibraryShelf.tsx`, `components/SeriesCard.tsx` | In the order "Last read" the books share one floor, large to small. The cover goes on reading and opens at the reader's page (`home/page-inside.ts`), the name leads to the work. A cover keeps its shape between 0.55 and 0.8 (`coverShape`): slimmer is a piece of a strip. On a novel without a picture the whole name is printed, in lines and letters worked out for its cover (`printedName`). |

**Pictures** (`home/key-art.ts`): AniList's wide key art, or the cover where there is none. Works AniList was never matched with are asked for
by name, once a week, only for their picture; nothing is linked and no progress is sent. "Look up new series online" switches it off.

**Faces.** Where a face is was set by eye for seven pictures (`home/looks.ts`) and is looked for in all others, covers too, once for each, in about
6 ms (`home/faces.ts`): a window of every size goes over a small copy, plain measures say how much what it holds looks like a face (seldom colours,
skin, lines that run every way as in an eye, calm cheeks, darker hair around), and all windows vote. No model and no package. The guess is never one
answer but a few places with how much is believed of each, and `home/framing.ts` sets the picture so that as much as possible of all of them can be
seen: which side the number is on, how close the picture comes, what stands in the gap before the open book. What was seen is kept in the window's
storage; raise `EYES` in `home/key-art.ts` when pictures are looked at in another way.

On works the weights were not fitted to (61 wide pictures and 39 covers, faces marked by eye) the guess lands on a face in 82 % of the wide ones and
74 % of the covers; the busiest place, which 1.9.5 took, did in 44 % and 31 %. It misses monsters, backs of heads, masks, faces lit in one strong
colour and crowds of tiny figures. A place set by eye always comes first: add one to `BY_EYE` where a picture of somebody's library is worth it.

**Light in a number** (`home/number-light.ts`). One looks through it into the picture, so it is as dark as the picture is just there. The darkest half
of a digit decides how much of the work's own colour is laid over it, and all of what lies under the number how much brighter it gets. A number over a
bright picture keeps the light it had.

**Sizes and days** are pure functions in `home/day-page.ts`, tested in `tests/home-page.test.ts`, faces, frames and light in `tests/home-pictures.test.ts`;
the page itself in `tests/e2e/home-page.mjs`, and what its first design did not think of in `home-care.mjs`.

**Room for the book**: its foot hangs a quarter of `--lead-h` below the first part, and whatever comes next begins under it: the right column of the wall, all of it in a narrow window, or the library where there is no wall. The words beside
Resume end before its left edge (`--words-x`).

In light mode nothing moves: the black is gone at once, and covers stay closed.

## Calendar

Home's rule carries over: **a number to look through is there, a solid white one still lies ahead.** Here the number is a day.
What the sentences mean and who is asked stands in `docs/calendar.md`.

| Part | Where | What to know |
|---|---|---|
| Yours | `calendar/OwnTile.tsx` | Drawn with the picture and the cut-out number of Home's wall (`.pic`, `useArt`). The strokes are the days from the last chapter to the next, the red one is today. Without a day there is no number and the picture is whole. A work that only has a bell is drawn the same and opens the dialog. |
| A day | `calendar/DayRow.tsx`, `calendar/row-plan.ts` | The foot of the number and the feet of all covers share one floor, large to small: the reader's own first, then what an official page says, then what is only probable. `rowOf` makes the covers a little smaller before one hides behind "+1". Under the floor everything has the same height (`--under`). |
| A work | `calendar/WorkDetails.tsx` | The same large over the results of a search and in the dialog of a pressed cover. |
| The bell | `calendar/RemindButton.tsx` | On the corner of a picture, or a plate with words. White while it is on. On covers it shows under the mouse. It is a switch called "Remind me of ..." whether it is on or off. |

A sentence is made in one place, `shared/calendar/when.ts`: `text` is the whole of it, `short` what is left to say under the name of its day.
"Next" on Home is what its reader opens next, so Home says "New chapter on Sunday 3 January".
