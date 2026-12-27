# Manga Shelf

[بالعربي](#بالعربي)

A free reader for manga, manhwa, manhua and novels on Windows. Your files stand on one shelf, and the app keeps your reading progress in each of them.

**[Download](https://github.com/s7eer/manga-shelf/releases/latest)** · [What is new](CHANGELOG.md) · [A problem or an idea](https://github.com/s7eer/manga-shelf/issues/new/choose)

![Home: the series you read last, lying open at your page, and the others below it](docs/pictures/home.jpg)

| ![Two pages of a manga in English](docs/pictures/reader.jpg) | ![The same two pages in Arabic](docs/pictures/reader-arabic.jpg) |
| --- | --- |
| Two pages in the reader | The same pages after Translate |

![The page of a series: the covers of its volumes on a shelf, a ruler with all chapters, and the chapters of the volume that is read](docs/pictures/shelf.jpg)

## Download

This page and the code are ahead of the release you can download. What that one does not have yet stands under
[Next version](CHANGELOG.md#next-version).

Take one of these from the [newest release](https://github.com/s7eer/manga-shelf/releases/latest), under **Assets**:

- `Manga-Shelf-Setup-….exe` installs the app, and it updates itself after that. Take this one if you are not sure.
- `Manga-Shelf-Portable-….exe` runs without installing. It tells you about a new version, and you download it yourself.

For Windows 10 and 11, 64 bit. No account, no advertising, nothing to pay. Its buttons and menus are in English.

Windows may say "Windows protected your PC", because the app is not signed: choose **More info**, then **Run anyway**. Where Smart App Control is on,
Windows 11 blocks the app without that choice. This page is the only place where Manga Shelf is published.

## What it does

- **The reader:** two pages as they lie in the book, one page or scrolling, with zoom, bookmarks and keys. A manhwa opens as one long strip by itself.
  Pages that were scanned upside down or on their side can be rotated, one of them or the whole chapter.
- **Your files:** folders of pictures, PDF, CBZ, CBR, CB7, CBT, ZIP, RAR, 7Z and TAR, and novels as EPUB or TXT. They are only read, never changed. A file
  also opens from the Explorer, with "Open with", and stays off the shelf until you keep it.
- **A shelf** for every series, with volumes, covers and your reading progress. One backup file takes these to a new PC, and the app can save
  one every week.
- **Sharper pages** on your graphics card (Real-ESRGAN), and a light mode for a PC that has little to spare.
- **Translation into Arabic or English:** a chapter of a manga or novel, with a paid plan of your own for Claude (through
  [Claude Code](https://code.claude.com/docs/en/setup)) or ChatGPT, Plus or higher (through [Codex](https://github.com/openai/codex#quickstart)).
  Choose how a manga sounds, in Arabic from Standard Arabic to everyday Saudi, and its lettering. Arabic novels are always in Standard Arabic. If you
  like, the next chapter is translated while you read this one. The pages go to the one you pick, through your own account, and count towards your own
  usage. A finished translation can be saved as a file, for a friend who has the same chapter.
- **Novels** scroll as text, with four papers, search and bookmarks, and Windows can read them aloud.
- **A calendar** says when the next chapter comes, and reminds you if you like.
- **Eight designs,** dark and light, in a colour of your choice, or one that you make yourself.
- **Sites, if you add some:** the app comes with none. You add one by its address, and read there or save chapters for later. New chapters of what you
  follow stand on Home. [How a site is added](docs/adding-a-site.md)

## Privacy and safety

Nothing is sent to the people who make Manga Shelf. [PRIVACY.md](PRIVACY.md) lists whom the app asks, when, and how to stop it.
[SECURITY.md](SECURITY.md) says how to report a problem.

## Helping

You do not have to write code: tell [what does not work or what you miss](https://github.com/s7eer/manga-shelf/issues/new/choose). If you do write
code, [CONTRIBUTING.md](CONTRIBUTING.md) leads from a fresh copy to the running app, its tests and the installer.

## Series and sites

Manga Shelf comes with no manga or novels and with no sites. It has no site list and suggests none. It opens your files and the addresses that you
give it, and what it fetches goes from there to your PC, not through us. It does not get past a sign-in, a human check, a paid chapter or a site that
does not allow apps.

The series belong to their owners. Follow the law where you live and the terms of each site, and buy the official releases where you can.

What the app knows about series (names, covers, volumes, release days) comes from [AniList](https://anilist.co),
[MangaUpdates](https://www.mangaupdates.com), the English [Wikipedia](https://en.wikipedia.org), the pages of the magazines
and the shop [Fujisan](https://www.fujisan.co.jp/), from
[ComicVine](https://comicvine.gamespot.com) if you add a key of your own, and from sites you added.

### For authors, publishers and the people behind a site

- **Something in this project is yours,** or names you? [Write to us](https://github.com/s7eer/manga-shelf/issues/new?template=4-my-work.yml). We can
  change or take out whatever is in this repository, in the app and in its downloads.
- **A series on a website** can only be taken down there. We host none, we cannot remove anything from a site, and we do not know who uses the app or
  what they opened with it.
- **You do not want the app on your site?** These two lines in your `robots.txt` are enough. Whoever tries to add the site is told that it does not
  allow apps. The app looks there when a site is added, so somebody who added it before still has it.

  ```
  User-agent: MangaShelf
  Disallow: /
  ```

## License

[MIT](LICENSE). The fonts, libraries and Real-ESRGAN keep their own licenses, listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

The works in the pictures above are made up; `tests/e2e/made-up-works.mjs` draws them.

---

<div dir="rtl">

## بالعربي

قارئ مجاني للمانجا والمانهوا والمانها والروايات على ويندوز. ملفاتك على رف واحد، والتطبيق يحفظ مكانك في كل عمل.

**[التحميل](https://github.com/s7eer/manga-shelf/releases/latest)** · [الجديد](CHANGELOG.md) · [مشكلة أو فكرة](https://github.com/s7eer/manga-shelf/issues/new/choose)

| ![الصفحة الرئيسية: آخر عمل قرأته مفتوح على صفحتك، وتحته بقية الأعمال](docs/pictures/home.jpg) | ![صفحتان من مانجا بالعربية](docs/pictures/reader-arabic.jpg) |
| --- | --- |
| الصفحة الرئيسية | صفحتان في القارئ بعد الترجمة |

![صفحة العمل: أغلفة مجلداته على رف، ومسطرة فيها كل الفصول، وفصول المجلد الذي تقرؤه](docs/pictures/shelf.jpg)

### التحميل

هذه الصفحة والكود يسبقان الإصدار الذي تحمّله الآن. وما ليس فيه بعد تجده في أول صفحة [الجديد](CHANGELOG.md).

خذ أحد هذين الملفين من [آخر إصدار](https://github.com/s7eer/manga-shelf/releases/latest)، تحت كلمة **Assets**:

- الملف `Manga-Shelf-Setup-….exe` يثبّت التطبيق، وبعدها يحدّث التطبيق نفسه. إذا لم تكن متأكدًا فخذ هذا.
- الملف `Manga-Shelf-Portable-….exe` يعمل بلا تثبيت. يخبرك بالإصدار الجديد، وأنت تحمّله.

يعمل على ويندوز 10 و11، نسخة 64 بت. بلا حساب ولا إعلانات ولا مقابل. أزراره وقوائمه بالإنجليزية.

قد يقول ويندوز "Windows protected your PC" لأن التطبيق بلا توقيع رقمي: اضغط **More info** (مزيد من المعلومات) ثم **Run anyway** (تشغيل على أي حال). وإذا كانت ميزة Smart App Control مفعّلة في ويندوز 11 فإنها تمنع التطبيق ولا تعطيك هذا الخيار. هذه الصفحة هي المكان الوحيد الذي يُنشر فيه التطبيق.

### ماذا يفعل

- **القارئ:** صفحتان كما هما في الكتاب، أو صفحة واحدة، أو تمرير، مع تكبير وعلامات واختصارات للوحة المفاتيح. والمانهوا تُفتح من نفسها شريطًا واحدًا طويلًا. وتستطيع أن تدير صفحة مُسحت مقلوبة أو على جنبها، وحدها أو مع الفصل كله.
- **ملفاتك:** مجلدات صور وPDF وCBZ وCBR وCB7 وCBT وZIP وRAR و7Z وTAR، والروايات EPUB وTXT. يقرؤها التطبيق فقط ولا يغيّرها. ويُفتح الملف أيضًا من مستكشف ويندوز بخيار "Open with"، ولا يدخل الرف إلا إذا أردت أن تحتفظ به.
- **رف** لكل عمل، فيه المجلدات والأغلفة والمكان الذي توقفت عنده. وملف واحد للنسخ الاحتياطي ينقلها إلى جهاز جديد، ويستطيع التطبيق أن يحفظ واحدًا كل أسبوع.
- **صفحات أوضح** بكرت الشاشة (Real-ESRGAN)، ووضع خفيف للأجهزة الضعيفة.
- **الترجمة إلى العربية أو الإنجليزية:** فصل من مانجا أو رواية، باشتراكك المدفوع في Claude (عن طريق [Claude Code](https://code.claude.com/docs/en/setup)) أو في ChatGPT، بخطة Plus أو أعلى (عن طريق [Codex](https://github.com/openai/codex#quickstart)). تختار أسلوب المانجا، وهو في العربية من الفصحى إلى اللهجة السعودية، وتختار خطها. أما الروايات بالعربية فبالفصحى دائمًا. وإن أردت تُرجم الفصل التالي وأنت تقرأ هذا الفصل. تذهب الصفحات إلى من اخترته عن طريق حسابك، وتُحسب من استخدامك. ويمكن حفظ الترجمة الجاهزة في ملف، لصديق عنده الفصل نفسه.
- **الروايات** تُقرأ نصًا بالتمرير، بأربعة ألوان للورق وبحث وعلامات، ويستطيع ويندوز أن يقرأها لك بصوت مسموع.
- **تقويم** يقول متى يأتي الفصل القادم، ويذكّرك إن أردت.
- **ثمانية تصاميم** داكنة وفاتحة، باللون الذي تختاره، أو تصميم تصنعه بنفسك.
- **المواقع، إن أضفت شيئًا منها:** لا يأتي التطبيق بأي موقع. تضيف الموقع بعنوانه، وتقرأ هناك أو تحفظ الفصول لوقت آخر. والفصول الجديدة مما تتابعه تظهر في الصفحة الرئيسية. [كيف تضيف موقعًا](docs/adding-a-site.md#إضافة-موقع)

### الخصوصية والأمان

لا يصل شيء إلى أصحاب التطبيق. [صفحة الخصوصية](PRIVACY.md#الخصوصية) تقول من يسأله التطبيق ومتى وكيف توقفه، و[صفحة الأمان](SECURITY.md#الأمان) تقول كيف تبلّغ عن مشكلة.

### المساعدة

لا يلزمك أن تكتب كودًا: أخبرنا [بما لا يعمل أو بما ينقصك](https://github.com/s7eer/manga-shelf/issues/new/choose). وإن كنت تكتب الكود فإن [صفحة المساهمة](CONTRIBUTING.md#المساهمة) توصلك من نسخة جديدة من الكود إلى التطبيق وهو يعمل، وإلى اختباراته وملف تثبيته.

### الأعمال والمواقع

لا يأتي التطبيق بأي مانجا أو رواية، ولا بأي موقع. ليست فيه قائمة مواقع ولا يقترح شيئًا منها. يفتح ملفاتك والعناوين التي تعطيه إياها، وما يجلبه يذهب من هناك إلى جهازك ولا يمر بنا. ولا يتجاوز تسجيل دخول، ولا فحص "أثبت أنك إنسان"، ولا فصلًا مدفوعًا، ولا موقعًا يرفض البرامج.

الأعمال ملك لأصحابها. التزم بقانون بلدك وبشروط كل موقع، واشترِ النسخ الرسمية متى استطعت.

ما يعرفه التطبيق عن الأعمال (الأسماء والأغلفة والمجلدات ومواعيد الفصول) يأتي من [AniList](https://anilist.co) و[MangaUpdates](https://www.mangaupdates.com) و[ويكيبيديا](https://en.wikipedia.org) الإنجليزية وصفحات المجلات ومتجر [Fujisan](https://www.fujisan.co.jp/)، ومن [ComicVine](https://comicvine.gamespot.com) إذا أضفت مفتاحك، ومن المواقع التي أضفتها.

#### للمؤلفين والناشرين وأصحاب المواقع

- **في هذا المشروع شيء لك،** أو شيء يذكرك؟ [اكتب لنا](https://github.com/s7eer/manga-shelf/issues/new?template=4-my-work.yml). نستطيع أن نغيّر أو نزيل أي شيء في هذا المستودع وفي التطبيق وملفات تحميله.
- **العمل الذي في موقع** لا يُزال إلا من ذلك الموقع. لا نستضيف أي عمل، ولا نستطيع أن نحذف شيئًا من موقع، ولا نعرف من يستخدم التطبيق ولا ماذا فتح به.
- **لا تريد التطبيق في موقعك؟** يكفي هذان السطران في ملف `robots.txt` عندك. من يحاول أن يضيف الموقع يقول له التطبيق إنه يرفض البرامج. ينظر التطبيق في الملف حين يُضاف الموقع، فمن أضافه قبل ذلك يبقى عنده.

<div dir="ltr">

```
User-agent: MangaShelf
Disallow: /
```

</div>

### الرخصة

[MIT](LICENSE). للخطوط والمكتبات وReal-ESRGAN رخصها، وهي في [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). والأعمال التي في الصور أعلاه مؤلفة لأجلها، يرسمها `tests/e2e/made-up-works.mjs`.

</div>
