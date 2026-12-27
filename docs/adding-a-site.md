# Adding a site

[بالعربي](#إضافة-موقع)

The app comes without sites. Whoever wants one adds it, on their own computer and for themselves. No site stands in this repository, neither in the code
nor in a test or a text, and none is taken in: please do not ask for one in an issue, and do not send one in a pull request.

## In the app

1. Open **Sites** and paste the address of the site, as it stands in your browser.
2. The app opens the site and looks for its works, its search, their chapters, and the pages or the text of one of them. That can take a minute.
3. **Add this site**, or **Add site** when you have others already.

When it stops, it says why:

| It says | That means |
| --- | --- |
| The site didn't answer | The address is wrong, or the site is down. Open it in your browser |
| It asks to prove that you are human, or does not allow apps | The app leaves such a site alone. There is no way round it |
| It is mostly adult series | It cannot be added |
| No series, no chapters, no pages | The app cannot work out how this site is read. It needs a recipe, see below. Chapters that are sold stay closed with one, too |

What the app finds out is a **recipe**: a few lines of data that say where the site has what. It is no program.

- **Several sites at once:** a [site list](site-list.md) is a file, or an address where such a file lies. **Add** and **Open a site list…** open it, show what is
  in it, and add only what you tick. The app suggests no list.
- **Your own sites as a file:** **Save my sites…**, for your next computer. The backup has them as well.
- **The site has a new address:** **Change address** in its options. What you follow, read and saved there goes along.
- **The site looks different now** and reads wrong: remove it and add it again. It is worked out anew, and what you follow there goes on.
- **It is gone, or asks for a human check now:** its works stay in your library with everything that was saved, and can be read on from another site.

## Writing a recipe

Some sites cannot be worked out from their address: they answer with data, or have their chapters somewhere else. For these you write the recipe yourself.
It needs a text editor, a browser and a copy of this project ([CONTRIBUTING.md](../CONTRIBUTING.md) says how to get one).

1. **Look first.** Open the developer tools of your browser (F12), tab Network, and see what is asked for when the site shows its list, a search, a work and
   a chapter. Note these addresses.
2. **Write an entry** into a file on your computer, for example `D:/lists/sites.json`:

   ```json
   {
     "version": 1,
     "sites": [{
       "name": "Paper Moon", "language": "en", "baseUrl": "https://paper-moon.example",
       "recipe": { "render": [], "works": "works/*", "list": "/works?page={n}", "search": "/find?q={q}" }
     }]
   }
   ```

   Here a work lies at `/works/silver-road`, the list of all works at `/works?page=1`, and a search for "road" at `/find?q=road`. For many sites these
   four fields are enough. [Recipes](recipes.md) has the others: chapters or pages at an address of their own, sites that answer with data, novels, volumes.
3. **Try it:**

   ```
   npm run try-site -- paper-moon.example --list=D:/lists/sites.json
   ```

   Change the entry until every line says PASS.
4. **Open the file in the app:** **Sites**, **Open a site list…**.

## Trying a site

```
npm run try-site -- https://paper-moon.example
npm run try-site -- paper-moon.example --list=D:/lists/sites.json
npm run try-site -- fake-site.com
```

The first line works out how to read a site, as the app does, and prints its recipe. That is a good beginning for one of your own. The second reads the
site as its entry in a list says. The third is a made-up site: it shows how it looks when all is well.

It asks for one list, one search, one work, one chapter and one picture.

- **PASS**: a sensible answer.
- **FAIL**: the site answered, and it was read wrong. This is what has to be repaired.
- **NO ANSWER**: the site was silent or refused. That says nothing about the recipe. Try later, or open the site in a browser.
- **MOVED**: its address leads to another one.

Under a FAIL and a NO ANSWER stand the addresses that were asked, and what came: `404`, for example, is a page that is not there.

Ask real sites rarely: one run, then work with what you have seen.

## When the app reads pages wrong

A recipe can be right and a chapter still be missing, because the app takes something on the page for something else. This is a fault of the app, and worth
an issue or a repair. Leave out which site it is: the shape of the page is enough.

1. `npm run try-site -- <its address>`. The first line that is not PASS shows where to look. Open the address under it in a browser and compare.
2. When all of it is PASS, name one work by its address, and the number of a chapter:
   `npm run try-site -- https://paper-moon.example https://paper-moon.example/works/silver-road 12`
3. Mend what stands beside that line:

   | Line | Where it is read |
   | --- | --- |
   | works out nothing | `src/main/sources/detect-site.ts`, `learn-site.ts` and `learn-recipe.ts` |
   | list, search | `structure.ts` finds the works of a page, `cards.ts` what stands beside each, `data-works.ts` those in data |
   | work | `structure.ts`, `site-chapters.ts` and `data-chapters.ts` |
   | pages, picture | `structure.ts`, and `page-pieces.ts` for what a page loads later |
   | text | `novel-text.ts` |

   All of these lie in `src/main/sources`. They read every site alike, so a change has to be right for others too: bring a made-up page in the
   shape of the real one into a test first, and see it fail. No real text, covers, pages, names or addresses.
4. Run the same command again, then `npm run typecheck` and `npm test`. `npm run dev` shows the site in the app.

Nothing that gets past a human check, a sign-in, a paid chapter or a refusal is accepted.

---

<div dir="rtl">

## إضافة موقع

لا يأتي التطبيق بأي موقع. من أراد موقعًا أضافه بنفسه، على جهازه ولنفسه. لا يوجد في هذا المستودع أي موقع، لا في الكود ولا في اختبار ولا في نص، ولا يُقبل إدخال أي موقع: فضلًا لا تطلب موقعًا في بلاغ، ولا ترسل موقعًا في طلب دمج.

### في التطبيق

1. افتح صفحة **Sites** والصق عنوان الموقع كما هو في متصفحك.
2. يفتح التطبيق الموقع ويبحث عن أعماله وبحثه وفصولها، وعن صفحات أحد الفصول أو نصه. قد يأخذ ذلك دقيقة.
3. اضغط **Add this site**، أو **Add site** إذا كانت عندك مواقع من قبل.

إذا توقف فإنه يقول السبب:

| يقول | المعنى |
| --- | --- |
| الموقع لم يرد | العنوان خطأ، أو الموقع متوقف. افتحه في متصفحك |
| يطلب إثبات أنك إنسان، أو يرفض البرامج | يترك التطبيق مثل هذا الموقع. لا طريق للالتفاف عليه |
| أغلبه إباحي | لا يُضاف |
| لا أعمال، أو لا فصول، أو لا صفحات | لا يستطيع التطبيق أن يعرف كيف يُقرأ هذا الموقع. يحتاج إلى وصفة، وهي في الأسفل. والفصول المدفوعة تبقى مغلقة ولو كتبت وصفة |

ما يعرفه التطبيق عن الموقع اسمه **وصفة** (recipe): بضعة أسطر من البيانات تقول أين كل شيء في الموقع. ليست برنامجًا.

- **عدة مواقع مرة واحدة:** [قائمة المواقع](site-list.md) ملف، أو عنوان فيه ملف كهذا. تفتحها بـ **Add** أو **Open a site list…**، فيعرض التطبيق ما فيها ولا يضيف إلا ما تختاره. ولا يقترح التطبيق أي قائمة.
- **مواقعك في ملف:** الزر **Save my sites…**، لجهازك القادم. وهي في النسخة الاحتياطية أيضًا.
- **تغيّر عنوان الموقع:** **Change address** في خيارات الموقع. وينتقل معه ما تتابعه وما قرأته وما حفظته هناك.
- **تغيّر شكل الموقع** وصار يُقرأ خطأ: احذفه وأضفه من جديد. يتعرف التطبيق عليه مرة أخرى، ويستمر ما تتابعه هناك.
- **اختفى الموقع، أو صار يطلب إثبات أنك إنسان:** تبقى أعماله في مكتبتك مع كل ما حُفظ منها، وتستطيع أن تكمل قراءتها من موقع آخر.

### كتابة وصفة

بعض المواقع لا تكفي عناوينها: ترد ببيانات بدل الصفحات، أو تكون فصولها في مكان آخر. لهذه تكتب الوصفة بنفسك. تحتاج إلى محرر نصوص ومتصفح ونسخة من هذا المشروع ([صفحة المساهمة](../CONTRIBUTING.md#المساهمة) تقول كيف).

1. **انظر أولًا.** افتح أدوات المطور في متصفحك (F12)، ثم Network، وانظر ماذا يُطلب حين يعرض الموقع قائمته، والبحث، وعملًا، وفصلًا. اكتب هذه العناوين عندك.
2. **اكتب بيانات الموقع** في ملف على جهازك، مثل <code dir="ltr">D:/lists/sites.json</code>. المثال في [القسم الإنجليزي](#writing-a-recipe): العمل في <code dir="ltr">/works/silver-road</code>، وقائمة الأعمال في <code dir="ltr">/works?page=1</code>، والبحث في <code dir="ltr">/find?q=road</code>. تكفي هذه الحقول الأربعة لمواقع كثيرة، والباقي في [صفحة الوصفات](recipes.md).
3. **جرّبها** بهذا الأمر، وغيّر البيانات حتى يقول كل سطر PASS:

   <div dir="ltr">

   ```
   npm run try-site -- paper-moon.example --list=D:/lists/sites.json
   ```

   </div>
4. **افتح الملف في التطبيق:** صفحة **Sites** ثم **Open a site list…**.

إذا كانت الوصفة صحيحة والتطبيق يقرأ الصفحة خطأ فهذا خلل في التطبيق، وبلاغك عنه ينفع. لا تذكر أي موقع هو: يكفي شكل الصفحة.

</div>
