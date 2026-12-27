/** The hidden window of measure.mjs: gives the page its pictures, has each one lettered and judged, and writes down what comes back. */
const { app, BrowserWindow } = require('electron')
const { createReadStream, readFileSync, writeFileSync } = require('node:fs')
const { createServer } = require('node:http')
const { join } = require('node:path')

const OUT = process.env.LETTERING_OUT
const { jobs, lettering } = JSON.parse(readFileSync(join(OUT, 'jobs.json'), 'utf8'))
app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  /** /page.js, /page.css and /assets are the bundle, /0, /1, ... the pictures of the jobs. */
  const server = createServer((request, response) => {
    const name = request.url.slice(1)
    if (!name) { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="page.css"><script type="module" src="page.js"></script>'); return }
    if (/\.(css|js)$/.test(name)) response.setHeader('content-type', name.endsWith('.js') ? 'text/javascript' : 'text/css')
    createReadStream(/^\d+$/.test(name) ? jobs[Number(name)].picture : join(OUT, 'app', name)).on('error', () => { response.statusCode = 404; response.end() }).pipe(response)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } })
  window.webContents.on('console-message', (event) => { if (event.level === 'error') console.log(`[page] ${event.message}`) })
  await window.loadURL(`http://127.0.0.1:${server.address().port}/`)
  const ask = (code) => window.webContents.executeJavaScript(code)
  // Without pages from outside the made-up ones are asked.
  const wanted = jobs.length ? jobs : (await ask('madeUp()')).map((page, madeUp) => ({ chapter: 'made-up', page, madeUp }))
  const pages = []
  for (const [index, { chapter, page, lines, madeUp }] of wanted.entries()) {
    try {
      const { look, ...facts } = await ask(`measure(${JSON.stringify({ picture: `/${index}`, page, lines, madeUp, lettering })})`)
      if (look) writeFileSync(join(OUT, `${chapter}-${String(page).padStart(3, '0')}-look.png`), Buffer.from(look.split(',')[1], 'base64'))
      pages.push({ chapter, page, ...facts })
    } catch (error) {
      console.log(`FAIL  ${chapter} ${page}: ${String(error).slice(0, 400)}`)
      process.exitCode = 1
    }
  }
  writeFileSync(join(OUT, 'facts.json'), JSON.stringify(pages))
  app.exit(process.exitCode ?? 0)
}).catch((error) => { console.log(`FAIL  ${error}`); app.exit(1) })
