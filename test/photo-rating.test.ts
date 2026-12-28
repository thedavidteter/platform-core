import assert from 'node:assert/strict'
import test from 'node:test'

import {
  PHOTO_RATING_VERSION,
  TIMELINE_CHAPTER_ORDER,
  CHAPTER_LABELS,
  gradeParts,
  gradePhoto,
  scorePhoto,
  rankEventPhotos,
  laplacianVariance,
  dHashFrom9x8,
  hammingDistance64,
  groupBurstsAndPick,
  orderTimelineChapters,
} from '../src/photo-rating/index.ts'
import * as esm from '../src/photo-rating/photo-rating-esm.js'

function makeFlatGray(w: number, h: number, value: number): Uint8Array {
  const out = new Uint8Array(w * h)
  out.fill(value)
  return out
}

function makeCheckerboard(w: number, h: number, lo: number, hi: number): Uint8Array {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + x] = (x + y) % 2 === 0 ? lo : hi
    }
  }
  return out
}

function makeHorizontalGradient9x8(descending: boolean): Uint8Array {
  const out = new Uint8Array(72)
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 9; x++) {
      out[y * 9 + x] = descending ? 255 - x * 20 : x * 20
    }
  }
  return out
}

test('PHOTO_RATING_VERSION and chapter constants', () => {
  assert.equal(PHOTO_RATING_VERSION, 1)
  assert.deepEqual([...TIMELINE_CHAPTER_ORDER], [
    'ceremony',
    'portraits',
    'selects',
    'group',
    'celebration',
    'event',
    'candids',
    'room',
    'stage',
    'rehearsal',
    'headshots',
    'stills',
    'details',
    'crowd',
    'photobooth',
    'recap',
    'video',
  ])
  for (const key of TIMELINE_CHAPTER_ORDER) {
    assert.equal(typeof CHAPTER_LABELS[key], 'string')
    assert.ok(CHAPTER_LABELS[key].length > 0)
  }
})

test('gradeParts and gradePhoto handle thresholds, missing metrics, and blur < 20 cap', () => {
  assert.deepEqual(
    gradeParts({ blur: 45, faceConf: 0.9, exposure: -12, framed: true }),
    { clear: true, sharp: true, light: true, framed: true },
  )
  assert.equal(gradePhoto({ blur: 45, faceConf: 0.9, exposure: -12, framed: true }), 5)

  // Boundary values
  assert.deepEqual(
    gradeParts({ blur: 40, faceConf: 0.85, exposure: 25, framed: false }),
    { clear: true, sharp: true, light: true, framed: false },
  )
  assert.equal(gradePhoto({ blur: 40, faceConf: 0.85, exposure: 25, framed: false }), 4)

  // Heavy blur caps grade at 2 even when other gates pass
  assert.equal(gradePhoto({ blur: 19.9, faceConf: 0.98, exposure: 0, framed: true }), 2)
  assert.equal(gradePhoto({ blur: 0, faceConf: 0.98, exposure: 0, framed: true }), 2)
  assert.equal(gradePhoto({ blur: 5, faceConf: 0.2, exposure: 80, framed: false }), 1)

  // Missing / null / non-finite metrics must not falsely pass gates
  assert.deepEqual(
    gradeParts({ blur: null, faceConf: undefined, exposure: null, framed: undefined }),
    { clear: false, sharp: false, light: false, framed: false },
  )
  assert.equal(gradePhoto({}), 1)
  assert.equal(gradePhoto({ blur: NaN, faceConf: 0.95, exposure: 0, framed: true }), 4)
})

test('scorePhoto scores deterministically and enforces retention protection', () => {
  const hero = scorePhoto({
    id: 'img-hero',
    blur: 90,
    faceConf: 0.96,
    exposure: 4,
    framed: true,
    width: 2400,
    height: 1600,
    rating: 5,
    hasCaption: true,
  })
  assert.equal(hero.tier, 'keeper')
  assert.equal(hero.protected, false)
  assert.ok(hero.score >= 90 && hero.score <= 100)

  // Low-quality unprotected photo falls to 'low'
  const softUnprotected = scorePhoto({
    id: 'img-soft',
    blur: 10,
    faceConf: 0.3,
    exposure: -65,
    width: 600,
    height: 400,
  })
  assert.equal(softUnprotected.tier, 'low')
  assert.equal(softUnprotected.protected, false)
  assert.ok(softUnprotected.score < 45)

  // Protected via isPrivate or source === 'photobooth' — NEVER 'low'
  const priv = scorePhoto({ id: 'img-priv', blur: 8, width: 640, height: 480, isPrivate: true })
  assert.equal(priv.protected, true)
  assert.notEqual(priv.tier, 'low')
  assert.ok(priv.reasons.includes('private-event'))

  const booth = scorePhoto({ id: 'img-booth', blur: 8, width: 640, height: 480, source: 'photobooth' })
  assert.equal(booth.protected, true)
  assert.notEqual(booth.tier, 'low')
  assert.ok(booth.reasons.includes('photobooth'))

  // Favorited / pinned / referenced promote to 'critical'
  const fav = scorePhoto({ id: 'img-fav', blur: 10, favorited: true })
  assert.equal(fav.protected, true)
  assert.equal(fav.tier, 'critical')

  const pin = scorePhoto({ id: 'img-pin', blur: 10, pinned: true })
  assert.equal(pin.protected, true)
  assert.equal(pin.tier, 'critical')

  const ref = scorePhoto({ id: 'img-ref', blur: 15, referenced: true })
  assert.equal(ref.protected, true)
  assert.equal(ref.tier, 'critical')
})

test('rankEventPhotos promotes top criticalTop and keepTop and protects flagged items', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({
    id: `p-${String(i + 1).padStart(2, '0')}`,
    blur: 80 - i * 6,
    exposure: i * 4,
    framed: i < 5,
    width: 1800,
    height: 1200,
  }))
  items.push({
    id: 'p-priv-blur',
    blur: 5,
    exposure: -80,
    framed: false,
    width: 500,
    height: 400,
    isPrivate: true,
  } as any)
  items.push({
    id: 'p-pub-blur',
    blur: 5,
    exposure: -80,
    framed: false,
    width: 500,
    height: 400,
  })

  const res = rankEventPhotos(items)
  assert.equal(res.criticalIds.length, 3)
  assert.equal(res.keeperIds.length, 5)
  assert.ok(!res.lowIds.includes('p-priv-blur'), 'private photo must never be marked low')
  assert.ok(res.lowIds.includes('p-pub-blur'), 'unprotected blurry photo should be marked low')

  const custom = rankEventPhotos(items, { criticalTop: 2, keepTop: 4 })
  assert.equal(custom.criticalIds.length, 2)
  // Ranks 0..3 must all be at least 'keeper' (natural score >= 80 keepers below rank 3 remain 'keeper')
  for (let i = 0; i < 4; i++) {
    assert.ok(
      custom.ranked[i].tier === 'critical' || custom.ranked[i].tier === 'keeper',
      `expected rank ${i} to be critical or keeper, got ${custom.ranked[i].tier}`,
    )
  }
  assert.ok(custom.keeperIds.length >= 2)
})

test('laplacianVariance differentiates flat vs textured center crop and validates bounds', () => {
  assert.equal(laplacianVariance(new Uint8Array(4), 2, 2), 0)
  assert.equal(laplacianVariance(new Uint8Array(5), 5, 5), 0)

  const flat = makeFlatGray(20, 20, 128)
  assert.equal(laplacianVariance(flat, 20, 20), 0)

  const sharp = makeCheckerboard(20, 20, 20, 220)
  const vSharp = laplacianVariance(sharp, 20, 20, 0.7)
  assert.ok(vSharp > 1000, `expected high variance for checkerboard, got ${vSharp}`)

  // Border-only texture ignored by default 0.7 center crop
  const borderOnly = makeFlatGray(30, 30, 128)
  for (let x = 0; x < 30; x++) {
    borderOnly[x] = x % 2 === 0 ? 0 : 255
    borderOnly[29 * 30 + x] = x % 2 === 0 ? 0 : 255
  }
  assert.equal(laplacianVariance(borderOnly, 30, 30, 0.7), 0)
})

test('dHashFrom9x8 and hammingDistance64 handle valid and invalid inputs', () => {
  assert.equal(dHashFrom9x8(new Uint8Array(71)), '')
  assert.equal(dHashFrom9x8(new Uint8Array(0)), '')

  const desc = dHashFrom9x8(makeHorizontalGradient9x8(true))
  const asc = dHashFrom9x8(makeHorizontalGradient9x8(false))
  assert.equal(desc, 'ffffffffffffffff')
  assert.equal(asc, '0000000000000000')
  assert.equal(hammingDistance64(desc, asc), 64)
  assert.equal(hammingDistance64(desc, desc), 0)
  assert.equal(hammingDistance64('000000000000000f', '0000000000000000'), 4)
  assert.equal(hammingDistance64('000000000000000A', '0000000000000008'), 1)

  // Invalid inputs return 64
  assert.equal(hammingDistance64('short', desc), 64)
  assert.equal(hammingDistance64('zzzzzzzzzzzzzzzz', desc), 64)
  assert.equal(hammingDistance64(desc, '' as string), 64)
})

test('groupBurstsAndPick selects sharpest frame per burst and preserves favorited/pinned', () => {
  const frames = [
    // Burst 1: 3 frames within hamming <= 8; b is sharpest, c is favorited
    { id: 'f1', dhash: '0000000000000000', sharpness: 25, clippedPct: 5 },
    { id: 'f2', dhash: '0000000000000003', sharpness: 60, clippedPct: 5 },
    { id: 'f3', dhash: '000000000000000f', sharpness: 10, clippedPct: 50, favorited: true },
    // Distinct soft frame (unprotected -> alternates)
    { id: 'f4', dhash: 'ffffffffffffffff', sharpness: 8, clippedPct: 2 },
    // Distinct clipped frame (pinned -> selects)
    { id: 'f5', dhash: 'f0f0f0f0f0f0f0f0', sharpness: 40, clippedPct: 80, pinned: true },
    // Distinct sharp frame using score override
    { id: 'f6', dhash: '0f0f0f0f0f0f0f0f', sharpness: 15, score: 92, clippedPct: 4 },
    { id: 'f7', dhash: '0f0f0f0f0f0f0f0e', sharpness: 40, score: 50, clippedPct: 4 },
  ]

  const res = groupBurstsAndPick(frames, { maxHamming: 8, minSharpness: 12, maxClippedPct: 35 })
  assert.deepEqual(res.selects.map((f) => f.id), ['f2', 'f3', 'f5', 'f6'])
  assert.deepEqual(res.alternates.map((f) => f.id), ['f1', 'f4', 'f7'])
  assert.equal(res.bursts.length, 4)
  assert.equal(res.bursts[0].winnerId, 'f2')
  assert.deepEqual(res.bursts[0].frameIds, ['f1', 'f2', 'f3'])
  assert.equal(res.bursts[3].winnerId, 'f6')
})

test('orderTimelineChapters orders canonical chapters, sorts takenAt ascending, and keeps ties stable', () => {
  const items = [
    { id: 'custom-z', chapter: 'after-party', takenAt: '2026-10-02T23:00:00Z' },
    { id: 'vid-1', chapter: 'video', takenAt: '2026-10-02T22:00:00Z' },
    { id: 'cer-late', chapter: 'ceremony', takenAt: '2026-10-02T16:10:00Z' },
    { id: 'cer-tie-a', chapter: 'ceremony', takenAt: '2026-10-02T16:00:00Z' },
    { id: 'cer-tie-b', chapter: 'ceremony', takenAt: '2026-10-02T16:00:00Z' },
    { id: 'cer-missing-1', chapter: 'ceremony' },
    { id: 'cer-missing-2', chapter: 'ceremony', takenAt: 'not-a-date' },
    { id: 'custom-a', section: 'VIP Lounge' },
    { id: 'booth-1', chapter: 'photobooth', takenAt: '2026-10-02T20:00:00Z' },
    { id: 'default-1' },
  ]

  const chapters = orderTimelineChapters(items)
  assert.deepEqual(
    chapters.map((c) => c.key),
    ['ceremony', 'event', 'photobooth', 'video', 'after-party', 'vip lounge'],
  )
  assert.equal(chapters[0].label, 'Ceremony')
  assert.equal(chapters[4].label, 'After Party')
  assert.equal(chapters[5].label, 'Vip Lounge')
  assert.deepEqual(
    chapters[0].items.map((x) => x.id),
    ['cer-tie-a', 'cer-tie-b', 'cer-late', 'cer-missing-1', 'cer-missing-2'],
  )
})

test('exact behavioral parity between photo-rating.ts and photo-rating-esm.js', () => {
  assert.equal(esm.PHOTO_RATING_VERSION, PHOTO_RATING_VERSION)
  assert.deepEqual([...esm.TIMELINE_CHAPTER_ORDER], [...TIMELINE_CHAPTER_ORDER])
  assert.deepEqual(esm.CHAPTER_LABELS, CHAPTER_LABELS)

  const gradeFixtures = [
    {},
    { blur: 10, faceConf: 0.99, exposure: 0, framed: true },
    { blur: 40, faceConf: 0.85, exposure: -25, framed: true },
    { blur: 39.9, faceConf: 0.84, exposure: 26, framed: false },
    { blur: null, faceConf: NaN, exposure: null, framed: true },
  ]
  for (const fx of gradeFixtures) {
    assert.deepEqual(esm.gradeParts(fx), gradeParts(fx))
    assert.equal(esm.gradePhoto(fx), gradePhoto(fx))
  }

  const scoreFixtures = [
    { id: 'a', blur: 95, faceConf: 0.97, exposure: 5, framed: true, width: 2400, height: 1600, rating: 5, hasCaption: true },
    { id: 'b', blur: 12, faceConf: 0.2, exposure: -70, width: 500, height: 400 },
    { id: 'c', blur: 15, isPrivate: true, source: 'photobooth' },
    { id: 'd', blur: 32, faces: 2, exposure: 35, width: 1200, height: 900, favorited: true, referenced: true },
    { id: 'e', blur: 18, pinned: true, rating: 2 },
    { id: 'f', blur: 55, faceConf: 0.65, width: 1000, height: 750 },
  ]
  for (const fx of scoreFixtures) {
    assert.deepEqual(esm.scorePhoto(fx), scorePhoto(fx))
  }
  assert.deepEqual(esm.rankEventPhotos(scoreFixtures), rankEventPhotos(scoreFixtures))
  assert.deepEqual(
    esm.rankEventPhotos(scoreFixtures, { criticalTop: 1, keepTop: 3 }),
    rankEventPhotos(scoreFixtures, { criticalTop: 1, keepTop: 3 }),
  )

  const checker = makeCheckerboard(24, 24, 15, 240)
  assert.equal(esm.laplacianVariance(checker, 24, 24, 0.7), laplacianVariance(checker, 24, 24, 0.7))
  assert.equal(esm.laplacianVariance(checker, 24, 24, 0.5), laplacianVariance(checker, 24, 24, 0.5))

  const g9 = makeHorizontalGradient9x8(true)
  assert.equal(esm.dHashFrom9x8(g9), dHashFrom9x8(g9))
  assert.equal(esm.dHashFrom9x8(new Uint8Array(10)), dHashFrom9x8(new Uint8Array(10)))
  assert.equal(
    esm.hammingDistance64('0123456789abcdef', 'fedcba9876543210'),
    hammingDistance64('0123456789abcdef', 'fedcba9876543210'),
  )
  assert.equal(esm.hammingDistance64('bad', '0000000000000000'), hammingDistance64('bad', '0000000000000000'))

  const burstFixtures = [
    { id: 'b1', dhash: '0000000000000000', sharpness: 22, clippedPct: 10 },
    { id: 'b2', dhash: '0000000000000003', sharpness: 75, clippedPct: 4 },
    { id: 'b3', dhash: '0000000000000007', sharpness: 9, clippedPct: 60, favorited: true },
    { id: 'b4', dhash: 'ffffffffffffffff', sharpness: 5, clippedPct: 2 },
    { id: 'b5', dhash: 'aaaaaaaaaaaaaaaa', sharpness: 30, clippedPct: 50, pinned: true },
    { id: 'b6', dhash: undefined, sharpness: 40 },
  ]
  assert.deepEqual(esm.groupBurstsAndPick(burstFixtures), groupBurstsAndPick(burstFixtures))

  const timelineFixtures = [
    { id: 't1', chapter: 'video', takenAt: '2026-08-14T21:00:00Z' },
    { id: 't2', chapter: 'ceremony', takenAt: '2026-08-14T15:30:00Z' },
    { id: 't3', chapter: 'ceremony', takenAt: '2026-08-14T15:00:00Z' },
    { id: 't4', chapter: 'ceremony' },
    { id: 't5', chapter: 'after-hours', takenAt: '2026-08-14T23:30:00Z' },
    { id: 't6', section: 'details', takenAt: 1700000000000 },
  ]
  assert.deepEqual(esm.orderTimelineChapters(timelineFixtures), orderTimelineChapters(timelineFixtures))
})
