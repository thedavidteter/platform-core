import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HANDOFF_SCHEMA_VERSION,
  HANDOFF_EVENT_TYPES,
  HANDOFF_EVENT_DESCRIPTORS,
  HANDOFF_FLYWHEEL_EDGES,
  HANDOFF_SUGGESTED_TOOLS,
  isHandoffEventType,
  getHandoffDescriptor,
  listHandoffDescriptorsForApp,
  validateHandoffPayload,
  buildHandoffEvent,
  matchesEventFilter,
} from '../src/index.ts'

test('handoff event descriptors cover the full ecosystem flywheel', () => {
  assert.equal(HANDOFF_SCHEMA_VERSION, '1.0.0')
  assert.equal(HANDOFF_EVENT_TYPES.length, 15)

  for (const name of HANDOFF_EVENT_TYPES) {
    assert.equal(isHandoffEventType(name), true)
    const desc = getHandoffDescriptor(name)
    assert.equal(desc.name, name)
    assert.equal(desc.schemaVersion, HANDOFF_SCHEMA_VERSION)
    assert.ok(desc.sourceApp.length > 0)
    assert.ok(desc.targetApps.length > 0)
    assert.equal(desc.inputSchema.type, 'object')
    assert.equal(desc.payloadSchema.type, 'object')
    if (desc.suggestedNextTool !== null) {
      assert.ok(
        (HANDOFF_SUGGESTED_TOOLS as readonly string[]).includes(desc.suggestedNextTool),
        `${name} suggestedNextTool must come from allowlist`,
      )
    }
  }
  assert.equal(isHandoffEventType('unknown.event'), false)

  // Verify every flywheel edge points to a real descriptor
  for (const edge of HANDOFF_FLYWHEEL_EDGES) {
    assert.ok(HANDOFF_EVENT_DESCRIPTORS[edge.event])
    assert.ok(edge.attributionCarryForward.includes('org_slug'))
  }

  const pbOut = listHandoffDescriptorsForApp('photobooth', 'source')
  assert.deepEqual(
    pbOut.map((d) => d.name).sort(),
    ['photobooth.guest.opted_in', 'photobooth.session.captured'],
  )
  const socialIn = listHandoffDescriptorsForApp('social-engine', 'target')
  assert.ok(socialIn.some((d) => d.name === 'clips.highlight.rendered'))
  assert.ok(socialIn.some((d) => d.name === 'studio.asset.rendered'))
})

test('validateHandoffPayload enforces required fields, enums, bounds, and allows additive fields', () => {
  const ok = validateHandoffPayload('photobooth.session.captured', {
    org_slug: 'setandsignal',
    event_id: 'evt_1',
    session_id: 'sess_123',
    capture_mode: 'roam',
    media_url: 'https://togetherplease.setandsignal.com/m/sess_123.jpg',
    custom_additive_field: 'ok',
  })
  assert.equal(ok.ok, true)
  if (ok.ok) {
    assert.equal(ok.payload.custom_additive_field, 'ok')
  }

  const bad = validateHandoffPayload('photobooth.session.captured', {
    org_slug: '',
    session_id: 'sess_123',
    capture_mode: 'unsupported_mode',
    media_url: 'https://example.com/a.jpg',
    opt_in_count: -1,
  })
  assert.equal(bad.ok, false)
  if (!bad.ok) {
    assert.ok(bad.errors.some((e) => e.includes('org_slug')))
    assert.ok(bad.errors.some((e) => e.includes('capture_mode')))
    assert.ok(bad.errors.some((e) => e.includes('opt_in_count')))
  }

  const nonObj = validateHandoffPayload('opentix.order.completed', null)
  assert.equal(nonObj.ok, false)
})

test('buildHandoffEvent produces SEP-3415 compatible EventLogInput and blocks untrusted suggested_next_tool', () => {
  const ev = buildHandoffEvent('opentix.order.completed', {
    eventId: 'evt_ord_99',
    entityId: 'ord_99',
    summary: 'Order ord_99 settled (2 tickets, $40.00)',
    deepLink: 'https://tickets.setandsignal.com/admin/orders/ord_99',
    payload: {
      org_slug: 'setandsignal',
      event_id: 'night_42',
      order_id: 'ord_99',
      ticket_count: 2,
      total_cents: 4000,
      channel: 'qr',
      utm_campaign: 'poster-nov',
    },
    action: {
      suggested_next_tool: 'evil_unlisted_tool',
    },
    createdAt: '2026-12-24T20:00:00.000Z',
  })

  assert.equal(ev.source, 'ticketing')
  assert.equal(ev.entity_type, 'ticket_order')
  assert.equal(ev.action?.suggested_next_tool, 'fleet_summary')
  assert.equal(ev.action?.safe_to_auto_run, false)
  assert.equal(ev.data?.schema_version, HANDOFF_SCHEMA_VERSION)
  assert.equal(ev.dedupe_key, 'opentix.order.completed:ord_99')
  assert.equal(
    matchesEventFilter(ev, ['opentix.*'.replace('.*', '.order.completed')]),
    true,
  )

  assert.throws(() =>
    buildHandoffEvent('clips.highlight.rendered', {
      eventId: 'evt_bad',
      entityId: 'clip_1',
      summary: 'Missing required fields',
      payload: { org_slug: 'setandsignal' },
    }),
  )
})

test('media.bundle.ingested, media.timeline.synced, and floorplan.bundle.merged validate and build cleanly', () => {
  const ing = buildHandoffEvent('media.bundle.ingested', {
    eventId: 'evt_mi_1',
    entityId: 'job_mi_1',
    summary: 'Audio stem job_mi_1 ingested for night_42',
    payload: {
      org_slug: 'setandsignal',
      event_id: 'night_42',
      job_id: 'job_mi_1',
      scope_type: 'event',
      scope_id: 'night_42',
      kind: 'audio',
      role: 'board_mix',
      usage: 'cleared',
      clock_offset_ms: 120,
    },
  })
  assert.equal(ing.source, 'setandsignal')
  assert.deepEqual(ing.data?.target_apps, ['clips', 'darkroom', 'social-engine', 'field-media', 'logistics'])

  const syncEv = buildHandoffEvent('media.timeline.synced', {
    eventId: 'evt_ts_1',
    entityId: 'sess_1',
    summary: 'Synced 3 audio tracks (offset +450ms)',
    payload: {
      org_slug: 'setandsignal',
      session_id: 'sess_1',
      ref_track_id: 'trk_board',
      track_count: 3,
      offset_ms: 450,
    },
  })
  assert.equal(syncEv.source, 'clips')
  assert.equal(syncEv.action?.suggested_next_tool, 'render_clip')

  const fp = buildHandoffEvent('floorplan.bundle.merged', {
    eventId: 'evt_fp_1',
    entityId: 'job_house_1',
    summary: 'Merged 4 bundles across 3 floors',
    payload: {
      org_slug: 'houndsandhouses',
      job_id: 'job_house_1',
      bundle_count: 4,
      floor_count: 3,
      gla_sq_ft: 2450,
      seat_map_ref: 'lay-house-1',
    },
  })
  assert.equal(fp.source, 'houndsandhouses')
  assert.equal(fp.action?.safe_to_auto_run, true)
})

