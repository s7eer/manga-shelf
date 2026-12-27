# Design system

Every screen is put together from the same few values and parts, so a new page or a later change
looks like the rest of the app. The values live in `src/renderer/src/styles/system.css`, the shared
parts in `src/renderer/src/styles/parts.css`.

`tests/design-system.test.ts` reads every stylesheet and fails when one brings a value of its own:
a colour, a text size, a corner, a step of space or a length of movement. If a screen really needs
something new, add it to `system.css` with a name that says what it is for, then use the name.

## The mark

Chapters as leaning strips: read ones, the line where the reader is, in the colour of the place, and what comes after it. In the app it is `components/AppMark.tsx`, in the colours of the
app and without a plate. The icon of Windows is drawn from `build/icon.svg` (with a dark plate for light task bars), and from `build/icon-small.svg` for 24 pixels
and less, where fewer and broader strips stay clear. After a change run `node scripts/make-icon.mjs`; `tests/app-mark.test.ts` keeps app and icon the same.

## Rules

- **Only plates lean.** What can be pressed or chosen leans by `--lean`. Text, covers and pages stay
  straight. Tight groups (switchers, menus) keep straight plates: leaning ones would cut into each other.
- **One colour is your place** (`--accent`, red in Ink). Where reading stopped, what is on, the line in the mark of the app. Never decoration, never
  the colour of a link, never what something turns into when it is pointed at.
- **Red is what went wrong** (`--red`), in every design and beside every chosen colour, and what removes something.
- **White is the next step.** One white button on a screen: what most people came to do. On a light ground it is black.
- **Covers carry the colour.** The app itself is its ground, its words and one colour.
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
| Colour | by purpose: `--bg`, `--surface`, `--raised`, `--edge`, `--line`; words `--text`, `--soft`, `--muted`, `--dim`; `--accent` (your place), `--red` (what went wrong), `--leaf` (new, ready), `--gold` (waiting for you, and the flag of the anime) |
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
| Stroke at a bubble | `.mend-mark`: `translate/MendMarks.tsx` | which bubble the menu speaks of, and which ones are being mended: it moves while one is, and is paler while one waits |
| Menu | `components/MenuButton.tsx`, `components/PopMenu.tsx` | a few choices at a button, or where the right mouse button was pressed: a chapter, a page of the reader, a field or marked words (`components/TextMenu.tsx`). There is no other kind of menu |
| Pick | `.pick` | one word out of a few on a line of its own, without a frame: kinds, languages, the order of the wall |
| Two pages | `components/PagePeek.tsx` (`.peek`) | one page of a chapter in small, or the words of a paragraph, so that somebody sees whether it is the right one |
| Way back | `.way-back`: `reader/WayBackButton.tsx`, and a plate on the page of a work | a red point and "Back to chapter 818, page 4": to where reading stopped, only while somebody is somewhere else ([places.md](places.md)) |
| Small pages | `.mini`: `reader/SliderCard.tsx`, `reader/AllPages.tsx` | pages of the reader in small: over its slider, and all of them over its bar. The open one is red |

A work card is `components/WorkCard.tsx`; do not draw another one. A cover from a site is `components/SitePicture.tsx`,
which asks for a fitting size and stops loading when it leaves the page.

## Designs

A design is a ground and one colour: a line in `DESIGNS` (`shared/look/designs.ts`), and a ground of its own in `GROUNDS` if none of those fits. `paletteOf` (`palette.ts`) works out
every value from the two. The values of Ink stand in `system.css`; `state/look.ts` lays a stylesheet with those of the design that is on over them, at once and without a reload.
`tests/look.test.ts` measures every design with about 150 colours, from yellow to black.

| Name | For | Stands out by |
|---|---|---|
| `--accent` | a mark or a line | 3 : 1 from `--bg`, `--surface` and `--raised` |
| `--accent-plate` with `--on-accent` | words on the colour | 4.5 : 1 |
| `--accent-soft` | the colour as words | 4.5 : 1, on `--accent-deep` too |
| `--accent-edge`, `--accent-deep` | a border, and a tinted ground | |

- **What was chosen** is `settings.look` (`shared/look/choice.ts`) and comes along in a backup. The colour is the design's own, one of eight, the person's, the accent colour of Windows, or the
  main colour of the picture on Home (`home/work-colour.ts`). A design is put on with its own colour, as its small picture shows it. "Same as Windows" has one design for light and one for dark.
- **No flash.** `main/look.ts` gives the window its ground before the page is there, and until `data-look` is set the page is transparent. `tests/e2e/look.mjs` looks at every picture the window draws.
- **What is read lies on black.** `.reader-viewport` has the values of Ink in every design, with the chosen colour as it can be read there (`paletteAround`). Bars, panels and dialogs follow the design. The papers of a novel are its own.
- **Over a picture** nothing follows the design: `--over` under words, `--white` for them, `--fold` for the shade of a page.
- **A light ground** sets `data-ground="light"`. `styles/look.css` has what needs more than other values there: a hairline around pictures, since a white cover has no edge on white, and what steps back gets pale instead of dark.
- A contrast theme of Windows comes before every design: none is put on then.

### A design of one's own

"Make it mine" copies the design that is on. Settings show its parts only then. What is kept is what somebody chose (`shared/look/own-design.ts`), never what follows from it: every part but the ground is "Auto" until it is touched, and
`worked-out.ts` works it out from the others. A copy nobody has touched is the design it came from, value by value.

- **Everything can be read.** Between a very dark and a clearly light ground there is no place for quiet words, red and green at once, so a ground in between goes to the nearer side, and all else is moved on it until it stands out
  by 4.5 : 1 or 3 : 1. The choice is kept as it was; the field shows what came of it, and one line says so. `tests/look-own.test.ts` goes through all parts with extreme colours.
- **Two colours** (`--flow`) stand still behind the page and lean as everything does. `--bg` is the middle of them. What hides something in the colour of the page has to take the flow itself (`styles/look.css`, `data-flow`); on Home the
  piece that runs into a picture is left out.
- **Numbers in pictures** get one more layer (`--number-veil`) where the ground is not nearly black or white, or one colour (`data-numbers`).
- **What cannot be changed:** red for a fault, the lean, the letters, where things stand, pages and covers.
- **As text** a design is one line of names and colours (`lineOf`, `fromLine`). The main process reads it off the clipboard and hands on a design or nothing. One word it does not know, and the line is none.
- Twelve at most. They lie in `settings.look.mine`; out of a backup come those that are not here (`joinLooks`).

## Contrast themes of Windows

Windows then paints every surface in one colour. What tells something by a surface alone (what is chosen, where one is) needs a
line in `styles/contrast.css`, with the colours of the theme (`Highlight`, `HighlightText`). Seen with `page.emulateMedia({ forcedColors: 'active' })`.

## Light mode

On a PC with little to spare the root element carries `data-light` and `styles/light.css` takes away soft shadows, filters and
movement. It works by itself for everything that uses `--quick`, `--move` and `--settle` and for every `box-shadow`; a line
drawn with `box-shadow` has to be named there to stay. Movement made in code asks `prefersReducedMotion()`, scrolling to
something takes `scrollBehavior()`. Settings calls it "For slower PCs": "light" would promise white pages.

What is far from the screen is not laid out (`content-visibility: auto` on the library and the days of the calendar), and its height is only guessed until it was seen. Whoever restores a place on a
page that was drawn anew calls `goBackTo` (`state/whole-page.ts`); a new long list with that rule needs its line for `:root[data-whole]`.

## Home, the front page of the day
Two rules set everything on it:

- **What can be read now stands large; what is still ahead is a line in the list.**
- **A number to look through is a chapter that is open to its reader; a solid white one is not yet.**

| Part | Where | What to know |
|---|---|---|
| Before the first work | `home/Welcome.tsx`, `drawn/ink.ts` | An open book that is not printed yet, before a town in black and white. Files can be dropped anywhere on the window, and the white button is for them. A site and a backup stand under it, for whoever has none. Nothing else is on the page, so it does not scroll. |
| The book in front | `home/Lead.tsx` | The name is set as large as the window allows (`setName`), the picture begins just past it, and its face stands in the gap before the book. A novel, or a work that was not started, shows its closed book. |
| The wall | `home/Wall.tsx` | `wallOf` shares out the space; `sideOf` puts the number on the side where the fewest faces would be covered. Two numbers never stand side by side, also not across the two columns (`sidesOf` gets a whole row): 848 and 73 were read as 84,873, so from some book on all show their picture first. A new chapter that can be read now comes first. A name keeps its room before the place and the date do. |
| What came out | `home/home-news.ts` | Seven days, one line for each work, from sites and from folders. A press goes on from the reader's own place, so it spoils nothing. |
| The library | `library/LibraryShelf.tsx`, `components/SeriesCard.tsx` | In the order "Last read" the books share one floor, large to small. The cover goes on reading and opens at the reader's page (`home/page-inside.ts`), the name leads to the work. A cover keeps its shape between 0.55 and 0.8 (`coverShape`): slimmer is a piece of a strip. On a novel without a picture the whole name is printed, in lines and letters worked out for its cover (`printedName`). |

**Pictures** (`home/key-art.ts`): AniList's wide key art, or the cover where there is none. Works AniList was never matched with are asked for
by name, once a week, only for their picture; nothing is linked and no progress is sent. "Look up new series online" switches it off.

**Faces.** Where a face is was set by eye for seventeen pictures (`home/looks.ts`) and is looked for in all others, covers too, once for each, in about
6 ms (`home/faces.ts`): a window of every size goes over a small copy, plain measures say how much what it holds looks like a face (seldom colours,
skin, lines that run every way as in an eye, calm cheeks, darker hair around), and all windows vote. No model and no package. The guess is never one
answer but a few places with how much is believed of each, and `home/framing.ts` sets the picture so that as much as possible of all of them can be
seen: which side the number is on, how close the picture comes, what stands in the gap before the open book. What was seen is kept in the window's
storage; raise `EYES` in `home/key-art.ts` when pictures are looked at in another way.

On works the weights were not fitted to (61 wide pictures and 39 covers, faces marked by eye) the guess lands on a face in 82 % of the wide ones and
74 % of the covers; the busiest place, which 1.9.5 took, did in 44 % and 31 %. It misses monsters, backs of heads, masks, faces lit in one strong
colour and crowds of tiny figures. A place set by eye (`BY_EYE`) always comes first.

**Light in a number** (`home/number-light.ts`). One looks through it into the picture, so it is as dark as the picture is just there. The darkest half
of a digit decides how much of the work's own colour is laid over it, and all of what lies under the number how much brighter it gets. A number over a
bright picture keeps the light it had. On a light ground it is turned around (`sink`, `burn`): a number gets as much shade as it needs to stand out by 3 : 1.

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

## Sites

One page for all sites and for any one of them: what is new for its reader, and under it a wall of everybody's works by days. What is gathered, what
counts as new and how well known a work is stands in `docs/feed.md`.

| Part | Where | What to know |
|---|---|---|
| Before the first site | `sites/FirstSite.tsx`, `sites/first-site-words.ts`, `drawn/` | One field for an address, and five drawings in black and white. No site is named or suggested. While an address is worked out each drawing is one step and lights up when it is done; where it stops stands the red line, and the heading says why. The newest works of the site take the place of the drawings, and only then is it added. All headings have one size, so nothing jumps between two steps. In a narrow window nothing stands under the slices. |
| The page as it stands | `sites/useWall.ts`, `sites/wall-days.ts` | It is laid out once for each opening and each choice, and then nothing on it moves. What comes later goes below what was drawn (`goOn`), or waits for "New series" and the next visit. A day that is drawn to its end goes on in rows of its own under itself when further pages of the sites bring more of it; what they bring for the days above is no news, and stands there at the next visit. Back finds it as it was left. Until the sites have answered every place is drawn, and nobody is waited for longer than nine seconds. |
| The first row | `sites/SinceRow.tsx`, `sites/first-row.ts`, `sites/own-works.ts` | New chapters of the reader's own works, the red line, what they are in the middle of. The best known works of the last days fill it up, and always stand before the line where nothing of the reader's own does. As on Home a press goes on from the reader's own place, and the name leads to the page of the work. |
| The wall | `sites/Wall.tsx`, `sites/strip-of.ts` | Days by `time`, inside a day by `fame`. What nobody has marked, read or put among the most read waits behind one plate at the end of its day; of one site alone, and of novels, nothing does. "Today" stands alone once eight known works have come. What was there at the last visit is one group behind the red line. A row is drawn when it comes near, and further pages of the sites are asked for by itself. When a few of them bring no full row, what is here is shown to its end, with "Show more" under it. |
| What is chosen | `sites/site-choice.ts`, `sites/SitesBar.tsx` | The last press wins: what does not go with it gives way, so no press leads to an empty page. It is kept, and a site that is gone leaves it. |
| The sheet of sites | `sites/SitesSheet.tsx`, `sites/sheet-plan.ts`, `sites/site-art.ts` | In colour is what the page shows. The first press on a site means it alone, the next ones add a site or take it out; the name of a language stands for all of its sites. A few sites have large slices, and the sheet is only as wide as they need. With more sites it gets wider and its slices lower, so that it does not scroll. At its foot one's own sites are saved as a file, and a file with sites is opened. |
| Adding | `components/AddSiteDialog.tsx`, `sites/ListedSites.tsx`, `sites/KeptLists.tsx` | One field for the address of a site and of a list. A list is shown before anything of it counts, and nothing in it is ticked. Only its rows scroll: where it is from and the button stay in sight, and the button says what a press does ("Add 2, change 1"). How it goes with each site stands in its row. When all went well the dialog closes, and the page shows the new sites. |
| Sites that are missing | `sites/SitesLeft.tsx`, `sites/missing.ts` | Works can come along without their site: from a version that had sites of its own, or from another computer. A notice says it once and leads to adding them, all at once, in the dialog for lists. The sheet, the page of such a work and the reader lead there as well. One that gives nothing where it was can be given another address, or come out of a list. |
| News of a kept list | `sites/SitesBar.tsx`, `sites/ListOffer.tsx` | A gold point on the plate and a word at "Add", until somebody has looked. Never a notice, and nothing changes by itself. |
| One site | `sites/SiteFinds.tsx`, `sites/SiteTrouble.tsx` | Chosen alone, the field searches there and the time stands under a work instead of a name that would be the same everywhere. The page says when it does not answer, keeps programs out or has moved. |
| When somebody was here | `sites/visit.ts` | More than half an hour away is another visit. The page counts as looked at while the mouse or the keys move, so one that is left open over night still has its line in the morning. |

A wide picture that comes later is not put into a strip that stands: it is there at the next visit. The whole page in all its states: `node tests/e2e/sites-wall.mjs`.
## The page of a work in the library

The name stands as large as the window allows, and under it is everything there is to choose from: the volumes as whole covers, the ruler of all chapters, the
chapters of one volume. **The white button always leads to where reading goes on**, whichever volume is chosen; only a work that was not begun, or was read to its
end, begins with the chosen one.

| Part | Where | What to know |
|---|---|---|
| The head | `volumes/WorkHead.tsx`, `site-work/name-lines.ts`, `name-measure.ts` | The story and the buttons stand beside a name of one line, else under it. The name leaves so much room that the buttons stay in one row (`PLATES`). A larger window has larger letters. The page measures itself once (`useRoom`). |
| The story | `components/SeriesAbout.tsx`, `state/site-stories.ts` | Three lines. "More" opens all of it, with what AniList knows. What a site says of a work is kept, so that it is there at once the next time. Until its first answer its place is held, and it stays free while the page is open when there is nothing to tell. |
| The shelf | `components/VolumeShelf.tsx`, `volumes/shelf-plan.ts` | Every place is worked out before a cover is there, out of the shapes that were seen before or stand in the first bytes of a file (`cover-shapes.ts`), and stays while the page is open. Left and right go from cover to cover, Enter chooses. |
| Parts without a book | `volumes/printed-number.ts` | A site has one picture for the whole work: it stands on the chosen part, and one looks through the numbers of the others into it. A volume shows its own number and its chapters under it, a few chapters no book holds the first of them. |
| One volume | `volumes/OnlyCover.tsx` | No shelf: its cover stands beside the name, higher than one on a shelf. A work of one file has no list of chapters either: the white button and the dots have all there is to it. |
| The chapters | `components/VolumeChapters.tsx`, `volumes/chapter-plate.ts` | A plate for each, its number large, and at most ten in a row: a part of ten chapters fills it in every window. The one that comes next has the red line. A novel has rows instead (`novel/ChapterSections.tsx`), which begin near the place of its reader. They take a good half of the page, and what else belongs to the novel stands beside them. A chapter of a book is called by the number in its name (`calledNumber`), never by its place in the row. |
| Where else it is | `volumes/Elsewhere.tsx`, `site-work/WhereElse.tsx` | The same lines as on the page of a site, for a work that is read on one. What the sites have is kept, so they are asked once in a while and not at every visit. A press asks whether to read it there from now on, and the page stays open. |
| Everything else | the dots beside the buttons, and those of the volume | Settings and the page on the site; a cover of one's own, marks, enlarging. |

The names of chapters further on than the next one are covered until one points at them: they can tell too much.

## Strips and the ruler

Works stand in rows as leaning strips of their pictures, and the chapters of a work are a striped bar. These parts (`src/renderer/src/strips/`) know nothing of sites or
the library: whoever uses them says in plain words and numbers what is there. `node tests/e2e/strips.mjs` draws them in all their states into `.tmp/shots/strips-*.png`.

| Part | Where | What to know |
|---|---|---|
| A row | `LeanStrip.tsx` | `tall` is the first row of a page, `low` a row of the wall, `few` what is opened under one. Its height follows from the window alone, so nothing moves when a picture comes. Pointed at, a strip opens as far as its picture goes, over its neighbours but never over the red line. It opens where the mouse rests (`pointed.ts`, `data-pointed`), not while the page scrolls under it. |
| How rows are filled | `strip-rows.ts` | `rowPlan` gives the widths of one row. A first row that has no room for its strips goes on past the edge of the window instead of making them thin. `wallRows` puts groups, such as days, into rows: the first work of a group is the best known one and stands nearly twice as wide, works few know fill the last row, and the rest of them wait behind one plate. |
| The picture in a strip | `strip-picture.ts`, `look-once.ts` | A picture is looked at once, as on Home (`home/faces.ts`, `home/looks.ts`), and what was seen is kept. It fills the strip and goes on behind the number, set so that as much as possible of its faces shows. Key art is taken where a strip is large, a cover everywhere else. Only rows near the screen ask for pictures, and give them back when they are far away again (`useNear.ts`). |
| A number cut out | `CutNumber.tsx`, `cut-number.ts` | One looks through it into the picture. Its light is worked out from what lies under it, so its darkest corner stands out from the black by at least 3 : 1, and its lightest one from a light page. It is grey without a picture, and for what was there before. |
| The red line | `RedLine.tsx` | "You were here". Upright between strips or books, or `across` a list. Its words stand on a page once; the second line stands alone. |
| The ruler | `ChapterRuler.tsx`, `chapter-ruler.ts`, `stroke-words.ts` | Bright is what was read, dim what lies ahead, an outline what is missing. A stroke is one chapter, or a few where a work has many (below). Half a stroke means that some of its chapters are missing, in a `line` a slimmer one: a single one never vanishes. When another site turns out to have more chapters, the picture glides to its new place. `large` holds the key art of the work, `bar` belongs over its volumes, `line` is one site among others. |

**A wall of covers stays light.** It can hold hundreds of covers, and is scrolled on screens that draw up to 240 times a second. So that this costs little:

- A cover is opened once, beside the window (`look-at.ts`, `look-worker.ts`). What is seen in it is kept, and with it a copy of 240 px, which strips show from then on. On a
  screen of twice the density, and where a strip is wide, it is the one of 480 px (`forWidth` in `state/web-image.ts`).
- Nothing opens, fades in or changes its colour while the page scrolls (`state/page-moves.ts`). Pictures that come meanwhile are shown a few at a time.
- No rule asks with `:has()` what is inside the whole page: `html:has(...)` may set something on `html` itself, but nothing below it, and `.shell` has classes instead.
  Otherwise every strip that comes has all others worked out anew.

**A stroke of the ruler is always the same number of whole chapters:** 1, 2, 5, 10, 20, 50 or 100, the smallest with which a stroke and its gap are at least 7 px wide
(`rulingOf`; 200, 500 and 1000 are there for thousands of chapters in a narrow line). The last stroke may hold fewer. 1855 px have room for one stroke a chapter up to 265,
for two up to 530, for five up to 1325. The strokes are equally wide and fill the ruler, so five chapters are five slices of the picture, and rulers of the same width and the
same number of chapters have their strokes below each other. While a window is resized the strokes grow evenly, and their number changes only at these limits.

- From 40 px on (`BROAD`) the red line stands inside its slice, where the reader is in the chapter, and cuts it into bright and dim. In thinner ones it stands in a gap, before a
  chapter that was only begun. The gap grows with the strokes, from 2 to 6 px.
- Pointed at, a stroke of 20 px or more shows its picture as if it was read and has a white edge; nothing lies over it. A thinner one is white.
- A stroke of several chapters says all of them, "Chapters 541 to 545". A press leads to the first one that is here, or to the first unread one where others of it were read.
  One that has a flag stands for the chapter of the flag. The arrow keys go by single chapters.

A page measures itself once, with `useRoom`, and hands the room to every row:

```tsx
const [ref, room] = useRoom<HTMLDivElement>()
const rows = useMemo(() => wallRows([{ key: 'today', name: 'Today', known, rest, count: 48 }], room, { more: true }), [known, rest, room])
return <div ref={ref}>{rows.map(({ key, slots }) => <LeanStrip key={key} slots={slots} room={room} onOpen={open} />)}</div>
```

- `ref` belongs on an element that reaches from the first strip to the edge of the window. Its page needs `overflow-x: clip`, and `--in`, the distance from the rail, for a first row that is scrolled.
- The key of a work is the focus key of its strip as well, for coming back to it.
- A first row is given as `slots`. The first work of the reader's own weighs 2.1, the second 1.5, the third 1.15, all others 1.08.
- `even` lets the picture of a work without a number go on to where a number would end, so that all names of a row begin on one line. For rows in which many have none, as in a search.
- `more` says that other works follow later. A last row that is not full waits for them, and the rows that stand stay as they are. `later` on a row draws its strips
  only once it comes near, `onDrawn` tells that they are. `fills` of a group keeps the free places of its last row for works that are on their way.
- A volume of the ruler with `isPart` is a few chapters no book holds: it is called by the first of them, "Chapter 1", "11", "21".
- `chaptersOf([[1, 15], [17, 26]], { last: 327 })` makes the chapters of a ruler out of numbers, `placeAt(chapters, 26)` a place in them, `hereWords` and `missingWords` say them in words. `onPick` gives the index of a chapter, also of one that is not here.

## The flag

Where the anime of a work stops stands a small flag: a thin leaning pole and a cloth in `--gold` with black words. Red is the reader's own place, so the flag is told by its
shape and its word as well as by its colour. Nothing explains it, and a work without an anime has no word about one. Where an anime ends and in which chapter of a list that is
stands in [anime-stops.md](anime-stops.md); the parts in `src/renderer/src/anime/` draw it. `node tests/e2e/anime-flag.mjs` goes through all of them.

| Where | Part | What to know |
|---|---|---|
| On the ruler | `flagsFor` in `anime/anime-marks.ts`, and `flagsOn` in `strips/chapter-ruler.ts` | In the space behind the chapter, higher than the red line, and beside it where both belong there. The cloth flies back where it would leave the ruler. Small strokes are the seasons before; pointed at, each says its name. A press leads to the chapter. Where the anime goes on, or stops at a chapter the list does not have, the last season that is known has a dark cloth. |
| In a list | `AnimeLine`, `PlateFlag` | A gold line as high as the red one, or a flag in the space between two plates, which says as much as has room on its plate. Behind an earlier season both are quieter. |
| Over a page | `PageFlag`, `flagOver` | At the side where the page ends as it is read, on the page the anime ends on, or on the last one where nobody knows it. In the black over the page where there is enough, else it hangs over the edge and covers 40 px at most. It takes no press and moves nothing, goes down under the controls while they are there, and turns over with its leaf (`reader/FlipLeaf.tsx`). |
| Read downwards | `animeInStrip` | Over the page the anime ends on. Where nobody knows the page it is the line between two chapters, and in a strip always: its pieces are no printed pages. |
| On the card behind the last page | `AnimeNote` | In words. `drawEndCard` in `reader/layout.ts` draws the same for a leaf that turns. |
| "After the anime, chapter 182" | `AfterAnime`, `afterAnime` | A quiet plate beside the white button, for whoever has not read so far. It gets shorter where that keeps all plates in one row. Where it does not, these two stand together and the others under them. |

**What is known late moves nothing.** The flag itself comes whenever it is known. The line in a list and the plate would push others aside: they are there when it was known as soon
as the page was (`useFromTheStart`), else at the next visit, or once somebody changes the list.

## What a search found

The work that fits best is set like the book in front on Home, with its book closed. Under it stands, by language, which chapters each site has, and then the others as strips.
`node tests/e2e/search-sites.mjs` draws all states into `.tmp/shots/search-*.png`.

| Part | Where | What to know |
|---|---|---|
| The head | `sites/FoundHead.tsx` | On how many sites the work is, and a stroke for each site: tall and white has it, dark has it not, red did not answer, an outline is still being asked. It shrinks beside the field and never moves it. |
| The spread | `sites/FoundSpread.tsx`, `sites/found-spread.ts` | The picture is as high as the words, so both end on one line. A face stands in the gap before the book, and the picture comes closer, up to 1.5 times, where the book would cut it in half. Without key art the cover stands behind its own book. In a narrow window the name has the whole width and the picture stands beside what is under it, so that where to read the work is on the first screen. A large window makes name and picture larger. |
| The book | `sites/useCover.ts` | Sites have covers in every size. One that is too small for the book gives way to a sharper one, AniList's first, and never to one that is hardly wider. |
| The buttons | `choicesOf` in `sites/chapters-there.ts` | A reader chooses a language, not a site. Arabic comes first, and white is the first one that has the beginning. Who reads the work already goes on where they stopped. |
| A site | `sites/SiteLine.tsx`, `sites/FoundPlaces.tsx` | One low line: name, ruler, and what it has in words. Another language than the one above the lines stands under the name. All sites share one ruler, up to the last chapter anywhere. Of more than eight in one language the last ones stand behind one line. "All" is only said once two sites agree on the last chapter, or every site has answered. |
| What stands where | `sites/found-order.ts`, `state/search-page.ts` | See below. |

**It stands still.** Sites answer within seconds of each other, and one may hang.
- The best work is shown once it is clear: it is the very name on two sites, or nothing better has come for a moment. Later only the very name that was typed takes its place.
- The others appear when most sites have answered. From then on what comes late goes behind the rest, and a line keeps its room when its site turns out to have nothing.
- The lines of a language stand as they came, and glide once into order: the fullest first. What somebody points at does not move at all.
- The place of the story stays where nobody has one, or the name would drop.
- What stands where is kept while a work is looked at: coming back, the page is as it was left.
## The page of a work on a site

`views/SourceMangaView.tsx` puts it together; what each part shows is worked out in `site-work/`, without React where that is possible. Three rules set everything on it:

- **The ruler and the list are one line.** `lineOf` puts the chapters of the site in the order they are read, with the ones it lacks in between, up to the last one that
  any site has. The ruler draws that line and the list walks along it, so a press on the ruler leads to that chapter in the list, also to a missing one: its row says who has it.
- **Nothing that is looked at moves.** What comes late stands at the end or waits for the next visit. The page takes its shape once: with a wide picture the ruler is large and the name
  has the line to itself, without one the cover stands at the end and the ruler is low. AniList is asked at the same time as the site, and the page waits about a second for it before it decides
  (`useWorkFacts.ts`). From then on the name stands, with a place for everything that is still on its way (`WorkBones.tsx`). Whoever opens the page hands on what the list says of the work:
  `navigate({ name: 'source-manga', sourceId, url, listed: { title, thumbnail, kind } })`. Without that the name comes with the site.
- **No name of a chapter ahead is told.** It is covered until somebody points at it or goes there with the keyboard, also while its site is silent. The ruler says numbers only.

| Part | Where | What to know |
|---|---|---|
| The name | `name-lines.ts`, `WorkHead.tsx` | As large as the page is wide, in up to three lines that break where a reader pauses. A short one has everything else beside it. It grows with a large window. A cover stands whole, in a place of its own shape as soon as it was seen in a list. |
| Who reads it | `useReading.ts` | Where the reader is: on this page, or on the page of another site, whose place is then shown in the chapters of this one (`standingFrom`). |
| The white button | `WhiteButton.tsx` | On with the next chapter. Where that cannot be read here (the site is silent, or stopped while others go on), it leads to the site that has it: `bestFor` takes the same language first. |
| The list | `chapter-rows.ts`, `WorkChapters.tsx`, `ChapterRows.tsx` | Three chapters that were read, the red line, the next one on a plate, and what follows. The ruler is filled up to the place; a row has its tick only where the library has one, so that it can be taken away. "Find a chapter" and "All 165" open the whole list with a search, in blocks of fifty that are only drawn near the screen. Whoever comes back to the page finds the list as they left it; opened anew it begins at their place. |
| Where else it is | `WhereElse.tsx`, `places.ts`, `state/work-places.ts` | One line for each site, all on the scale of the whole work. What a site has is kept in a few numbers. Sites are asked when the page is calm, five at a time, at most three questions and one page each, and nobody again before half a day, or three days where a site does not have it. |
| To another site | `useOtherSite.tsx` | What is read or followed goes along when somebody says so in the question (`MoveDialog.tsx`). Anything else is only opened there. |
| More like this | `LikeThis.tsx` | What AniList's readers also liked, as one row of strips: only works that many know and like (`isGoodAlike`), nothing explicit. |

The page of a work is kept while the window is open (`state/work-pages.ts`), so coming back from the reader finds it as it was in the first frame. Its suite is
`tests/e2e/site-work.mjs`, with sites and an AniList of its own (`site-work-sites.mjs`).
