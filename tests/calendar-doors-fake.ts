/** The new doors of the calendar for the tests: every address answers with its saved piece of 24 December 2026. No network. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const piece = (name: string): string => readFileSync(resolve(__dirname, 'fixtures/calendar/next-days', name), 'utf8')
export const shopTitle = (name: string, day: string | null, usual = '2027年01月26日'): string =>
  `<html><head><title>${name}の次号【${day ? `2027年2月号 (発売日${day})` : `${usual}発売号`}】| 雑誌/定期購読の予約はFujisan</title></head></html>`

/** What is at this address, or null when it is none of the new doors. */
export function doorAt(url: string): string | null {
  const path = url.replace(/^https:\/\//, '')
  if (/^comic-walker\.com\/label\/\w+\/serialization$/.test(path)) return piece('kadocomi-apanta.html')
  if (path === 'comic-zenon.com/series') return piece('zenon-series.html')
  if (/^(?:shonenjumpplus\.com|tonarinoyj\.jp)\/rss\/series\/\d+$/.test(path)) return piece('jumpplus-feed.xml').replaceAll('https://shonenjumpplus.com', url.split('/rss/')[0])
  if (/^shonenjumpplus\.com\/episode\/\d+$/.test(path)) return piece('jumpplus-newest-chapter.html')
  if (/^tonarinoyj\.jp\/episode\/\d+$/.test(path)) return piece('tonari-newest-chapter.html')
  if (/^pocket\.shonenmagazine\.com\/title\//.test(path)) return piece('magapoke-fragrant-flower.html')
  if (/^www\.ganganonline\.com\/title\//.test(path)) return piece('ganganonline-title.html')
  if (/^www\.fujisan\.co\.jp\/product\/2680\/next\/$/.test(path)) return piece('fujisan-next-youngjump.html')
  if (/^www\.fujisan\.co\.jp\/product\/1132\/next\/$/.test(path)) return shopTitle('週刊少年マガジン', '2027年01月06日')
  if (/^www\.fujisan\.co\.jp\/product\/\d+\/next\/$/.test(path)) return piece('fujisan-next-cookie.html')
  return null
}
