import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createAccounts,
  extractHubIdentity,
  hubStateCookie,
  parseHubStateCookie,
  renderSchema,
  resolveAccountEntitlement,
  signSession,
  verifySession,
} from '../src/accounts/index.ts'

test('session JWT sign/verify and hub identity normalization', async () => {
  const secret = 'test-jwt-secret-0123456789'
  const exp = Math.floor(Date.now() / 1000) + 3600
  const token = await signSession(secret, { sub: 'acc_1', email: 'owner@example.org', hubSub: 'op:owner@example.org', exp })
  const verified = await verifySession(secret, token)
  assert.ok(verified)
  assert.equal(verified.sub, 'acc_1')
  assert.equal(verified.hubSub, 'op:owner@example.org')
  assert.equal(verified.hubUserId, 'op:owner@example.org')
  assert.equal(await verifySession('wrong', token), null)

  const expired = await signSession(secret, { sub: 'acc_1', email: 'owner@example.org', exp: exp - 7200 })
  assert.equal(await verifySession(secret, expired), null)

  const id = extractHubIdentity({
    sub: 'op:owner@example.org',
    email: 'OWNER@example.org',
    kind: 'email',
    name: 'Owner',
    role: 'exec',
  })
  assert.equal(id.hubSub, 'op:owner@example.org')
  assert.equal(id.email, 'owner@example.org')
  assert.equal(id.emailVerified, true)
})

test('hub state cookie round-trip preserves dotted client ids', () => {
  const setCookie = hubStateCookie('otx_hub', 'st123.ver456.ssc_abc.sigxyz', true, 600, '/v1/accounts')
  assert.match(setCookie, /HttpOnly/)
  assert.match(setCookie, /Secure/)
  const parsed = parseHubStateCookie(
    new Request('https://example.org/callback', { headers: { Cookie: 'otx_hub=st123.ver456.ssc_abc.sigxyz' } }),
    'otx_hub',
  )
  assert.equal(parsed.state, 'st123')
  assert.equal(parsed.verifier, 'ver456')
  assert.equal(parsed.clientId, 'ssc_abc.sigxyz')
})

test('renderSchema includes hub_sub, stripe, and square columns and fail-closed prod gates', () => {
  const sql = renderSchema({ tablePrefix: 'opentix_' })
  assert.match(sql, /CREATE TABLE IF NOT EXISTS opentix_accounts/)
  assert.match(sql, /hub_sub TEXT/)
  assert.match(sql, /stripe_customer_id TEXT/)
  assert.match(sql, /square_customer_id TEXT/)

  const accounts = createAccounts({
    tablePrefix: 'opentix_',
    cookieName: 'opentix_session',
    routePrefix: '/v1/accounts',
    kvPrefix: 'opentix:',
    superadminEmails: ['admin@example.org'],
    plans: {
      defaultPlan: 'free',
      paidPlan: 'pro',
      plans: {
        free: { id: 'free', name: 'Free', priceLabel: '$0', blurb: '', features: [], limits: { maxOrgs: 1 } },
        pro: { id: 'pro', name: 'Pro', priceLabel: '$49/mo', blurb: '', features: [], limits: { maxOrgs: 99 } },
      },
    },
    stripe: { priceIdEnvNames: { pro: 'STRIPE_PRICE_PRO' }, successPath: '/admin', cancelPath: '/admin', portalReturnPath: '/admin' },
    mail: { from: 'noreply@example.org', brand: 'OpenTix' },
    jwtSecretEnvName: 'JWT_SECRET',
  })

  assert.equal(accounts.devLinkAllowed({ ENVIRONMENT: 'production' }), false)
  assert.equal(accounts.openModeAllowed({ ENVIRONMENT: 'production' }), false)
  assert.equal(accounts.devLinkAllowed({ ENVIRONMENT: 'development' }), true)

  const ent = resolveAccountEntitlement({
    plans: accounts.config.plans,
    account: { plan: 'pro', hubSub: 'op:a@example.org' },
    superadmin: false,
  })
  assert.equal(ent.tier, 'business')
  assert.equal(ent.entitled, true)
  assert.equal(ent.hubSub, 'op:a@example.org')
})
