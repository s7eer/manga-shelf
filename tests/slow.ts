/** Every limit of speed is multiplied by this. A computer that is slow by nature, like those of GitHub, sets MANGA_SHELF_TEST_SLOW. */
export const SLOW = Number(process.env.MANGA_SHELF_TEST_SLOW) || 1

/** The time the processor needed for some work, in ms. The clock would also say how busy the computer is with other things. */
export async function took(work: () => unknown): Promise<number> {
  const start = process.cpuUsage()
  await work()
  const { user, system } = process.cpuUsage(start)
  return (user + system) / 1000
}
