/**
 * Light mode: on a PC that has little to spare the app leaves out what is only beautiful (shadows, blur, movement) and
 * does less ahead of time. The words, the pages and how sharp they are stay the same.
 */
export type LightChoice = 'auto' | 'on' | 'off'
export const isLightChoice = (value: unknown): value is LightChoice => value === 'auto' || value === 'on' || value === 'off'

/** What is looked at to decide. */
export interface Machine {
  /** Logical processors: what Windows calls threads. */
  processors: number
  memoryGB: number
  /** A real graphics card, built in or not; null while that is not known. */
  card: boolean | null
}

export interface LightMode {
  choice: LightChoice
  on: boolean
  /** One sentence for the settings: what is on, and why. */
  why: string
}

/** With as many processors as this a PC manages, whatever else it has. */
const ENOUGH_PROCESSORS = 12
/** A PC sold with 8 GB reports a little less, one with 16 GB far more. */
const LITTLE_MEMORY_GB = 8.5

export function needsLight({ processors, memoryGB, card }: Machine): boolean {
  if (processors <= 4 || memoryGB < 6) return true
  return processors < ENOUGH_PROCESSORS && (memoryGB <= LITTLE_MEMORY_GB || card === false)
}

/** "4 processors, 8 GB of memory and no graphics card" */
function describe({ processors, memoryGB, card }: Machine): string {
  const parts = [`${processors} ${processors === 1 ? 'processor' : 'processors'}`, `${Math.round(memoryGB)} GB of memory`, ...(card === null ? [] : [card ? 'a graphics card' : 'no graphics card'])]
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/** `smooth`: the person turned on Smooth animations, and would miss them. By itself light mode never takes back a choice. */
export function lightMode(choice: LightChoice, machine: Machine, smooth = false): LightMode {
  const light = needsLight(machine)
  if (choice !== 'auto') return { choice, on: choice === 'on', why: `You turned it ${choice}. By itself it would be ${light && !smooth ? 'on' : 'off'} here.` }
  if (light && smooth) return { choice, on: false, why: 'It is off, because you turned on Smooth animations.' }
  return { choice, on: light, why: light ? `It is on, because this PC has ${describe(machine)}.` : `It is off, because this PC has enough: ${describe(machine)}.` }
}
