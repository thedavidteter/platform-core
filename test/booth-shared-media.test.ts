import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BOOTH_LOCAL_WIFI_ORIGIN,
  ENHANCE_VERSION,
  GUEST_RECAP_MAX_PHOTOS,
  GUEST_RECAP_POST_EVENT_DELAY_MS,
  analyzeBoothPhotoPixels,
  boothRecapSmsText,
  buildBoothOgMeta,
  buildGuestRecapProps,
  classifyPhotoScene,
  collectGuestRecapPhotos,
  collectGuestRecapSessions,
  decodePng8,
  enhanceAndStoreBoothPhoto,
  enhanceBoothImageDetailed,
  enhancedKeyOf,
  findDueGuestRecaps,
  guestRecapHash,
  guestRecapPrefsKey,
  guestRecapR2Key,
  guestRecapStateKey,
  isEnhanceableBoothKey,
  isEnhanceableBoothSub,
  planAdaptiveEnhance,
} from '../src/media/index.ts'

async function makeTinyPng(w: number, h: number, pixelFn: (x: number, y: number) => [number, number, number]): Promise<Uint8Array> {
  const crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    crcTable[n] = c >>> 0
  }
  const crc32 = (buf: Uint8Array) => {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length)
    const dv = new DataView(out.buffer)
    dv.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
    return out
  }
  const ihdr = new Uint8Array(13)
  const idv = new DataView(ihdr.buffer)
  idv.setUint32(0, w)
  idv.setUint32(4, h)
  ihdr[8] = 8
  ihdr[9] = 6
  const stride = w * 4
  const raw = new Uint8Array((stride + 1) * h)
  for (let y = 0; y < h; y++) {
    const ro = y * (stride + 1)
    raw[ro] = 0
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixelFn(x, y)
      const p = ro + 1 + x * 4
      raw[p] = r; raw[p + 1] = g; raw[p + 2] = b; raw[p + 3] = 255
    }
  }
  const zStream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))
  const idat = new Uint8Array(await new Response(zStream).arrayBuffer())
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const c1 = chunk('IHDR', ihdr)
  const c2 = chunk('IDAT', idat)
  const c3 = chunk('IEND', new Uint8Array(0))
  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length)
  let off = 0
  for (const part of [sig, c1, c2, c3]) {
    out.set(part, off)
    off += part.length
  }
  return out
}

test('decodePng8 + adaptive enhance pipeline preserves raw keys and runs fallback ladder', async () => {
  assert.equal(isEnhanceableBoothSub('DEMO1/ph-abcdef123456'), true)
  assert.equal(isEnhanceableBoothSub('DEMO1/ph-abcdef123456.clip'), false)
  assert.equal(isEnhanceableBoothKey('booth/DEMO1/ph-abcdef123456.o1'), true)
  assert.equal(enhancedKeyOf('booth/DEMO1/ph-abcdef123456'), 'booth/DEMO1/ph-abcdef123456.eh')
  assert.equal(await decodePng8(new Uint8Array(40)), null)
  assert.equal(await decodePng8(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, ...new Uint8Array(20)])), null)

  const png = await makeTinyPng(16, 16, (x, y) => {
    const v = 46 + (((x + y) % 2) ? 10 : -10)
    return [v, v, v]
  })
  const decoded = await decodePng8(png)
  assert.ok(decoded)
  const tel = analyzeBoothPhotoPixels(decoded!, { width: 640, height: 480 })
  assert.equal(classifyPhotoScene(tel), 'very-dark')
  const plan = planAdaptiveEnhance(tel)
  assert.ok(plan.denoiseOpacity > 0)
  assert.deepEqual(plan.upscale, { width: 960, height: 720, scale: 1.5 })

  const kv = new Map<string, { v: Uint8Array; opts?: any }>()
  kv.set('booth/DEMO1/ph-abcdef123456', { v: new Uint8Array([1, 2, 3]) })
  const makeImages = (failUpscale = false, failDraw = false) => ({
    async info() { return { width: 640, height: 480 } },
    input() {
      const chain: any = {
        transform(t: any) {
          if (failUpscale && t?.fit?.upscale === 'generate') throw new Error('no upscale')
          return chain
        },
        draw() {
          if (failDraw) throw new Error('no draw')
          return chain
        },
        async output(o: any) {
          if (o.format === 'image/png') return { response: () => new Response(png as BodyInit, { status: 200 }) }
          return { response: () => new Response(new Uint8Array([9, 8, 7]), { status: 200 }) }
        },
      }
      return chain
    },
  })

  const ok = await enhanceAndStoreBoothPhoto(
    { IMAGES: makeImages(), PHOTOBOOTH_MEDIA: { async put(k, v, opts) { kv.set(k, { v: new Uint8Array(v), opts }) } } },
    'booth/DEMO1/ph-abcdef123456',
    new Uint8Array([1, 2, 3]),
    'image/jpeg',
  )
  assert.equal(ok, true)
  assert.deepEqual(Array.from(kv.get('booth/DEMO1/ph-abcdef123456')!.v), [1, 2, 3])
  assert.equal(kv.get('booth/DEMO1/ph-abcdef123456.eh')!.opts.metadata.ehVersion, ENHANCE_VERSION)

  const fallback = await enhanceBoothImageDetailed(makeImages(true, true), new Uint8Array([1, 2, 3]), 'image/jpeg')
  assert.ok(fallback)
  assert.equal(fallback!.upscaled, false)
  assert.equal(fallback!.denoiseOpacity, 0)
})

test('guest recap helpers, GSM-7 SMS, and OG preview meta are white-label neutral', async () => {
  const h = await guestRecapHash('demo1', 'sms:5555550100')
  assert.equal(h.length, 24)
  assert.equal(guestRecapStateKey('demo1', h), 'booth:grecap:DEMO1:' + h)
  assert.equal(guestRecapPrefsKey('demo1', h), 'booth:grecap-prefs:DEMO1:' + h)
  assert.equal(guestRecapR2Key('demo1', h), 'booth-guest-recaps/DEMO1/' + h + '.mp4')

  const sessions = [
    { id: 'ph-1111aaaa0001', code: 'DEMO1', contactMode: 'sms', contact: '(555) 555-0100', url: '/api/v1/public/booth/photo/DEMO1/ph-1111aaaa0001', originals: 4, ts: 1000 },
    { id: 'ph-2222bbbb0002', code: 'DEMO1', contactMode: 'sms', contact: '5555550100', url: '/api/v1/public/booth/photo/DEMO1/ph-2222bbbb0002', originals: 4, ts: 2000 },
    { id: 'ph-3333cccc0003', code: 'DEMO1', contactMode: 'sms', contact: '5555550100', url: '/api/v1/public/booth/photo/DEMO1/ph-3333cccc0003', originals: 4, ts: 3000 },
    { id: 'ph-4444dddd0004', code: 'DEMO1', contactMode: 'sms', contact: '5555550100', url: '/api/v1/public/booth/photo/DEMO1/ph-4444dddd0004', originals: 4, ts: 4000 },
  ]
  const mine = collectGuestRecapSessions(sessions, 'DEMO1', 'sms:5555550100')
  const photos = collectGuestRecapPhotos(mine, 'DEMO1', 'https://example.com')
  assert.equal(photos.length, GUEST_RECAP_MAX_PHOTOS)
  const reel = buildGuestRecapProps({ evName: 'Winter Gala', cta: 'YOUR HOST', photos })
  assert.equal(reel.props.cta, 'YOUR HOST')

  const endMs = Date.parse('2027-01-01T06:00:00Z')
  const due = findDueGuestRecaps(
    { events: { DEMO1: { name: 'Winter Gala', endsAt: new Date(endMs).toISOString() } } },
    sessions,
    [],
    endMs + GUEST_RECAP_POST_EVENT_DELAY_MS + 1000,
  )
  assert.equal(due.length, 1)

  for (const lang of ['en', 'es', 'es-en'] as const) {
    const sms = boothRecapSmsText(lang, 'Winter `Gala` {VIP} — “1” 🎉', 'https://example.com/b/DEMO1/1111aaaa0001')
    assert.match(sms, /^[\x20-\x7E]+$/)
    assert.doesNotMatch(sms, /[`^{}\\[~\]|]/)
    assert.match(sms, /STOP/)
    assert.ok(sms.length <= 160)
  }

  assert.equal(BOOTH_LOCAL_WIFI_ORIGIN, 'http://127.0.0.1:8641')
  const og = buildBoothOgMeta({ eventName: 'Winter Gala', siteName: 'Acme Booth', leadImage: 'https://example.com/p.jpg', hasOriginals: true, hasGuestCam: true })
  assert.equal(og.ogTitle, 'Winter Gala — All Your Photos Here')
  assert.match(og.tagsHtml, /og:site_name" content="Acme Booth"/)
  assert.match(og.tagsHtml, /twitter:description/)
  const badOg = buildBoothOgMeta({ eventName: 'Winter Gala', siteName: 'Acme Booth', leadImage: 'javascript:alert(1)' })
  assert.doesNotMatch(badOg.tagsHtml, /og:image/)
})
