/**
 * Days on which Japan's magazines do or do not come out against the rule, from the calendar the wholesalers print for a
 * whole year (www.torikyo.jp, 31 March and 1 October 2026). Sundays and public holidays are never days of sale. Data only,
 * typed by hand, good until the end of March 2028; the next year is announced in October 2027.
 */
import type { Day } from './days'

/** Saturdays on which magazines come out. From April 2027 there is none any more. */
export const SALE_SATURDAYS: ReadonlySet<Day> = new Set(['2026-04-11', '2026-05-02', '2026-05-09', '2026-09-26', '2026-11-28', '2027-02-27', '2027-03-27'])

/** Working days on which nothing is carried to the shops: around Obon, and two Fridays that give the drivers a rest. */
export const NO_SALE: ReadonlySet<Day> = new Set(['2026-08-13', '2026-08-14', '2027-06-11', '2027-07-09', '2027-08-12', '2027-08-13'])

/** The first day of sale in January. It was the 4th for a long time; the wholesalers moved it for 2028. */
export const firstSaleOf = (year: number): string => (year >= 2028 ? '01-05' : '01-04')
