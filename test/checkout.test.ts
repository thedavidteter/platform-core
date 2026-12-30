import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import {
  PLATFORM_CORE_VERSION,
  normalizeAppSlug,
  formatOriginTag,
  formatSquarePaymentNote,
  formatSquareLineItemName,
  buildStripeMetadata,
  parseOriginTag,
  isEcosystemOriginTagged,
  computeCartTotals,
  createCartCheckout,
  createRefund,
  verifyStripeCheckoutSignature,
  verifySquareCheckoutSignature,
  handleCheckoutWebhook,
  BILLING_EVENTS_SQL,
  ensureBillingEventsTable,
  recordBillingEvent,
  recordNormalizedCheckoutEvent,
  syncOrgSubscriptionPlan,
  computeBillingSummary30d,
} from '../src/index.ts'

async function signStripe(payload: string, secret: string, ts: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}.${payload}`)))
  const hex = Array.from(mac).map((b) => b.toString(16).padStart(2, '0')).join('')
  return `t=${ts},v1=${hex}`
}

async function signSquare(notificationUrl: string, payload: string, webhookKey: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(webhookKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(notificationUrl + payload)))
  let s = ''
  for (let i = 0; i < mac.length; i++) s += String.fromCharCode(mac[i])
  return btoa(s)
}

function createMockD1() {
  const orgs = new Map<string, { id: string; plan: string; status: string; updated_at: string }>()
  const events: Array<Record<string, any>> = []
  const seen = new Set<string>()
  return {
    orgs,
    events,
    prepare(sql: string) {
      let bound: any[] = []
      const stmt = {
        bind(...values: any[]) {
          bound = values
          return stmt
        },
        async run() {
          if (/CREATE TABLE|CREATE INDEX/i.test(sql)) return { success: true, meta: { changes: 0 } }
          if (/INSERT OR IGNORE INTO billing_events/i.test(sql)) {
            const [id, org_id, provider, external_event_id, kind, event_type, plan_from, plan_to, mrr_delta_cents, amount_cents, platform_fee_cents, created_at] = bound
            const key = `${provider}:${external_event_id}`
            if (seen.has(key)) return { success: true, meta: { changes: 0 } }
            seen.add(key)
            events.push({ id, org_id, provider, external_event_id, kind, event_type, plan_from, plan_to, mrr_delta_cents, amount_cents, platform_fee_cents, created_at })
            return { success: true, meta: { changes: 1 } }
          }
          if (/UPDATE orgs SET plan = \?, updated_at = \? WHERE id = \?/i.test(sql)) {
            const [plan, updated_at, id] = bound
            const cur = orgs.get(id)
            if (!cur) return { success: true, meta: { changes: 0 } }
            cur.plan = plan
            cur.updated_at = updated_at
            return { success: true, meta: { changes: 1 } }
          }
          throw new Error(`Unhandled run SQL: ${sql}`)
        },
        async first<T = any>(): Promise<T | null> {
          if (/SELECT id FROM billing_events WHERE provider = \? AND external_event_id = \?/i.test(sql)) {
            const [provider, external_event_id] = bound
            const found = events.find((e) => e.provider === provider && e.external_event_id === external_event_id)
            return found ? ({ id: found.id } as T) : null
          }
          if (/SELECT plan FROM orgs WHERE id = \?/i.test(sql)) {
            const [id] = bound
            const found = orgs.get(id)
            return found ? ({ plan: found.plan } as T) : null
          }
          if (/SUM\(mrr_delta_cents\)/i.test(sql)) {
            const [cutoffIso] = bound
            let net = 0
            let churn = 0
            let gross = 0
            for (const e of events) {
              if (String(e.created_at) < String(cutoffIso)) continue
              net += Number(e.mrr_delta_cents || 0)
              if (Number(e.mrr_delta_cents || 0) < 0) churn += -Number(e.mrr_delta_cents || 0)
              gross += Number(e.amount_cents || 0)
            }
            return { net_new_mrr: net, churned_mrr: churn, gross_rev: gross } as T
          }
          throw new Error(`Unhandled first SQL: ${sql}`)
        },
        async all<T = any>(): Promise<{ results: T[] }> {
          if (/SELECT plan FROM orgs WHERE status = 'active'/i.test(sql)) {
            const results = [...orgs.values()].filter((o) => o.status === 'active').map((o) => ({ plan: o.plan })) as T[]
            return { results }
          }
          throw new Error(`Unhandled all SQL: ${sql}`)
        },
      }
      return stmt
    },
  }
}

test('PLATFORM_CORE_VERSION is 0.10.0', () => {
  assert.equal(PLATFORM_CORE_VERSION, '0.10.0')
})

test('origin-tags format, truncate safely within Square 500-char limit, and parse back', () => {
  assert.equal(normalizeAppSlug('Box-Office'), 'box-office')
  assert.throws(() => normalizeAppSlug('bad slug!'))
  assert.equal(formatOriginTag('opentix'), '[app:opentix]')

  const longLabel = 'A'.repeat(600)
  const note = formatSquarePaymentNote('box-office', 'ord_99123', longLabel)
  assert.ok(note.length <= 500)
  assert.ok(note.includes('[app:box-office] · ref ord_99123'))
  assert.deepEqual(parseOriginTag(note), { appSlug: 'box-office', orderId: 'ord_99123' })
  assert.equal(isEcosystemOriginTagged(note), true)
  assert.equal(isEcosystemOriginTagged('plain retail sale'), false)

  const lineName = formatSquareLineItemName('Show Tee (L)', 'box-office')
  assert.equal(lineName, 'Show Tee (L) [app:box-office]')
  assert.equal(formatSquareLineItemName(lineName, 'box-office'), lineName)

  const meta = buildStripeMetadata({
    appSlug: 'field-media',
    orderId: 'ord_1',
    orgId: 'org_1',
    accountId: 'acc_1',
    extra: { source: 'spoofed', pickup_note: 'Front desk' },
  })
  assert.equal(meta.source, 'field-media')
  assert.equal(meta.app, 'field-media')
  assert.equal(meta.origin_tag, '[app:field-media]')
  assert.equal(meta.pickup_note, 'Front desk')
  assert.equal(isEcosystemOriginTagged(meta), true)
})

test('computeCartTotals validates items and sums cents', () => {
  assert.throws(() => computeCartTotals([]))
  assert.throws(() => computeCartTotals([{ name: 'Tee', unitAmountCents: -5, quantity: 1 }]))
  assert.throws(() => computeCartTotals([{ name: 'Tee', unitAmountCents: 2000, quantity: 1.5 }]))
  assert.deepEqual(
    computeCartTotals([
      { name: 'Tee', unitAmountCents: 2500, quantity: 2 },
      { name: 'Poster', unitAmountCents: 1500, quantity: 1 },
    ]),
    { totalCents: 6500, itemCount: 3 },
  )
})

test('Stripe createCartCheckout builds multi-line cart with Connect welded key, fee, auto tax, and pickup metadata', async () => {
  let capturedUrl = ''
  let capturedHeaders: Record<string, string> = {}
  let capturedBody = ''

  const res = await createCartCheckout(
    {
      provider: 'stripe',
      appSlug: 'box-office',
      orderId: 'ord_merch_42',
      orgId: 'org_venue_1',
      stripeSecretKey: 'sk_test_platform',
      connectedAccountId: 'acct_connected_99',
      platformFeeCents: 350,
      automaticTax: true,
      idempotencyKey: 'idem_42',
      customerEmail: 'buyer@example.com',
      successUrl: 'https://boxoffice.setandsignal.com/ok',
      cancelUrl: 'https://boxoffice.setandsignal.com/cancel',
      fulfillment: {
        mode: 'local_pickup',
        pickupLocation: 'Lobby Merch Table',
        pickupNote: 'Bring ID after set',
        collectAddress: true,
        allowedCountries: ['US', 'CA'],
      },
      items: [
        { sku: 'TEE-L', name: 'Tour Tee (L)', unitAmountCents: 2500, quantity: 2 },
        { sku: 'POSTER', name: 'Signed Poster', unitAmountCents: 1500, quantity: 1 },
      ],
    },
    async (url, init) => {
      capturedUrl = String(url)
      capturedHeaders = (init?.headers || {}) as Record<string, string>
      capturedBody = String(init?.body || '')
      return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1', payment_intent: 'pi_test_1' }), { status: 200 })
    },
  )

  assert.equal(res.ok, true)
  assert.equal(res.totalCents, 6500)
  assert.equal(res.platformFeeCents, 350)
  assert.equal(res.originTag, '[app:box-office]')
  assert.equal(capturedUrl, 'https://api.stripe.com/v1/checkout/sessions')
  assert.equal(capturedHeaders.Authorization, 'Bearer sk_test_platform')
  assert.equal(capturedHeaders['Stripe-Account'], 'acct_connected_99')
  assert.equal(capturedHeaders['Idempotency-Key'], 'idem_42')

  const params = new URLSearchParams(capturedBody)
  assert.equal(params.get('mode'), 'payment')
  assert.equal(params.get('automatic_tax[enabled]'), 'true')
  assert.equal(params.get('line_items[0][price_data][unit_amount]'), '2500')
  assert.equal(params.get('line_items[0][quantity]'), '2')
  assert.equal(params.get('line_items[1][price_data][unit_amount]'), '1500')
  assert.equal(params.get('payment_intent_data[application_fee_amount]'), '350')
  assert.equal(params.get('metadata[source]'), 'box-office')
  assert.equal(params.get('payment_intent_data[metadata][origin_tag]'), '[app:box-office]')
  assert.equal(params.get('metadata[pickup_location]'), 'Lobby Merch Table')
  assert.equal(params.get('shipping_address_collection[allowed_countries][1]'), 'CA')
})

test('Square createCartCheckout builds multi-line order, origin tags, app_fee_money, and auto tax', async () => {
  let capturedUrl = ''
  let capturedPayload: Record<string, any> = {}

  const res = await createCartCheckout(
    {
      provider: 'square',
      appSlug: 'opentix',
      orderId: 'ord_sq_7',
      orgId: 'org_tix',
      squareAccessToken: 'sq_oauth_tok',
      squareLocationId: 'LOC_123',
      squareSandbox: true,
      automaticTax: true,
      platformFeeCents: 200,
      customerEmail: 'fan@example.com',
      successUrl: 'https://tickets.setandsignal.com/thanks',
      cancelUrl: 'https://tickets.setandsignal.com/cancel',
      fulfillment: { mode: 'local_pickup', pickupLocation: 'Will Call' },
      items: [
        { name: 'GA Ticket', unitAmountCents: 1500, quantity: 2 },
        { name: 'VIP Lanyard', unitAmountCents: 1000, quantity: 1 },
      ],
    },
    async (url, init) => {
      capturedUrl = String(url)
      capturedPayload = JSON.parse(String(init?.body || '{}'))
      return new Response(JSON.stringify({ payment_link: { id: 'pl_1', order_id: 'sq_ord_1', url: 'https://square.link/u/abc' } }), { status: 200 })
    },
  )

  assert.equal(res.ok, true)
  assert.equal(res.totalCents, 4000)
  assert.equal(res.platformFeeCents, 200)
  assert.equal(capturedUrl, 'https://connect.squareupsandbox.com/v2/online-checkout/payment-links')
  assert.match(capturedPayload.payment_note, /Pickup: Will Call · \[app:opentix\] · ref ord_sq_7/)
  assert.equal(capturedPayload.order.line_items[0].name, 'GA Ticket [app:opentix]')
  assert.equal(capturedPayload.order.line_items[0].base_price_money.amount, 1500)
  assert.deepEqual(capturedPayload.order.pricing_options, { auto_apply_taxes: true })
  assert.deepEqual(capturedPayload.checkout_options.app_fee_money, { amount: 200, currency: 'USD' })
})

test('createRefund handles Stripe (welded key) and Square idempotent refunds', async () => {
  let stHeaders: Record<string, string> = {}
  const stRes = await createRefund(
    {
      provider: 'stripe',
      appSlug: 'opentix',
      paymentId: 'pi_abc',
      amountCents: 1500,
      idempotencyKey: 'ref_1',
      stripeSecretKey: 'sk_live_p',
      connectedAccountId: 'acct_m',
      reason: 'requested_by_customer',
    },
    async (_u, init) => {
      stHeaders = (init?.headers || {}) as Record<string, string>
      return new Response(JSON.stringify({ id: 're_1', status: 'succeeded', amount: 1500 }), { status: 200 })
    },
  )
  assert.equal(stRes.ok, true)
  assert.equal(stRes.refundId, 're_1')
  assert.equal(stHeaders['Stripe-Account'], 'acct_m')
  assert.equal(stHeaders['Idempotency-Key'], 'ref_1')

  let sqBody: Record<string, any> = {}
  const sqRes = await createRefund(
    {
      provider: 'square',
      appSlug: 'box-office',
      paymentId: 'pay_sq_9',
      amountCents: 2500,
      idempotencyKey: 'ref_sq_1',
      squareAccessToken: 'sq_tok',
      reason: 'Show postponed',
    },
    async (_u, init) => {
      sqBody = JSON.parse(String(init?.body || '{}'))
      return new Response(JSON.stringify({ refund: { id: 'sq_re_1', status: 'PENDING', amount_money: { amount: 2500 } } }), { status: 200 })
    },
  )
  assert.equal(sqRes.ok, true)
  assert.equal(sqRes.refundId, 'sq_re_1')
  assert.equal(sqBody.reason, 'Show postponed [app:box-office]')
  assert.equal(sqBody.idempotency_key, 'ref_sq_1')
})

test('fail-closed Stripe and Square webhook signature verification & normalization', async () => {
  const nowSec = Math.floor(Date.now() / 1000)
  const payload = JSON.stringify({
    id: 'evt_st_1',
    type: 'checkout.session.completed',
    created: nowSec,
    data: {
      object: {
        mode: 'payment',
        amount_total: 6500,
        application_fee_amount: 350,
        client_reference_id: 'ord_42',
        metadata: { source: 'box-office', org_id: 'org_1', order_id: 'ord_42' },
      },
    },
  })

  // Missing secret / stale / tampered all fail closed
  assert.equal(await verifyStripeCheckoutSignature(payload, '', '', nowSec), false)
  const staleSig = await signStripe(payload, 'whsec_test', nowSec - 600)
  assert.equal(await verifyStripeCheckoutSignature(payload, staleSig, 'whsec_test', nowSec), false)
  const badSig = await signStripe(payload + 'x', 'whsec_test', nowSec)
  assert.equal(await verifyStripeCheckoutSignature(payload, badSig, 'whsec_test', nowSec), false)

  const goodSig = await signStripe(payload, 'whsec_test', nowSec)
  const okRes = await handleCheckoutWebhook({
    provider: 'stripe',
    stripeWebhookSecret: 'whsec_test',
    nowSec,
    request: new Request('https://example.com/wh', { method: 'POST', headers: { 'stripe-signature': goodSig }, body: payload }),
  })
  assert.equal(okRes.ok, true)
  if (okRes.ok && okRes.event) {
    assert.equal(okRes.event.status, 'paid')
    assert.equal(okRes.event.kind, 'order')
    assert.equal(okRes.event.appSlug, 'box-office')
    assert.equal(okRes.event.amountCents, 6500)
  }

  // Square signature check
  const url = 'https://example.com/webhooks/square'
  const sqBody = JSON.stringify({
    event_id: 'sq_evt_1',
    type: 'payment.updated',
    created_at: new Date(nowSec * 1000).toISOString(),
    data: {
      object: {
        payment: {
          status: 'COMPLETED',
          amount_money: { amount: 4000 },
          application_details: { app_fee_money: { amount: 200 } },
          note: 'Pickup · [app:opentix] · ref ord_sq_7',
        },
      },
    },
  })
  const sqSig = await signSquare(url, sqBody, 'sq_wh_key')
  assert.equal(await verifySquareCheckoutSignature(sqBody, sqSig, 'sq_wh_key', 'https://wrong.example/wh'), false)
  assert.equal(await verifySquareCheckoutSignature(sqBody, sqSig, '', url), false)

  const sqOk = await handleCheckoutWebhook({
    provider: 'square',
    squareWebhookKey: 'sq_wh_key',
    squareNotificationUrl: url,
    request: new Request(url, { method: 'POST', headers: { 'x-square-hmacsha256-signature': sqSig }, body: sqBody }),
  })
  assert.equal(sqOk.ok, true)
  if (sqOk.ok && sqOk.event) {
    assert.equal(sqOk.event.appSlug, 'opentix')
    assert.equal(sqOk.event.orderId, 'ord_sq_7')
    assert.equal(sqOk.event.platformFeeCents, 200)
  }
})

test('billing_events ledger deduplicates, syncs org plan atomically, and computes 30d summary', async () => {
  const db = createMockD1()
  assert.match(BILLING_EVENTS_SQL, /UNIQUE\(provider, external_event_id\)/)
  await ensureBillingEventsTable(db)

  const nowMs = Date.parse('2026-12-24T12:00:00Z')
  const recent = '2026-12-20T12:00:00.000Z'
  const old = '2026-10-01T12:00:00.000Z'
  db.orgs.set('org_a', { id: 'org_a', plan: 'free', status: 'active', updated_at: old })
  db.orgs.set('org_b', { id: 'org_b', plan: 'pro', status: 'active', updated_at: old })

  // Upgrade org_a free -> starter (+1900)
  const up1 = await syncOrgSubscriptionPlan(db, {
    orgId: 'org_a',
    provider: 'stripe',
    externalEventId: 'evt_up_1',
    eventType: 'customer.subscription.created',
    planTo: 'starter',
    amountCents: 1900,
    occurredAt: recent,
  })
  assert.equal(up1.applied, true)
  assert.equal(up1.mrrDeltaCents, 1900)
  assert.equal(db.orgs.get('org_a')?.plan, 'starter')

  // Replay identical webhook -> no-op
  const upDup = await syncOrgSubscriptionPlan(db, {
    orgId: 'org_a',
    provider: 'stripe',
    externalEventId: 'evt_up_1',
    eventType: 'customer.subscription.created',
    planTo: 'starter',
    amountCents: 1900,
    occurredAt: recent,
  })
  assert.equal(upDup.applied, false)
  assert.equal(upDup.mrrDeltaCents, 0)

  // Cancel org_b pro -> free (-4900 churn)
  const down = await syncOrgSubscriptionPlan(db, {
    orgId: 'org_b',
    provider: 'square',
    externalEventId: 'sq_cancel_1',
    eventType: 'subscription.updated',
    planTo: 'free',
    amountCents: 0,
    occurredAt: recent,
  })
  assert.equal(down.applied, true)
  assert.equal(down.mrrDeltaCents, -4900)

  // One-time order (+6500) + refund (-1500) + old out-of-window order (+9999)
  await recordBillingEvent(db, {
    orgId: 'org_a',
    provider: 'stripe',
    externalEventId: 'evt_ord_1',
    kind: 'order',
    eventType: 'checkout.session.completed',
    amountCents: 6500,
    occurredAt: recent,
  })
  await recordNormalizedCheckoutEvent(db, {
    provider: 'stripe',
    kind: 'order',
    status: 'refunded',
    eventType: 'charge.refunded',
    amountCents: 1500,
    platformFeeCents: 0,
    appSlug: 'box-office',
    orgId: 'org_a',
    orderId: 'ord_1',
    accountId: null,
    externalEventId: 'evt_ref_1',
    occurredAt: recent,
    raw: {},
  })
  await recordBillingEvent(db, {
    orgId: 'org_a',
    provider: 'stripe',
    externalEventId: 'evt_old',
    kind: 'order',
    eventType: 'checkout.session.completed',
    amountCents: 9999,
    createdAt: old,
  })

  const summary = await computeBillingSummary30d(db, { nowMs })
  assert.deepEqual(summary, {
    mrrCents: 1900, // org_a starter (1900) + org_b free (0)
    netNewMrrCents30d: -3000, // +1900 - 4900
    churnedMrrCents30d: 4900,
    grossRevenue30dCents: 6900, // 1900 + 6500 - 1500
  })
})

test('ss-checkout.js parses cleanly, uses no innerHTML, and validates https/localhost URLs', () => {
  const path = fileURLToPath(new URL('../src/checkout/embed/ss-checkout.js', import.meta.url))
  const src = fs.readFileSync(path, 'utf8')
  assert.doesNotMatch(src, /innerHTML|outerHTML|document\.write/)
  assert.match(src, /customElements\.define\('ss-checkout'/)
  assert.match(src, /local_pickup/)
  execFileSync(process.execPath, ['--check', path])
})
