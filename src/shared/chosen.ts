/** What somebody chose of several choices that are kept together: those that are not the usual ones. */
export const chosenIn = <T extends object>(value: T, usual: Partial<T>): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([name, one]) => JSON.stringify(one) !== JSON.stringify(usual[name as keyof T]))) as Partial<T>
