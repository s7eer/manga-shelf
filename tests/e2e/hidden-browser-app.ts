/** Runs inside Electron (started by hidden-browser.mjs): the app's own hidden browser against pages that mean no good. */
import { createServer, type RequestListener } from 'node:http'
import { app, BrowserWindow, session } from 'electron'
import { AddressGuard } from '../../src/main/address-guard'
import { PageBrowser } from '../../src/main/sources/page-browser'
import { findChapters, readPages } from '../../src/main/sources/structure'
import { makePng } from '../fixtures'

const ok = (value: unknown, label: string): void => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const nap = (ms: number) => new Promise((done) => setTimeout(done, ms))
const serve = (answer: RequestListener) => new Promise<string>((done) => {
  const server = createServer(answer).listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as { port: number }).port}`))
})

// The hidden browser may close its only window and open another.
app.on('window-all-closed', () => {})
void app.whenReady().then(async () => {
  /** A router, a camera, another program of this computer: nobody may ask it for anything. */
  const asked: string[] = []
  const home = await serve((request, response) => { asked.push(request.url ?? ''); response.writeHead(200, { 'access-control-allow-origin': '*' }).end('home') })
  const picture = makePng(700, 900)
  const links = Array.from({ length: 20 }, (_, index) => `<a href="/w/${index}">work ${index}</a>`).join('')
  const say = "const say = (text) => { const line = document.createElement('p'); line.className = 'said'; line.textContent = text; document.body.append(line) };"
  const pages: Record<string, string> = {
    dialogs: `<script>${say} const start = Date.now(); alert('Your PC is infected'); confirm('Call us?'); say('after ' + (Date.now() - start) + ' ms')</script>`,
    tampered: "<script>window.setTimeout = () => 0; Array.prototype.find = null; Object.defineProperty(document.documentElement, 'outerHTML', { get: () => 'stolen' })</script>",
    busy: '<script>setInterval(() => { const end = Date.now() + 45; while (Date.now() < end); }, 50)</script>',
    huge: `<div id="much"></div><script>document.getElementById('much').textContent = 'x'.repeat(20 * 1024 * 1024)</script>`,
    knocking: `<img src="${home}/picture"><iframe src="${home}/frame"></iframe><img src="/to-home"><script>${say}
      for (const at of ['${home}/fetch', '${home.replace('127.0.0.1', 'localhost')}/name', '/to-home', '${home.replace('http', 'ws')}/socket']) {
        if (at.startsWith('ws')) { try { new WebSocket(at) } catch {} } else fetch(at, { mode: 'no-cors' }).then(() => say('reached ' + at), () => {})
      }</script>`,
    clinging: "<script>addEventListener('pagehide', () => { while (true); }); addEventListener('beforeunload', () => { while (true); })</script>",
    // Lumen: twenty chapters at a time, the others behind buttons with numbers. The comments below have a pager of their own.
    'title/road': `<h1>Road</h1><section><div id="rows"></div><nav class="pagination" id="pager"></nav></section>
      <section><div id="talk"></div><button id="talk-next">Next</button></section>
      <script>let at = 1, talk = 1; const all = 176, most = 9;
      const draw = () => { document.getElementById('rows').innerHTML = Array.from({ length: 20 }, (_, i) => all - (at - 1) * 20 - i).filter((n) => n > 0).map((n) => '<div class="chapter"><a href="/title/road/chapter/' + (n * 7919).toString(36) + '"><img src="/flag.png"><span>Ch. ' + n + '</span></a><span class="time">' + n + ' days ago</span></div>').join(''); 
        const from = Math.max(1, Math.min(at - 2, most - 4)); document.getElementById('pager').innerHTML = [0, 1, 2, 3, 4].map((n) => '<button' + (from + n === at ? ' aria-current="page"' : '') + '>' + (from + n) + '</button>').join('') + (from + 4 < most ? '<button aria-label="Next page"><i></i></button><button aria-label="Last page"></button>' : '');
        document.querySelectorAll('#pager button').forEach((button) => { button.onclick = () => { const to = button.innerText ? Number(button.innerText) : button.ariaLabel === 'Next page' ? at + 1 : most; at = to; setTimeout(draw, 120) } }) };
      const chat = () => { document.getElementById('talk').innerHTML = [1, 2, 3, 4].map((n) => '<a href="/u/' + talk + '-' + n + '">reader ' + n + '</a>').join('') };
      document.getElementById('talk-next').onclick = () => { talk++; chat() }; draw(); chat()</script>`,
    chapter: `<div>${Array.from({ length: 6 }, (_, index) => `<div style="height:900px"><img data-late="/pages/${index + 1}.png" width="700"></div>`).join('')}</div>
      <script>new IntersectionObserver((seen) => seen.forEach((entry) => { if (entry.isIntersecting) entry.target.src = entry.target.dataset.late })).constructor;
      const eye = new IntersectionObserver((seen) => seen.forEach((entry) => { if (entry.isIntersecting && !entry.target.src) entry.target.src = entry.target.dataset.late }));
      document.querySelectorAll('img').forEach((image) => eye.observe(image))</script>`
  }
  const site = await serve((request, response) => {
    const path = request.url ?? '/'
    if (path === '/to-home') return response.writeHead(302, { location: `${home}/redirected` }).end()
    if (path.startsWith('/pages/')) return response.writeHead(200, { 'content-type': 'image/png' }).end(picture)
    return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<html><body>${links}${pages[path.slice(1)] ?? ''}</body></html>`)
  })
  const guard = new AddressGuard({ resolve: async (host) => (await session.defaultSession.resolveHost(host)).endpoints.map((entry) => entry.address), allowed: () => [site] })
  const browser = new PageBrowser(guard.allows)
  const read = async (page: string, purpose: 'work' | 'chapter' = 'work') => {
    const start = Date.now()
    const html = await browser.render(`${site}/${page}`, purpose).catch((error: Error) => `ERROR ${error.message}`)
    return { html, seconds: (Date.now() - start) / 1000, said: [...html.matchAll(/<p class="said">([^<]*)/g)].map((match) => match[1]) }
  }

  const dialogs = await read('dialogs')
  ok(/^after \d{1,3} ms$/.test(dialogs.said[0] ?? ''), `a message box is never shown (the page went on ${dialogs.said[0]})`)
  const tampered = await read('tampered')
  ok(tampered.seconds < 12 && tampered.html.includes('work 19'), `a page that breaks its own tools is read all the same (${tampered.seconds.toFixed(1)} s)`)
  const huge = await read('huge')
  ok(huge.html.length > 11 * 1024 * 1024 && huge.html.length <= 12 * 1024 * 1024, `an enormous page is cut (${(huge.html.length / 1024 / 1024).toFixed(1)} million letters)`)

  const knocking = await read('knocking')
  ok(knocking.html.includes('work 19') && asked.length === 0, `a page cannot reach this computer: by address, by name, through a redirect or a frame (${asked.join(', ') || 'nothing arrived'})`)
  ok(await guard.allows('https://example.com/') || (await guard.allows('https://no-such-name.invalid/')), 'and sites on the internet are not in the way of that')

  const chapter = await read('chapter', 'chapter')
  const images = readPages(chapter.html, `${site}/chapter`).images
  ok(images.length === 6 && images.every((image, index) => image === `${site}/pages/${index + 1}.png`), `pages that load while reading are all found, in order (${images.length} of 6)`)

  const list = await read('title/road')
  const chapters = findChapters(list.html, `${site}/title/road`)
  const numbers = chapters.map((chapter) => chapter.number).sort((a, b) => a! - b!)
  ok(numbers.length === 176 && numbers.every((number, index) => number === index + 1), `a list of chapters in pages behind buttons is read to its end (${numbers.length} of 176, ${list.seconds.toFixed(1)} s)`)
  ok(chapters.find((chapter) => chapter.number === 3)?.dateText === '3 days ago', 'each with its own day')
  ok(/href="\/u\/1-1"/.test(list.html), 'and nobody turns the pages of the comments')

  await read('busy')
  app.getAppMetrics()
  await nap(3000)
  const busy = app.getAppMetrics().filter((metric) => metric.type === 'Tab').reduce((sum, metric) => sum + metric.cpu.percentCPUUsage, 0)
  ok(busy < 1.5, `a page stops computing once it was read (${busy.toFixed(1)} % of the processor)`)
  ok(BrowserWindow.getAllWindows().length === 1 && BrowserWindow.getAllWindows()[0].webContents.getURL() === 'about:blank', 'an empty page has taken its place')

  await read('clinging')
  const after = await read('dialogs')
  ok(after.said.length === 1 && after.seconds < 15, `a page that will not let go does not hold up the next one (${after.seconds.toFixed(1)} s)`)
  browser.close()
  app.exit(process.exitCode as number | undefined ?? 0)
}).catch((error) => { console.log('FAIL ', error); app.exit(1) })
