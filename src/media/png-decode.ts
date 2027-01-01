/**
 * png-decode.ts — Minimal zero-dependency 8-bit non-interlaced PNG decoder.
 *
 * Uses the standard Web `DecompressionStream('deflate')` API (available in Node 22+
 * and Cloudflare Workers). Supports greyscale (1ch), grey+alpha (2ch), RGB (3ch),
 * and RGBA (4ch). Returns `null` for unsupported formats (palette, 16-bit, interlaced).
 */

export interface DecodedPng8 {
  width: number
  height: number
  chans: number
  stride: number
  /** Inflated IDAT buffer unfiltered in place; row `y` starts at `y * (stride + 1) + 1`. */
  raw: Uint8Array
}

export async function decodePng8(png: Uint8Array): Promise<DecodedPng8 | null> {
  if (
    png.length < 33 ||
    png[0] !== 0x89 || png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47 ||
    png[4] !== 0x0d || png[5] !== 0x0a || png[6] !== 0x1a || png[7] !== 0x0a
  ) return null
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let off = 8
  let w = 0
  let h = 0
  let depth = 0
  let ctype = -1
  let interlace = 0
  const idat: Uint8Array[] = []
  while (off + 8 <= png.length) {
    const len = dv.getUint32(off)
    if (len > png.length - off - 8) return null
    const type = String.fromCharCode(png[off + 4], png[off + 5], png[off + 6], png[off + 7])
    const body = png.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') {
      if (len < 13) return null
      w = dv.getUint32(off + 8)
      h = dv.getUint32(off + 12)
      depth = png[off + 16]
      ctype = png[off + 17]
      interlace = png[off + 20]
    } else if (type === 'IDAT') {
      idat.push(body)
    } else if (type === 'IEND') {
      break
    }
    off += 12 + len
  }
  const chans = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[ctype]
  if (!w || !h || depth !== 8 || !chans || interlace !== 0 || !idat.length) return null
  if (w * h > 40_000_000) return null
  const total = idat.reduce((n, c) => n + c.length, 0)
  const z = new Uint8Array(total)
  let p = 0
  for (const c of idat) {
    z.set(c, p)
    p += c.length
  }
  let raw: Uint8Array
  try {
    const stream = new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))
    raw = new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    return null
  }
  const stride = w * chans
  if (raw.length < (stride + 1) * h) return null
  for (let y = 0; y < h; y++) {
    const ro = y * (stride + 1) + 1
    const up = ro - (stride + 1)
    const f = raw[ro - 1]
    for (let i = 0; i < stride; i++) {
      const x = raw[ro + i]
      const a = i >= chans ? raw[ro + i - chans] : 0
      const b = y ? raw[up + i] : 0
      const c = y && i >= chans ? raw[up + i - chans] : 0
      let v: number
      if (f === 0) v = x
      else if (f === 1) v = x + a
      else if (f === 2) v = x + b
      else if (f === 3) v = x + ((a + b) >> 1)
      else if (f === 4) {
        const pp = a + b - c
        const pa = Math.abs(pp - a)
        const pb = Math.abs(pp - b)
        const pc = Math.abs(pp - c)
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
      } else {
        return null
      }
      raw[ro + i] = v & 0xff
    }
  }
  return { width: w, height: h, chans, stride, raw }
}
