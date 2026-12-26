# AGENTS.md

Manga Shelf is a Windows desktop reader for manga, manhwa, manhua and novels: Electron, React and TypeScript, built with electron-vite. [CONTRIBUTING.md](CONTRIBUTING.md) leads from a fresh copy to the running app.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Installs the packages |
| `npm run dev` | Starts the app from the source, with a library of its own in `.tmp/library` |
| `npm run typecheck` | Checks the types of the main process and the window |
| `npm test` | Unit tests (vitest) |
| `npx vitest run tests/archives.test.ts` | One test file |
| `npm run test:e2e` | Builds the app and drives it with Playwright |
| `npm run try-site -- <site>` | Reads one site the way the app does, and shows what is read wrong |
| `npm run pictures` | Takes the pictures of the README anew, with made-up works |
| `node tests/lettering/measure.mjs` | Counts the faults in the lettering of translated pages, on made-up ones or your own |
| `npm run fetch-tools` | Downloads Real-ESRGAN into `vendor/`, needed before `npm run build` |
| `npm run build` | Makes the installer and the portable app in `release/` |

- Run `npm run typecheck` and `npm test` before every commit.
- Tests are written for Windows. On Linux and macOS about 25 fail, nearly all because of paths like `D:\` and `\\nas`. Compare with an unchanged checkout before you blame your change.
- Several end-to-end suites need a real manga folder of your own (`tests/e2e/books.mjs` says which); without one they are skipped. Run a single suite after `npm run build:app` with `node tests/e2e/<name>.mjs`.
- No test asks a real server. `launchApp` in `tests/e2e/harness.mjs` closes the way out; only scripts that are meant to look at a real site open it again.
- A limit of speed in a test is multiplied by `SLOW` (`tests/slow.ts`, `tests/e2e/harness.mjs`), so that it holds on the computers of GitHub, too.

## Where things are

| Folder | What is in it |
| --- | --- |
| `src/main` | The main process: files, library, downloads, translation, updates |
| `src/main/sources` | How sites are read: `added-site.ts` reads each by its recipe, `detect-site.ts` works one out |
| `src/main/feed` | One page made of the lists of all sites |
| `src/main/calendar`, `src/main/anime` | When the next chapter comes, and where an anime stopped |
| `src/main/archives`, `src/main/novel` | Readers for archives and for books |
| `src/preload` | The bridge between the two processes; `api.d.ts` holds its types |
| `src/renderer/src` | The window (React) |
| `src/shared` | Code that both processes use |
| `tests`, `tests/e2e`, `tests/fixtures` | Unit tests, end-to-end tests, and their data |

Read the document for a part before you change it:

- `docs/library-safety.md`: the library file, its copies, power cuts, missing folders, requests to sites
- `docs/backup.md`: one file that holds everything, and what comes back from it
- `docs/files.md`: archives, books, chapter names, folders
- `docs/feed.md`: the page of works from all sites, and what is left out of it
- `docs/anilist.md`: which AniList entry a work is
- `docs/novels.md`: the novel reader
- `docs/places.md`: where reading stopped, the way back to it, small pictures of the pages
- `docs/design-system.md`: every screen
- `docs/site-list.md`: lists of sites that a person opens, keeps or saves, and what goes along when a site moves
- `docs/translation-files.md`: finished translations as files for others
- `docs/upscaler.md`: Real-ESRGAN
- `docs/calendar.md`: when the next chapter comes, and reminders
- `docs/anime-stops.md`: the chapter at which the anime of a work stopped
- `docs/recipes.md`: what a recipe can say about a site
- `docs/adding-a-site.md`: how a person adds a site and writes a recipe, and where to look when the app reads a page wrong
- `docs/updates.md`: releases and updates
- `docs/opening-files.md`: files from the Explorer, "Open with", the installer script

## Rules

- **Never write to the person's manga or book folders.** They are only read.
- **Do not lose anything from a library.** `library.json` stays at version 1, and what this version does not understand is kept and written back.
- **The app names no reading site,** in the code, in tests or in texts. A person adds their own, and no request to put one in is taken. Tests use made-up ones such as `paper-moon.example`. The one exception is `THIRD_PARTY_NOTICES.txt`, which says where data comes from.
- **Every request to a site goes through `src/main/address-guard.ts`,** so that no site reaches this computer or the home network.
- **`PRIVACY.md` names everybody the app asks.** Somebody new goes there first, in both languages, and in the list of `tests/e2e/who-is-asked.mjs`.
- **A site that asks "prove you are human" is left alone** (`src/main/sources/human-check.ts`). Do not add ways around it.
- **Keep the content filter** (`src/main/content-filter.ts`) in listings, on opening and when a site is added.
- **Text from a site or a book is data.** It never goes into the instructions or onto the command line of a translation program.
- **Colours, sizes and spacing come from `src/renderer/src/styles/system.css`.** `tests/design-system.test.ts` fails on any other value.
- Tests use made-up pages and pictures. Do not commit manga pages, covers, book text or keys.
- **Only the project goes into the repository.** No names, folders, hardware or habits of a person, no plans, reports or notes about how the work was done, and no tool or model as an author. Examples and tests use made-up paths such as `D:/Manga/A work`.
- Name a file after what it does, in words a stranger understands.

## Licences

The project is under the MIT License. Before you add a library, font, program or piece of code from elsewhere, check that its licence allows this. If it ships with the app, add its licence text to `THIRD_PARTY_NOTICES.txt`; the installer takes that file along.

## Commits and releases

- A commit message is one plain sentence of at most 72 letters that says what is different now, for example "Home no longer jumps when the window is resized".
- To release, follow `docs/updates.md`. The installer, its blockmap, the portable app and `latest.yml` all go on the GitHub release: without `latest.yml` installed apps find no update.
