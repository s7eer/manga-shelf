/**
 * The designs a person can choose. One more is a line in DESIGNS, and a ground of its own if none of these fits: everything
 * else is worked out from the two (palette.ts), and tests/look.test.ts says whether it can be read.
 */
export interface Ground {
  /** White or light paper: words are dark, and what is cut out of pictures has to be dark as well. */
  light: boolean
  bg: string        // behind everything
  surface: string   // cards, fields, dialogs
  raised: string    // plates
  edge: string      // borders, and plates under the mouse
  line: string      // between rows
  text: string      // words, and the plate of the next step
  press: string     // that plate under the mouse
  soft: string      // second words
  muted: string     // help, dates
  dim: string       // what is off
  on: string        // words on the plate of the next step
  panel: string     // what large pictures fade into
  /** Two colours that flow into each other from one side of the window to the other. `bg` is then what lies in the middle. */
  flow?: readonly [string, string]
}

const GROUNDS = {
  ink: { light: false, bg: '#08090b', surface: '#14161b', raised: '#1e2128', edge: '#2b2f38', line: '#1f222a', text: '#f4f5f7', press: '#d6d9df', soft: '#c6cbd3', muted: '#a2a8b3', dim: '#6d7480', on: '#0a0b0d', panel: '#0f1013' },
  black: { light: false, bg: '#000000', surface: '#0e0f12', raised: '#191b20', edge: '#292c34', line: '#191b20', text: '#ffffff', press: '#dcdfe4', soft: '#c9cdd5', muted: '#a2a8b3', dim: '#6d7480', on: '#000000', panel: '#050506' },
  white: { light: true, bg: '#f5f6f8', surface: '#ffffff', raised: '#e6e8ed', edge: '#cdd2da', line: '#dde0e6', text: '#0e1014', press: '#2c313a', soft: '#343a45', muted: '#565d6a', dim: '#7b8290', on: '#ffffff', panel: '#eceef2' },
  paper: { light: true, bg: '#f4eee2', surface: '#fcf8ef', raised: '#e8dfcd', edge: '#d2c6ae', line: '#e0d6c2', text: '#1b1712', press: '#39322a', soft: '#443c31', muted: '#655b4c', dim: '#867a67', on: '#fffaf0', panel: '#ece4d4' },
  night: { light: false, bg: '#080d1a', surface: '#111a2e', raised: '#1a2641', edge: '#293857', line: '#182339', text: '#eef3ff', press: '#cdd8f0', soft: '#bccae6', muted: '#93a4c6', dim: '#62749a', on: '#080d1a', panel: '#0c1323' },
  plum: { light: false, bg: '#120a12', surface: '#1f1420', raised: '#2c1d2e', edge: '#402c43', line: '#281a2a', text: '#fdf1f8', press: '#e6d2df', soft: '#dcc4d4', muted: '#b69bb0', dim: '#85697f', on: '#160c15', panel: '#180e18' },
  moss: { light: false, bg: '#080f0b', surface: '#111c15', raised: '#1a2a20', edge: '#2a4032', line: '#18261d', text: '#eff8f1', press: '#cfe0d4', soft: '#c0d4c6', muted: '#96ad9d', dim: '#657d6c', on: '#08100b', panel: '#0b140f' }
} satisfies Record<string, Ground>

export interface Design { id: string; name: string; ground: Ground; colour: string }

const design = (id: string, name: string, ground: keyof typeof GROUNDS, colour: string): Design => ({ id, name, ground: GROUNDS[ground], colour })
/** The first one is the standard, and stands in styles/system.css as well. */
export const DESIGNS: readonly Design[] = [
  design('ink', 'Ink', 'ink', '#ee4248'),
  design('white', 'White', 'white', '#e0323a'),
  design('paper', 'Paper', 'paper', '#c8392f'),
  design('black', 'Black', 'black', '#f4f5f7'),
  design('night', 'Night', 'night', '#4da3ff'),
  design('sakura', 'Sakura', 'plum', '#ff7ab8'),
  design('matcha', 'Matcha', 'moss', '#8fd14f'),
  design('gold', 'Gold', 'ink', '#f2b233')
]
export const INK = DESIGNS[0]
export const designOf = (id: unknown): Design | undefined => DESIGNS.find((one) => one.id === id)

/** Colours that go with every design. */
export const COLOURS: readonly { name: string; colour: string }[] = [
  { name: 'Red', colour: '#ee4248' }, { name: 'Orange', colour: '#f5802f' }, { name: 'Yellow', colour: '#f2c230' }, { name: 'Green', colour: '#43b562' },
  { name: 'Teal', colour: '#1fb5a8' }, { name: 'Blue', colour: '#4a90ff' }, { name: 'Violet', colour: '#9271f5' }, { name: 'Pink', colour: '#f268ab' }
]
