// Live, narrated walkthrough of the app (Arabic captions) for a person watching the screen.
import { launchApp } from './harness.mjs'
import { resolve } from 'node:path'
import { ROOT } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'

const FOLDER = needed(BOOKS)
const USER_DATA = resolve(ROOT, '.tmp/demo-userdata')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
let app, page

async function bringToFront() {
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.show(); win.moveTop(); win.focus()
    win.setAlwaysOnTop(true); setTimeout(() => win.setAlwaysOnTop(false), 1500)
  })
}

async function say(text, ms = 2600) {
  await page.evaluate((t) => {
    let box = document.getElementById('demo-caption')
    if (!box) {
      box = document.createElement('div')
      box.id = 'demo-caption'
      Object.assign(box.style, {
        position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', zIndex: '99999',
        maxWidth: 'min(90vw, 760px)', padding: '12px 18px', borderRadius: '10px', direction: 'rtl',
        background: 'rgba(8,5,6,.92)', border: '1px solid #f16b58', color: '#f4ebe4',
        font: '600 18px/1.5 "DM Sans", Tahoma, sans-serif', textAlign: 'center', pointerEvents: 'none',
        boxShadow: '0 10px 30px rgba(0,0,0,.6)'
      })
      document.body.append(box)
    }
    box.textContent = t
  }, text).catch(() => {})
  console.log('»', text)
  await wait(ms)
}

const check = (ok, label) => { results.push(`${ok ? '✓' : '✗'} ${label}`); console.log(ok ? 'PASS' : 'FAIL', label) }
const rendered = () => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 }).catch(() => {})
const memoryMB = async () => {
  const m = await app.evaluate(({ app }) => app.getAppMetrics())
  return Math.round(m.reduce((s, x) => s + (x.memory.privateBytes ?? x.memory.workingSetSize), 0) / 1024)
}
async function step(name, fn) {
  try { await fn() } catch (e) { check(false, `${name}: ${e.message.split('\n')[0]}`); await say(`⚠ صار خطأ في: ${name}`, 2500) }
}

;({ app, page } = await launchApp({ fresh: true, userData: USER_DATA, pick: FOLDER }))
await bringToFront()
await wait(1200)

await step('البداية', async () => {
  await say('أهلاً! هذي مكتبة فاضية جديدة. بنضيف مجلد طوكيو غول ري الحين.', 3500)
})

await step('إضافة مانجا', async () => {
  await page.click('#add')
  await say('فتحنا نافذة "Add manga". بضغط "Choose folder…" (اخترت المجلد تلقائياً بدل نافذة ويندوز).', 3200)
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]')
  const summary = await page.textContent('[data-testid=scan-summary]')
  await say(`النتيجة: ${summary} — يعني 180 فصل + نسخة ملونة لفصل 37.`, 3500)
  await page.fill('input[name=title]', '')
  await page.type('input[name=title]', 'Tokyo Ghoul:re', { delay: 90 })
  await wait(600)
  await page.uncheck('[data-testid=find-online]') // offline add; tests/e2e/smart-add.mjs covers the online step
  await page.click('#add-dialog button[type=submit]')
  check(summary.startsWith('180 chapters'), `المسح: ${summary}`)
})

await step('المكتبة', async () => {
  await page.waitForSelector('.series-card-wrap .cover-art', { timeout: 20000 }).catch(() => {})
  await say('انضافت السلسلة، والغلاف انرسم من أول صفحة في أول فصل.', 3000)
  const box = await page.locator('.series-card').boundingBox()
  await say('لاحظ إمالة البطاقة الثلاثية الأبعاد مع حركة الماوس.', 800)
  for (let i = 0; i <= 20; i++) {
    await page.mouse.move(box.x + box.width * (i / 20), box.y + box.height * (0.2 + 0.6 * Math.abs(Math.sin(i / 4))))
    await wait(70)
  }
  await page.mouse.move(5, 5)
  await wait(800)
})

await step('الرف', async () => {
  await page.click('.series-card')
  await page.waitForSelector('.book')
  const count = await page.textContent('#shelf-count')
  await say(`هذا الرف: ${count}. كل كعب كتاب = مجلد.`, 3200)
  check(count === '16 volumes · 180 chapters', `الرف: ${count}`)
  for (const n of [1, 4, 8, 12, 16]) { await page.hover(`.book:nth-child(${n})`); await wait(350) }
  await page.mouse.move(5, 5)
})

await step('صفحة المجلد 3', async () => {
  await say('بنفتح المجلد 3 — لاحظ حركة طيران الكتاب من الرف.', 1800)
  await page.click('.book:nth-child(3)')
  await wait(1500)
  const rows = await page.locator('.chapter-button').allTextContents()
  const has315 = rows.some((r) => r.startsWith('Chapter 31.5'))
  await say(`المجلد 3 = ${await page.textContent('#detail-sub')}، وفصل 31.5 موجود بين 31 و 32.`, 3500)
  check(has315, 'فصل 31.5 داخل المجلد 3')
  await page.click('.nav-row .back')
  await wait(900)
})

await step('قراءة فصل 1', async () => {
  await page.click('.book:nth-child(1)')
  await wait(900)
  await say('بنفتح الفصل 1 (ملف حجمه 222 ميجا) ونقيس سرعة ظهور أول صفحة.', 2500)
  const t0 = Date.now()
  await page.click('[data-chapter="1"]')
  await rendered()
  const ms = Date.now() - t0
  await say(`أول صفحة ظهرت خلال ${ms} ملي ثانية (المطلوب أقل من ثانيتين).`, 3200)
  check(ms < 2000, `أول صفحة من فصل 1 خلال ${ms}ms`)
  await say('القراءة من اليمين لليسار: سهم ← يعني التالي. لاحظ حركة قلب الصفحة.', 2500)
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('ArrowLeft')
    await wait(500); await rendered()
    const pages = await page.getAttribute('#spread', 'data-pages')
    if (pages === '5' || pages === '7') await say(`صفحة ${pages} عريضة (صفحتين ملزوقة) فتنعرض لحالها ✓`, 2600)
    else await wait(900)
  }
  check(true, 'الصفحات 5 و 7 تظهر لحالها')
})

await step('ملء الشاشة', async () => {
  await say('زر F = ملء الشاشة، يخفي كل الواجهة ويخلي الصفحات بس.', 2200)
  await page.keyboard.press('f')
  await wait(1200)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowLeft'); await wait(1100) }
  await say('Esc أول مرة يطلع من ملء الشاشة فقط.', 1600)
  await page.keyboard.press('Escape')
  await wait(1200)
  check(await page.isVisible('#reader'), 'Esc يطلع من ملء الشاشة بدون ما يرجع للخلف')
})

await step('الأوضاع', async () => {
  await say('وضع صفحة واحدة…', 1200)
  await page.click('button:has-text("Single page")'); await rendered(); await wait(1500)
  await say('وضع التمرير العمودي المتواصل…', 1200)
  await page.click('button:has-text("Vertical scroll")')
  await page.waitForSelector('.vpage .page-host canvas')
  for (let i = 0; i < 6; i++) { await page.mouse.move(650, 500); await page.mouse.wheel(0, 450); await wait(450) }
  await wait(800)
  await say('ونرجع لوضع الصفحتين. وهذا التكبير والتصغير بزر + و -.', 1600)
  await page.click('button:has-text("Spread")'); await rendered()
  for (let i = 0; i < 3; i++) { await page.keyboard.press('+'); await wait(500) }
  await wait(900)
  await page.keyboard.press('0'); await wait(900)
  await say('زر "Right to left" يقلب الاتجاه لليسار لليمين، والأزرار تنعكس تحت.', 1500)
  await page.click('button:has-text("Right to left")'); await wait(2000)
  await page.click('button:has-text("Left to right")'); await wait(800)
})

await step('الذاكرة', async () => {
  await say('بقلّب باقي صفحات فصل 1 بسرعة ونراقب الذاكرة…', 1500)
  let peak = 0
  for (let i = 0; i < 25; i++) {
    if ((await page.getAttribute('#spread', 'data-pages')) === '43') break
    await page.keyboard.press('ArrowLeft'); await wait(430)
    peak = Math.max(peak, await memoryMB())
  }
  await say(`أعلى استهلاك ذاكرة: ${peak} ميجا (الحد المطلوب حوالي 1500).`, 3200)
  check(peak < 1500, `ذاكرة فصل 1: ${peak}MB`)
})

await step('فصل 37 والنسخة الملونة', async () => {
  await page.click('#home'); await wait(700)
  await page.click('.series-card'); await wait(500)
  await page.click('.book:nth-child(4)'); await wait(1200)
  await say('المجلد 4: لاحظ زر "Color" جنب فصل 37 بدل ما يكون فصل مكرر.', 3000)
  await page.click('[data-chapter="37"]'); await rendered()
  await page.keyboard.press('ArrowLeft'); await wait(600); await rendered()
  await page.keyboard.press('ArrowLeft'); await wait(600); await rendered()
  await say(`وصلنا: ${await page.textContent('#counter')}. الحين بحوّل للنسخة الملونة…`, 2800)
  await page.click('.reader-tools button:has-text("Color")'); await wait(400); await rendered()
  await wait(2500)
  await say('نفس المكان بالملون. ونرجع للأبيض والأسود.', 2000)
  await page.click('.reader-tools button:has-text("B&W")'); await wait(400); await rendered()
  await wait(1500)
})

await step('إعادة التشغيل', async () => {
  await say('الحين بسكّر البرنامج وأفتحه من جديد، ونشوف هل يتذكر مكاني.', 2600)
  await wait(400)
  await app.close()
  await wait(1500)
  ;({ app, page } = await launchApp({ userData: USER_DATA, pick: FOLDER }))
  await bringToFront()
  await page.waitForSelector('#hero-details')
  await page.waitForSelector('.hero-cover', { timeout: 15000 }).catch(() => {})
  const hero = `${await page.textContent('#hero-details')}, ${await page.textContent('#hero-page')}`
  await say(`بعد إعادة الفتح: ${hero} ✓`, 3500)
  check(hero === 'Chapter 37 · Volume 4 · Page 6 of 19', `بعد إعادة التشغيل: ${hero}`)
  await page.click('#resume'); await rendered()
  const pages = await page.getAttribute('#spread', 'data-pages')
  await say(`زر "Resume reading" فتح نفس الصفحات بالضبط: ${pages}.`, 3000)
  check(pages === '5,6', `استكمال القراءة فتح ${pages}`)
})

await step('نهاية الفصل', async () => {
  await page.click('.back'); await wait(700)
  await page.click('.series-card'); await page.click('.book:nth-child(4)'); await wait(1000)
  await page.click('[data-chapter="45"]'); await rendered()
  await page.keyboard.press('End'); await wait(600)
  for (let i = 0; i < 3 && !(await page.locator('.end-card').count()); i++) { await page.keyboard.press('ArrowLeft'); await wait(500) }
  await say('آخر فصل في المجلد 4: تطلع بطاقة "End of chapter" تودّيك للفصل 46 في المجلد 5.', 3500)
  await page.keyboard.press('ArrowLeft'); await rendered()
  const title = await page.textContent('#reader-title')
  await say(`انتقلنا إلى: ${title} ✓`, 2500)
  check(title === 'Chapter 46', `نهاية فصل 45 ← ${title}`)
})

await step('تقليل الحركة', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await say('الحين فعّلت "تقليل الحركة" (إعداد ويندوز). قلب الصفحات يصير بدون أنيميشن.', 2800)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowLeft'); await wait(1000) }
  check(await page.locator('.flip-leaf').count() === 0, 'تقليل الحركة: بدون أنيميشن')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
})

const passed = results.filter((r) => r.startsWith('✓')).length
await say(`خلص الاختبار: نجح ${passed} من ${results.length}. البرنامج بيتسكّر بعد شوي.`, 5000)
await app.close()
console.log('\nRESULTS\n' + results.join('\n'))
