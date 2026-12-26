/**
 * The data that sites made with TanStack Router send along with a page: every object it was made of, in a script
 * `$_TSR.router=($R=>$R[0]={…,initialPosts:$R[175]=[$R[176]={id:552,slug:"…",isNovel:!1},…]})($R["tsr"])`. That is
 * JavaScript and not JSON. It is read here word by word, and never run.
 */

const CONTROL: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '', f: '', v: '', 0: '' }

/** The text behind the escapes of a JavaScript string, in one pass: `\\n` is a backslash and an n, not a new line. */
export const jsString = (text: string): string =>
  text.replace(/\\(?:x([0-9a-f]{2})|u([0-9a-f]{4})|([^]))/gi, (_, byte: string | undefined, unit: string | undefined, letter: string) =>
    (byte ?? unit ? String.fromCharCode(parseInt((byte ?? unit)!, 16)) : CONTROL[letter] ?? letter))

const START = '$_TSR.router='
/** Data lies a few boxes deep. A page that is broken, or means harm, can go on for ever. */
const DEEPEST = 40
const NAME = /(?:([A-Za-z_$][\w$]*)|"((?:[^"\\]|\\[^])*)"|(\d+)):/y
const PUT_ASIDE = /\$R\[(\d+)\]=/y
const PLAIN = /\$R\[(\d+)\]|!0|!1|null|void 0|-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?![\w$])/iy
const DATE = /new Date\("([^"]*)"\)/y

/** The script with the data; null on a page without one. */
export function routerData(html: string): string | null {
  const from = html.indexOf(START)
  if (from < 0) return null
  const end = html.indexOf('</script>', from)
  return html.slice(from + START.length, end < 0 ? undefined : end)
}

class Reader {
  /** Objects that were put aside for later: `$R[12]={…}`, then `$R[12]` alone. */
  private readonly aside = new Map<string, unknown>()

  constructor(private readonly code: string, private at: number) {}

  private take(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.at
    const found = pattern.exec(this.code)
    if (found) this.at = pattern.lastIndex
    return found
  }

  /** The whole of what stands here, up to the next name. */
  whole(): unknown {
    const value = this.value()
    // "posts:$R[1]($R[2])" is work to do, and no value.
    if (this.at < this.code.length && !/[,}\])]/.test(this.code[this.at])) throw new Error('not data')
    return value
  }

  /** What stands here. Throws at anything that is not plain data. */
  value(depth = 0): unknown {
    if (depth > DEEPEST) throw new Error('too deep')
    const name = this.take(PUT_ASIDE)?.[1]
    const letter = this.code[this.at]
    if (letter === '{' || letter === '[') {
      const box: Record<string, unknown> | unknown[] = letter === '{' ? {} : []
      // Before it is filled: what is in it can point back to it.
      if (name) this.aside.set(name, box)
      this.fill(box, letter === '{' ? '}' : ']', depth)
      return box
    }
    const value = this.plain()
    if (name) this.aside.set(name, value)
    return value
  }

  private fill(box: Record<string, unknown> | unknown[], end: string, depth: number): void {
    this.at++
    while (this.code[this.at] !== end) {
      if (Array.isArray(box)) box.push(this.value(depth + 1))
      else {
        const said = this.take(NAME)
        if (!said) throw new Error('no name')
        const key = said[1] ?? said[3] ?? jsString(said[2])
        const value = this.value(depth + 1)
        if (key !== '__proto__') box[key] = value
      }
      if (this.code[this.at] === ',') this.at++
      else if (this.code[this.at] !== end) throw new Error('no end')
    }
    this.at++
  }

  private plain(): unknown {
    if (this.code[this.at] === '"') return this.text()
    const date = this.take(DATE)
    if (date) return date[1]
    const found = this.take(PLAIN)
    if (!found) throw new Error('not data')
    if (found[1] !== undefined) return this.aside.get(found[1])
    const word = found[0]
    return word === '!0' ? true : word === '!1' ? false : word === 'null' ? null : word === 'void 0' ? undefined : Number(word)
  }

  private text(): string {
    const from = this.at + 1
    for (let end = this.code.indexOf('"', from); end >= 0; end = this.code.indexOf('"', end + 1)) {
      let slashes = 0
      while (this.code[end - 1 - slashes] === '\\') slashes++
      if (slashes % 2) continue
      this.at = end + 1
      return jsString(this.code.slice(from, end))
    }
    throw new Error('no end')
  }
}

/** Every value the data has under this name, in its order. What cannot be read is left out. */
export function valuesOf(data: string, name: string): unknown[] {
  return [...data.matchAll(new RegExp(`(?<![\\w$])${name}:`, 'g'))].flatMap(({ index, 0: found }) => {
    try {
      return [new Reader(data, index + found.length).whole()]
    } catch {
      return []
    }
  })
}
