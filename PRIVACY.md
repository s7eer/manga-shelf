# Privacy

[بالعربي](#الخصوصية)

Manga Shelf has no account, no advertising and no tracking. Nothing is sent to the people who make it.

## What leaves your PC, and when

| To | When | What | How to stop it |
| --- | --- | --- | --- |
| GitHub | Shortly after the start and every six hours | The question for a newer version, with a random number the updater made for this installation, and in the installed app the download. GitHub shows everybody how often a file was downloaded, not by whom | Settings, Updates |
| AniList, English Wikipedia | When a series comes into your library, now and then after that. AniList also for the Calendar, for the series shown in **Sites**, and when you open a series, to know where its anime stopped | Names and numbers of series. The app takes them from your folders and files, from the sites, or from what you typed | Settings, Library, **Look up new series online**. What you look up yourself is still asked |
| MangaUpdates, pages of Japanese magazines, the shop Fujisan | For the Calendar and its reminders. MangaUpdates also for series in **Sites** that nobody else knows, and when you open a series, to know where its anime stopped | Names and numbers of series | The same switch. For the anime alone: Settings, Reading, **Where the anime stopped** |
| The sites you added. Without one nobody is asked | When you open **Sites** (also the pages of series shown there whose newest chapter the lists do not name), search, read or download, on the page of a series from a site to see which others have it, for the next chapters of what you read, and for new chapters of the series you follow or keep on your shelf: after the start and every six hours, or every hour for a series with a bell. A site that knows the volumes of series also when a series comes into your library, and now and then after that | What a browser sends, without an account, and the name that is looked for | Unfollow or remove the series. Turn off Settings, Reading, **Next chapters from sites**: then only the next one is fetched, near the end of a chapter. Volumes: Settings, Library, **Look up new series online**. Or remove the site in **Sites**. Pages of series shown in **Sites** are asked only while the window is in front and no chapter is open |
| Where a site list is kept | When you open the site list. If you keep it: once a day after a site was asked, and again when a site is in trouble, at most every six hours | The question for the file, with the name of the app and without cookies | **Sites**, Add, the × beside the site list |
| ComicVine | Only with a key of your own | Names of series, and your key | Settings, Accounts |
| Your list on AniList | Only when you sign in | The number of the last chapter you finished, and whether you finished the series | Settings, Accounts |
| Anthropic (Claude) or OpenAI (ChatGPT) | When you translate. In a novel that you read in Arabic, the next chapter as well once half of this one is read. With **Translate the next chapter too** in the reader, the next chapter of a manga as well | The pages or the text of the chapter, the title, the names in the series, your own instructions | Do not translate. For the next chapter of a manga: turn off **Translate the next chapter too** under **Page view** in the reader |

Whoever is asked sees your internet address, as with every page you open. All of this happens only while the app is open. Translation runs through
Claude Code or Codex on your PC, with your own account and under the terms of that company. The app never sees your password.

## What stays on your PC

- Your manga and book files. No picture and no text of them leaves it, except what you translate.
- What you read and when, your bookmarks, reading aloud, and upscaling pages.
- Cookies of the sites are forgotten when the app closes. AniList, Wikipedia and ComicVine are asked without any.
- The token for AniList and the key for ComicVine are encrypted by Windows for your user account. They are never in a backup.
- What the app keeps is in `%APPDATA%\Manga Shelf`, also when you use the portable one: the library, covers, translations, settings, and pictures from
  sites, so that they open at once the next time. Downloaded chapters, upscaled chapters and backups go to folders that you choose or can change.

Uninstalling leaves this folder, so that a new installation finds your library again. Delete it to remove the library and all the app remembers.
The installer of the last update lies in `%LOCALAPPDATA%\manga-shelf-updater` and can go, too.

If the app sends anything that is not on this page, that is a fault: please [report it](SECURITY.md).

---

<div dir="rtl">

## الخصوصية

لا حساب في التطبيق ولا إعلانات ولا تتبّع. ولا يصل شيء إلى أصحابه.

### ما الذي يخرج من جهازك، ومتى

| إلى أين | متى | ماذا | كيف توقفه |
| --- | --- | --- | --- |
| GitHub | بعد التشغيل بقليل، ثم كل ست ساعات | السؤال عن إصدار أحدث، ومعه رقم عشوائي صنعه المحدّث لهذه النسخة، وفي التطبيق المثبّت التحميل. يعرض GitHub للجميع كم مرة حُمّل الملف، لا من حمّله | Settings ثم Updates |
| AniList وويكيبيديا الإنجليزية | حين يدخل عمل إلى مكتبتك، ومن وقت لآخر بعد ذلك. وAniList أيضًا للتقويم، وللأعمال التي تظهر في صفحة **Sites**، وحين تفتح عملًا لمعرفة أين توقف الأنمي | أسماء الأعمال وأرقامها. يأخذها التطبيق من مجلداتك وملفاتك، أو من المواقع، أو مما كتبته | Settings ثم Library، خيار **Look up new series online**. وما تبحث عنه بنفسك يُسأل عنه |
| MangaUpdates وصفحات المجلات اليابانية ومتجر Fujisan | للتقويم وتذكيراته. وMangaUpdates أيضًا للأعمال التي في صفحة **Sites** ولا يعرفها غيره، وحين تفتح عملًا لمعرفة أين توقف الأنمي | أسماء الأعمال وأرقامها | الخيار نفسه. وللأنمي وحده: Settings ثم Reading، خيار **Where the anime stopped** |
| المواقع التي أضفتها. وبدون موقع لا يُسأل أحد | حين تفتح صفحة **Sites** (ومعها صفحات الأعمال الظاهرة فيها التي لا تذكر القوائم أحدث فصولها) أو تبحث أو تقرأ أو تحمّل، وفي صفحة عمل من أحد المواقع لمعرفة أي المواقع الأخرى عنده، وللفصول التالية مما تقرؤه، وللفصول الجديدة من الأعمال التي تتابعها أو على رفك: بعد التشغيل وكل ست ساعات، أو كل ساعة لعمل وضعت له جرسًا. والموقع الذي يعرف مجلدات الأعمال يُسأل أيضًا حين يدخل عمل إلى مكتبتك، ومن وقت لآخر بعد ذلك | ما يرسله أي متصفح، بلا حساب، والاسم الذي يُبحث عنه | ألغِ متابعة العمل أو احذفه. وأوقف Settings ثم Reading، خيار **Next chapters from sites**: عندها لا يُجلب إلا الفصل التالي حين تقترب من نهاية الفصل. وللمجلدات: Settings ثم Library، خيار **Look up new series online**. أو احذف الموقع من صفحة **Sites**. وصفحات الأعمال التي تظهر في **Sites** لا تُسأل إلا والنافذة في المقدمة ولا فصل مفتوح |
| المكان الذي فيه قائمة مواقع | حين تفتح القائمة. وإن احتفظت بها: مرة في اليوم بعد سؤال أحد المواقع، ومرة أخرى إذا تعثّر موقع، وأقصاها كل ست ساعات | طلب الملف باسم التطبيق وبلا كوكيز | صفحة **Sites** ثم Add، ثم × بجانب القائمة |
| ComicVine | إذا وضعت مفتاحك فقط | أسماء الأعمال ومفتاحك | Settings ثم Accounts |
| قائمتك في AniList | إذا ربطتها فقط | رقم آخر فصل أنهيته، وهل أنهيت العمل | Settings ثم Accounts |
| Anthropic ‏(Claude) أو OpenAI ‏(ChatGPT) | حين تترجم. وفي الرواية التي تقرؤها بالعربية يُرسل الفصل التالي أيضًا إذا بلغت نصف هذا الفصل. ومع خيار **Translate the next chapter too** في القارئ يُرسل الفصل التالي من المانجا أيضًا | صفحات الفصل أو نصه، والعنوان، والأسماء التي في العمل، وتعليماتك | لا تترجم. وللفصل التالي من المانجا: أوقف **Translate the next chapter too** في **Page view** داخل القارئ |

كل من يُسأل يرى عنوانك على الإنترنت، كما في أي صفحة تفتحها. وكل هذا يحدث والتطبيق مفتوح فقط. تعمل الترجمة عن طريق Claude Code أو Codex على جهازك، بحسابك أنت وبشروط تلك الشركة، ولا يرى التطبيق كلمة مرورك.

### ما الذي يبقى في جهازك

- ملفات المانجا والكتب. لا تخرج منها صورة ولا نص إلا ما تترجمه.
- ماذا قرأت ومتى، والعلامات، والقراءة بالصوت، وتوضيح الصفحات.
- تُنسى ملفات تعريف الارتباط (الكوكيز) للمواقع حين تغلق التطبيق. أما AniList وويكيبيديا وComicVine فتُسأل بلا أي كوكيز.
- رمز AniList ومفتاح ComicVine يشفّرهما ويندوز لحسابك، ولا يدخلان في النسخة الاحتياطية أبدًا.
- ما يحفظه التطبيق موجود في <code dir="ltr">%APPDATA%\Manga Shelf</code>، والنسخة المحمولة كذلك: المكتبة والأغلفة والترجمات والإعدادات وصور المواقع، حتى تُفتح فورًا في المرة القادمة. أما الفصول المحمّلة والفصول الموضّحة والنسخ الاحتياطية فتذهب إلى مجلدات تختارها أو تستطيع تغييرها.

إلغاء تثبيت التطبيق يُبقي هذا المجلد، حتى يجد التثبيت الجديد مكتبتك. احذفه إذا أردت إزالة المكتبة وكل ما يتذكره التطبيق. وملف تثبيت آخر تحديث موجود في <code dir="ltr">%LOCALAPPDATA%\manga-shelf-updater</code>، ويمكنك حذفه أيضًا.

إذا أرسل التطبيق شيئًا ليس في هذه الصفحة فهذا خلل: [بلّغنا](SECURITY.md#الأمان).

</div>
