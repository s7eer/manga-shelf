# Contributing

[بالعربي](#المساهمة)

Everybody can help, in English or Arabic, also without writing code.

| You can | How |
| --- | --- |
| Tell what does not work, or what you miss | [Open an issue](https://github.com/s7eer/manga-shelf/issues/new/choose) and pick the form that fits |
| Tell that the app reads a page wrong, on a site that you added | The same place, **The app reads a site wrong**, without saying which site it is |
| Repair or build something else | Below. For anything larger than a repair open an issue first, so that you do not build something that cannot be taken |

Manga Shelf is made in free time. An answer comes when there is time.

## The first hour

You need Windows 10 or 11, [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 26. Node.js 22.13 and 24 work, too.

```
git clone https://github.com/s7eer/manga-shelf.git
cd manga-shelf
npm install
npm run dev
```

The last line starts the app. The first time it downloads Electron, about 150 MB. If PowerShell refuses `npm`, write `npm.cmd`.

The app from the source has a library of its own, in `.tmp\library` of your copy. It leaves the installed app alone, and both can be open at once.

Then check your copy:

```
npm run typecheck
npm test
```

Together they take about a minute, and they pass. If one fails before you changed anything, say so in an issue. Some tests measure time: on a slow PC,
`$env:MANGA_SHELF_TEST_SLOW = 4` in PowerShell gives them four times as long.

[AGENTS.md](AGENTS.md) says where things are and which rules the code follows, for people and for coding agents. Read the document for the part that you
want to change. The rules that matter most:

- People's manga and book folders are only read, never written to.
- Nothing may get lost from a library, also not what a newer version wrote into it.
- No way round a human check, a login, a paid chapter or a refusal of a site.
- No reading site by its name or address, in the code, in tests or in texts, and no list of them. The app comes without, and [everybody adds their own](docs/adding-a-site.md).
- No new packages without asking first.

## The whole app in a test

`npm run test:e2e` builds the app and presses its buttons. No window shows, and no real site is asked. Suites that need a real manga folder are
skipped, unless you name one of yours in `tests/e2e/local.json` (`tests/e2e/books.mjs` says how). All of them take half an hour or more. One alone:

```
npm run build:app
node tests/e2e/reader-strip.mjs
```

## The installer

```
npm run fetch-tools
npm run build
```

makes the installer and the portable app in the folder `release`. `fetch-tools` downloads Real-ESRGAN, which goes into both.

## A pull request

Press **Fork** on GitHub, push a branch to your fork, and open the pull request from there.

- One subject. Two small ones are read sooner than one large one.
- Say how you tried it. A change of how something looks needs a picture, before and after.
- Send only what you have tried yourself and can explain.
- A test for what you repaired, if one can be written.
- The commit message is one plain sentence about what is different now, such as "A download goes on after the connection comes back".
- No manga pages, covers, text of books or keys, also not in tests.

GitHub runs the types, the unit tests and the suites above for every pull request. For your first one somebody has to let them run, so they can stand
still for a while. What you send comes under the [MIT License](LICENSE), like the rest.

A no is about what the app is and what can be kept alive, not about you. Be kind to each other.

---

<div dir="rtl">

## المساهمة

الكل يستطيع أن يساعد، بالعربية أو الإنجليزية، ولو لم يكتب كودًا.

| تستطيع أن | كيف |
| --- | --- |
| تخبرنا بما لا يعمل، أو بما ينقصك | [افتح بلاغًا](https://github.com/s7eer/manga-shelf/issues/new/choose) واختر النموذج المناسب |
| تخبرنا أن التطبيق يقرأ صفحة خطأ، في موقع أضفته أنت | المكان نفسه، نموذج **The app reads a site wrong**، دون أن تذكر أي موقع هو |
| تصلح شيئًا آخر أو تبنيه | في الأسفل. ما كان أكبر من إصلاح فافتح له بلاغًا أولًا، حتى لا تبني شيئًا لا يمكن قبوله |

يُصنع التطبيق في وقت الفراغ، ويأتيك الرد حين يتوفر الوقت.

### الساعة الأولى

تحتاج إلى ويندوز 10 أو 11، و[Git](https://git-scm.com)، و[Node.js](https://nodejs.org) 26. ويصلح Node.js 22.13 و24 أيضًا.

<div dir="ltr">

```
git clone https://github.com/s7eer/manga-shelf.git
cd manga-shelf
npm install
npm run dev
```

</div>

السطر الأخير يشغّل التطبيق. في المرة الأولى يحمّل Electron، نحو 150 ميغابايت. وإذا رفض PowerShell كلمة `npm` فاكتب `npm.cmd`.

للتطبيق الذي تشغّله من المصدر مكتبة خاصة به، في <code dir="ltr">.tmp\library</code> داخل نسختك. لا يمس التطبيق المثبّت، ويمكن أن يُفتح الاثنان معًا.

بعدها افحص نسختك:

<div dir="ltr">

```
npm run typecheck
npm test
```

</div>

يأخذ الاثنان معًا نحو دقيقة، وينجحان. إذا فشل أحدهما قبل أن تغيّر شيئًا فأخبرنا في بلاغ. بعض الاختبارات تقيس الوقت: على جهاز بطيء اكتب <code dir="ltr">$env:MANGA_SHELF_TEST_SLOW = 4</code> في PowerShell فيصير لها أربعة أضعاف الوقت.

[AGENTS.md](AGENTS.md) يقول أين كل شيء وما قواعد الكود، للناس ولبرامج البرمجة الآلية. اقرأ الصفحة الخاصة بالجزء الذي تريد تغييره. وأهم القواعد:

- مجلدات المانجا والكتب تُقرأ فقط، ولا يُكتب فيها أبدًا.
- لا يضيع شيء من مكتبة أحد، ولا ما كتبه فيها إصدار أحدث.
- لا التفاف على فحص "أثبت أنك إنسان"، ولا على تسجيل دخول أو فصل مدفوع أو موقع يرفض.
- لا يُذكر أي موقع قراءة باسمه أو عنوانه، لا في الكود ولا في الاختبارات ولا في النصوص، ولا قائمة مواقع. يأتي التطبيق بلا مواقع، و[كلٌّ يضيف مواقعه](docs/adding-a-site.md#إضافة-موقع).
- لا حزم جديدة قبل أن تسأل.

### التطبيق كله في اختبار

الأمر `npm run test:e2e` يبني التطبيق ويضغط أزراره. لا تظهر أي نافذة، ولا يُسأل أي موقع حقيقي. ما يحتاج إلى مجلد مانجا حقيقي يُتخطّى، إلا إذا سمّيت مجلدًا عندك في `tests/e2e/local.json` (والشرح في `tests/e2e/books.mjs`). كلها تأخذ نصف ساعة أو أكثر. ولتشغيل واحد فقط:

<div dir="ltr">

```
npm run build:app
node tests/e2e/reader-strip.mjs
```

</div>

### ملف التثبيت

<div dir="ltr">

```
npm run fetch-tools
npm run build
```

</div>

يصنعان ملف التثبيت والنسخة المحمولة في المجلد `release`. الأمر `fetch-tools` يحمّل Real-ESRGAN الذي يدخل في الاثنين.

### طلب الدمج (Pull request)

اضغط **Fork** في GitHub، وارفع فرعًا إلى نسختك، وافتح الطلب من هناك.

- موضوع واحد. طلبان صغيران يُقرآن أسرع من طلب كبير.
- قل كيف جرّبته. وتغيير الشكل يحتاج صورة قبله وبعده.
- أرسل فقط ما جرّبته بنفسك وتستطيع شرحه.
- أضف اختبارًا لما أصلحته إن أمكن.
- رسالة الـ commit جملة واحدة واضحة عمّا صار مختلفًا، بالإنجليزية، مثل "A download goes on after the connection comes back".
- لا صفحات مانجا ولا أغلفة ولا نصوص كتب ولا مفاتيح، ولا في الاختبارات.

يشغّل GitHub فحص الأنواع والاختبارات التي في الأعلى لكل طلب. وفي طلبك الأول تنتظر حتى يسمح أحدنا بتشغيلها، فقد تتوقف قليلًا. وما ترسله يكون تحت [رخصة MIT](LICENSE) مثل الباقي.

الرفض يخص التطبيق وما يمكن الاستمرار في رعايته، ولا يخصك أنت. كونوا لطفاء مع بعضكم.

</div>
