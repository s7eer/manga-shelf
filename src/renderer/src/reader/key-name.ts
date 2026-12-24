/**
 * The key that was pressed. With the Arabic layout on, Windows sends the Arabic letter that shares a key with N or C;
 * the key is the same one, so it is taken by its place on the keyboard.
 */
export function keyName({ key, code }: { key: string; code: string }): string {
  if (/^[ -~]+$/.test(key)) return key
  return code.startsWith('Key') ? code.slice(3).toLowerCase() : key === '؟' ? '?' : key
}
