// Milestone 1: screenshots of the prototype and the app (empty library first).
import { launchApp, launchPrototype, shot } from './harness.mjs'

const proto = await launchPrototype()
await proto.page.waitForTimeout(1500)
await shot(proto.page, 'proto-library')
await proto.page.click('.series-card')
await proto.page.waitForTimeout(700)
await shot(proto.page, 'proto-shelf')
await proto.page.click('.spine:nth-child(4)')
await proto.page.waitForTimeout(900)
await shot(proto.page, 'proto-detail')
await proto.page.click('#read')
await proto.page.waitForTimeout(700)
await shot(proto.page, 'proto-reader')
await proto.app.close()

const { app, page } = await launchApp({ fresh: true })
await page.waitForTimeout(1200)
await shot(page, 'app-empty')
await app.close()
