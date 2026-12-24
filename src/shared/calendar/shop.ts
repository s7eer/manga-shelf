/**
 * Fujisan, a shop that sells nearly every magazine of Japan. The title of its page for the next issue names that issue and
 * its day as soon as somebody has registered it. It speaks where the magazine's own page prints no next day, and the
 * sentence names it. Pure. On 24 December 2026 27 of its days could be laid beside what the publishers print: all the same,
 * New Year included. Its rules let programs read these pages; only the day is taken, no cover and no text.
 */
import { addDays, makeDay, type Day } from './days'

export const SHOP = { name: 'Fujisan', url: 'https://www.fujisan.co.jp/' } as const
/** The page for the next issue of the magazine with this number (`shop` in magazine-list.ts). */
export const shopPage = (product: number): string => `${SHOP.url}product/${product}/next/`
export const isShopPage = (url: string): boolean => /^https:\/\/www\.fujisan\.co\.jp\/product\/\d{1,12}\/next\/$/.test(url)
/** All that is needed stands in the first of 360,000 letters: nothing is read after it. */
export const SHOP_READS = /<\/title>/i

/** What the shop says of a magazine. Null = nobody has registered the next issue yet. */
export interface ShopRead { next: Day | null }

/**
 * "週刊ヤングジャンプの次号【2027年1/30号 (発売日2027年01月07日)】". A day without the name of an issue ("…の次号【2027年01月26日発売号】")
 * is only the day the shop always counts with, so it is none. Null when this is not the shop's page as it was.
 */
export function readShop(html: string, today: Day): ShopRead | null {
  const title = /<title>([^<]{1,400})<\/title>/i.exec(html)?.[1].normalize('NFKC') ?? ''
  if (!title.includes('Fujisan')) return null
  const said = /の次号【[^【】]{1,80}\(発売日(\d{4})年(\d{1,2})月(\d{1,2})日\)\s*】/.exec(title)
  const day = said && makeDay(Number(said[1]), Number(said[2]), Number(said[3]))
  return { next: day && day >= addDays(today, -40) && day <= addDays(today, 130) ? day : null }
}
