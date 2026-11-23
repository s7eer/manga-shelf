/**
 * Default volume maps for series whose chapter-to-volume split is known.
 * Matched against the folder name or title with everything but letters and
 * digits removed. This is the only place a specific series is named.
 */
const KNOWN_VOLUME_MAPS: { match: RegExp; volumeMap: number[] }[] = [
  {
    match: /^tokyoghoulre$/,
    volumeMap: [10, 12, 12, 11, 11, 11, 11, 12, 11, 11, 11, 11, 11, 11, 11, 12]
  }
]

const normalize = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '')

export function knownVolumeMap(...names: string[]): number[] | null {
  for (const name of names) {
    const key = normalize(name)
    const hit = KNOWN_VOLUME_MAPS.find((entry) => entry.match.test(key))
    if (hit) return [...hit.volumeMap]
  }
  return null
}

/** Spine lettering styles for series whose printed spines have a distinctive look. */
export type SpineStyle = 'tokyo-ghoul'

const KNOWN_SPINE_STYLES: { match: RegExp; style: SpineStyle }[] = [
  { match: /^tokyoghoul(re)?$/, style: 'tokyo-ghoul' }
]

export function knownSpineStyle(...names: string[]): SpineStyle | null {
  for (const name of names) {
    const key = normalize(name)
    const hit = KNOWN_SPINE_STYLES.find((entry) => entry.match.test(key))
    if (hit) return hit.style
  }
  return null
}
