# Manga Shelf

A Windows desktop reader for manga, manhwa and manhua: your own files on a shelf, and web sites in the same app.

**[Download for Windows](https://github.com/s7eer/manga-shelf/releases/latest)** (get `Manga-Shelf-Setup-….exe`)

Windows may say "Windows protected your PC", because the app is not signed: choose **More info**, then **Run anyway**. The app updates itself after that.

- Reads PDF, CBZ, ZIP and folders of images. Your files are only read, never changed.
- A shelf for every series, with volumes, covers and the place where you stopped.
- Spread, single page and scrolling, with zoom, bookmarks and keyboard shortcuts.
- Browse, search and download from several sites at once, or add a site yourself.
- **Translate a chapter into Arabic** with your own Claude plan (through [Claude Code](https://code.claude.com/docs/en/setup)) or ChatGPT plan, Plus or higher (through [Codex](https://github.com/openai/codex#quickstart)): press Translate in the reader. Choose how it sounds (Standard Arabic in four styles, or everyday Saudi), add your own wishes, and pick the lettering in Settings. Pages go to the one you pick through your own account and count towards your own usage.
- Sharpen low-resolution pages on your graphics card (Real-ESRGAN).

## التثبيت

نزّل ملف `Manga-Shelf-Setup` من [صفحة التحميل](https://github.com/s7eer/manga-shelf/releases/latest) وشغّله. إذا طلعت رسالة زرقاء من ويندوز اضغط **More info** ثم **Run anyway**، لأن التطبيق ما عليه توقيع مدفوع.

للترجمة إلى العربي تحتاج Claude Code على جهازك وتدخل فيه بحسابك، والتطبيق يوريك الخطوات.

## Building

```
npm install
npm run fetch-tools
npm run build
```
