# Manga Shelf

A Windows desktop reader for manga, manhwa, manhua and novels: your own files on a shelf, and web sites in the same app.

## Download

**[Download the latest version for Windows](https://github.com/s7eer/manga-shelf/releases/latest)**. Under **Assets**, pick one:

- `Manga-Shelf-Setup-….exe` installs the app, and it updates itself after that. Take this one if you are not sure.
- `Manga-Shelf-Portable-….exe` runs without installing. It tells you about a new version, and you download it yourself.

Windows may say "Windows protected your PC", because the app is not signed: choose **More info**, then **Run anyway**.

## What it does

- Reads folders of images, PDF, CBZ, CBR, CB7, CBT, ZIP, RAR and 7Z, and novels as EPUB or TXT. Your files are only read, never changed.
- A shelf for every series, with volumes, covers and the place where you stopped. Manga, manhwa and novels each have their own tab.
- Spread, single page and scrolling, with zoom, bookmarks and keyboard shortcuts. A manhwa opens as one long strip by itself.
- Novels scroll as text, with four papers, search and bookmarks, and Windows can read them aloud.
- Browse, search and download from several sites at once, or add a site yourself. New chapters of what you follow stand under their day.
- One file moves everything to a new PC: works, places, bookmarks, covers and settings. The app can save it every week, for example into a cloud folder.
- Light mode for a PC that has little to spare. The app turns it on by itself where it helps.
- **Translate a chapter into Arabic**, manga or novel, with your own Claude plan (through [Claude Code](https://code.claude.com/docs/en/setup)) or ChatGPT plan, Plus or higher (through [Codex](https://github.com/openai/codex#quickstart)): press Translate in the reader. Choose how it sounds (Standard Arabic in four styles, or everyday Saudi), add your own wishes, and pick the lettering in Settings. Pages go to the one you pick through your own account and count towards your own usage.
- Sharpen low-resolution pages on your graphics card (Real-ESRGAN).

## التثبيت

نزّل ملف `Manga-Shelf-Setup` من [صفحة التحميل](https://github.com/s7eer/manga-shelf/releases/latest) وشغّله. إذا طلعت رسالة زرقاء من ويندوز اضغط **More info** ثم **Run anyway**، لأن التطبيق ما عليه توقيع مدفوع.

للترجمة إلى العربي تحتاج اشتراكك في Claude (عن طريق Claude Code) أو في ChatGPT من Plus وفوق (عن طريق Codex)، والتطبيق يوريك الخطوات.

## Building

You need Windows and [Node.js](https://nodejs.org).

```
npm install
npm run dev
```

`npm run dev` starts the app from the source. To make the installer and the portable app in `release/`:

```
npm run fetch-tools
npm run build
```

`fetch-tools` downloads Real-ESRGAN, which goes into both.

## Contributing

Issues and pull requests are welcome. Run `npm run typecheck` and `npm test` before you open a pull request. Some tests check Windows paths and fail on Linux and macOS.

[AGENTS.md](AGENTS.md) says how the code is laid out and which rules it follows, for people and for coding agents. More about each part is in [docs](docs).

## Content and sites

Manga Shelf comes with no manga or novels and hosts none. It shows what is in your own files and on the sites you open. It has no connection to those sites, or to the authors and publishers of the works on them. The works belong to their owners: follow the law where you live and the terms of each site, and buy the official releases where you can.

## License

[MIT](LICENSE). The fonts, libraries and Real-ESRGAN keep their own licenses, listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
