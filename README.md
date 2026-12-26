# Manga Shelf

[بالعربي](#بالعربي)

A free reader for manga, manhwa, manhua and novels on Windows: your own files and the sites you read on, on one shelf.

**[Download](https://github.com/s7eer/manga-shelf/releases/latest)** · [What is new](CHANGELOG.md) · [A problem, a site, an idea](https://github.com/s7eer/manga-shelf/issues/new/choose)

![Home: the work you read last, lying open at your page, and the others below it](docs/pictures/home.jpg)

| ![Two pages of a manga in English](docs/pictures/reader.jpg) | ![The same two pages in Arabic](docs/pictures/reader-arabic.jpg) |
| --- | --- |
| Two pages in the reader | The same pages after Translate |

## Download

Take one of these from the [newest release](https://github.com/s7eer/manga-shelf/releases/latest), under **Assets**:

- `Manga-Shelf-Setup-….exe` installs the app, and it updates itself after that. Take this one if you are not sure.
- `Manga-Shelf-Portable-….exe` runs without installing. It tells you about a new version, and you download it yourself.

For Windows 10 and 11, 64 bit. No account, no advertising, nothing to pay. Its buttons and menus are in English.

Windows may say "Windows protected your PC", because the app is not signed: choose **More info**, then **Run anyway**. Where Smart App Control is on,
Windows 11 blocks the app without that choice. This page is the only place where Manga Shelf is published.

## What it does

- **Your files:** folders of pictures, PDF, CBZ, CBR, CB7, CBT, ZIP, RAR and 7Z, and novels as EPUB or TXT. They are only read, never changed. A file
  also opens from the Explorer, with "Open with", and stays off the shelf until you keep it.
- **Arabic and English sites:** one page shows what is new on all of them, each work once, and you choose the kind, the language and the sites. One
  search finds a work on every site and says which chapters each of them has. Read there or download. New chapters of what you follow come first, and
  a site that is missing can be added by its address.
- **A shelf** for every work, with volumes, covers and the place where you stopped. One backup file takes these to a new PC, and the app can save
  one every week.
- **The reader:** two pages as they lie in the book, one page or scrolling, with zoom, bookmarks and keys. A manhwa opens as one long strip by itself.
- **Novels** scroll as text, with four papers, search and bookmarks, and Windows can read them aloud.
- **A calendar** says when the next chapter comes, and reminds you if you like.
- **Translation into Arabic:** a chapter of a manga or novel, with a paid plan of your own for Claude (through
  [Claude Code](https://code.claude.com/docs/en/setup)) or ChatGPT, Plus or higher (through [Codex](https://github.com/openai/codex#quickstart)).
  Choose how a manga sounds, from Standard Arabic to everyday Saudi, and its lettering. Novels are always in Standard Arabic. The pages go to the one
  you pick, through your own account, and count towards your own usage. A finished translation can be saved as a file, for a friend who has the same
  chapter.
- **Sharper pages** on your graphics card (Real-ESRGAN), and a light mode for a PC that has little to spare.

## Privacy and safety

Nothing is sent to the people who make Manga Shelf. [PRIVACY.md](PRIVACY.md) lists whom the app asks, when, and how to stop it.
[SECURITY.md](SECURITY.md) says how to report a problem.

## Helping

You do not have to write code: tell when a site breaks, or [get a new one into the app](docs/adding-a-site.md). If you do write code,
[repair a site](docs/adding-a-site.md#repairing-a-site) or anything else: [CONTRIBUTING.md](CONTRIBUTING.md) leads from a fresh copy to the running app,
its tests and the installer.

## Content and sites

Manga Shelf comes with no manga or novels and hosts none. It shows what is in your own files and on the sites you open. It has no connection to those
sites, or to the authors and publishers of the works on them. The works belong to their owners: follow the law where you live and the terms of each
site, and buy the official releases where you can. Is a site yours, and you want it out of the app?
[Say so](https://github.com/s7eer/manga-shelf/issues/new/choose), and it is taken out.

[MangaUpdates](https://www.mangaupdates.com), the English [Wikipedia](https://en.wikipedia.org) and the pages of the magazines, and from
[ComicVine](https://comicvine.gamespot.com) if you add a key of your own.

## License

[MIT](LICENSE). The fonts, libraries and Real-ESRGAN keep their own licenses, listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

The works in the pictures above are made up; `tests/e2e/made-up-works.mjs` draws them.

---

<div dir="rtl">

## بالعربي

قارئ مجاني للمانجا والمانهوا والمانها والروايات على ويندوز: ملفاتك والمواقع التي تقرأ منها على رف واحد.

**[التحميل](https://github.com/s7eer/manga-shelf/releases/latest)** · [الجديد](CHANGELOG.md) · [مشكلة أو موقع أو فكرة](https://github.com/s7eer/manga-shelf/issues/new/choose)

| ![الصفحة الرئيسية: آخر عمل قرأته مفتوح على صفحتك، وتحته بقية الأعمال](docs/pictures/home.jpg) | ![صفحتان من مانجا بالعربية](docs/pictures/reader-arabic.jpg) |
| --- | --- |
| الصفحة الرئيسية | صفحتان في القارئ بعد الترجمة |

### التحميل

خذ أحد هذين الملفين من [آخر إصدار](https://github.com/s7eer/manga-shelf/releases/latest)، تحت كلمة **Assets**:

- الملف `Manga-Shelf-Setup-….exe` يثبّت التطبيق، وبعدها يحدّث التطبيق نفسه. إذا لم تكن متأكدًا فخذ هذا.
- الملف `Manga-Shelf-Portable-….exe` يعمل بلا تثبيت. يخبرك بالإصدار الجديد، وأنت تحمّله.

يعمل على ويندوز 10 و11، نسخة 64 بت. بلا حساب ولا إعلانات ولا مقابل. أزراره وقوائمه بالإنجليزية.

قد يقول ويندوز "Windows protected your PC" لأن التطبيق بلا توقيع رقمي: اضغط **More info** (مزيد من المعلومات) ثم **Run anyway** (تشغيل على أي حال). وإذا كانت ميزة Smart App Control مفعّلة في ويندوز 11 فإنها تمنع التطبيق ولا تعطيك هذا الخيار. هذه الصفحة هي المكان الوحيد الذي يُنشر فيه التطبيق.

### ماذا يفعل

- **ملفاتك:** مجلدات صور وPDF وCBZ وCBR وCB7 وCBT وZIP وRAR و7Z، والروايات EPUB وTXT. يقرؤها التطبيق فقط ولا يغيّرها. ويُفتح الملف أيضًا من مستكشف ويندوز بخيار "Open with"، ولا يدخل الرف إلا إذا أردت أن تحتفظ به.
- **مواقع عربية وإنجليزية:** صفحة واحدة تعرض جديد المواقع كلها، كل عمل مرة واحدة، وتختار النوع واللغة والمواقع. وبحث واحد يجد العمل في كل المواقع ويقول أي الفصول في كل موقع. تقرأ هناك أو تحمّل. وفصول ما تتابعه تأتي أولًا، وتضيف موقعًا ناقصًا بعنوانه.
- **رف** لكل عمل، فيه المجلدات والأغلفة والمكان الذي توقفت عنده. وملف واحد للنسخ الاحتياطي ينقلها إلى جهاز جديد، ويستطيع التطبيق أن يحفظ واحدًا كل أسبوع.
- **القارئ:** صفحتان كما هما في الكتاب، أو صفحة واحدة، أو تمرير، مع تكبير وعلامات واختصارات للوحة المفاتيح. والمانهوا تُفتح من نفسها شريطًا واحدًا طويلًا.
- **الروايات** تُقرأ نصًا بالتمرير، بأربعة ألوان للورق وبحث وعلامات، ويستطيع ويندوز أن يقرأها لك بصوت مسموع.
- **تقويم** يقول متى يأتي الفصل القادم، ويذكّرك إن أردت.
- **الترجمة إلى العربية:** فصل من مانجا أو رواية، باشتراكك المدفوع في Claude (عن طريق [Claude Code](https://code.claude.com/docs/en/setup)) أو في ChatGPT، بخطة Plus أو أعلى (عن طريق [Codex](https://github.com/openai/codex#quickstart)). تختار أسلوب المانجا، من الفصحى إلى اللهجة السعودية، وتختار خطها. أما الروايات فبالفصحى دائمًا. تذهب الصفحات إلى من اخترته عن طريق حسابك، وتُحسب من استخدامك. ويمكن حفظ الترجمة الجاهزة في ملف، لصديق عنده الفصل نفسه.
- **صفحات أوضح** بكرت الشاشة (Real-ESRGAN)، ووضع خفيف للأجهزة الضعيفة.

### الخصوصية والأمان

لا يصل شيء إلى أصحاب التطبيق. [صفحة الخصوصية](PRIVACY.md#الخصوصية) تقول من يسأله التطبيق ومتى وكيف توقفه، و[صفحة الأمان](SECURITY.md#الأمان) تقول كيف تبلّغ عن مشكلة.

### المساعدة

لا يلزمك أن تكتب كودًا: أخبرنا إذا تعطّل موقع، أو [أدخل موقعًا جديدًا إلى التطبيق](docs/adding-a-site.md). وإن كنت تكتب الكود فتستطيع أن [تصلح موقعًا](docs/adding-a-site.md#repairing-a-site) أو غيره: [صفحة المساهمة](CONTRIBUTING.md#المساهمة) توصلك من نسخة جديدة من الكود إلى التطبيق وهو يعمل، وإلى اختباراته وملف تثبيته.

### المحتوى والمواقع

لا يأتي التطبيق بأي مانجا أو رواية ولا يستضيف شيئًا منها. يعرض ما في ملفاتك وما في المواقع التي تفتحها، ولا علاقة له بتلك المواقع ولا بمؤلفي الأعمال وناشريها. الأعمال ملك لأصحابها: التزم بقانون بلدك وبشروط كل موقع، واشترِ النسخ الرسمية متى استطعت. هل الموقع لك وتريد إخراجه من التطبيق؟ [أخبرنا](https://github.com/s7eer/manga-shelf/issues/new/choose) فيُخرَج.


### الرخصة

[MIT](LICENSE). للخطوط والمكتبات وReal-ESRGAN رخصها، وهي في [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). والأعمال التي في الصور أعلاه مؤلفة لأجلها، يرسمها `tests/e2e/made-up-works.mjs`.

</div>
