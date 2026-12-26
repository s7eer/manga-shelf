// A table of known works, as somebody can have one in their data folder (docs/feed.md). It is packed as the app reads one.
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MARK_FROM, MARK_STEP, NAME_BYTES, NUMBER_OF_OTHERS, READER_STEP, WORK_BYTES } from '../../src/main/feed/known-format.ts'
import { nameKey } from '../../src/shared/title-key.ts'

/** `rows`: the best known first, each a name, or a name with its kind, its rating and flags ("gore love harem"). Every `half` works further on, only half as many know them. */
export function haveTable(userData, rows, half = 12) {
  const works = Buffer.alloc(rows.length * WORK_BYTES)
  const names = rows.map((row, at) => {
    const [name, { kind = 'manga', rating = 'safe', flags = '' } = {}] = [row].flat(), from = at * WORK_BYTES
    works[from] = ['manga', 'manhwa', 'manhua', 'comic'].indexOf(kind) | (['safe', 'suggestive', 'erotica'].indexOf(rating) << 2) | (['gore', 'love', 'harem'].reduce((sum, flag, bit) => sum + (flags.includes(flag) ? 1 << bit : 0), 0) << 4)
    works[from + 1] = Math.floor((9 - MARK_FROM) * MARK_STEP)
    works[from + 2] = Math.round(Math.log10(Math.max(1000, 300_000 / 2 ** (at / half))) * READER_STEP)
    works.writeUInt32BE(NUMBER_OF_OTHERS + at, from + 3)
    return Buffer.concat([createHash('sha256').update(nameKey(name)).digest().subarray(0, NAME_BYTES - 2), Buffer.from([at >> 8, at & 255])])
  })
  writeFileSync(join(userData, 'known-works.json'), JSON.stringify({ works: works.toString('base64'), names: Buffer.concat(names.sort(Buffer.compare)).toString('base64') }))
}
