import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  ClockSyncTracker,
  CidDedupRing,
  PendingCommandQueue,
  TERMINAL_CLOSE_CODE,
  classifyTerminalClose,
  createCommandEnvelope,
  createPingFrame,
  createPongFrame,
  evaluateCommandTtl,
  parsePongFrame,
} from '../src/pairing/index.ts'

describe('platform-core/pairing', () => {
  it('computes initial offset, smooths RTT via EWMA, clamps offset spikes, and isolates clock domains', () => {
    let now = 10_000
    const tracker = new ClockSyncTracker({ now: () => now, rttAlpha: 0.5, maxStepMs: 100 })

    // Wire helpers sanitize non-finite cAt
    const ping = createPingFrame(10_000)
    assert.deepEqual(ping, { t: 'ping', cAt: 10_000 })
    assert.equal(createPongFrame('Infinity', 10_500).cAt, 0)
    assert.deepEqual(parsePongFrame({ t: 'pong', cAt: 100, sAt: 200 }), { t: 'pong', cAt: 100, sAt: 200 })
    assert.equal(parsePongFrame({ t: 'other', cAt: 100, sAt: 200 }), null)

    // Initial WS sample: cAt=10000, receivedAt=10040 (rtt=40ms), sAt=11020 -> offset = 11020 + 20 - 10040 = +1000ms
    now = 10_040
    const s1 = tracker.recordSample('ws', 10_000, 11_020)
    assert.equal(s1.accepted, true)
    assert.equal(s1.rttMs, 40)
    assert.equal(s1.offsetMs, 1000)
    assert.equal(tracker.syncedNow('ws', 20_000), 21_000)

    // Separate 'hub' domain stays isolated (not synced yet -> returns localNow)
    assert.equal(tracker.getState('hub').synced, false)
    assert.equal(tracker.syncedNow('hub', 20_000), 20_000)

    // Outlier RTT (>10s) rejected without disturbing lock
    now = 25_000
    const bad = tracker.recordSample('ws', 10_000, 20_000)
    assert.equal(bad.accepted, false)
    assert.equal(tracker.getState('ws').offsetMs, 1000)

    // Subsequent sample with huge +2000ms offset jump is slew-clamped (maxStepMs=100 * 0.5 = +50ms)
    now = 25_080
    const s2 = tracker.recordSample('ws', 25_000, 28_040)
    assert.equal(s2.accepted, true)
    assert.equal(s2.rttMs, 60) // EWMA(40, 80, 0.5)
    assert.equal(s2.offsetMs, 1050)
  })

  it('validates command envelopes, rejects stale cues past maxAgeMs, and respects clock-domain matching', () => {
    const env = createCommandEnvelope('play_next', { id: 'q1' }, {
      seat: 'phone1',
      sentAt: 50_000,
      maxAgeMs: 1500,
      clockSrc: 'ws',
    })
    assert.equal(env.t, 'cmd')
    assert.equal(env.c, 'play_next')
    assert.equal(env.maxAgeMs, 1500)

    // Fresh cue passes
    const fresh = evaluateCommandTtl(env, 50_420, { requireClockDomain: 'ws', receiverClockSynced: true })
    assert.equal(fresh.ok, true)
    assert.equal(fresh.ageMs, 420)

    // Stale cue (2100ms > 1500ms) is rejected
    const stale = evaluateCommandTtl(env, 52_100, { requireClockDomain: 'ws', receiverClockSynced: true })
    assert.equal(stale.ok, false)
    if (!stale.ok) {
      assert.equal(stale.expired, true)
      assert.equal(stale.ageMs, 2100)
    }

    // Mismatched clock domain skips false expiry
    const cross = evaluateCommandTtl(env, 99_999, { requireClockDomain: 'hub', receiverClockSynced: true })
    assert.equal(cross.ok, true)
  })

  it('deduplicates cids in a bounded FIFO ring and expires/back-dates offline pending commands', () => {
    const ring = new CidDedupRing(8)
    for (let i = 0; i < 8; i++) assert.equal(ring.remember('cid_' + i), true)
    assert.equal(ring.remember('cid_0'), false)
    // Adding 9th evicts cid_0
    assert.equal(ring.remember('cid_8'), true)
    assert.equal(ring.has('cid_0'), false)
    assert.equal(ring.size, 8)

    let mono = 1000
    const q = new PendingCommandQueue({ maxItems: 5, monoNow: () => mono })
    q.enqueue(createCommandEnvelope('play_next', null, { sentAt: 1000, maxAgeMs: 1500 }))
    mono = 2000
    q.enqueue(createCommandEnvelope('duck', { on: true }, { sentAt: 2000, maxAgeMs: 1500 }))
    // Advance to 2800ms: play_next waited 1800ms (>1500 -> expired), duck waited 800ms (ready, back-dated)
    mono = 2800
    const drained = q.drain(50_000)
    assert.equal(drained.expired.length, 1)
    assert.equal(drained.expired[0].envelope.c, 'play_next')
    assert.equal(drained.ready.length, 1)
    assert.equal(drained.ready[0].c, 'duck')
    assert.equal(drained.ready[0].sentAt, 49_200)
  })

  it('classifies terminal close code 4000 cleanly as replaced vs unpaired', () => {
    assert.equal(classifyTerminalClose(1006, ''), null)
    assert.equal(classifyTerminalClose(TERMINAL_CLOSE_CODE, 'replaced'), 'replaced')
    assert.equal(classifyTerminalClose(TERMINAL_CLOSE_CODE, 'unpaired'), 'unpaired')
    assert.equal(classifyTerminalClose(TERMINAL_CLOSE_CODE, ''), 'unpaired')
  })

  it('guards against NaN options, negative RTT, non-numeric pong fields, and overflow eviction', () => {
    const tracker = new ClockSyncTracker({ maxRttMs: Number.NaN, rttAlpha: Number.NaN, maxStepMs: Number.NaN })
    assert.equal(parsePongFrame({ t: 'pong', cAt: null, sAt: 500 }), null)
    assert.equal(tracker.recordSample('ws', 5000, 5000, 4900).accepted, false) // negative RTT rejected
    assert.equal(tracker.getState('ws').synced, false)
    assert.equal(tracker.recordSample('ws', Number.NaN, 5000, 5050).accepted, false)

    assert.throws(() => createCommandEnvelope('BAD CMD!', null))
    const q = new PendingCommandQueue({ maxItems: 2, monoNow: () => 1000 })
    q.enqueue(createCommandEnvelope('c1', null, { maxAgeMs: 1500 }))
    q.enqueue(createCommandEnvelope('c2', null, { maxAgeMs: 1500 }))
    q.enqueue(createCommandEnvelope('c3', null, { maxAgeMs: 1500 }))
    assert.equal(q.length, 2)
    const drained = q.drain(5000)
    assert.deepEqual(drained.ready.map((e) => e.c), ['c2', 'c3'])
  })
})
