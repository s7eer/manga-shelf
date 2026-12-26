# Security

[بالعربي](#الأمان)

## Reporting a problem

Please [report it privately](https://github.com/s7eer/manga-shelf/security/advisories/new), not in a public issue. If that page does not open for you,
open an issue that only says that you found a security problem, without what it is.

Say which version you have, what you did, and what somebody could do with it. If a file you attach does harm, write that beside it.

Manga Shelf is made in free time. An answer comes when there is time, and what is dangerous comes first. Only the newest version is repaired; the
installed app updates itself.

## What counts

- A file (archive, PDF, book, picture, backup, translation, list of sites) that makes the app run something, write outside its own folder or change your files
- A site that reaches your computer or your home network through the app, or gets out of the window it is opened in
- A list of sites or a recipe that runs something, or sends the app to anybody but the site it is about
- Text of a site or a book that gives orders to the program that translates it
- Anything that lets somebody else's installer through as an update
- Your AniList token or ComicVine key in somebody else's hands

What a site shows does not count, nor what needs somebody who already controls your PC.

## What protects you

- Your manga and book folders are only read.
- The app comes without sites. A list of sites and the recipes in it are data: nothing in them is run, and what is wrong in them is left out.
- Every request to a site goes through one check that refuses addresses on your computer and in your home network.
- Pages that need their own scripts open in a separate hidden window, without access to the app, to your files or to downloads.
- Tokens and keys are encrypted by Windows for your user account.
- Updates come over HTTPS from the releases of this repository, and the installer has to match the SHA-512 published with it. The app is not
  signed, so whoever controls this repository controls the updates.

## The only place to get it

Manga Shelf is published only at <https://github.com/s7eer/manga-shelf>. GitHub shows a SHA-256 beside every file of a release; in PowerShell,
`Get-FileHash .\Manga-Shelf-Setup-….exe` shows that of your file. The two must be the same.

---

<div dir="rtl">

## الأمان

### التبليغ عن مشكلة

[بلّغ عنها سرًّا](https://github.com/s7eer/manga-shelf/security/advisories/new) من فضلك، لا في بلاغ عام. إذا لم تُفتح لك تلك الصفحة فافتح بلاغًا يقول فقط إنك وجدت مشكلة أمان، دون أن تذكر ما هي.

قل أي إصدار عندك، وماذا فعلت، وماذا يستطيع غيرك أن يفعل بها. وإذا أرفقت ملفًا ضارًا فاكتب ذلك بجانبه.

يُصنع التطبيق في وقت الفراغ. يأتيك الرد حين يتوفر الوقت، والخطير أولًا. لا يُصلَح إلا أحدث إصدار، والتطبيق المثبّت يحدّث نفسه.

### ما الذي يُحسب

- ملف (أرشيف أو PDF أو كتاب أو صورة أو نسخة احتياطية أو ترجمة أو قائمة مواقع) يجعل التطبيق يشغّل شيئًا، أو يكتب خارج مجلده، أو يغيّر ملفاتك
- موقع يصل إلى جهازك أو شبكة بيتك عن طريق التطبيق، أو يخرج من النافذة التي فُتح فيها
- قائمة مواقع أو وصفة تشغّل شيئًا، أو ترسل التطبيق إلى غير الموقع الذي تخصه
- نص في موقع أو كتاب يعطي أوامر للبرنامج الذي يترجمه
- أي شيء يمرّر ملف تثبيت من غيرنا على أنه تحديث
- وصول رمز AniList أو مفتاح ComicVine الخاص بك إلى غيرك

لا يُحسب ما يعرضه الموقع نفسه، ولا ما يحتاج إلى شخص يتحكم بجهازك أصلًا.

### ما الذي يحميك

- مجلدات المانجا والكتب تُقرأ فقط.
- لا يأتي التطبيق بأي موقع. وقائمة المواقع والوصفات التي فيها بيانات فقط: لا يُشغَّل منها شيء، وما كان فيها خطأ يُترك.
- كل طلب إلى موقع يمر بفحص واحد يرفض عناوين جهازك وشبكة بيتك.
- الصفحات التي تحتاج إلى برامجها تُفتح في نافذة مخفية منفصلة، لا تصل إلى التطبيق ولا إلى ملفاتك ولا تحمّل شيئًا.
- الرموز والمفاتيح يشفّرها ويندوز لحسابك.
- تأتي التحديثات عبر HTTPS من إصدارات هذا المستودع، ويجب أن يطابق ملف التثبيت بصمة SHA-512 المنشورة معه. التطبيق غير موقّع، فمن يتحكم بهذا المستودع يتحكم بالتحديثات.

### المكان الوحيد لتحميله

لا يُنشر التطبيق إلا في <https://github.com/s7eer/manga-shelf>. يعرض GitHub بصمة SHA-256 بجانب كل ملف، وفي PowerShell يعرض هذا الأمر بصمة ملفك: <code dir="ltr">Get-FileHash .\Manga-Shelf-Setup-….exe</code>. يجب أن تتطابقا.

</div>
