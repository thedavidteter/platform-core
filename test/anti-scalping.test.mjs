import assert from 'node:assert/strict'
import test from 'node:test'

import {
  assessOrderRisk,
  checkRateLimit,
  computeRotatingQrToken,
  evaluateBuyerTicketLimit,
  evaluateQrReveal,
  evaluateSelfReturn,
  evaluateTransferPolicy,
  extractQrSerial,
  normalizeAntiScalpConfig,
  normalizeTicketSerial,
  publicAntiScalpPolicy,
  verifyRotatingQrToken,
  verifyTurnstileToken,
} from '../src/anti-scalping/index.ts'

test('normalizeTicketSerial accepts both OpenTix and Hub serial formats', () => {
  assert.equal(normalizeTicketSerial('tix-0042'), 'TIX-0042')
  assert.equal(normalizeTicketSerial('  ss-0123 '), 'SS-0123')
  assert.equal(normalizeTicketSerial('bad!'), '')
})

test('rotating HMAC QR works for TIX-0042 and SS-0123 with skew, expiry & static guards', async () => {
  const secret = '0123456789abcdef0123456789abcdef'
  const t0 = Date.parse('2026-12-30T20:00:00.000Z')

  for (const serial of ['TIX-0042', 'SS-0123']) {
    const tok = await computeRotatingQrToken(secret, serial, t0, 30)
    assert.ok(tok.token.startsWith(`OTX1.${serial}.`))
    assert.equal(extractQrSerial(tok.token), serial)

    const okNow = await verifyRotatingQrToken({ secret, payload: tok.token, requireRotating: true, nowMs: t0, stepSeconds: 30 })
    assert.equal(okNow.ok, true)
    assert.equal(okNow.mode, 'rotating')

    const okSkew = await verifyRotatingQrToken({ secret, payload: tok.token, requireRotating: true, nowMs: t0 + 29_000, stepSeconds: 30 })
    assert.equal(okSkew.ok, true)

    const expired = await verifyRotatingQrToken({ secret, payload: tok.token, requireRotating: true, nowMs: t0 + 120_000, stepSeconds: 30 })
    assert.equal(expired.ok, false)
    assert.equal(expired.reason, 'expired')

    const badSig = await verifyRotatingQrToken({
      secret,
      payload: tok.token.slice(0, -1) + (tok.token.endsWith('A') ? 'B' : 'A'),
      requireRotating: true,
      nowMs: t0,
      stepSeconds: 30,
    })
    assert.equal(badSig.ok, false)
    assert.equal(badSig.reason, 'bad_signature')

    const staticDenied = await verifyRotatingQrToken({ secret, payload: serial, requireRotating: true, nowMs: t0, stepSeconds: 30 })
    assert.equal(staticDenied.ok, false)
    assert.equal(staticDenied.reason, 'static_disallowed')

    const manualOk = await verifyRotatingQrToken({ secret, payload: serial, requireRotating: true, allowManualSerial: true, nowMs: t0, stepSeconds: 30 })
    assert.equal(manualOk.ok, true)
  }
})

test('policy normalization strips qrSecret on public view and auto-generates secret when enabled', () => {
  const cfg = normalizeAntiScalpConfig({ rotatingQrEnabled: true, maxTicketsPerBuyer: 4 })
  assert.match(String(cfg.qrSecret), /^[0-9a-f]{32}$/)
  const pub = publicAntiScalpPolicy(cfg)
  assert.equal('qrSecret' in pub, false)
  assert.equal(pub.maxTicketsPerBuyer, 4)
})

test('delayed reveal, transfer policy, buyer limit, risk scoring & self-return', () => {
  const startsAt = '2026-12-31T02:00:00.000Z'
  const doorsAt = '2026-12-31T01:00:00.000Z'

  assert.equal(evaluateQrReveal({ startsAt, doorsAt }, { qrRevealHoursBefore: 24 }, Date.parse('2026-12-29T20:00:00.000Z')).revealed, false)
  assert.equal(evaluateQrReveal({ startsAt, doorsAt }, { qrRevealHoursBefore: 24 }, Date.parse('2026-12-30T02:00:00.000Z')).revealed, true)

  assert.match(evaluateTransferPolicy({ startsAt, doorsAt }, true, { transfersEnabled: false, transferCutoffHours: 0 }) || '', /disabled/i)
  assert.match(evaluateTransferPolicy({ startsAt, doorsAt }, false, { transfersEnabled: true, transferCutoffHours: 0 }) || '', /non-transferable/i)
  assert.match(evaluateTransferPolicy({ startsAt, doorsAt }, true, { transfersEnabled: true, transferCutoffHours: 2 }, Date.parse('2026-12-31T00:00:00.000Z')) || '', /closed/i)

  assert.equal(evaluateBuyerTicketLimit(1, 2, 4), null)
  assert.match(evaluateBuyerTicketLimit(3, 2, 4) || '', /max 4/i)

  const risk = assessOrderRisk({
    email: 'buyer+1@mailinator.com',
    ip: '203.0.113.5',
    billingPostal: '47901',
    totalSeats: 6,
    priorOrdersSameIp: 3,
    distinctEmailsSameIp: 2,
    priorOrdersSamePostal: 4,
    maxTicketsPerBuyer: 6,
  })
  assert.equal(risk.level, 'high')
  assert.ok(risk.flags.includes('disposable_email'))
  assert.ok(risk.flags.includes('multi_email_same_ip'))

  const ret = evaluateSelfReturn(
    { status: 'valid', paidBy: 'paid' },
    { status: 'published', startsAt, doorsAt },
    { selfReturnEnabled: true, selfReturnCutoffHours: 24, selfReturnMode: 'exchange_or_credit' },
    Date.parse('2026-12-29T01:00:00.000Z'),
  )
  assert.equal(ret.allowed, true)
  assert.deepEqual(ret.allowedModes, ['exchange', 'credit'])
})

test('Turnstile verifier and KV rate limiter', async () => {
  assert.equal((await verifyTurnstileToken({ secret: '', token: '', required: true })).skipped, true)
  assert.equal((await verifyTurnstileToken({ secret: 'sec', token: '', required: true })).ok, false)
  const mocked = await verifyTurnstileToken({
    secret: 'sec',
    token: 'tok',
    required: true,
    fetchFn: async () => new Response(JSON.stringify({ success: true }), { status: 200 }),
  })
  assert.equal(mocked.ok, true)

  const map = new Map()
  const kv = {
    async get(k) { return map.has(k) ? map.get(k) : null },
    async put(k, v) { map.set(k, String(v)) },
  }
  assert.equal((await checkRateLimit(kv, 'ip', 2, 60)).ok, true)
  assert.equal((await checkRateLimit(kv, 'ip', 2, 60)).ok, true)
  assert.equal((await checkRateLimit(kv, 'ip', 2, 60)).ok, false)
})
