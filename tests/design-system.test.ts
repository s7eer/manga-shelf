/** Keeps every stylesheet on the values of styles/system.css. The rules are explained in docs/design-system.md. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const RENDERER = resolve(__dirname, '../src/renderer/src')
const STYLES = join(RENDERER, 'styles')

interface Declaration { at: string; selector: string; name: string; value: string }

/** Every declaration of a stylesheet, with the rule it belongs to and its line. */
function declarations(file: string, css: string): Declaration[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
  const found: Declaration[] = []
  const open: string[] = []
  let start = 0
  const take = (end: number) => {
    const raw = text.slice(start, end)
    const colon = raw.indexOf(':')
    if (colon < 0 || open.length === 0) return
    const line = text.slice(0, start + raw.search(/\S/)).split('\n').length
    found.push({ at: `${file}:${line}`, selector: open[open.length - 1], name: raw.slice(0, colon).trim(), value: raw.slice(colon + 1).trim() })
  }
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') { open.push(text.slice(start, i).trim()); start = i + 1 }
    else if (text[i] === ';') { take(i); start = i + 1 }
    else if (text[i] === '}') { take(i); open.pop(); start = i + 1 }
  }
  return found
}

/** The value without what is inside clamp(), calc(), min() and the like: those are sizes that follow the window. */
function outsideFunctions(value: string): string {
  let depth = 0
  return [...value].filter((letter) => {
    if (letter === '(') depth++
    const keep = depth === 0
    if (letter === ')') depth--
    return keep
  }).join('')
}

const pixels = (value: string): number[] => [...outsideFunctions(value).matchAll(/(-?\d*\.?\d+)px/g)].map((match) => Math.abs(Number(match[1])))
const isSpace = (name: string) => /^((row|column)-)?gap$|^(margin|padding)(-|$)/.test(name)

const RULES: { rule: string; broken(declaration: Declaration): boolean }[] = [
  { rule: 'colours come from system.css', broken: ({ value }) => /#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch)a?\(/i.test(value.replace(/url\([^)]*\)/g, '')) },
  { rule: 'type is one of the --t- sizes', broken: ({ name, value }) => (name === 'font' || name === 'font-size') && /\d(px|rem|vw)/.test(value) },
  { rule: 'weights are 400, 500, 600 or 700', broken: ({ name, value }) => (name === 'font' || name === 'font-weight') && /\b[1-9]\d\d\b/.test(value) && !/\b[4-7]00\b/.test(value) },
  { rule: 'corners are one of the --r- values', broken: ({ name, value }) => /^border.*radius$/.test(name) && /[1-9]\d*(px|rem)/.test(value) },
  // Hairlines (1-2px) and the size of a whole area (60px and up) are not steps of the scale.
  { rule: 'space is one of the --s steps', broken: ({ name, value }) => isSpace(name) && pixels(value).some((px) => px > 2 && px < 60) },
  { rule: 'movement uses --quick, --move or --settle', broken: ({ name, value }) => /^(transition|animation)(-duration)?$/.test(name) && !value.includes('infinite') && /(?<![\w.])\d*\.?\d*[1-9]\d*m?s\b/.test(value) },
  { rule: 'pointing at something does not give it the colour of a place, or of a fault', broken: ({ selector, value }) => /:(hover|focus)|\[data-pointed\]/.test(selector) && !/remove|cancel|unfollow|danger|variant/.test(selector) && /var\(--(red|rose|maroon|accent[\w-]*)\)/.test(value) },
  // Every element that comes anywhere on it would have all others looked at again (docs/design-system.md, "A wall of covers stays light").
  { rule: 'no rule asks what is inside the whole page', broken: ({ selector }) => /(?:\.shell|body|#root|#scene)[^\s,]*:has\(|html[^\s,]*:has\([^)]*\)\s+[^\s,]/.test(selector) }
]

const sheets = readdirSync(STYLES).filter((file) => file.endsWith('.css') && file !== 'system.css')
const all = sheets.flatMap((file) => declarations(file, readFileSync(join(STYLES, file), 'utf8')))
const system = declarations('system.css', readFileSync(join(STYLES, 'system.css'), 'utf8'))

describe('design system', () => {
  it('reads the stylesheets', () => expect(all.length).toBeGreaterThan(1000))

  it.each(RULES)('$rule', ({ broken }) =>
    expect(all.filter(broken).map(({ at, selector, name, value }) => `${at}  ${selector} { ${name}: ${value} }`)).toEqual([]))

  it('uses no value that is not defined', () => {
    const code = readdirSync(RENDERER, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file)).map((file) => readFileSync(join(RENDERER, file), 'utf8')).join('\n')
    const known = new Set([...system, ...all].map(({ name }) => name))
    const unknown = all.flatMap(({ at, value }) => [...value.matchAll(/var\((--[\w-]+)\s*(,)?/g)]
      .filter(([, name, fallback]) => !fallback && !known.has(name) && !code.includes(name)).map(([, name]) => `${at}  ${name}`))
    expect(unknown).toEqual([])
  })

  it('keeps colours out of the components', () => {
    const files = readdirSync(RENDERER, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'))
    const raw = files.flatMap((file) => readFileSync(join(RENDERER, file), 'utf8').split('\n')
      .flatMap((line, index) => (/(style=|[cC]olor:)[^\n]*['"`]#[0-9a-f]{3,8}/i.test(line) ? [`${file}:${index + 1}`] : [])))
    expect(raw).toEqual([])
  })
})
