import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CONTACT_OR_URL_RE,
  DEFAULT_GALLERY_WIDTHS,
  FORBIDDEN_TOP_LEVEL_KEYS,
  buildSignedMediaUrl,
  buildSrcset,
  isMlsClean,
  isResizableContentType,
  mediaVariantUrl,
  normalizeGalleryWidth,
  parseVariantShape,
  sanitizeForMls,
  sanitizeMediaKey,
  signMediaPayload,
  sizedCacheKey,
  stripContactStrings,
  verifySignedMediaUrl,
} from '../src/media/index.ts'
import * as mediaPkg from 'platform-core/media'
import {
  DEFAULT_GALLERY_WIDTHS as WIDTHS_FROM_ROOT,
  buildSrcset as buildSrcsetFromRoot,
  isMlsClean as isMlsCleanFromRoot,
  sanitizeForMls as sanitizeFromRoot,
} from '../src/index.ts'

test('media exports match package.json ./media and root index', () => {
  assert.equal(sanitizeFromRoot, sanitizeForMls)
  assert.equal(isMlsCleanFromRoot, isMlsClean)
  assert.equal(WIDTHS_FROM_ROOT, DEFAULT_GALLERY_WIDTHS)
  assert.equal(buildSrcsetFromRoot, buildSrcset)
  assert.equal(mediaPkg.sizedCacheKey, sizedCacheKey)
  assert.equal(mediaPkg.mediaVariantUrl, mediaVariantUrl)
  assert.deepEqual([...DEFAULT_GALLERY_WIDTHS], [320, 640, 1024, 1600])
})

test('sanitizeForMls and isMlsClean enforce strict 1:1 unbranded MLS isolation', () => {
  assert.equal(FORBIDDEN_TOP_LEVEL_KEYS.length, 21)
  assert.ok(FORBIDDEN_TOP_LEVEL_KEYS.includes('brokerage_name'))
  assert.ok(FORBIDDEN_TOP_LEVEL_KEYS.includes('headshot_r2_key'))
  assert.ok(FORBIDDEN_TOP_LEVEL_KEYS.includes('watermark'))
  assert.ok(CONTACT_OR_URL_RE instanceof RegExp)

  const dirty = {
    slug: '742-oakridge',
    address_line: '742 Oakridge Dr',
    city: 'Carmel',
    state: 'IN',
    zip: '46032',
    agent_id: 'agt_1',
    agent_name: 'Jane Doe',
    agent_email: 'jane@example.com',
    agent_phone: '765-555-0199',
    headshot_r2_key: 'agents/jane.jpg',
    brokerage_name: 'Oak Realty',
    logo_r2_key: 'logos/oak.png',
    brand_color_hex: '#15803D',
    watermark: true,
    photographer: 'Studio X',
    lead_form: { enabled: true },
    amenities: [{ title: 'Pool' }],
    custom_hostname: 'media.oak.example',
    social_links: ['https://instagram.com/oak'],
    photos: [
      {
        preview_r2_key: 'delivered/shoot_1/preview/01.jpg',
        mls_r2_key: 'delivered/shoot_1/mls/01.jpg',
        room_tag: 'Kitchen www.oak.example',
        caption: 'Remodeled kitchen — call 765-555-0199 or visit https://janedoe.com! jane@example.com',
      },
      {
        preview_r2_key: 'delivered/shoot_1/preview/02.jpg',
        mls_r2_key: '', // excluded
        caption: 'Skipped empty MLS key',
      },
    ],
    floorplan: {
      svg_key: 'floorplans/shoot_1/branded.svg',
      unbranded_svg_key: 'floorplans/shoot_1/unbranded.svg',
      gla_sq_ft: 2450,
      dollhouse_enabled: true,
    },
  }

  const clean = sanitizeForMls(dirty)
  assert.equal(clean.unbranded, true)
  assert.equal(clean.photos.length, 1)
  assert.equal(clean.photos[0].key, 'delivered/shoot_1/mls/01.jpg')
  assert.equal(clean.photos[0].room_tag, 'Kitchen')
  assert.ok(!clean.photos[0].caption.includes('555-0199'))
  assert.ok(!clean.photos[0].caption.includes('janedoe.com'))
  assert.ok(!clean.photos[0].caption.includes('jane@example.com'))
  assert.equal(clean.floorplan?.svg_key, 'floorplans/shoot_1/unbranded.svg')
  assert.equal(clean.floorplan?.unbranded, true)
  assert.equal(isMlsClean(clean), true)

  // Every forbidden key triggers rejection
  for (const key of FORBIDDEN_TOP_LEVEL_KEYS) {
    assert.equal(isMlsClean({ ...clean, [key]: 'leak' }), false, `Failed to reject forbidden key: ${key}`)
  }

  // Strict /preview/ rejection (photo & floorplan)
  assert.equal(
    isMlsClean({ ...clean, photos: [{ key: 'delivered/shoot_1/preview/01.jpg', caption: '' }] }),
    false,
  )
  assert.equal(
    isMlsClean({ ...clean, floorplan: { svg_key: 'delivered/shoot_1/preview/fp.svg', gla_sq_ft: 1000 } }),
    false,
  )

  // Contact/URL rejection across repeated checks (no sticky regex bug)
  const leakyCaption = { ...clean, photos: [{ key: 'mls/1.jpg', caption: 'Call 765-555-1212 today' }] }
  assert.equal(isMlsClean(leakyCaption), false)
  assert.equal(isMlsClean(leakyCaption), false)
  assert.equal(
    isMlsClean({ ...clean, photos: [{ key: 'mls/1.jpg', room_tag: 'hello@broker.com', caption: '' }] }),
    false,
  )
  assert.equal(stripContactStrings('Visit https://foo.bar or email a@b.co'), 'Visit or email')
})

test('variants helpers: widths, shapes, sizedCacheKey, mediaVariantUrl, buildSrcset', () => {
  assert.equal(normalizeGalleryWidth('640'), 640)
  assert.equal(normalizeGalleryWidth(500), null)
  assert.equal(normalizeGalleryWidth(null), null)

  assert.deepEqual(
    parseVariantShape(new URLSearchParams('shape=sq&fx=25&fy=80')),
    { kind: 'sq', fx: 25, fy: 80 },
  )
  assert.equal(parseVariantShape(new URLSearchParams('shape=bogus')), null)

  assert.equal(isResizableContentType('image/jpeg; charset=binary'), true)
  assert.equal(isResizableContentType('image/webp'), true)
  assert.equal(isResizableContentType('image/svg+xml'), false)
  assert.equal(isResizableContentType('image/gif'), false)

  assert.equal(
    sizedCacheKey('posters/n1/slot 1.jpg', 'etag"1', 640, { kind: 'sq', fx: 50, fy: 30 }),
    'https://image-sizes.invalid/posters%2Fn1%2Fslot%201.jpg?w=640&shape=sq&fx=50&fy=30&v=etag%221',
  )

  assert.equal(
    mediaVariantUrl('/media/delivered/01.jpg?e=100&s=abc#top', 640),
    '/media/delivered/01.jpg?e=100&s=abc&w=640#top',
  )
  assert.equal(
    mediaVariantUrl('https://cdn.example/img.jpg?w=320', 1024),
    'https://cdn.example/img.jpg?w=1024',
  )
  assert.equal(mediaVariantUrl('javascript:alert(1)', 320), '')
  assert.equal(mediaVariantUrl('//evil.example/a.jpg', 320), '')

  assert.equal(
    buildSrcset('/media/p1.jpg'),
    '/media/p1.jpg?w=320 320w, /media/p1.jpg?w=640 640w, /media/p1.jpg?w=1024 1024w, /media/p1.jpg?w=1600 1600w',
  )
  assert.equal(
    buildSrcset('https://cdn.example/p1.jpg?t=1', DEFAULT_GALLERY_WIDTHS, { maxWidth: 900 }),
    'https://cdn.example/p1.jpg?t=1&w=320 320w, https://cdn.example/p1.jpg?t=1&w=640 640w',
  )
  assert.equal(
    buildSrcset('/media/tiny.jpg', DEFAULT_GALLERY_WIDTHS, { maxWidth: 200 }),
    '/media/tiny.jpg?w=200 200w',
  )
})

test('signed media URL helpers round-trip and fail closed on expiry, tampering, and traversal', async () => {
  const secret = 'test-signing-secret-xyz'
  const nowSec = 1_750_000_000

  assert.equal(sanitizeMediaKey('delivered/org1/ord1/photo.jpg', 'delivered/'), 'delivered/org1/ord1/photo.jpg')
  assert.equal(sanitizeMediaKey('../secret.txt'), null)
  assert.equal(sanitizeMediaKey('/leading/slash.jpg'), null)
  assert.equal(sanitizeMediaKey('other/org1/a.jpg', 'delivered/'), null)

  const built = await buildSignedMediaUrl({
    baseUrl: 'https://media.example',
    routePrefix: '/media/',
    key: 'delivered/org1/ord1/01.jpg',
    secret,
    ttlSec: 900,
    nowSec,
    dl: true,
    oid: 'ord_1',
    width: 1024,
  })
  assert.equal(built.exp, nowSec + 900)
  assert.ok(built.url.startsWith('https://media.example/media/delivered/org1/ord1/01.jpg?'))
  assert.ok(built.url.includes('w=1024'))

  const verified = await verifySignedMediaUrl({
    url: built.url,
    secret,
    nowSec: nowSec + 60,
    requireOid: true,
    requiredKeyPrefix: 'delivered/',
  })
  assert.deepEqual(verified, {
    ok: true,
    key: 'delivered/org1/ord1/01.jpg',
    exp: nowSec + 900,
    dl: true,
    oid: 'ord_1',
  })

  // Expired fails closed
  const expired = await verifySignedMediaUrl({ url: built.url, secret, nowSec: nowSec + 901 })
  assert.deepEqual(expired, { ok: false, reason: 'expired' })

  // Tampered sig fails closed
  const tamperedUrl = built.url.replace(`s=${built.sig}`, 's=tamperedSigValue')
  const tampered = await verifySignedMediaUrl({ url: tamperedUrl, secret, nowSec })
  assert.deepEqual(tampered, { ok: false, reason: 'invalid_signature' })

  // Tampered oid fails closed
  const swappedOid = built.url.replace('oid=ord_1', 'oid=ord_2')
  assert.deepEqual(await verifySignedMediaUrl({ url: swappedOid, secret, nowSec }), {
    ok: false,
    reason: 'invalid_signature',
  })

  // Traversal in path fails closed
  const sigBad = await signMediaPayload(secret, { key: 'delivered/ok.jpg', exp: nowSec + 60 })
  const trav = await verifySignedMediaUrl({
    url: `https://media.example/media/delivered/..%2Fsecret.jpg?e=${nowSec + 60}&s=${sigBad}`,
    secret,
    nowSec,
  })
  assert.deepEqual(trav, { ok: false, reason: 'invalid_key' })

  // Whitespace oid bypass fails closed with missing_oid, and trimmed oid is returned
  const emptyOidSig = await signMediaPayload(secret, { key: 'delivered/01.jpg', exp: nowSec + 60, dl: true, oid: '   ' })
  assert.deepEqual(
    await verifySignedMediaUrl({
      url: `https://media.example/media/delivered/01.jpg?e=${nowSec + 60}&s=${emptyOidSig}&dl=1&oid=%20%20%20`,
      secret,
      nowSec,
      requireOid: true,
    }),
    { ok: false, reason: 'missing_oid' },
  )
  const paddedOidSig = await signMediaPayload(secret, { key: 'delivered/01.jpg', exp: nowSec + 60, dl: true, oid: 'ord_9' })
  assert.deepEqual(
    await verifySignedMediaUrl({
      url: `https://media.example/media/delivered/01.jpg?e=${nowSec + 60}&s=${paddedOidSig}&dl=1&oid=%20ord_9%20`,
      secret,
      nowSec,
      requireOid: true,
    }),
    { ok: true, key: 'delivered/01.jpg', exp: nowSec + 60, dl: true, oid: 'ord_9' },
  )

  // routePrefix: '/' never produces '//' and verifies cleanly
  const rootBuilt = await buildSignedMediaUrl({
    baseUrl: 'https://media.example',
    routePrefix: '/',
    key: 'delivered/01.jpg',
    secret,
    nowSec,
  })
  assert.ok(rootBuilt.url.startsWith('https://media.example/delivered/01.jpg?'))
  assert.ok(!rootBuilt.url.includes('example//'))
  assert.deepEqual(
    await verifySignedMediaUrl({ url: rootBuilt.url, routePrefix: '/', secret, nowSec }),
    { ok: true, key: 'delivered/01.jpg', exp: nowSec + 3600, dl: false, oid: '' },
  )

  // downloadFilename: '0' or 'false' stays signed/verified consistently with dl=true
  for (const trickyName of ['0', 'false', 'FALSE']) {
    const trickyBuilt = await buildSignedMediaUrl({
      baseUrl: 'https://media.example',
      key: 'delivered/01.jpg',
      secret,
      nowSec,
      dl: true,
      downloadFilename: trickyName,
      oid: 'ord_t',
    })
    const trickyVerified = await verifySignedMediaUrl({
      url: trickyBuilt.url,
      secret,
      nowSec,
      requireOid: true,
    })
    assert.deepEqual(trickyVerified, {
      ok: true,
      key: 'delivered/01.jpg',
      exp: nowSec + 900,
      dl: true,
      oid: 'ord_t',
    })
  }
})

test('isMlsClean fails closed on non-array photos, non-string caption/room_tag, and relative/uppercase preview paths', () => {
  const baseClean = sanitizeForMls({
    slug: '100-main',
    address_line: '100 Main St',
    photos: [{ mls_r2_key: 'delivered/s1/mls/01.jpg', room_tag: 'Kitchen', caption: 'Bright' }],
  })
  assert.equal(isMlsClean(baseClean), true)

  // Non-array photos fail closed
  assert.equal(isMlsClean({ ...baseClean, photos: null }), false)
  assert.equal(isMlsClean({ ...baseClean, photos: undefined }), false)
  assert.equal(isMlsClean({ ...baseClean, photos: 'not-an-array' }), false)
  assert.equal(isMlsClean({ ...baseClean, photos: {} }), false)

  // Non-string caption or room_tag fail closed
  assert.equal(
    isMlsClean({ ...baseClean, photos: [{ key: 'mls/01.jpg', caption: { evil: 'https://evil.test' } }] }),
    false,
  )
  assert.equal(
    isMlsClean({ ...baseClean, photos: [{ key: 'mls/01.jpg', caption: 123 }] }),
    false,
  )
  assert.equal(
    isMlsClean({ ...baseClean, photos: [{ key: 'mls/01.jpg', room_tag: ['765-555-0199'], caption: '' }] }),
    false,
  )

  // Relative & mixed-case preview/ paths rejected on photos and floorplan
  assert.equal(
    isMlsClean({ ...baseClean, photos: [{ key: 'preview/01.jpg', caption: '' }] }),
    false,
  )
  assert.equal(
    isMlsClean({ ...baseClean, photos: [{ key: 'delivered/Preview/01.jpg', caption: '' }] }),
    false,
  )
  assert.equal(
    isMlsClean({ ...baseClean, floorplan: { svg_key: 'preview/plan.svg', gla_sq_ft: 1200, unbranded: true } }),
    false,
  )
  assert.equal(
    isMlsClean({ ...baseClean, floorplan: { svg_key: 42, gla_sq_ft: 1200, unbranded: true } }),
    false,
  )
})
