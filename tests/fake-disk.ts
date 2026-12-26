import type { Disk } from '../src/main/backup/find-places'

/** A PC with nothing on it but these files. */
export function disk(files: string[], drives = [...new Set(files.map((file) => file.slice(0, 3)))]): Disk & { asked: string[] } {
  const folders = new Map<string, Map<string, { name: string; folder: boolean }>>()
  for (const drive of drives) folders.set(drive.toLowerCase(), new Map())
  for (const file of files) {
    const parts = file.split('\\')
    for (let depth = 1; depth < parts.length; depth++) {
      const at = depth === 1 ? `${parts[0]}\\` : parts.slice(0, depth).join('\\')
      const inside = folders.get(at.toLowerCase()) ?? new Map()
      folders.set(at.toLowerCase(), inside)
      inside.set(parts[depth].toLowerCase(), { name: parts[depth], folder: depth < parts.length - 1 || inside.get(parts[depth].toLowerCase())?.folder === true })
    }
  }
  const asked: string[] = []
  return { asked, drives: async () => drives, list: async (path) => { asked.push(path); return [...folders.get(path.toLowerCase())?.values() ?? []].length || folders.has(path.toLowerCase()) ? [...folders.get(path.toLowerCase())!.values()] : null } }
}
