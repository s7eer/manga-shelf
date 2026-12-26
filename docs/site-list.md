# The list of sites

Sites move to other addresses, change how they are built, and close. Each version of the app knows where its sites are. The list of sites is a
small file that says what has changed since, so that nobody has to wait for a new version. It holds addresses and ways to read a site, and
nothing that runs.

The app asks for it at `SITE_LIST_ADDRESS` in `src/main/site-list.ts`. **As long as that is empty there is no list:** nobody is asked, nothing is kept,
and every site is where the app says.

## The form

```json
{
  "version": 1,
  "made": "2026-12-26",
  "sites": [
    {
      "baseUrl": "https://www.lava.example.com",
      "pictures": ["cdn.example.net"],
      "recipe": { "render": [], "works": "manga/*", "list": "/manga/?page={n}&order=update", "search": "/?s={q}" }
    }
  ],
}
```

| Field | What it says |
| --- | --- |
| `version` | 1. A list with another number is not read. |
| `made` | The day of the last change, for people. The app does not go by it. |
| `id` | Which site: one of `BUILT_IN_SOURCES` (`src/shared/sources.ts`) or of the ready-made ones (`src/shared/site-catalog.ts`). It stays the same for good, also when the name in it is no longer the address. |
| `baseUrl` | Where the site is: `https://` and the name, nothing behind it. With or without `www.`, exactly as the links on its own pages have it, because the app knows a work by its address. |
| `pictures` | More hosts its pictures lie on. Only needed when they do not come: the app learns most of them from the pages of the site. |
| `recipe` | How a ready-made site is read now (`SiteRecipe` in `src/shared/sites.ts`). It takes the place of the one in the app, so all of it has to be there. A built-in site has a connector of its own and no recipe. |
| `gone` | Sites that have closed for good. |

A site whose address and recipe are right in every version that people use needs no entry. An older version needs an entry for as long as
its own address is wrong, so entries stay longer than a release.

## Changing it

1. Open the site in a browser and copy the address of a work from its list. What stands before `/manga/...` is the `baseUrl`.
2. Change the entry, set `made`, and check the file. Every site in it is asked for its works, one of them and a chapter:
   `SITE_LIST=D:/lists/sites.json npx vitest run tests/site-list-live.test.ts`
3. Publish it. The app has it within a day, or within six hours of use where the site is in trouble.

To see it in the app before that, start a development build with `MANGA_SHELF_SITE_LIST` set to the https address of a draft.

A mistake loses nothing. An entry that is wrong in its form is left out, and the rest counts. With a wrong address the site does not answer until the
next list. The works in the library keep their path, and go along to the right address then. A site that has returned to an address it had
before goes along in the same way.

## What the app does with it

- **When it asks.** After a site was asked, once a day. Once more when a site has moved, is down, asks for a human check, refuses, does not
  answer at all, or somebody else's page stands at its address, at most every six hours. Whoever reads only files asks for nothing. The request
  names the app and nothing about the person.
- **What it takes.** At most 200 KB and 300 entries. Only `https`, only public names, checked as in "Add a site" and by the address guard
  (`docs/library-safety.md`); only sites this version knows. The last good list is kept in `site-list.json` and counts when another answer
  comes, or none.
- **Whose word counts.** The address somebody gave a site, then the list, then the app. When the list comes to the address that somebody gave, the site goes on
  with the list. A name somebody gave a site stays. Sites that somebody added are never touched.
- **What goes along.** Everything that is known by an address: followed works, works that are read on a site with their chapters and places, new
  chapters, saved chapters, downloads, reminders, texts of novels, translations. The path of an address stays, the site before it changes
  (`src/shared/site-moves.ts`). A download that failed because its site was gone is tried again.
- **When it counts.** At once, unless somebody is reading: then when they close the reader, or press "Try again" for the next chapter. A page of
  a work, or a chapter, that did not come opens by itself.
- **What is said.** Nothing when it works. A site under `gone` is called closed where another one did not answer. Searches leave it out.

## Where it was before

`sites.json` notes the address of each site under `addresses`, the present one first and then the ones before it. Nobody is asked at a former
address: a page or a picture that was kept from there is asked for at the present one (`former` in `src/main/sources/base.ts`). So works go along as well when a new
version of the app has another address for a site, when somebody changes it by hand, or when an older copy of the library is put back.
The addresses from before they were noted are in `EARLIER` in `src/main/sites.ts`, and stay there.

## Tests

`tests/site-list.test.ts` (what counts, when it is asked for), `tests/listed-sites.test.ts` (whose word counts, what is noted), `tests/site-moves.test.ts`,
