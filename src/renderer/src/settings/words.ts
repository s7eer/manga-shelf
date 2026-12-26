import { plural } from '../components/common'

/** Counts and days in the words of the settings: English around them, whatever Windows speaks. */
export const manyOf = (count: number, word: string): string => plural(count, word).replace(/^\d+/, count.toLocaleString('en-US'))
export const dayOf = (at: number): string => new Date(at).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
export const timeOf = (at: number): string => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
