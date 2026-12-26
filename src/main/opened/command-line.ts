import { resolve } from 'node:path'

export interface StartedAs {
  /** In a packaged app every word behind the program is the person's. Unpacked, those up to the folder of the app are Electron's. */
  packaged: boolean
  appPath: string
  /** The folder the program was started in. */
  cwd: string
}

/** The words behind the program: Electron's own, and those of the person. Null when the folder of an unpacked app is not among them. */
function split(argv: readonly string[], { packaged, appPath, cwd }: StartedAs): { own: string[]; others: string[] } | null {
  const last = packaged ? 0 : argv.findIndex((word, index) => index > 0 && !word.startsWith('-') && resolve(cwd, word).toLowerCase() === resolve(appPath).toLowerCase())
  return last < 0 ? null : { own: argv.slice(1, last + 1), others: argv.slice(last + 1).filter(Boolean) }
}
const isSwitch = (word: string): boolean => word.startsWith('-')
/** A path of more than 260 letters can come as "\\?\D:\…" or "\\?\UNC\nas\…": the library knows it without that. */
const plain = (path: string): string => path.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\(?=[a-z]:)/i, '')

/**
 * The files and folders on a command line, in full. Windows puts what was dropped on the program into one line. For what is
 * opened from the Explorer it starts the program once for each file.
 */
export function filesOnCommandLine(argv: readonly string[], as: StartedAs): string[] {
  // Windows reads "D:\" as D:": the last quote belongs to the path.
  const words = (split(argv, as)?.others ?? []).filter((word) => !isSwitch(word)).map((word) => word.replace(/"$/, '\\'))
  return [...new Map(words.map((word) => resolve(as.cwd, plain(word))).map((path) => [path.toLowerCase(), path])).values()]
}

/** What a restart is given: the same words, but not the files, which were opened long ago. */
export function wordsWithoutFiles(argv: readonly string[], as: StartedAs): string[] {
  const words = split(argv, as)
  return words ? [...words.own, ...words.others.filter(isSwitch)] : argv.slice(1)
}
