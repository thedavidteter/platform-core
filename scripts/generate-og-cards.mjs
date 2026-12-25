#!/usr/bin/env node
/**
 * generate-og-cards.mjs — Generate 1200x630 Studio-backed OG PNG cards + TS/JS base64 modules
 * for all 17 Set & Signal surfaces into platform-core/og-cards/ (outside dist/).
 *
 * Uses studio/svg/text.mjs + studio/svg/vendor/* fonts + studio/svg/vendor/resvg/ WASM
 * (read-only) so text is vectorized into <path> glyphs and rasterized deterministically.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildOgCardSvg } from '../src/seo/og-card.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const STUDIO_SVG = resolve(ROOT, '..', 'studio', 'svg')
const OUT_DIR = join(ROOT, 'og-cards')

const { loadFace, measure, wrap, balance, runPath } = await import(join(STUDIO_SVG, 'text.mjs'))
const FONTS = await import(join(STUDIO_SVG, 'vendor', 'fonts.mjs'))
const { plex500 } = await import(join(STUDIO_SVG, 'vendor', 'plex500.mjs'))
const { sans400, sans700 } = await import(join(STUDIO_SVG, 'vendor', 'plex-sans.mjs'))
const { initWasm, Resvg } = await import(join(STUDIO_SVG, 'vendor', 'resvg', 'index.mjs'))

function b64ToBytes(b64) {
  return new Uint8Array(Buffer.from(b64, 'base64'))
}

const wasmBytes = readFileSync(join(STUDIO_SVG, 'vendor', 'resvg', 'index_bg.wasm'))
await initWasm(wasmBytes)

const faces = {
  anton: loadFace(b64ToBytes(FONTS.anton)),
  plex400: loadFace(b64ToBytes(FONTS.plex400)),
  plex500: loadFace(b64ToBytes(plex500)),
  plex600: loadFace(b64ToBytes(FONTS.plex600)),
  plex700: loadFace(b64ToBytes(FONTS.plex700)),
  sans400: loadFace(b64ToBytes(sans400)),
  sans700: loadFace(b64ToBytes(sans700)),
}

/**
 * All 17 ecosystem surfaces.
 * Guardrails:
 * - social-engine & field-media are strictly white-label (zero H&H / Greyt / Treat Your Selfie strings).
 * - QR-Gen is community-first ("QR Studio" + "Provided free to the community by Set & Signal").
 */
export const SURFACE_OG_SPECS = [
  {
    appId: 'setandsignal',
    domain: 'setandsignal.com',
    title: 'Set & Signal',
    eyebrow: 'LIVE EVENT PLATFORM',
    subtitle: 'Ticketing, photo booth, song requests, stage cues, and print kits in one hub.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Hub SSO', 'OpenTix', 'Show-Night Tools'],
    footerNote: 'Event Operations Ecosystem',
  },
  {
    appId: 'comms-engine',
    domain: 'comms.setandsignal.com',
    title: 'Comms Engine',
    eyebrow: 'EMAIL & SMS AUTOMATION',
    subtitle: 'Automated show confirmations, reminders, and post-event follow-ups.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Email & SMS', 'Triggers', 'Delivery Logs'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'talent-crm',
    domain: 'talent.setandsignal.com',
    title: 'Talent CRM',
    eyebrow: 'ROSTER & BOOKING CRM',
    subtitle: 'Artist rosters, holds, payouts, and clean show-night lineup handoffs.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Rosters', 'Avails & Holds', 'Lineup Sync'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'ticketing',
    domain: 'tickets.setandsignal.com',
    title: 'OpenTix',
    eyebrow: 'HEADLESS TICKETING',
    subtitle: 'Zero-junk-fee event ticketing, door check-in, and Stripe or Square payouts.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Stripe & Square', 'Door Check-In', 'RSS Syndication'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'studio',
    domain: 'studio.setandsignal.com',
    title: 'OpenStudio',
    eyebrow: 'POSTER & PRINT ENGINE',
    subtitle: 'Show posters, social covers, and die-cut print kits rendered deterministically.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['SVG Print Kits', 'Die-Cut Cards', 'Social Covers'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'photobooth',
    domain: 'togetherplease.setandsignal.com',
    title: 'Together, Please',
    eyebrow: 'EVENT PHOTO BOOTH',
    subtitle: 'Browser photo booth, instant QR guest galleries, and custom print strips.',
    accentHex: '#E05A47',
    monogram: '[S]',
    badges: ['Print Strips', 'QR Galleries', 'Cloud Sync'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'song-appeal',
    domain: 'songappeal.setandsignal.com',
    title: 'Song Appeal',
    eyebrow: 'LIVE REQUESTS & KARAOKE',
    subtitle: 'Guest song requests, DJ crates, tip priority, and live TV queues.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['DJ Console', 'Tip Priority', 'TV Queue'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'ss-toolbox',
    domain: 'toolbox.setandsignal.com',
    title: 'Set & Signal Toolbox',
    eyebrow: 'CAPTIONS & ROOM GAMES',
    subtitle: 'Live captions, room TV displays, trivia, and interactive stage games.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Live Captions', 'Trivia & Games', 'Room Displays'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'run-of-show',
    domain: 'runofshow.setandsignal.com',
    title: 'Run of Show',
    eyebrow: 'TIMELINES & CREW CUES',
    subtitle: 'Shared stage schedules, talent sheets, and offline-ready production packets.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Talent Sheet', 'Crew Packet', 'Offline Ready'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'logistics',
    domain: 'layout.setandsignal.com',
    title: 'Layout & Logistics',
    eyebrow: 'FLOORPLANS & GEAR PACKS',
    subtitle: 'Room seating layouts, stage plots, and venue gear manifests.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Seating Maps', 'Gear Lists', 'Venue Packs'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'box-office',
    domain: 'boxoffice.setandsignal.com',
    title: 'Box Office',
    eyebrow: 'DOOR & MERCH COUNTER',
    subtitle: 'At-the-door ticket stock, will-call check-in, and night settlements.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Will-Call', 'Card & Cash', 'Settlements'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'partners',
    domain: 'partners.setandsignal.com',
    title: 'Partners',
    eyebrow: 'SPONSORS & PROMOTERS',
    subtitle: 'Partner referral codes, attribution links, and shared payout tracking.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Ref Links', 'Attribution', 'Payout Splits'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'dmx-god',
    domain: 'dmx.setandsignal.com',
    title: 'DMX God',
    eyebrow: 'STAGE LIGHTING CUES',
    subtitle: 'Browser DMX universes, fixture patches, and synchronized show cues.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['WebUSB DMX', 'Show Rooms', 'Cue Sync'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'QR-Gen',
    domain: 'qr.setandsignal.com',
    title: 'QR Studio',
    eyebrow: 'FREE COMMUNITY TOOL',
    subtitle: 'Free QR codes, custom logos, dynamic links, and printable label sheets.',
    accentHex: '#0284C7',
    monogram: 'QR',
    badges: ['Custom Logos', 'Batch Labels', 'Dynamic Links'],
    footerNote: 'Provided free to the community by Set & Signal',
  },
  {
    appId: 'darkroom',
    domain: 'darkroom.setandsignal.com',
    title: 'Darkroom',
    eyebrow: 'PROOFING & DELIVERY',
    subtitle: 'Fast event photo culling, proof sheets, and client gallery delivery.',
    accentHex: '#FF6600',
    monogram: '[S]',
    badges: ['Proof Sheets', 'Safe Cleanup', 'Gallery Export'],
    footerNote: 'Set & Signal App',
  },
  {
    appId: 'social-engine',
    domain: 'social.setandsignal.com',
    title: 'Social Engine',
    eyebrow: 'ORGANIC SOCIAL & NEWSLETTER',
    subtitle: 'Multi-tenant social scheduling, photo albums, reels, and double opt-in newsletters.',
    accentHex: '#2563EB',
    monogram: 'SE',
    badges: ['Meta Publishing', 'Reels & Albums', 'Newsletters'],
    footerNote: 'Multi-Tenant Marketing Engine',
  },
  {
    appId: 'field-media',
    domain: 'fieldmedia.setandsignal.com',
    title: 'Field Media',
    eyebrow: 'BOOKING & MEDIA DELIVERY',
    subtitle: 'Solar-aware shoot scheduling, invoicing, and 6-step client delivery portals.',
    accentHex: '#0D9488',
    monogram: 'FM',
    badges: ['Solar Scheduling', '6-Step Portal', 'Unbranded MLS'],
    footerNote: 'Booking & Delivery Platform',
  },
]

const WHITE_LABEL_BANNED = /hounds\s*&?\s*houses|houndsandhouses|greyt|treat\s*your\s*selfie/i

function measureRunText(text, font, size, ls) {
  const face = faces[font] || faces.sans400
  return Math.max(0, measure(face, String(text || ''), size, ls || 0) - (ls || 0))
}

function renderRunAsPaths(run) {
  const face = faces[run.font] || faces.sans400
  const ls = run.letterSpacing || 0
  const maxW = run.maxWidth || 1000
  const lh = run.lineHeight || Math.round(run.size * 1.15)
  let lines
  if (run.role === 'title') {
    lines = balance(face, run.text.replace(/\n/g, ' '), run.size, ls, maxW, true)
  } else if (run.role === 'subtitle') {
    lines = wrap(face, run.text.replace(/\n/g, ' '), run.size, ls, maxW, true)
  } else {
    lines = run.lines && run.lines.length ? run.lines : [run.text]
  }
  const paths = []
  for (let i = 0; i < lines.length; i++) {
    const line = String(lines[i] || '').trim()
    if (!line) continue
    let size = run.size
    const w = measure(face, line, size, ls) - ls
    if (w > maxW && maxW > 0) {
      size = size * (maxW / w)
    }
    const d = runPath(face, line, run.x, run.y + i * lh, size, ls)
    if (d) paths.push(`<path d="${d}" fill="${run.fill}"/>`)
  }
  return paths.join('')
}

function parsePngDimensions(png) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let i = 0; i < sig.length; i++) {
    if (png[i] !== sig[i]) throw new Error('Invalid PNG signature')
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  }
}

function hasVisibleTextPixels(pixels, imgW, region) {
  const colors = new Set()
  let nonBg = 0
  const bgR = pixels[0]
  const bgG = pixels[1]
  const bgB = pixels[2]
  for (let y = region.y; y < region.y + region.h; y += 2) {
    for (let x = region.x; x < region.x + region.w; x += 2) {
      const idx = (y * imgW + x) * 4
      const r = pixels[idx]
      const g = pixels[idx + 1]
      const b = pixels[idx + 2]
      if (Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB) > 40) {
        nonBg++
        colors.add(`${r >> 4},${g >> 4},${b >> 4}`)
      }
    }
  }
  return { nonBg, distinctBuckets: colors.size }
}

const B64_DECODER_SNIPPET = `const B64_LOOKUP = (() => {
  const table = new Int16Array(128)
  table.fill(-1)
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  for (let i = 0; i < chars.length; i++) table[chars.charCodeAt(i)] = i
  return table
})()

function decodeBase64(b64) {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '')
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0
  const outLen = (clean.length * 3) / 4 - pad
  const out = new Uint8Array(outLen)
  let o = 0
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_LOOKUP[clean.charCodeAt(i)] || 0
    const b = B64_LOOKUP[clean.charCodeAt(i + 1)] || 0
    const c = clean.charAt(i + 2) === '=' ? 0 : (B64_LOOKUP[clean.charCodeAt(i + 2)] || 0)
    const d = clean.charAt(i + 3) === '=' ? 0 : (B64_LOOKUP[clean.charCodeAt(i + 3)] || 0)
    const n = (a << 18) | (b << 12) | (c << 6) | d
    if (o < outLen) out[o++] = (n >> 16) & 255
    if (o < outLen) out[o++] = (n >> 8) & 255
    if (o < outLen) out[o++] = n & 255
  }
  return out
}`

function renderTsModule(spec, b64) {
  return `// GENERATED by platform-core/scripts/generate-og-cards.mjs — DO NOT EDIT BY HAND.
export const OG_CARD_APP_ID = ${JSON.stringify(spec.appId)}
export const OG_CARD_DOMAIN = ${JSON.stringify(spec.domain)}
export const OG_CARD_WIDTH = 1200
export const OG_CARD_HEIGHT = 630
export const OG_CARD_PNG_BASE64 = ${JSON.stringify(b64)}

${B64_DECODER_SNIPPET.replace('function decodeBase64(b64)', 'function decodeBase64(b64: string): Uint8Array')}

export function decodeOgCardPng(): Uint8Array {
  return decodeBase64(OG_CARD_PNG_BASE64)
}

export function ogCardPngResponse(cacheSeconds = 86400): Response {
  const ttl = typeof cacheSeconds === 'number' && cacheSeconds > 0 ? Math.floor(cacheSeconds) : 0
  return new Response(decodeOgCardPng(), {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': ttl > 0 ? 'public, max-age=' + String(ttl) : 'no-store',
    },
  })
}
`
}

function renderJsModule(spec, b64) {
  return `// GENERATED by platform-core/scripts/generate-og-cards.mjs — DO NOT EDIT BY HAND.
export const OG_CARD_APP_ID = ${JSON.stringify(spec.appId)};
export const OG_CARD_DOMAIN = ${JSON.stringify(spec.domain)};
export const OG_CARD_WIDTH = 1200;
export const OG_CARD_HEIGHT = 630;
export const OG_CARD_PNG_BASE64 = ${JSON.stringify(b64)};

${B64_DECODER_SNIPPET}

export function decodeOgCardPng() {
  return decodeBase64(OG_CARD_PNG_BASE64);
}

export function ogCardPngResponse(cacheSeconds = 86400) {
  const ttl = typeof cacheSeconds === 'number' && cacheSeconds > 0 ? Math.floor(cacheSeconds) : 0;
  return new Response(decodeOgCardPng(), {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': ttl > 0 ? 'public, max-age=' + String(ttl) : 'no-store',
    },
  });
}
`
}

export function generateAllOgCards() {
  if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true })
  const manifest = []

  for (const spec of SURFACE_OG_SPECS) {
    if (spec.appId === 'social-engine' || spec.appId === 'field-media') {
      const joined = JSON.stringify(spec)
      if (WHITE_LABEL_BANNED.test(joined)) {
        throw new Error(`White-label violation in ${spec.appId}`)
      }
    }

    const svg = buildOgCardSvg(spec, { pathRenderer: renderRunAsPaths, measureText: measureRunText })
    const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } })
    const rendered = resvg.render()
    const png = rendered.asPng()
    const dims = parsePngDimensions(png)
    if (dims.width !== 1200 || dims.height !== 630) {
      throw new Error(`${spec.appId}: expected 1200x630 PNG, got ${dims.width}x${dims.height}`)
    }

    // Verify headline region contains visible rendered typography
    const check = hasVisibleTextPixels(rendered.pixels, 1200, { x: 88, y: 170, w: 920, h: 200 })
    if (check.nonBg < 400) {
      throw new Error(`${spec.appId}: headline region appears blank (nonBg=${check.nonBg})`)
    }

    const pngName = `${spec.appId}.png`
    const tsName = `${spec.appId}.ts`
    const jsName = `${spec.appId}.js`
    const b64 = Buffer.from(png).toString('base64')
    const sha256 = createHash('sha256').update(png).digest('hex')

    writeFileSync(join(OUT_DIR, pngName), png)
    writeFileSync(join(OUT_DIR, tsName), renderTsModule(spec, b64), 'utf8')
    writeFileSync(join(OUT_DIR, jsName), renderJsModule(spec, b64), 'utf8')

    manifest.push({
      appId: spec.appId,
      domain: spec.domain,
      title: spec.title,
      width: dims.width,
      height: dims.height,
      bytes: png.length,
      sha256,
      pngFile: pngName,
      tsFile: tsName,
      jsFile: jsName,
    })
  }

  writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), count: manifest.length, cards: manifest }, null, 2) + '\n', 'utf8')
  return manifest
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = generateAllOgCards()
  for (const item of manifest) {
    console.log(`[og-cards] ${item.appId.padEnd(15)} ${item.width}x${item.height}  ${String(item.bytes).padStart(6)} B  ${item.domain}`)
  }
  console.log(`[og-cards] Generated ${manifest.length} cards -> ${OUT_DIR}`)
}
