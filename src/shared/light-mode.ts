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
}

/** With as many processors as this a PC manages, whatever else it has. */
const ENOUGH_PROCESSORS = 12
/** A PC sold with 8 GB reports a little less, one with 16 GB far more. */
const LITTLE_MEMORY_GB = 8.5

export function needsLight({ processors, memoryGB, card }: Machine): boolean {
  if (processors <= 4 || memoryGB < 6) return true
  return processors < ENOUGH_PROCESSORS && (memoryGB <= LITTLE_MEMORY_GB || card === false)
}

/** `smooth`: the person turned on Smooth animations, and would miss them. By itself light mode never takes back a choice. */
export function lightMode(choice: LightChoice, machine: Machine, smooth = false): LightMode {
  return { choice, on: choice === 'auto' ? needsLight(machine) && !smooth : choice === 'on' }
}
