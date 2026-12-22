import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSquareConnectUrl,
  buildStripeConnectUrl,
  exchangeSquareOAuthCode,
  exchangeStripeConnectCode,
  splitStripeKey,
  squareTakesAppFee,
  stripeHeaders,
  stripeOnBehalf,
} from '../src/connect/connect.ts'
import { signWebhookPayload, verifyWebhookSignature, webhookSubscribes } from '../src/webhooks/webhooks.ts'
import { hasScope, mintApiKey } from '../src/org/org.ts'

test('stripe welded keys & headers fail closed', () => {
  const welded = stripeOnBehalf('sk_test_123', 'acct_abc')
  assert.equal(welded, 'sk_test_123|acct_abc')
  assert.deepEqual(splitStripeKey(welded), { key: 'sk_test_123', account: 'acct_abc' })
  const h = stripeHeaders(welded)
  assert.equal(h.Authorization, 'Bearer sk_test_123')
  assert.equal(h['Stripe-Account'], 'acct_abc')
})

test('stripe & square OAuth URL building and token exchange', async () => {
  const stUrl = buildStripeConnectUrl('ca_test', 'https://tix.example.org', 'org_1')
  assert.match(stUrl, /connect\.stripe\.com\/oauth\/authorize/)
  assert.match(stUrl, /client_id=ca_test/)

  const sqUrl = buildSquareConnectUrl('sq0idp-test', 'https://tix.example.org', 'org_1', true)
  assert.match(sqUrl, /connect\.squareupsandbox\.com\/oauth2\/authorize/)
  assert.equal(squareTakesAppFee('MERCHANT_PROFILE_READ PAYMENTS_WRITE_ADDITIONAL_RECIPIENTS'), true)
  assert.equal(squareTakesAppFee('MERCHANT_PROFILE_READ'), false)

  const stRes = await exchangeStripeConnectCode('sk_test_123', 'ac_code', async () =>
    new Response(JSON.stringify({ stripe_user_id: 'acct_999', livemode: false, scope: 'read_write' }), { status: 200 }),
  )
  assert.equal(stRes.ok, true)
  if (stRes.ok) assert.equal(stRes.accountId, 'acct_999')

  const sqRes = await exchangeSquareOAuthCode(
    { appId: 'sq_app', appSecret: 'sq_sec', code: 'sq_code', redirectUri: 'https://tix.example.org/cb', sandbox: true },
    async (url) => {
      assert.match(String(url), /connect\.squareupsandbox\.com\/oauth2\/token/)
      return new Response(
        JSON.stringify({
          merchant_id: 'ML_123',
          access_token: 'sq_tok',
          refresh_token: 'sq_ref',
          expires_at: '2027-02-01T00:00:00Z',
        }),
        { status: 200 },
      )
    },
  )
  assert.equal(sqRes.ok, true)
  if (sqRes.ok) {
    assert.equal(sqRes.merchantId, 'ML_123')
    assert.equal(sqRes.refreshToken, 'sq_ref')
  }
})

test('mintApiKey scopes and HMAC webhook verification', async () => {
  const secretKey = await mintApiKey('secret')
  assert.ok(secretKey.rawKey.startsWith('sk_live_'))
  assert.equal(hasScope(secretKey.scopes, 'orders:write'), true)
  const doorKey = await mintApiKey('door')
  assert.equal(hasScope(doorKey.scopes, 'door:scan'), true)
  assert.equal(hasScope(doorKey.scopes, 'events:write'), false)

  const raw = '{"id":"evt_1","type":"order.paid"}'
  const sig = await signWebhookPayload('whsec_abc', raw, 1700000000)
  assert.equal(await verifyWebhookSignature('whsec_abc', raw, sig, 300, 1700000020), true)
  assert.equal(await verifyWebhookSignature('whsec_abc', raw, sig, 300, 1700000400), false)
  assert.equal(webhookSubscribes(['*'], 'order.paid'), true)
})
