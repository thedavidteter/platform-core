import test from 'node:test'
import assert from 'node:assert/strict'
import {
  routeNotificationChannel,
  SMS_WIRE_FALLBACK_REASONS,
  mayFallBackToEmail,
  isGsm7,
  sanitizeGsm7,
  estimateSmsSegments,
  extractBareEmail,
  notifyEmailFirst,
} from '../src/comms/index.ts'

test('routeNotificationChannel enforces Push -> Email for non-urgent operator notices', () => {
  assert.deepEqual(routeNotificationChannel({ audience: 'operator' }), {
    primary: 'push',
    fallback: 'email',
    smsAllowed: false,
    reason: 'non_urgent_operator_notice',
  })
  assert.deepEqual(routeNotificationChannel({ audience: 'operator', urgency: 'normal' }), {
    primary: 'push',
    fallback: 'email',
    smsAllowed: false,
    reason: 'non_urgent_operator_notice',
  })
  assert.deepEqual(routeNotificationChannel({ audience: 'operator', urgency: 'digest' }), {
    primary: 'push',
    fallback: 'email',
    smsAllowed: false,
    reason: 'non_urgent_operator_notice',
  })
  assert.deepEqual(routeNotificationChannel({ audience: 'operator', urgency: 'normal', typed: false }), {
    primary: 'push',
    fallback: 'email',
    smsAllowed: false,
    reason: 'non_urgent_operator_notice',
  })
})

test('routeNotificationChannel allows SMS fallback for urgent/typed operator alerts', () => {
  assert.deepEqual(routeNotificationChannel({ audience: 'operator', urgency: 'urgent' }), {
    primary: 'push',
    fallback: 'sms',
    smsAllowed: true,
    reason: 'urgent_operator_alert',
  })
  assert.deepEqual(routeNotificationChannel({ audience: 'operator', urgency: 'normal', typed: true }), {
    primary: 'push',
    fallback: 'sms',
    smsAllowed: true,
    reason: 'urgent_operator_alert',
  })
  assert.deepEqual(routeNotificationChannel({ audience: 'operator', urgency: 'digest', typed: true }), {
    primary: 'push',
    fallback: 'sms',
    smsAllowed: true,
    reason: 'urgent_operator_alert',
  })
  assert.deepEqual(routeNotificationChannel({ audience: 'operator', typed: true }), {
    primary: 'push',
    fallback: 'sms',
    smsAllowed: true,
    reason: 'urgent_operator_alert',
  })
})

test('routeNotificationChannel handles auth and guest audiences', () => {
  assert.deepEqual(routeNotificationChannel({ audience: 'auth' }), {
    primary: 'sms',
    fallback: 'email',
    smsAllowed: true,
    reason: 'auth_credential',
  })
  assert.deepEqual(routeNotificationChannel({ audience: 'auth', urgency: 'normal' }), {
    primary: 'sms',
    fallback: 'email',
    smsAllowed: true,
    reason: 'auth_credential',
  })
  assert.deepEqual(routeNotificationChannel({ audience: 'guest' }), {
    primary: 'email',
    fallback: 'sms',
    smsAllowed: true,
    reason: 'guest_notification',
  })
  assert.deepEqual(routeNotificationChannel({ audience: 'guest', urgency: 'urgent' }), {
    primary: 'email',
    fallback: 'sms',
    smsAllowed: true,
    reason: 'guest_notification',
  })
})

test('mayFallBackToEmail allows all 14 wire failure reasons and blocks refusals/dedupe/blackout', () => {
  const expectedAllowed = [
    'no-number',
    'no-consent',
    'sms-not-configured',
    'send-failed',
    'cooldown',
    'not-on-plan',
    'texts-cap',
    'no-sender',
    'sms-paused',
    'sms-urgent-only',
    'sms-daily-cap',
    'sms-monthly-cap',
    'sms-rate-limit',
    'sms-too-long',
  ]
  assert.deepEqual([...SMS_WIRE_FALLBACK_REASONS], expectedAllowed)
  for (const reason of expectedAllowed) {
    assert.equal(mayFallBackToEmail({ sent: false, reason }), true, `expected true for ${reason}`)
    assert.equal(mayFallBackToEmail({ reason }), true, `expected true when sent omitted for ${reason}`)
  }

  for (const blocked of ['sms-dedupe', 'holiday-blackout', 'opted-out', 'forgotten', 'consent-unreadable', 'unknown-reason', '']) {
    assert.equal(mayFallBackToEmail({ sent: false, reason: blocked }), false, `expected false for ${blocked}`)
  }

  assert.equal(mayFallBackToEmail({ sent: true, reason: 'send-failed' }), false)
  assert.equal(mayFallBackToEmail({ sent: true }), false)
  assert.equal(mayFallBackToEmail(null), false)
  assert.equal(mayFallBackToEmail(undefined), false)
  assert.equal(mayFallBackToEmail({}), false)
})

test('isGsm7, sanitizeGsm7, and estimateSmsSegments handle basic, extended, and UCS-2 text', () => {
  assert.equal(isGsm7(''), true)
  assert.equal(isGsm7('Show doors open at 7pm! Reply STOP to opt out.'), true)
  assert.equal(isGsm7('Price: €25 [VIP] {Row A} ~10% ^2 \\ / |'), true)
  assert.equal(isGsm7('Doors — 7pm'), false)
  assert.equal(isGsm7('Don’t miss out'), false)
  assert.equal(isGsm7('“VIP”'), false)
  assert.equal(isGsm7('Wait…'), false)
  assert.equal(isGsm7('A·B'), false)
  assert.equal(isGsm7('A\u00A0B'), false)
  assert.equal(isGsm7('Ready 🎉'), false)

  const sanitized = sanitizeGsm7('Doors\u00A0—\u2013 ‘VIP’ “Now”… A·B 🎉')
  assert.equal(sanitized, 'Doors -- \'VIP\' "Now"... A-B')
  assert.equal(sanitizeGsm7('A—B–C'), 'A-B-C')
  assert.equal(sanitizeGsm7('2 × 3 → 6 • Ready 🎉 now'), '2 x 3 -> 6 - Ready now')
  assert.equal(sanitizeGsm7('  \n  '), '')
  assert.equal(isGsm7(sanitized), true)

  assert.deepEqual(estimateSmsSegments(''), { encoding: 'GSM-7', units: 0, segments: 0 })
  assert.deepEqual(estimateSmsSegments('a'.repeat(160)), { encoding: 'GSM-7', units: 160, segments: 1 })
  assert.deepEqual(estimateSmsSegments('a'.repeat(161)), { encoding: 'GSM-7', units: 161, segments: 2 })
  assert.deepEqual(estimateSmsSegments('a'.repeat(306)), { encoding: 'GSM-7', units: 306, segments: 2 })
  assert.deepEqual(estimateSmsSegments('a'.repeat(307)), { encoding: 'GSM-7', units: 307, segments: 3 })

  // Extended GSM-7 chars cost 2 septets each
  assert.deepEqual(estimateSmsSegments('^{}\\[~]|€'), { encoding: 'GSM-7', units: 18, segments: 1 })
  assert.deepEqual(estimateSmsSegments('a'.repeat(159) + '€'), { encoding: 'GSM-7', units: 161, segments: 2 })

  // Non-GSM-7 (e.g. em dash) switches entire message to UCS-2 (70/67)
  assert.deepEqual(estimateSmsSegments('—'.repeat(70)), { encoding: 'UCS-2', units: 70, segments: 1 })
  assert.deepEqual(estimateSmsSegments('—'.repeat(71)), { encoding: 'UCS-2', units: 71, segments: 2 })
  assert.deepEqual(estimateSmsSegments('a'.repeat(69) + '—'), { encoding: 'UCS-2', units: 70, segments: 1 })
  assert.deepEqual(estimateSmsSegments('a'.repeat(70) + '—'), { encoding: 'UCS-2', units: 71, segments: 2 })
})

test('extractBareEmail normalizes display names, whitespace, case, and empties', () => {
  assert.equal(extractBareEmail('Jane Doe <Jane.Doe@Example.COM>'), 'jane.doe@example.com')
  assert.equal(extractBareEmail('  "Ops, Team" <  OPS@setandsignal.com > '), 'ops@setandsignal.com')
  assert.equal(extractBareEmail('  MIXED@Example.Org  '), 'mixed@example.org')
  assert.equal(extractBareEmail(''), '')
  assert.equal(extractBareEmail('   '), '')
  assert.equal(extractBareEmail('Empty <>'), '')
  assert.equal(extractBareEmail(null), '')
  assert.equal(extractBareEmail(undefined), '')
})

test('notifyEmailFirst prefers push, falls back to email, isolates errors, and dedupes', async () => {
  const pushCalls = []
  const emailCalls = []

  const res = await notifyEmailFirst({
    recipients: [
      'Alice <ALICE@example.com>',
      'alice@example.com',
      'Bob <bob@example.com>',
      'carol@example.com',
      'dave@example.com',
      'eve@example.com',
      '   ',
      'Bad <>',
    ],
    sendPush: async (email) => {
      pushCalls.push(email)
      if (email === 'alice@example.com') return 2 // positive count -> delivered via push
      if (email === 'bob@example.com') return true // boolean true -> delivered via push
      if (email === 'carol@example.com') return 0 // miss -> fallback to email
      if (email === 'dave@example.com') throw new Error('push boom') // error -> fallback to email
      return false // miss -> fallback to email
    },
    sendEmail: async (email) => {
      emailCalls.push(email)
      if (email === 'carol@example.com') return true
      if (email === 'dave@example.com') return true
      if (email === 'eve@example.com') throw new Error('email boom')
      return false
    },
  })

  assert.deepEqual(pushCalls, [
    'alice@example.com',
    'bob@example.com',
    'carol@example.com',
    'dave@example.com',
    'eve@example.com',
  ])
  assert.deepEqual(emailCalls, [
    'carol@example.com',
    'dave@example.com',
    'eve@example.com',
  ])
  assert.deepEqual(res, { delivered: 4, viaPush: 2, viaEmail: 2 })
})

test('notifyEmailFirst works without sendPush', async () => {
  const emailCalls = []
  const res = await notifyEmailFirst({
    recipients: ['Ops <ops@example.com>', 'OPS@example.com', 'fail@example.com'],
    sendEmail: async (email) => {
      emailCalls.push(email)
      return email === 'ops@example.com'
    },
  })
  assert.deepEqual(emailCalls, ['ops@example.com', 'fail@example.com'])
  assert.deepEqual(res, { delivered: 1, viaPush: 0, viaEmail: 1 })
})
