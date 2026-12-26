/** A small table of known works for the tests, packed as the app reads one (src/main/feed/known-format.ts). The numbers are rounded. */
import { createHash } from 'node:crypto'
import { MARK_FROM, MARK_STEP, NAME_BYTES, NUMBER_OF_OTHERS, READER_STEP, WORK_BYTES } from '../src/main/feed/known-format'
import { KnownWorks } from '../src/main/feed/known-works'
import { nameKey } from '../src/shared/title-key'

type Row = [names: string | string[], kind: 'manga' | 'manhwa' | 'manhua' | 'comic', rating: 'safe' | 'suggestive' | 'erotica', mark: number, readers: number, aniList: number | null, flags?: string]
const ROWS: Row[] = [
  [['Solo Leveling', 'Na Honjaman Level-Up', 'I Level Up Alone'], 'manhwa', 'safe', 9.32, 320_000, 105398],
  ['Berserk', 'manga', 'erotica', 9.7, 215_000, 30002, 'gore'],
  ['Chainsaw Man', 'manga', 'suggestive', 9.22, 205_000, 105778, 'gore'],
  ['Mushoku Tensei', 'manga', 'suggestive', 8.56, 185_000, 85564, 'love harem'],
  ['One Piece', 'manga', 'suggestive', 9.55, 143_000, 30013, 'gore'],
  ['Kusuriya no Hitorigoto', 'manga', 'suggestive', 9.5, 143_000, 99022, 'love'],
  [['SPY×FAMILY', 'Spy x Family'], 'manga', 'safe', 9.25, 136_000, 108556, 'love'],
  ['Omniscient Reader’s Viewpoint', 'manhwa', 'safe', 9.38, 129_000, 119257],
  ['Redo of Healer', 'manga', 'erotica', 6.56, 123_000, 100476, 'gore love harem'],
  ['Dandadan', 'manga', 'suggestive', 9.38, 117_000, 132029, 'gore love'],
  [['Gokushufudou', 'The Way of the Househusband'], 'manga', 'safe', 9.19, 111_000, 101233],
  ['Blue Lock', 'manga', 'safe', 9.34, 111_000, 106130],
  ['Vinland Saga', 'manga', 'suggestive', 9.5, 105_000, 30642, 'gore'],
  ['Vagabond', 'manga', 'erotica', 9.66, 86_000, 30656, 'gore'],
  ['Oyasumi Punpun', 'manga', 'safe', 9.38, 81_000, 34632, 'gore love'],
  ['Made in Abyss', 'manga', 'suggestive', 9.38, 77_000, 86551, 'gore love harem'],
  ['Overlord', 'manga', 'suggestive', 8.88, 70_000, 85934, 'gore love harem'],
  ['Kingdom', 'manga', 'suggestive', 9.47, 63_000, 46765, 'gore'],
  ['Hunter x Hunter', 'manga', 'suggestive', 9.53, 57_000, 30026, 'gore'],
  ['Hochiya-san is a Handful', 'manga', 'suggestive', 8.38, 57_000, 204103, 'love'],
  ['Goblin Slayer', 'manga', 'suggestive', 8.75, 57_000, 87321, 'gore love harem'],
  ['Tokyo Ghoul', 'manga', 'safe', 9.16, 54_000, 63327, 'gore'],
  ['Yotsuba to!', 'manga', 'safe', 9.6, 51_000, 30104],
  ['Dorohedoro', 'manga', 'suggestive', 9.34, 51_000, 31133, 'gore'],
  ['Seitokai ni mo Ana wa Aru!', 'manga', 'suggestive', 8.91, 42_000, 147863, 'love'],
  [['Bungou Stray Dogs', 'Bungo Stray Dogs'], 'manga', 'suggestive', 9.56, 42_000, 85307, 'gore'],
  ['Monster', 'manga', 'suggestive', 9.44, 38_000, 30001, 'gore'],
  ['Tower Of God', 'manhwa', 'safe', 8.88, 36_000, 85143],
  ['Interspecies Reviewers', 'manga', 'erotica', 8.5, 36_000, 101175, 'love'],
  ['Blame!', 'manga', 'safe', 9.13, 34_000, 30149, 'gore'],
  ['Bleach', 'manga', 'safe', 8.66, 31_000, 30012],
  ['Martial Peak', 'manhua', 'suggestive', 8.41, 28_000, 104494, 'love harem'],
  ['A Skeleton Who Was The Brave', 'manga', 'suggestive', 8.22, 25_000, 117430],
  ['Gantz', 'manga', 'suggestive', 8.47, 24_000, 30564, 'gore love'],
  ['Homunculus', 'manga', 'suggestive', 8.88, 24_000, 30936, 'gore'],
  ['The Novel’s Extra (Remake)', 'manhwa', 'safe', 8.94, 21_500, 152128],
  ['Naruto', 'manga', 'suggestive', 8.47, 20_500, 30011, 'gore'],
  ['Nana', 'manga', 'suggestive', 9.47, 20_500, 30028, 'love'],
  ['Pluto', 'manga', 'safe', 9.16, 16_700, 30745, 'gore'],
  ['Rebirth of the Urban Immortal Cultivator', 'manhua', 'safe', 7.41, 14_300, 110744],
  ['Fool Night', 'manga', 'safe', 9.04, 13_600, 126559],
  ['Akira', 'manga', 'safe', 9, 11_700, 30664, 'gore'],
  ['Freezing', 'manga', 'suggestive', 7.25, 11_700, 35911, 'love harem'],
  [['Huǒfèng Liáoyuán', 'The Ravages of Time'], 'manhua', 'safe', 8.91, 8600, 31320, 'love'],
  ['Elfen Lied', 'manga', 'suggestive', 7.91, 7700, 30933, 'gore love'],
  ['Black Haze', 'manhwa', 'safe', 8.69, 5700, 85286],
  ['Ichi the Killer', 'manga', 'suggestive', 8.31, 4400, 30932, 'gore'],
  ['Pochamani', 'manga', 'safe', 8.19, 3200, 69731, 'love'],
  // Two works of one name, and only one of them is harmless.
  ['Kill My Love', 'manhua', 'erotica', 8.13, 2000, null, 'love'],
  ['Kill My Love', 'manhua', 'safe', 7.81, 660, 143905, 'love']
]

/** The two texts of such a file. */
export function packed(rows: readonly Row[] = ROWS): { works: string; names: string } {
  const works = Buffer.alloc(rows.length * WORK_BYTES)
  const names = rows.flatMap(([called, kind, rating, mark, readers, aniList, flags = ''], at) => {
    const from = at * WORK_BYTES, bits = ['gore', 'love', 'harem'].reduce((sum, flag, bit) => sum + (flags.includes(flag) ? 1 << bit : 0), 0)
    works[from] = ['manga', 'manhwa', 'manhua', 'comic'].indexOf(kind) | (['safe', 'suggestive', 'erotica'].indexOf(rating) << 2) | (bits << 4)
    works[from + 1] = Math.floor((mark - MARK_FROM) * MARK_STEP)
    works[from + 2] = Math.round(Math.log10(readers) * READER_STEP)
    works.writeUInt32BE(aniList ?? NUMBER_OF_OTHERS + at, from + 3)
    return [called].flat().map((name) => Buffer.concat([createHash('sha256').update(nameKey(name)).digest().subarray(0, NAME_BYTES - 2), Buffer.from([at >> 8, at & 255])]))
  })
  return { works: works.toString('base64'), names: Buffer.concat(names.sort(Buffer.compare)).toString('base64') }
}
export const TABLE = new KnownWorks(packed())
