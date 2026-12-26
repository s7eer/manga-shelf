/** Shorter than this, a part of a title is no name: "No" in "No, I am not". */
const LEAST = 4

/** A title, and each name in it where a site writes several: "One Punch Man, onepunchman". */
export function namesInTitle(title: string): string[] {
  const parts = title.split(/\s*[,،|/;]\s*/)
  return parts.length > 1 && parts.every((part) => part.replace(/[^\p{L}\p{N}]+/gu, '').length >= LEAST) ? [title, ...parts] : [title]
}
