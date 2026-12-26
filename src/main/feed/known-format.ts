/**
 * How a table of known works is packed: whoever builds one and the app that reads it share these numbers. The file has two
 * texts in base64, `works` and `names`.
 *
 *  - A work has seven bytes: kind (2 bits), rating (2) and flags (3), its mark, its readers, its number (four bytes).
 *  - A name has seven: the first five of its hash, and the place of its work. They stand in the order of their hashes; of
 *    several works with one name the most followed comes first.
 */
export const WORK_BYTES = 7
export const NAME_BYTES = 7
/** A mark is stored in steps of 1/32 from here on. */
export const MARK_FROM = 2
export const MARK_STEP = 32
/** The readers are stored as the logarithm of their number. */
export const READER_STEP = 45
/** Works AniList has no number for are counted from here on, far above all of its own. */
export const NUMBER_OF_OTHERS = 2 ** 31
