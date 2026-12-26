// Scanned pages as other programs pack them, small enough to stand here: a dark bar near the top, another one near the
// foot and a ring between them, on white. Made with Pillow and libtiff; nothing in this project writes these kinds.
const WIDTH = 140, HEIGHT = 200
const G4 = '/yahkB//8yIDf//////+dmoJKWGyCBwRCBg4RFLhwgQMOgg3CCDDoIN0EG4SYdJugg3Sb09Jut0m9PSbrenrenren/Sb/+k3//6Tf/////////9tL//20v/tpf2t62t62t6tpbW2leraW1tpWGEraUNoKwwlYYShhhBWGEoYMEFDIQMKDEFBgp2agkf//////5NQyA//+ZEBv/ABABA='
const JBIG2 = 'AAAAADAAAQAAABMAAACMAAAAyAAAAAAAAAAAAAAAAAAAASYAAQAAALAAAACMAAAAyAAAAAAAAAAAAAH/JqGQH//zIgN///////52agkpYbIIHBEIGDhEUuHCBAw6CDcIIMOgg3QQbhJh0m6CDdJvT0m63Sb09Jut6et6et6f9Jv/6Tf//pN//////////20v//bS/+2l/a3ra3ra3q2ltbaV6tpbW2lYYStpQ2grDCVhhKGGEFYYShgwQUMhAwoMQUGCnZqCR///////k1DID//5kQG/8AEAEA=='
const JPEG_2000 = 'AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAyAAAAIwAAQcHAAAAAAAPY29scgEAAAAAABEAAANnanAyY/9P/1EAKQAAAAAAjAAAAMgAAAAAAAAAAAAAAIwAAADIAAAAAAAAAAAAAQcBAf9SAAwAAAABAAUEBAAA/1wAI0J3IHbwdvB2wG8AbwBu4GdQZ1BnaFAFUAVQR1fTV9NXYv9kACUAAUNyZWF0ZWQgYnkgT3BlbkpQRUcgdmVyc2lvbiAyLjUuNP+QAAoAAAAAAtYAAf+Tz7CACPm9nXvpeGUkXkASi2a5SFLd2A5MzCVcqEp69/lHywDB8QqHyk4HwGADTkMnB15XLddOEobf/oUvnnmuNk9PO4JR2lZ0QhoeBgMofzzj/TZapsPjMR8yuHxmAEc8ZGLINZyGEO6plNHdJdxg44CsnjGgLxKOiuBmVX8Zab+/n9MaB2IvN9Ki6tQ5NVoxwKbCX6Ni1NJg83LF5TLS05tfrR4beZvKcqH7fBpLdtBA/sYl5mRUGKPHxo4+OiR8aACTJOZSijJAUcRAKRFq0N3tbgQ4tAYnlpcmryPMZ9oif+l/4Qx4ZXNsvIQw5Gb8LJ4Atm1bsjL6FJI+9HH77aAE1qj/KxJ7SVVZ0JDyT2k3+QyVAKB1JcxCTJZcmZMn/4CgDBD7RRjbmigVeT6NKy5CTM2/gq63862fhW2jYcNRaAhrEmdMbDDPgsZ8GnRroNsxSB+HuYvXAGauL5C02jYZom+gChx+FbQFW64Z2a6WouGQ5tRe8tyr8bqI5K0mFWEOyjAF/3uob4HJyTuRoPkO9k5khOzEjsIP/35Od4IQj8nnEpLJJwEtwXs1d5xg/bn6sariQRooBYl0a1j/BD1cylG3AFLohr7o8SiVAevSZvzFIFSyofamh1URM/Td0JW8FYElaK49aQNaMOPNwMeavw3mt8NjzRPHAPPDAPUJca11ZuXpn7NVWVxcdb1ly3T1HESrbLLHLSzVdp5Rr7dMod2znhGGleJyvFvjRuOWiPONA4URey0A/XekOUPeImZRIPapgPru0NinG8455nYAKuJFuuTeJQUhsscC9QOAVbgf+4SwyDMrTFCj+4ucx60zdI0XbiKnMU+Rbl53q++tqLBXdJJ+a9183hoF7ObiCpDmBK2wG/GPQMY5eTTB4WtCcdjQ+xwv72uMWyJeGpz7MDsXrRH/gjd5hlAfvhD3r/Sut4fWSP/Z'

/** A picture that fills its page: the entries of its dictionary and its bytes. */
const picture = (filter, bits, text) => ({ dict: `/Type /XObject /Subtype /Image /Width ${WIDTH} /Height ${HEIGHT} /ColorSpace /DeviceGray /BitsPerComponent ${bits} /Filter ${filter}`, bytes: Buffer.from(text, 'base64') })
export const SCANS = {
  'JPEG 2000': picture('/JPXDecode', 8, JPEG_2000),
  JBIG2: picture('/JBIG2Decode', 1, JBIG2),
  'fax, group 4': picture(`/CCITTFaxDecode /DecodeParms << /K -1 /Columns ${WIDTH} /Rows ${HEIGHT} >>`, 1, G4)
}

/** A PDF, one page for each entry: a picture as above, or `{ text }` in a font that the file only names: a Japanese one, or `font`. */
export function makePdf(pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ')}] >>`]
  for (const [index, page] of pages.entries()) {
    const at = 3 + index * 3
    const words = page.text && (page.font ? Buffer.from(page.text, 'latin1') : Buffer.from(page.text, 'utf16le').swap16()).toString('hex')
    const content = page.text ? `BT /F1 26 Tf 20 200 Td <${words}> Tj ET` : 'q 210 0 0 300 0 0 cm /Im0 Do Q'
    const font = page.font ? `<< /Type /Font /Subtype /Type1 /BaseFont /${page.font} >>` : '<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiKakuGo-W5 /Encoding /UniJIS-UTF16-H /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiKakuGo-W5 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 5 >> /DW 1000 /FontDescriptor << /Type /FontDescriptor /FontName /HeiseiKakuGo-W5 /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >> >>] >>'
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 210 300] /Contents ${at + 1} 0 R /Resources << ${page.text ? `/Font << /F1 ${at + 2} 0 R >>` : `/XObject << /Im0 ${at + 2} 0 R >>`} >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      page.text ? font : Buffer.concat([Buffer.from(`<< ${page.dict} /Length ${page.bytes.length} >>\nstream\n`), page.bytes, Buffer.from('\nendstream')]))
  }
  const parts = [Buffer.from('%PDF-1.7\n%\xff\xff\xff\xff\n', 'latin1')]
  const places = []
  let length = parts[0].length
  const add = (part) => { const bytes = Buffer.from(part); parts.push(bytes); length += bytes.length }
  for (const [index, object] of objects.entries()) { places.push(length); add(`${index + 1} 0 obj\n`); add(object); add('\nendobj\n') }
  const table = length
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((place) => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`)
  return Buffer.concat(parts)
}
