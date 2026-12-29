import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SS_MEDIA_INTAKE_SCHEMA,
  MEDIA_INTAKE_MAX_DIRECT_BYTES,
  HH_SCAN_BUNDLE_SCHEMA,
  HH_SCAN_BUNDLE_MAX_TIER_A_BYTES,
  normalizeFloorHint,
  normalizeMediaIntakeUsage,
  normalizedCapturedAtMs,
  validateMediaIntakeEnvelope,
  validateScanBundle,
  ClockSyncTracker,
} from '../src/index.ts'

test('validateMediaIntakeEnvelope normalizes ss.media.intake/1 and enforces strict schema bounds', () => {
  const tracker = new ClockSyncTracker({ now: () => 20_000 })
  tracker.recordSample('cloud', 19_960, 25_000, 20_000) // RTT 40ms, offset = +5020ms

  const res = validateMediaIntakeEnvelope({
    schema: SS_MEDIA_INTAKE_SCHEMA,
    tenant: 'setandsignal',
    scopeType: 'event',
    scopeId: 'evt_2026_12_31',
    clientId: 'cam_device_01:take_09',
    deviceId: 'pixel-9-pro',
    kind: 'audio',
    role: 'board_mix',
    deviceCapturedAtMs: 1_760_000_000_000,
    clockOffsetMs: tracker.getState('cloud').offsetMs,
    usage: 'CLEARED',
    taggedHandles: ['@Alice.Comedy', 'alice.comedy', 'Bob_Host'],
    roomPin: { zone: 'Main Stage', floor: 'main', x: 1.5, z: -2.25 },
    rawRef: {
      bytes: 12_500_000,
      sha256: 'a'.repeat(64),
      mime: 'audio/wav',
      filename: 'board_mix.wav',
    },
  })

  assert.equal(res.ok, true)
  if (!res.ok) return
  assert.equal(res.value.usage, 'cleared')
  assert.deepEqual(res.value.taggedHandles, ['@alice.comedy', '@bob_host'])
  assert.equal(normalizedCapturedAtMs(res.value), 1_760_000_005_020)
  assert.equal(typeof res.value.roomPin === 'object' && res.value.roomPin?.floor, 'Main')
  assert.equal(MEDIA_INTAKE_MAX_DIRECT_BYTES, 4 * 1024 * 1024)

  const bad = validateMediaIntakeEnvelope({
    scopeType: 'invalid_scope',
    scopeId: '',
    clientId: 'bad',
    deviceId: '',
    kind: 'unknown',
    deviceCapturedAtMs: -5,
    rawRef: { sha256: 'short' },
  })
  assert.equal(bad.ok, false)
  if (!bad.ok) {
    assert.ok(bad.errors.length >= 5)
  }
  assert.equal(normalizeMediaIntakeUsage('garbage'), 'internal')
})

test('validateScanBundle enforces hh.scan.bundle/1 structure and Tier A 150 KB ceiling', () => {
  assert.equal(normalizeFloorHint('upstairs'), 'Upper')
  assert.equal(normalizeFloorHint('bsmt'), 'Basement')
  assert.equal(normalizeFloorHint('3rd'), 'Third')
  assert.equal(normalizeFloorHint('garage'), 'Garage')

  const okBundle = validateScanBundle({
    schema: HH_SCAN_BUNDLE_SCHEMA,
    jobId: 'job_123',
    bundleId: 'bnd_pixel_main_01',
    floorHint: 'Main',
    zoneLabel: 'Kitchen + Dining',
    device: { id: 'pixel-a', kind: 'arcore_phone', operator: 'Alex' },
    clock: { startedAtMs: 1_760_000_000_000, offsetMs: -120 },
    anchors: [
      {
        tagId: 'SS-ANC-01',
        pose: [2.5, 0, -1.2, 1.57],
        conf: 0.94,
        laser_edge: { a: [0, 0], b: [4.2, 0], lengthM: 4.2 },
      },
    ],
    partial: {
      scanMap: { cell: 0.1, freeCell: 0.15, angle: 0, w: [], f: [] },
    },
    rawRef: { r2Key: 'scans/job_123/pixel-a.mp4', uploadStatus: 'pending' },
  })
  assert.equal(okBundle.ok, true)

  const huge = validateScanBundle({
    schema: HH_SCAN_BUNDLE_SCHEMA,
    jobId: 'job_huge',
    bundleId: 'bnd_huge',
    floorHint: 'Main',
    zoneLabel: 'Oversize',
    device: { id: 'ipad-1', kind: 'lidar_roomplan' },
    clock: { startedAtMs: 1_760_000_000_000, offsetMs: 0 },
    anchors: [],
    partial: { blob: 'x'.repeat(HH_SCAN_BUNDLE_MAX_TIER_A_BYTES + 1000) },
  })
  assert.equal(huge.ok, false)
  if (!huge.ok) {
    assert.ok(huge.errors[0].includes('153600 bytes'))
  }
})
