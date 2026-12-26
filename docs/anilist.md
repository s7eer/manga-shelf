# AniList: which entry a work is

`shared/anilist.ts` has the rules, `main/anilist.ts` asks and keeps what it found for a week (an answer that found nothing, for a day), `components/AniListPicker.tsx` lets the person choose.

## What it is asked
The name without what programs and people write around it (`bareTitle`): "[Lamp Scans] One Piece", "Monster (1994)", "Naruto v01-v72 (2003-2015) (Digital)". Nobody online knows a work by such a name.
ComicVine, Wikipedia and one's own sites are asked the same way (`lookupTitle`). When nothing is found, the name as it is, and the name of the folder.

## Names in other letters
AniList, ComicVine and the English Wikipedia know hardly a work by its Arabic name. Some sites list names in many languages, Arabic ones among them, and the entry at AniList. So a title
with nothing but other letters in it (`shared/names-online.ts`) is looked for first at those of one's own sites that know every name (`everyName` in a [recipe](recipes.md)), by exactly that name (`VolumeLookup.latinName`).
Before that a Latin name the work has itself is taken: beside the Arabic one, "also known as", in its address, at AniList, or its folder (`lookupTitle`). Where nobody knows it, "Name online" in the review takes one that is typed and keeps it as "also known as", so the work is found by it the next time; the field of the picker takes a name to search by, and the chosen entry's own names count after that.

## Several works of one name
Five works are called "Orange", nine "Happiness". A name that is the same proves nothing then (`pickAniListMedia`):
- An entry with far fewer chapters than there are here is another work.
- The rest are ordered by how likely somebody means them: every doubling of its readers counts one, its very title three, one of its other names two, the same length up to five, the year behind the name five.
- It is taken without asking only when it leads by three, and is well known, as long as what is here, or of that year. Otherwise the person is asked. A work that is alone under its name is taken however few know it.

`tests/fixtures/anilist-names.json` holds what AniList really answered on 24 December 2026, with the readers of each entry; the weights were fitted to that.

## Choosing
- All entries are offered, the likeliest first, with their authors, also beside one that was taken: it can be the wrong one. Another name can be typed, or the address of the entry pasted.
- What was chosen by hand is never looked for by its name again: "Refresh info" asks for that entry by its number.
- The cover of the wrong entry goes with it. Nobody writes down where a cover came from, but its file name holds a sign of the picture, and that is compared. A cover the person chose stays.
- "Don't sync my progress for this series" belongs to the work and stays. What was already written into the list on AniList for the wrong entry is not taken back, because the app cannot know whether it stood there before: a notice says so.

Names are compared by `normalizeTitle`, which keeps the letters of a title that is not Latin: without them every Arabic title is the same empty one, and shares its answers with all others.

Tests: `anilist`, `anilist-names`, `tests/e2e/anilist.mjs`, `tests/e2e/anilist-names.mjs`.
