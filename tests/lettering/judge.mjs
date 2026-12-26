/**
 * How good a lettered page is, told from its pictures alone: the page as it came, the page with its old letters taken away, and what was
 * written. Nothing here knows how the app does it, so that two ways of doing it can be compared.
 */
const INK = 66
const differs = (data, at, [r, g, b], by = INK) => Math.max(Math.abs(data[at] - r), Math.abs(data[at + 1] - g), Math.abs(data[at + 2] - b)) > by
const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0

/** The colour most of a box has, and how much of the box is about that colour. */
function ground({ data, width }, [l, t, r, b]) {
  const bins = new Map()
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
    const at = (y * width + x) * 4, key = (data[at] >> 4) << 8 | (data[at + 1] >> 4) << 4 | data[at + 2] >> 4
    const bin = bins.get(key) ?? [0, 0, 0, 0]
    bin[0]++; bin[1] += data[at]; bin[2] += data[at + 1]; bin[3] += data[at + 2]
    bins.set(key, bin)
  }
  const [many, ...sum] = [...bins.values()].sort((a, c) => c[0] - a[0])[0]
  const colour = sum.map((part) => Math.round(part / many))
  let near = 0
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) if (!differs(data, (y * width + x) * 4, colour)) near++
  return { colour, share: near / ((r - l) * (b - t)) }
}

/** Joined pixels of a mask in a window, 8 neighbours each. `rim`: they reach the edge of the window. */
function joined(mask, w, h) {
  const seen = new Uint8Array(w * h), out = []
  for (let from = 0; from < w * h; from++) {
    if (!mask[from] || seen[from]) continue
    const stack = [from], pixels = []
    let l = w, t = h, r = 0, b = 0
    seen[from] = 1
    while (stack.length) {
      const at = stack.pop(), x = at % w, y = (at - x) / w
      pixels.push(at)
      l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x + 1); b = Math.max(b, y + 1)
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
        const next = ny * w + nx
        if (mask[next] && !seen[next]) { seen[next] = 1; stack.push(next) }
      }
    }
    out.push({ pixels, l, t, r, b, rim: l === 0 || t === 0 || r === w || b === h })
  }
  return out
}

/** How far each pixel is from the nearest one that is set, in steps to the side or across; `most` is far enough. */
export function distances(set, w, h, most) {
  const far = new Int16Array(w * h).fill(most), queue = []
  for (let at = 0; at < w * h; at++) if (set(at)) { far[at] = 0; queue.push(at) }
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head], x = at % w, y = (at - x) / w, next = far[at] + 1
    if (next >= most) continue
    for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
      const near = ny * w + nx
      if (far[near] > next) { far[near] = next; queue.push(near) }
    }
  }
  return far
}

/**
 * One line. `before` and `clean` are pictures of the whole page, `unit` is the size of its pixels next to a page 1600 tall, `box` where the
 * translator saw the old letters, `others` the boxes of the other lines, in pixels. `mine` says whether this line's patch covers a pixel of the page.
 */
export function judgeLine({ before, clean, unit, box, others, mine }) {
  const { width, height } = before
  const own = [Math.max(0, box[0] - 3), Math.max(0, box[1] - 3), Math.min(width, box[2] + 3), Math.min(height, box[3] + 3)]
  const { colour, share } = ground(before, own)
  const pad = Math.round(24 * unit + 0.75 * Math.min(400 * unit, Math.max(own[2] - own[0], own[3] - own[1])))
  const x0 = Math.max(0, own[0] - pad), y0 = Math.max(0, own[1] - pad), w = Math.min(width, own[2] + pad) - x0, h = Math.min(height, own[3] + pad) - y0
  const [l, t, r, b] = [own[0] - x0, own[1] - y0, own[2] - x0, own[3] - y0]
  const onPage = (at) => ((Math.floor(at / w) + y0) * width + at % w + x0) * 4
  const inBox = (at) => { const x = at % w, y = Math.floor(at / w); return x >= l && x < r && y >= t && y < b }
  const ink = new Uint8Array(w * h), still = new Uint8Array(w * h)
  let changed = 0, flat = 0
  const { colour: now, share: nowShare } = ground(clean, own)
  for (let at = 0; at < w * h; at++) {
    const page = onPage(at)
    if (differs(before.data, page, colour)) ink[at] = 1
    if (differs(clean.data, page, colour)) still[at] = 1
    if (inBox(at)) {
      if (before.data[page] !== clean.data[page] || before.data[page + 1] !== clean.data[page + 1] || before.data[page + 2] !== clean.data[page + 2]) changed++
      if (!differs(clean.data, page, now, 6)) flat++
    }
  }
  const area = (r - l) * (b - t)
  /** A drawing under and around the words, and one even colour in its place. */
  let beside = 0, like = 0
  for (let y = Math.max(0, own[1] - 12); y < Math.min(height, own[3] + 12); y++) for (let x = Math.max(0, own[0] - 12); x < Math.min(width, own[2] + 12); x++) {
    if (x > own[0] - 4 && x < own[2] + 4 && y > own[1] - 4 && y < own[3] + 4) continue
    beside++
    if (!differs(clean.data, (y * width + x) * 4, now, 24)) like++
  }
  const boxed = share <= 0.5 && flat > area * 0.8 && nowShare > 0.8 && like < beside * 0.6
  const facts = { share: Number(share.toFixed(2)), colour, boxed }
  if (share <= 0.5) return facts

  // The old letters: strokes that touch nothing else, most of them in the box, and those like them beside it over plain paper.
  const strokes = joined(ink, w, h), tallOf = ({ t: top, b: end }) => end - top
  const sure = strokes.filter((one) => !one.rim && one.pixels.filter(inBox).length >= one.pixels.length * 0.45)
  const speck = 12 * unit * unit, tall = median(sure.filter((one) => one.pixels.length > speck).map(tallOf))
  const clear = (a, c) => {
    const ax = (a.l + a.r) / 2, ay = (a.t + a.b) / 2, cx = (c.l + c.r) / 2, cy = (c.t + c.b) / 2, steps = Math.ceil(Math.hypot(cx - ax, cy - ay))
    for (let step = 0; step <= steps; step++) {
      const x = Math.round(ax + (cx - ax) * step / steps), y = Math.round(ay + (cy - ay) * step / steps)
      if ([a, c].some((one) => x >= one.l && x < one.r && y >= one.t && y < one.b)) continue
      if (ink[y * w + x]) return false
    }
    return true
  }
  const found = sure.filter((one) => tallOf(one) > tall * 0.5), next = []
  if (tall >= 6 * unit) {
    let rest = strokes.filter((one) => !one.rim && !sure.includes(one) && tallOf(one) >= tall * 0.55 && tallOf(one) <= tall * 1.7 && one.r - one.l <= tall * 4 &&
      one.pixels.length >= Math.max(10 * unit, 0.12 * tallOf(one) * (one.r - one.l)) &&
      !others.some((o) => one.l + x0 < o[2] && one.r + x0 > o[0] && one.t + y0 < o[3] && one.b + y0 > o[1]))
    for (let more = true; more;) {
      more = false
      rest = rest.filter((one) => {
        const near = found.some((other) => {
          const dx = Math.max(0, other.l - one.r, one.l - other.r), dy = Math.max(0, other.t - one.b, one.t - other.b)
          const row = Math.min(other.b, one.b) - Math.max(other.t, one.t) > tall * 0.45
          return ((row && dx < tall * 1.1) || (dy < tall * 0.9 && dx < tall * 0.5)) && clear(other, one)
        })
        if (near) { found.push(one); next.push(one); more = true }
        return !near
      })
    }
  }
  const stays = (one) => one.pixels.length > speck && one.pixels.filter((at) => still[at]).length > one.pixels.length * 0.5
  const left = [...sure, ...next].filter(stays).length
  // What is new: a stroke that stands alone on the cleaned page, and was a piece of something larger before.
  const pieces = joined(still, w, h).filter((one) => !one.rim && one.pixels.length > speck && one.pixels.filter(inBox).length > one.pixels.length * 0.45 && one.pixels.filter((at) => ink[at]).length > one.pixels.length * 0.5)
    .filter((one) => !strokes.some((old) => !old.rim && old.l <= one.l + 1 && old.r >= one.r - 1 && old.t <= one.t + 1 && old.b >= one.b - 1)).length

  // The paper the words stand on, with everything it goes round; what lies outside of it is the outline and the drawing.
  const paper = new Uint8Array(w * h)
  let best = []
  const bare = new Uint8Array(w * h), seen = new Uint8Array(w * h)
  for (let at = 0; at < w * h; at++) bare[at] = ink[at] ? 0 : 1
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
    const from = y * w + x
    if (!bare[from] || seen[from]) continue
    const stack = [from], part = []
    let within = 0
    seen[from] = 1
    while (stack.length) {
      const at = stack.pop(), ax = at % w
      part.push(at)
      if (inBox(at)) within++
      for (const next of [at - 1, at + 1, at - w, at + w]) {
        if (next < 0 || next >= w * h || (next === at - 1 && ax === 0) || (next === at + 1 && ax === w - 1)) continue
        if (bare[next] && !seen[next]) { seen[next] = 1; stack.push(next) }
      }
    }
    part.within = within
    if (within > (best.within ?? 0)) best = part
  }
  for (const at of best) paper[at] = 1
  const outside = new Uint8Array(w * h), stack = []
  for (let at = 0; at < w * h; at++) { const x = at % w; if ((x === 0 || x === w - 1 || at < w || at >= w * (h - 1)) && !paper[at]) { outside[at] = 1; stack.push(at) } }
  while (stack.length) {
    const at = stack.pop(), x = at % w, y = (at - x) / w
    for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
      const next = ny * w + nx
      if (!paper[next] && !outside[next]) { outside[next] = 1; stack.push(next) }
    }
  }
  // Letters that touch the outline stand in a notch of the paper no wider than they are: closing the shape by that much takes them in.
  const reach = Math.max(4, Math.round(Math.max(tall, 10 * unit) * 0.65))
  const toShape = distances((at) => !outside[at], w, h, reach + 1)
  const toFar = distances((at) => toShape[at] > reach, w, h, reach + 1)
  const inShape = (at) => !outside[at] || (toFar[at] > reach && inBox(at))
  const near = 14 * unit, ofOthers = (at) => { const x = at % w + x0, y = Math.floor(at / w) + y0; return others.some((o) => x > o[0] - near && x < o[2] + near && y > o[1] - near && y < o[3] + near) }
  const letters = new Set([...sure, ...next].flatMap(({ pixels }) => pixels))
  let hurt = 0
  for (let at = 0; at < w * h; at++) if (ink[at] && !still[at] && !inShape(at) && !letters.has(at) && !ofOthers(at) && mine(onPage(at) / 4)) hurt++
  // Ink that is still there in the middle of the box, and joined to the outside: letters that touch the outline, or drawing that crosses the box.
  let stuck = 0
  const dx = (r - l) * 0.12, dy = (b - t) * 0.12
  for (const one of joined(still, w, h)) if (one.rim) for (const at of one.pixels) { const x = at % w, y = Math.floor(at / w); if (x > l + dx && x < r - dx && y > t + dy && y < b - dy && ink[at]) stuck++ }
  const u2 = unit * unit
  return { ...facts, tall: Number((tall / unit).toFixed(1)), left, beside: next.filter(stays).length, pieces, hurt: Math.round(hurt / u2), stuck: Math.round(stuck / u2) }
}
