import test from 'node:test'
import assert from 'node:assert/strict'
import {
  UNIVERSAL_EMBED_JS,
  OBS_OVERLAY_CSS,
  handleOEmbedRequest,
  renderOEmbedDiscoveryLink,
  foldIcsLine,
  renderCalendarIcs,
  toWebcalUrl,
  icsResponse,
  buildAppleEventPassJson,
  buildApplePassManifest,
  buildGoogleWalletEventPassClass,
  buildGoogleWalletEventPassObject,
  resolveGoogleWalletCredentials,
  signGoogleWalletSaveUrl,
  isObsOverlayRequest,
  buildAutomationManifest,
  buildMcpDiscoveryManifest,
} from '../src/integrations/index.ts'

test('oEmbed handler validates origins, format, clamps dims, and escapes iframe html', async () => {
  const link = renderOEmbedDiscoveryLink('https://tickets.setandsignal.com', 'https://tickets.setandsignal.com/e/org/show', 'Show <1>')
  assert.match(link, /type="application\/json\+oembed"/)
  assert.match(link, /Show &lt;1&gt;/)

  const opts = {
    allowedOrigins: ['https://tickets.setandsignal.com'],
    providerName: 'OpenTix',
    providerUrl: 'https://tickets.setandsignal.com',
    resolve: (u: URL) => u.pathname.startsWith('/e/')
      ? { title: 'Comedy "Live"', embedUrl: `${u.origin}${u.pathname}?embed=1`, width: 4000, height: 100 }
      : null,
  }

  const badOrigin = await handleOEmbedRequest(new Request('https://tickets.setandsignal.com/api/oembed?url=https://evil.example/e/a/b'), opts)
  assert.equal(badOrigin.status, 400)

  const xml = await handleOEmbedRequest(new Request('https://tickets.setandsignal.com/api/oembed?format=xml&url=https://tickets.setandsignal.com/e/a/b'), opts)
  assert.equal(xml.status, 501)

  const missing = await handleOEmbedRequest(new Request('https://tickets.setandsignal.com/api/oembed?url=https://tickets.setandsignal.com/nope'), opts)
  assert.equal(missing.status, 404)

  const ok = await handleOEmbedRequest(new Request('https://tickets.setandsignal.com/api/oembed?url=https://tickets.setandsignal.com/e/org/show&maxwidth=800'), opts)
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), '*')
  const json = await ok.json() as any
  assert.equal(json.version, '1.0')
  assert.equal(json.type, 'rich')
  assert.equal(json.width, 800)
  assert.equal(json.height, 160)
  assert.match(json.html, /loading="lazy"/)
  assert.match(json.html, /title="Comedy &quot;Live&quot;"/)
})

test('calendar-ics produces RFC 5545 CRLF output, escapes text, folds lines, and converts webcal://', async () => {
  assert.equal(toWebcalUrl('https://tickets.setandsignal.com/o/demo/calendar.ics'), 'webcal://tickets.setandsignal.com/o/demo/calendar.ics')
  const folded = foldIcsLine('DESCRIPTION:' + 'a'.repeat(120))
  assert.ok(folded.includes('\r\n '))
  for (const part of folded.split('\r\n')) {
    assert.ok(new TextEncoder().encode(part).length <= 75)
  }

  const ics = renderCalendarIcs({
    calendarName: 'Set & Signal, Live',
    events: [{
      uid: 'evt-1@tickets.setandsignal.com',
      summary: 'Comedy; Live, Tonight',
      startIso: '2027-01-08T01:00:00Z',
      durationMinutes: 90,
      description: 'Line 1\nLine 2',
      location: 'Main Room, Lafayette',
      url: 'https://tickets.setandsignal.com/e/ss/comedy',
      status: 'CONFIRMED',
    }],
  })
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'))
  assert.ok(ics.includes('SUMMARY:Comedy\\; Live\\, Tonight\r\n'))
  assert.ok(ics.includes('DESCRIPTION:Line 1\\nLine 2\r\n'))
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'))

  const res = icsResponse(ics, 'shows.ics')
  assert.equal(res.status, 200)
  assert.match(res.headers.get('Content-Type') || '', /text\/calendar/)
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff')
})

test('wallet-pass builds Apple pass.json, SHA-1 manifest, Google Wallet object, and RS256 signed JWT', async () => {
  const ticket = {
    serial: 'OTX-1001',
    eventTitle: 'Friday Stand-Up',
    organizationName: 'Set & Signal',
    venueName: 'The Room',
    startIso: '2027-01-09T02:00:00Z',
    holderName: 'Alex Rivera',
    tierName: 'General Admission',
    qrPayload: 'https://tickets.setandsignal.com/p/OTX-1001',
    latitude: 40.4167,
    longitude: -86.8753,
  }
  const apple = buildAppleEventPassJson(ticket) as any
  assert.equal(apple.formatVersion, 1)
  assert.equal(apple.barcodes[0].format, 'PKBarcodeFormatQR')
  assert.equal(apple.locations[0].latitude, 40.4167)

  const manifest = await buildApplePassManifest({ 'pass.json': JSON.stringify(apple) })
  assert.match(manifest['pass.json'], /^[0-9a-f]{40}$/)

  const gClass = buildGoogleWalletEventPassClass(ticket, '3388000000000000000', 'opentix-show-1') as any
  assert.equal(gClass.id, '3388000000000000000.opentix-show-1')
  assert.equal(gClass.issuerName, 'Set & Signal')
  assert.equal(gClass.reviewStatus, 'UNDER_REVIEW')

  const gObj = buildGoogleWalletEventPassObject(ticket, '3388000000000000000', 'opentix-show-1') as any
  assert.equal(gObj.id, '3388000000000000000.OTX-1001')
  assert.equal(gObj.classId, gClass.id)

  assert.equal(resolveGoogleWalletCredentials({}), null)
  assert.equal(
    resolveGoogleWalletCredentials({
      GOOGLE_WALLET_ISSUER_ID: '3388000000000000000',
      GOOGLE_WALLET_SERVICE_ACCOUNT: '{bad json',
    }),
    null,
  )

  const uncfg = await signGoogleWalletSaveUrl(gObj, {})
  assert.equal(uncfg.ok, false)
  if (!uncfg.ok) assert.equal(uncfg.reason, 'not_configured')

  // Generate ephemeral RSA keypair via Web Crypto to prove RS256 JWT signing end-to-end
  const kp = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey))
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString('base64')}\n-----END PRIVATE KEY-----`

  // Whole-JSON credential format (matching setandsignal)
  const saJson = JSON.stringify({ client_email: 'wallet@example.iam.gserviceaccount.com', private_key: pem })
  const resolvedJson = resolveGoogleWalletCredentials({
    GOOGLE_WALLET_ISSUER_ID: '3388000000000000000',
    GOOGLE_WALLET_SERVICE_ACCOUNT: saJson,
  })
  assert.ok(resolvedJson)
  assert.equal(resolvedJson.serviceAccountEmail, 'wallet@example.iam.gserviceaccount.com')

  // Split credential format (backwards compatible)
  const resolvedSplit = resolveGoogleWalletCredentials({
    GOOGLE_WALLET_ISSUER_ID: '3388000000000000000',
    GOOGLE_WALLET_SA_EMAIL: 'split@example.iam.gserviceaccount.com',
    GOOGLE_WALLET_SA_KEY: pem,
  })
  assert.ok(resolvedSplit)
  assert.equal(resolvedSplit.serviceAccountEmail, 'split@example.iam.gserviceaccount.com')

  const signed = await signGoogleWalletSaveUrl(gObj, {
    serviceAccountJson: saJson,
    eventTicketClass: gClass,
    origins: ['https://tickets.setandsignal.com'],
  })
  assert.equal(signed.ok, true)
  if (signed.ok) {
    assert.ok(signed.url.startsWith('https://pay.google.com/gp/v/save/'))
    const parts = signed.jwt.split('.')
    assert.equal(parts.length, 3)
    const claims = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8'))
    assert.equal(claims.iss, 'wallet@example.iam.gserviceaccount.com')
    assert.equal(claims.payload.eventTicketClasses[0].id, gClass.id)
    assert.equal(claims.payload.eventTicketObjects[0].classId, gClass.id)
  }
})

test('obs-overlay, automation-manifest, mcp-discovery, and universal-embed exports are valid', () => {
  assert.equal(isObsOverlayRequest('https://songappeal.setandsignal.com/screen?overlay=obs'), true)
  assert.equal(isObsOverlayRequest('?bg=transparent'), true)
  assert.equal(isObsOverlayRequest('?foo=bar'), false)
  assert.ok(OBS_OVERLAY_CSS.includes('background: transparent !important'))
  assert.ok(!UNIVERSAL_EMBED_JS.includes('innerHTML'))
  assert.ok(UNIVERSAL_EMBED_JS.includes('ss-widget'))

  const auto = buildAutomationManifest({
    app: 'opentix',
    displayName: 'OpenTix',
    origin: 'https://tickets.setandsignal.com/',
    triggers: [{ id: 'order_paid', eventType: 'order.paid', label: 'Order Paid', description: 'Fires when paid.' }],
    actions: [{ id: 'list_events', label: 'List Events', method: 'GET', path: '/v1/public/events', description: 'List events.' }],
  })
  assert.equal(auto.webhookFormat, 'standard-webhooks/1')
  assert.equal(auto.openapiUrl, 'https://tickets.setandsignal.com/openapi.json')

  const mcp = buildMcpDiscoveryManifest({
    name: 'Set & Signal Hub',
    origin: 'https://setandsignal.com',
    eventsCapability: true,
    fleet: [{ id: 'opentix', name: 'OpenTix', origin: 'https://tickets.setandsignal.com' }],
  }) as any
  assert.equal(mcp.eventsCapability, 'io.modelcontextprotocol/events')
  assert.equal(mcp.fleet.length, 1)
})
