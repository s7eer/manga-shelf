/**
 * Shogakukan's page of an issue on sale: "「ビッグ スペリオール 2号」は2026/12/25に発売予定です。" stands there as soon as the next
 * one is fixed. Its address changes with every issue; the front page of the house, which pages.ts reads, leads to it. Pure.
 */
import { addDays, makeDay, type Day } from './days'

/** `code`: the number of the issue on sale, by the front page. */
export const issuePage = (code: string): string => `https://shogakukan-comic.jp/magazine?cd=${code}`
export const isIssuePage = (url: string): boolean => /^https:\/\/shogakukan-comic\.jp\/magazine\?cd=\d{6,14}$/.test(url)

export interface IssuePageRead {
  code: string
  /** Null = the next issue is not fixed yet. */
  next: Day | null
}

export function readIssuePage(html: string, code: string, today: Day): IssuePageRead | null {
  if (!html.includes('id="title_box"')) return null
  const said = /」は(\d{4})\/(\d{2})\/(\d{2})に発売予定/.exec(html)
  const day = said && makeDay(Number(said[1]), Number(said[2]), Number(said[3]))
  return { code, next: day && day >= addDays(today, -40) && day <= addDays(today, 130) ? day : null }
}
