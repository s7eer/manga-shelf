# Lists of sites

A list of sites is a small file. It says where sites are and how they are read, and nothing in it runs. Anybody can write one, keep it for themselves or put it
on the web. The app has no list of its own and suggests none: it opens the ones that a person chooses.

**Sites**, the plate at the top right:

- **Add** takes the address of a list, or of a site. **Open a site list…** takes a file.
- **Save my sites…** writes such a file from one's own sites.

## The shortest way to a list

Add the sites in the app, then press **Save my sites…**. The file has everything the app found out about them. Change it with any text editor.

## The form

This is a whole list:

```json
{
  "version": 1,
  "sites": [
    { "baseUrl": "https://paper-moon.example" }
  ]
}
```

The app works out how the site is read, as when somebody types its address. A list can also say it. Then a site is added sooner, and so is one that the app cannot
work out alone:

```json
{
  "version": 1,
  "name": "Quiet corner",
  "made": "2026-12-26",
  "sites": [
    {
      "id": "custom:paper-moon.example",
      "name": "Paper Moon",
      "language": "en",
      "baseUrl": "https://www.new-moon.example",
      "pictures": ["cdn.example"],
      "recipe": { "render": [], "works": "manga/*", "list": "/manga/?page={n}&order=update", "search": "/?s={q}" }
    }
  ],
  "gone": ["old-lamp.example"]
}
```

| Field | What it says |
| --- | --- |
| `version` | Always 1. |
| `name` | What the list is called. Without it the app shows where it lies. |
| `made` | The day of the last change, for people. The app does not go by it. |
| `sites` | The sites, in the order in which they are shown. |
| `gone` | Sites that have closed for good, each by its host or its `id`. |

And for each site:

| Field | What it says |
| --- | --- |
| `baseUrl` | **Needed.** Where the site is: `https://` and the name, nothing behind it. With or without `www.`, exactly as the links on its own pages have it, because the app knows a work by its address. |
| `id` | `custom:` and the host the site had **first**, or a short word of small letters, digits and `-`. It stays the same for good: works that people follow hang on it. Without it the host of `baseUrl` counts, so only a site that has moved needs one. |
| `name` | What the site is called, at most 60 letters. |
| `language` | `ar`, `en`, or `multi` for both. |
| `pictures` | More hosts its pictures lie on. Only needed when they do not come: the app learns most of them from the pages of the site. |
| `recipe` | How it is read, see below. |

### A recipe

It says where the site has what. All of it has to be there: what a recipe leaves out, the app does not look for.

| Field | What it says |
| --- | --- |
| `works` | **Needed.** What the addresses of works look like: `manga/*`, or `series/#/*` with a number in between. |
| `list` | The list of all works, the newest first, with `{n}` for the page. `null` when only the start page shows works. |
| `search` | The search, with `{q}` for the words. `null` when there is none that works. |
| `render` | The pages (`list`, `search`, `work`, `chapter`) that stay empty until the scripts of the site run. They are slow: only when there is no other way. |
| `novels` | `true` when its chapters are text. |
| `popular`, `more` | `{ "at": "/top" }`: what is read most, and a list that says more about the newest works than `list` does. |

The other fields, for sites that need more, are in [Recipes](recipes.md).

**Every address in a recipe belongs to the site.** It begins with `/`, or with `https://` and the host of the site or a name below it (`https://api.paper-moon.example/…`).
One that leads to anybody else is left out, or they would hear what is looked for. Only `coverAt`, and what else says where pictures lie, can lead to a host under `pictures`.
A key, a session or a sign-in in an address makes it useless for others, so such an address is left out as well.

## When a site moves

Change `baseUrl` and keep the `id`. If the entry had no `id`, give it one with the old host. Then everything that people follow, read and saved there goes along.
A new entry without the old `id` is another site.

Entries can stay for as long as somebody may have the old address. Put a site under `gone` only when it has closed for good.

## What the app does with a list

- **It shows what is in it first.** Nobody is asked but the address of the list, and nothing is ticked. A site one has already stands under "Already yours". What the
  list says otherwise of such a site comes first: "New address", "Read in another way", "Has closed".
- **It takes only what is ticked**, and checks each site as if its address had been typed: its works, a work and a chapter have to open. A site that asks for proof that
  one is human, does not allow apps or is mostly adult series is not added, whatever a list says.
- **`robots.txt` counts.** Works that a site lists at an address it closes to programs are not asked for there, nor is a search, and a site that closes everything is not added
  (`src/main/sources/closed-lists.ts`).
- **A site one has is changed only when one says so.** It keeps its id and its name, and whatever the list says nothing of. Where the list has another address and another way to read
  it, the row says both. If the new address does not work, everything stays as it was.
- **It believes nothing.** Only `https`, only public names, checked as in "Add a site" and by the address guard (`docs/library-safety.md`). An entry that is wrong is left
  out, and the rest counts: "2 items cannot be used" names each with its reason. Of two entries for one site the first one is used.
- **It has limits:** 512 KB, 300 sites, 20 hosts for the pictures of each.

What can be wrong with the whole list, in the words of the app:

| It says | That means |
| --- | --- |
| That link opens a web page, not a site list | The address leads to a web page. If the page shows a file, copy the link for "Raw" or "Download". |
| That site list is incomplete or has an error | It is not valid JSON. The line stands beside it. |
| There is no site list in that file | There is no `version` or no `sites` in it. |
| That site list was made for a newer version of Manga Shelf | `version` is above 1. |

## A list that is kept

"Keep this site list" notes its address, at most 20 of them, in `sites.json`, which also goes into the backup. From then on:

- **It is asked for once a day**, after a site was asked, and once more when a site has moved, is down, refuses or does not answer, at most every six hours. Whoever reads only
  files asks for nothing. The request names the app, and has no cookie and nothing about the person.
- **It changes nothing by itself.** A gold point on the plate and "2 new" at **Add** say that there is something to see, once. Where a site does not answer, its page, the page of
  a work and the reader say what the list knows: "“Quiet corner” lists it at new-moon.example." One press opens the list with that site ticked.
- **The last good one stays** in `site-lists.json`. When something else comes from the address, or nothing, the app shows what it said last, and says so.

Keep the address of a list the same for as long as people use it.

## One's own sites as a file

The file has the id, the name, the language, the address, the hosts of the pictures and the recipe of each site that is ticked. It does not say what one follows or reads, who made it or
when. Sites in one's own network are not in it.

On another computer the same sites have the same ids, so works that are followed there open again.

## Before you hand it on

Open it in the app, or let every site in it be asked for its works, one of them and a chapter:

`SITE_LIST=D:/lists/sites.json npx vitest run tests/site-list-live.test.ts`

## Where a site was before

`sites.json` notes the address of each site under `addresses`, the present one first and then the ones before it. Nobody is asked at a former
address: a page or a picture that was kept from there is asked for at the present one (`former` in `src/main/sources/base.ts`). So works go along when a list or a
person gives a site another address, and when an older copy of the library is put back.

Everything that is known by an address goes along: followed works, works that are read on a site with their chapters and places, new chapters, saved chapters, downloads,
reminders, texts of novels, translations. The path of an address stays, the site before it changes (`src/shared/site-moves.ts`).

## Works without their site

Up to 1.9.5 the app had sites of its own. Whoever comes from there has the works and not the sites, and so has a library that is brought to another computer without
`sites.json`. Their works know where they lie: `missingSites` in `src/shared/missing-sites.ts` names each site with its addresses and its id. The app says it once, and lays these
sites open like a list. One that is added gets the id its works know it by, however it is added: by its address, out of a list or a backup. One that is somewhere else by now can be
given its new address there. One that answers and cannot be worked out needs a list that says how it is read, and the row leads to opening one.

The last 20 sites that somebody removed stay in `sites.json` under `removed`, with their recipes, and stand under "Sites you removed" in the dialog.

## Where it is

| Part | Where |
| --- | --- |
| The form: reading, writing, limits | `src/shared/site-list.ts` |
| Asking for lists, and the last good ones | `src/main/site-list.ts` |
| A list beside one's own sites | `src/main/list-rows.ts` |
| Opening, taking over, keeping, saving | `src/main/list-desk.ts`, `take` in `src/main/sites.ts` |
| The window | `src/renderer/src/sites/ListedSites.tsx`, `KeptLists.tsx`, `SaveSites.tsx`, `ListOffer.tsx`, `state/site-lists.ts` |

Tests: `site-list` (the form), `own-lists` (opening, taking over, keeping, saving), `site-places` and `site-moves` (what goes along), `closed-lists`, all in `tests/`.
In the real app `tests/e2e/own-lists.mjs`, with the made-up sites of `own-lists-sites.mjs`, and `tests/e2e/missing-sites.mjs`.
