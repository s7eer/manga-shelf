/** The same work is written a little differently on every site: compare names without case, accents, spaces or punctuation. */
export const nameKey = (name: string): string => name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
