/**
 * booth-guest-preview.ts — Shared SMS/social link preview OG tags and kiosk Wi-Fi CSP origin.
 *
 * White-label neutral: caller passes `siteName` and `eventName`.
 */

/** Loopback-only origin for a local Linux mirror booth touch Wi-Fi daemon. */
export const BOOTH_LOCAL_WIFI_ORIGIN = 'http://127.0.0.1:8641'

export interface BoothOgMetaInput {
  eventName: string
  siteName: string
  leadImage: string
  hasOriginals?: boolean
  hasClip?: boolean
  hasGuestCam?: boolean
  lang?: 'en' | 'es' | 'es-en'
}

export interface BoothOgMetaResult {
  ogTitle: string
  ogDesc: string
  siteName: string
  tagsHtml: string
}

function escapeAttr(raw: string): string {
  return String(raw || '').replace(/[<>&"]/g, (c) => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    '"': '&quot;',
  })[c] || c)
}

export function buildBoothOgMeta(input: BoothOgMetaInput): BoothOgMetaResult {
  const name = String(input.eventName || 'Event').trim().slice(0, 80) || 'Event'
  const siteName = String(input.siteName || name).trim().slice(0, 80) || name
  const isEs = input.lang === 'es' || input.lang === 'es-en'
  const ogTitle = isEs
    ? 'Tus fotos de ' + name + ' — Todo en un lugar'
    : name + ' — All Your Photos Here'
  const parts = isEs
    ? [
      'Tu mini-galería con tiras',
      input.hasOriginals ? 'originales en alta resolución' : '',
      input.hasClip ? 'clips en vivo' : '',
      input.hasGuestCam ? 'cámara de invitados' : '',
    ]
    : [
      'Your mini-gallery with strips',
      input.hasOriginals ? 'full-res originals' : '',
      input.hasClip ? 'live clips' : '',
      input.hasGuestCam ? 'Guest Cam' : '',
    ]
  const ogDesc = (
    parts.filter(Boolean).join(', ')
    + (isEs ? '. Cada nueva foto o QR se suma aquí.' : '. Every new booth photo & QR scan adds here automatically.')
  ).slice(0, 220)
  const rawLead = String(input.leadImage || '').trim()
  const lead = (/^https?:\/\//i.test(rawLead) || (rawLead.startsWith('/') && !rawLead.startsWith('//')))
    ? rawLead
    : ''
  const tagsHtml =
    '<meta name="description" content="' + escapeAttr(ogDesc) + '">'
    + '<meta property="og:title" content="' + escapeAttr(ogTitle) + '">'
    + '<meta property="og:description" content="' + escapeAttr(ogDesc) + '">'
    + '<meta property="og:site_name" content="' + escapeAttr(siteName) + '">'
    + '<meta property="og:type" content="website">'
    + (lead ? '<meta property="og:image" content="' + escapeAttr(lead) + '">' : '')
    + '<meta name="twitter:card" content="summary_large_image">'
    + '<meta name="twitter:title" content="' + escapeAttr(ogTitle) + '">'
    + '<meta name="twitter:description" content="' + escapeAttr(ogDesc) + '">'
  return { ogTitle, ogDesc, siteName, tagsHtml }
}
