import type { ChapterName } from './chapter-name'

/** A name as it was read alone. */
export interface ReadName {
  name: string
  read: Pick<ChapterName, 'plain'>
}

/**
 * Which of its numbers counts a chapter is often seen only beside the other
 * names of its folder. In "7 Seeds 1", "7 Seeds 2" it is the last one, in
 * "1 Departure", "2 Agent 47", "3 Room 101" the first: names that are the same
 * up to a number, and differ in it, count by that number.
 *
 * Gives for each name the place of that number in `plain`, or undefined when
 * the names beside it show nothing.
 */
export function countersOf(names: readonly ReadName[]): (number | undefined)[] {
  const counters: (number | undefined)[] = names.map(() => undefined)
  for (let place = 0; names.some(({ read }) => read.plain.length > place); place++) {
    const alike = new Map<string, number[]>()
    for (const [index, { read }] of names.entries()) {
      if (counters[index] !== undefined || !read.plain[place]) continue
      const others = alike.get(read.plain[place].before)
      if (others) others.push(index)
      else alike.set(read.plain[place].before, [index])
    }
    for (const group of alike.values()) {
      const values = [...new Set(group.map((index) => names[index].read.plain[place].value))]
      // A chapter that is there in two formats does not matter. Names that share most of their numbers do: then something else counts them.
      const differ = values.length > 1 && values.length >= new Set(group.map((index) => names[index].name)).size * 0.75
      // "Christmas 2020" and "Christmas 2021" are extras of two years.
      if (differ && !values.every((value) => value >= 1950 && value < 2100)) for (const index of group) counters[index] = place
    }
  }
  return counters
}
