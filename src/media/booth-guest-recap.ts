/**
 * booth-guest-recap.ts — Per-guest mini-gallery video recap selection, scheduling, and SMS copy.
 *
 * Pure, white-label-neutral module shared across hub and standalone photobooth Workers.
 * Callers inject `resolveEndMs` into `findDueGuestRecaps` so event window resolution stays
 * cleanly decoupled from each host's scheduling schema.
 */

export const GUEST_RECAP_MAX_PHOTOS = 12
export const GUEST_RECAP_MIN_PHOTOS = 2
export const GUEST_RECAP_HOURLY_BUDGET = 5
export const GUEST_RECAP_POST_EVENT_DELAY_MS = 60 * 60_000
export const GUEST_RECAP_POST_EVENT_WINDOW_MS = 48 * 60 * 60_000
export const GUEST_RECAP_QUIET_FALLBACK_MS = 2 * 60 * 60_000
export const GUEST_RECAP_JOB_TTL_MS = 20 * 60_000

const SAFE_CODE_RE = /[^A-Z0-9-]/g
const PHOTO_PATH_RE = /^\/api\/v1\/public\/booth\/photo\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/
const SESSION_ID_RE = /^ph-[A-Za-z0-9-]{4,40}$/

export type BoothRecapLang = 'en' | 'es' | 'es-en'

export interface GuestRecapPrefs {
  excludedIds: string[]
  notify: boolean
  updatedAt: number
}

export interface GuestRecapState {
  code: string
  hash: string
  status: 'idle' | 'queued' | 'rendering' | 'ready' | 'failed'
  excludedIds: string[]
  notify: boolean
  notifiedAt?: number
  jobId?: string
  r2Key?: string
  bytes?: number
  count?: number
  readyAt?: number
  updatedAt: number
  error?: string
}

export interface GuestRecapJobRecord {
  jobId: string
  code: string
  hash: string
  contactKey: string
  tokenHash: string
  r2Key: string
  inputKey: string
  shortId: string
  createdAt: number
  expiresAt: number
  done?: boolean
}

export interface GuestRecapReelProps {
  title: string
  kicker: string
  cta: string
  photos: Array<{ src: string }>
  accent: string
  bpm: number
  safeTop: number
  safeBottom: number
  look: 'faces'
}

export interface DueGuestRecapCandidate {
  code: string
  ev: Record<string, any>
  contactKey: string
  shortId: string
  guestSessions: any[]
}

function cleanCode(code: unknown): string {
  return String(code || '').trim().toUpperCase().replace(SAFE_CODE_RE, '').slice(0, 24)
}

function normUsPhone10(raw: unknown): string {
  const digits = String(raw || '').replace(/\D+/g, '')
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1)
  return digits.length === 10 ? digits : ''
}

export function normRecapContact(mode: unknown, raw: unknown): string {
  const m = String(mode || '').trim().toLowerCase()
  const v = String(raw || '').trim()
  if (!v) return ''
  if (m === 'sms') return normUsPhone10(v)
  if (m === 'email') {
    const e = v.toLowerCase()
    return e.includes('@') && e.length >= 3 && e.length <= 160 ? e : ''
  }
  return ''
}

export function validContactKey(key: unknown): string {
  const s = String(key || '').trim()
  if (s.length > 166) return ''
  if (/^sms:\d{10}$/.test(s)) return s
  if (/^email:[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return s.toLowerCase()
  return ''
}

export function cleanExcludedIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of raw) {
    const id = String(x || '').trim()
    if (!SESSION_ID_RE.test(id) || seen.has(id)) continue
    seen.add(id)
    out.push(id)
    if (out.length >= 48) break
  }
  return out
}

export async function guestRecapHash(code: string, contactKey: string): Promise<string> {
  const material = cleanCode(code) + '|' + String(contactKey || '').trim().toLowerCase()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(material))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 24)
}

export function guestRecapStateKey(code: string, hash: string): string {
  return 'booth:grecap:' + cleanCode(code) + ':' + String(hash || '').toLowerCase()
}

export function guestRecapPrefsKey(code: string, hash: string): string {
  return 'booth:grecap-prefs:' + cleanCode(code) + ':' + String(hash || '').toLowerCase()
}

export function guestRecapJobKey(jobId: string): string {
  return 'booth:grecap-job:' + String(jobId || '')
}

export function guestRecapR2Key(code: string, hash: string): string {
  return 'booth-guest-recaps/' + cleanCode(code) + '/' + String(hash || '').toLowerCase() + '.mp4'
}

export function emptyGuestRecapState(code: string, hash: string, now = Date.now()): GuestRecapState {
  return {
    code: cleanCode(code),
    hash,
    status: 'idle',
    excludedIds: [],
    notify: false,
    updatedAt: now,
  }
}

function isEligibleRow(r: any, code: string, photoPathRe: RegExp): boolean {
  if (!r || r.code !== code || typeof r.id !== 'string' || !SESSION_ID_RE.test(r.id)) return false
  if (r.hidden === true || r.private === true || r.review === 'hold' || r.via === 'phone') return false
  if (typeof r.url !== 'string' || !photoPathRe.test(r.url) || r.url.includes('..')) return false
  return true
}

export function collectGuestRecapSessions(
  sessions: unknown,
  code: string,
  contactKey: string,
  photoPathRe: RegExp = PHOTO_PATH_RE,
): any[] {
  const safeCode = cleanCode(code)
  const key = validContactKey(contactKey)
  if (!safeCode || !key || !Array.isArray(sessions)) return []
  return sessions
    .filter((r: any) => {
      if (!isEligibleRow(r, safeCode, photoPathRe)) return false
      const rMode = String(r.contactMode || '').trim().toLowerCase()
      const rContact = normRecapContact(rMode, r.contact)
      const directMatch = !!rContact && (rMode + ':' + rContact) === key
      const sharedMatch = Array.isArray(r.sharedTo) && r.sharedTo.some((k: unknown) => validContactKey(k) === key)
      return directMatch || sharedMatch
    })
    .slice()
    .sort((a: any, b: any) => (Number(a.ts) || 0) - (Number(b.ts) || 0) || String(a.id).localeCompare(String(b.id)))
}

export function collectGuestRecapPhotos(
  guestSessions: any[],
  _code: string,
  origin: string,
  excludedIds: string[] = [],
  photoPathRe: RegExp = PHOTO_PATH_RE,
): Array<{ src: string; sessionId: string }> {
  const base = String(origin || '').replace(/\/+$/, '')
  const excluded = new Set(cleanExcludedIds(excludedIds))
  const seen = new Set<string>()
  const all: Array<{ src: string; sessionId: string }> = []

  const pushUrl = (raw: unknown, sessionId: string) => {
    const u = String(raw || '').trim()
    if (!u) return
    const abs = /^https?:\/\//i.test(u)
      ? u
      : (photoPathRe.test(u) && !u.includes('..') ? base + u : '')
    if (!abs || seen.has(abs)) return
    seen.add(abs)
    all.push({ src: abs, sessionId })
  }

  for (const s of Array.isArray(guestSessions) ? guestSessions : []) {
    if (!s || typeof s.id !== 'string' || excluded.has(s.id)) continue
    if (s.hidden === true || s.private === true || s.review === 'hold' || s.via === 'phone') continue
    const origCount = typeof s.originals === 'number' && Number.isFinite(s.originals)
      ? Math.min(4, Math.max(0, Math.floor(s.originals)))
      : 0
    if (origCount > 0 && typeof s.url === 'string' && photoPathRe.test(s.url)) {
      for (let i = 1; i <= origCount; i++) pushUrl(s.url + '.o' + i, s.id)
    } else if (typeof s.feedUrl === 'string' && photoPathRe.test(s.feedUrl)) {
      pushUrl(s.feedUrl, s.id)
    } else if (typeof s.url === 'string' && photoPathRe.test(s.url)) {
      pushUrl(s.url, s.id)
    }
  }

  if (all.length <= GUEST_RECAP_MAX_PHOTOS) return all
  const sampled: Array<{ src: string; sessionId: string }> = []
  const lastIdx = all.length - 1
  for (let i = 0; i < GUEST_RECAP_MAX_PHOTOS; i++) {
    const idx = Math.round((i * lastIdx) / (GUEST_RECAP_MAX_PHOTOS - 1))
    sampled.push(all[idx])
  }
  return sampled
}

export function countGuestRecapPhotos(guestSessions: any[], excludedIds: string[] = []): number {
  const excluded = new Set(cleanExcludedIds(excludedIds))
  let total = 0
  for (const s of Array.isArray(guestSessions) ? guestSessions : []) {
    if (!s || typeof s.id !== 'string' || excluded.has(s.id)) continue
    const origCount = typeof s.originals === 'number' && Number.isFinite(s.originals)
      ? Math.min(4, Math.max(0, Math.floor(s.originals)))
      : 0
    total += origCount > 0 ? origCount : 1
  }
  return total
}

export function buildGuestRecapProps(opts: {
  evName: string
  cta?: string
  accent?: string
  photos: Array<{ src: string }>
}): {
  template: 'RecapReel'
  preset: 'reel'
  slug: string
  seconds: number
  props: GuestRecapReelProps
} {
  const count = opts.photos.length
  const seconds = Math.max(8, Math.min(20, Math.round(count * 1.4 + 3)))
  const rawName = String(opts.evName || 'YOUR NIGHT').trim().slice(0, 60) || 'YOUR NIGHT'
  const slug = (rawName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'guest') + '-recap'
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(opts.accent || '').trim())
    ? String(opts.accent).trim()
    : '#E8533F'
  const cta = String(opts.cta || 'ALL YOUR PHOTOS').trim().slice(0, 60) || 'ALL YOUR PHOTOS'
  return {
    template: 'RecapReel',
    preset: 'reel',
    slug,
    seconds,
    props: {
      title: rawName,
      kicker: 'YOUR NIGHT AT',
      cta,
      photos: opts.photos.map((p) => ({ src: p.src })),
      accent,
      bpm: 112,
      safeTop: 250,
      safeBottom: 310,
      look: 'faces',
    },
  }
}

export function sanitizeGsmEventName(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[`^{}\\[~\]|]/g, '')
    .trim()
    .slice(0, 32)
}

/** Concise GSM-7 ASCII opt-in SMS announcing a finished recap video (fits 1 segment). */
export function boothRecapSmsText(lang: BoothRecapLang, evName: string, link: string): string {
  const name = sanitizeGsmEventName(evName) || 'event'
  if (lang === 'es') {
    return 'Tu resumen de ' + name + ': ' + link + ' Responde STOP para salir.'
  }
  if (lang === 'es-en') {
    return name + ' recap ready / resumen listo: ' + link + ' STOP to opt out.'
  }
  return 'Your ' + name + ' recap video is ready: ' + link + ' Reply STOP to opt out.'
}

export function findDueGuestRecaps(
  booths: any,
  sessions: any[],
  nights: any[],
  now: number,
  opts?: {
    resolveEndMs?: (ev: any, night: any, eventSessions: any[]) => number | null
    photoPathRe?: RegExp
  },
): DueGuestRecapCandidate[] {
  const photoPathRe = opts?.photoPathRe || PHOTO_PATH_RE
  const resolveEndMs = opts?.resolveEndMs || ((ev: any, _night: any, eventSessions: any[]) => {
    const explicit = Date.parse(String((ev && ev.endsAt) || ''))
    if (Number.isFinite(explicit) && explicit > 0) return explicit
    if (Array.isArray(eventSessions) && eventSessions.length > 0) {
      const lastTs = Math.max(...eventSessions.map((s) => Number(s && s.ts) || 0))
      if (lastTs > 1e11) {
        return lastTs + (GUEST_RECAP_QUIET_FALLBACK_MS - GUEST_RECAP_POST_EVENT_DELAY_MS)
      }
    }
    return null
  })

  const events = booths && typeof booths === 'object' && booths.events && typeof booths.events === 'object'
    ? (booths.events as Record<string, any>)
    : {}
  const allSessions = Array.isArray(sessions) ? sessions : []
  const allNights = Array.isArray(nights) ? nights : []
  const out: DueGuestRecapCandidate[] = []

  for (const [rawCode, ev] of Object.entries(events)) {
    const code = cleanCode(rawCode)
    if (!code || !ev || typeof ev !== 'object') continue
    if (ev.greenRoom || ev.guestRecap === false) continue
    const evSessions = allSessions.filter((s: any) => isEligibleRow(s, code, photoPathRe))
    if (!evSessions.length) continue
    const night = ev.eventId
      ? allNights.find((n: any) => n && String(n.id) === String(ev.eventId))
      : null
    const endMs = resolveEndMs(ev, night, evSessions)
    if (endMs === null) continue
    if (now < endMs + GUEST_RECAP_POST_EVENT_DELAY_MS) continue
    if (now > endMs + GUEST_RECAP_POST_EVENT_WINDOW_MS) continue

    const contacts = new Set<string>()
    for (const s of evSessions) {
      const m = String(s.contactMode || '').trim().toLowerCase()
      const c = normRecapContact(m, s.contact)
      if (c) contacts.add(m + ':' + c)
      if (Array.isArray(s.sharedTo)) {
        for (const k of s.sharedTo) {
          const vk = validContactKey(k)
          if (vk) contacts.add(vk)
        }
      }
    }

    for (const contactKey of contacts) {
      const guestSessions = collectGuestRecapSessions(evSessions, code, contactKey, photoPathRe)
      if (countGuestRecapPhotos(guestSessions) < GUEST_RECAP_MIN_PHOTOS) continue
      const latest = guestSessions[guestSessions.length - 1]
      const shortId = String((latest && latest.id) || '').replace(/^ph-/, '')
      if (!shortId) continue
      out.push({ code, ev, contactKey, shortId, guestSessions })
    }
  }
  return out
}
