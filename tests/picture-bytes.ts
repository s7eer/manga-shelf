/** Made-up picture files: a real beginning (kind and size) and a real end, with nothing worth seeing in between. */

/** A JPEG of these dots, `bytes` long. */
export function jpeg(width: number, height: number, bytes = 200): Uint8Array {
  const file = new Uint8Array(bytes).fill(0x11)
  file.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0, 12])
  file.set([0xff, 0xd9], bytes - 2)
  return file
}
