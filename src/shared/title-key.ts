/** The same work is written a little differently on every site: compare names without case, accents, spaces or punctuation. */
export const nameKey = (name: string): string => name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * For works on sites. Little pictures count there: "Demon Slayer - 👹📛" is a fan's comic, and not Demon Slayer. Stars and
 * hearts do not: "Lucky☆Star".
 */
export const workKey = (name: string): string => name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}\p{Emoji_Presentation}]+/gu, '')
