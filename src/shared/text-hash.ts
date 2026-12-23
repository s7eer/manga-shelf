/** A short, stable mark for a text (FNV-1a): the same text always gives the same mark. */
export function textHash(text: string): string {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}
