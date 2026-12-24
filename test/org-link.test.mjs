import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import {
  createAccounts,
  ensureHubLinkedOrg,
  extractHubIdentity,
  finishStatelessHubSignIn,
  isAuthorizedHubRole,
  normalizeOrgSlug,
  resolveVerifiedOrgContext,
  signSession,
  startStatelessHubSignIn,
  verifySession,
  verifyStatelessHubSession,
} from '../src/index.ts'

function createOrgTestDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE orgs (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      plan TEXT NOT NULL DEFAULT 'free',
      owner_account_id TEXT,
      hub_room_slug TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE test_accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      hub_sub TEXT,
      google_sub TEXT,
      display_name TEXT,
      plan TEXT NOT NULL DEFAULT 'free',
      subscription_status TEXT,
      stripe_customer_id TEXT,
      stripe_subscription_id TEXT,
      square_customer_id TEXT,
      square_subscription_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      deleted_at DATETIME
    );
  `)
  return {
    prepare(sql) {
      const stmt = db.prepare(sql)
      const makeRunner = (params = []) => ({
        bind: (...next) => makeRunner(next),
        first: async () => stmt.get(...params) ?? null,
        all: async () => ({ results: stmt.all(...params) }),
        run: async () => ({ success: true, meta: stmt.run(...params) }),
      })
      return makeRunner()
    },
  }
}

test('normalizeOrgSlug and isAuthorizedHubRole validate canonical slugs and roles', () => {
  assert.equal(normalizeOrgSlug('ClowneTowne_1'), 'clownetowne_1')
  assert.equal(normalizeOrgSlug('  setandsignal  '), 'setandsignal')
  assert.equal(normalizeOrgSlug('bad slug!'), null)
  assert.equal(normalizeOrgSlug('-leading-dash'), null)
  assert.equal(normalizeOrgSlug(''), null)

  assert.equal(isAuthorizedHubRole('operator'), true)
  assert.equal(isAuthorizedHubRole('EXEC'), true)
  assert.equal(isAuthorizedHubRole('admin'), true)
  assert.equal(isAuthorizedHubRole('owner'), true)
  assert.equal(isAuthorizedHubRole('door'), false)
  assert.equal(isAuthorizedHubRole('guest'), false)
  assert.equal(isAuthorizedHubRole(null), false)
})

test('extractHubIdentity extracts orgSlug, orgName, hubRoomSlug, hubTier, and hubRole', () => {
  const house = extractHubIdentity({
    sub: 'op:david@setandsignal.com',
    kind: 'email',
    email: 'david@setandsignal.com',
    name: 'David',
    role: 'exec',
    orgName: 'Set & Signal',
    plan: { room: '', tier: 'house', onPlan: true, features: {} },
  })
  assert.equal(house.orgSlug, 'setandsignal')
  assert.equal(house.hubRoomSlug, 'setandsignal')
  assert.equal(house.orgName, 'Set & Signal')
  assert.equal(house.hubTier, 'house')
  assert.equal(house.hubRole, 'exec')

  const tenant = extractHubIdentity({
    sub: 'op:host@clowne.example',
    kind: 'email',
    email: 'host@clowne.example',
    role: 'OPERATOR',
    orgSlug: 'ClowneTownePresents',
    orgName: 'Clowne Towne Presents',
    hubRoomSlug: 'clownetownepresents',
    plan: { room: 'clownetownepresents', tier: 'business', onPlan: true },
  })
  assert.equal(tenant.orgSlug, 'clownetownepresents')
  assert.equal(tenant.hubRoomSlug, 'clownetownepresents')
  assert.equal(tenant.orgName, 'Clowne Towne Presents')
  assert.equal(tenant.hubTier, 'business')
  assert.equal(tenant.hubRole, 'operator')

  const badSlug = extractHubIdentity({
    sub: 'op:bad@example.com',
    kind: 'email',
    email: 'bad@example.com',
    orgSlug: 'not valid slug!!',
    plan: { room: '../escape' },
  })
  assert.equal(badSlug.orgSlug, null)
  assert.equal(badSlug.hubRoomSlug, null)
})

test('ensureHubLinkedOrg links co-members without overwriting owner and blocks standalone hijacking', async () => {
  const db = createOrgTestDb()

  // 1. First member creates the Hub-linked org
  const first = await ensureHubLinkedOrg(db, {
    hubRoomSlug: 'clownetownpresents',
    ownerAccountId: 'acc_owner',
    name: 'Clowne Towne Presents',
    plan: 'pro',
  })
  assert.ok(first)
  assert.equal(first.created, true)
  assert.equal(first.slug, 'clownetownpresents')
  assert.equal(first.hubRoomSlug, 'clownetownpresents')
  assert.equal(first.ownerAccountId, 'acc_owner')

  // 2. Co-member signs in for the same Hub room -> gets same org WITHOUT overwriting owner_account_id
  const coMember = await ensureHubLinkedOrg(db, {
    hubRoomSlug: 'clownetownpresents',
    ownerAccountId: 'acc_comember',
    name: 'Attempted Rename',
    plan: 'free',
  })
  assert.ok(coMember)
  assert.equal(coMember.created, false)
  assert.equal(coMember.id, first.id)
  assert.equal(coMember.ownerAccountId, 'acc_owner')

  // 3. Unowned seeded org is claimed cleanly
  const now = new Date().toISOString()
  await db
    .prepare("INSERT INTO orgs (id, slug, name, plan, owner_account_id, hub_room_slug, created_at, updated_at) VALUES ('org_seed', 'seeded-room', '', 'free', NULL, NULL, ?, ?)")
    .bind(now, now)
    .run()
  const claimed = await ensureHubLinkedOrg(db, {
    hubRoomSlug: 'seeded-room',
    ownerAccountId: 'acc_claimer',
    name: 'Seeded Room',
  })
  assert.ok(claimed)
  assert.equal(claimed.id, 'org_seed')
  assert.equal(claimed.ownerAccountId, 'acc_claimer')
  assert.equal(claimed.hubRoomSlug, 'seeded-room')
  assert.equal(claimed.name, 'Seeded Room')

  // 4. Standalone org owned by acc_stranger must NEVER be hijacked or returned
  await db
    .prepare("INSERT INTO orgs (id, slug, name, plan, owner_account_id, hub_room_slug, created_at, updated_at) VALUES ('org_standalone', 'acme', 'Stranger Acme', 'pro', 'acc_stranger', NULL, ?, ?)")
    .bind(now, now)
    .run()
  const isolated = await ensureHubLinkedOrg(db, {
    hubRoomSlug: 'acme',
    ownerAccountId: 'acc_hub_user',
    name: 'Hub Acme',
  })
  assert.ok(isolated)
  assert.notEqual(isolated.id, 'org_standalone')
  assert.equal(isolated.ownerAccountId, 'acc_hub_user')
  assert.equal(isolated.hubRoomSlug, 'acme')
  assert.match(isolated.slug, /^acme-[a-f0-9]+$/)

  const strangerRow = await db.prepare("SELECT * FROM orgs WHERE id = 'org_standalone'").first()
  assert.equal(strangerRow.owner_account_id, 'acc_stranger')
  assert.equal(strangerRow.hub_room_slug, null)
})

test('finishHubSignIn runs onHubSignIn hook and stamps hubOrgSlug + hubRole into session JWT', async () => {
  const db = createOrgTestDb()
  const jwtSecret = 'hub-hook-secret-0123456789'
  const accounts = createAccounts({
    tablePrefix: 'test_',
    cookieName: 'test_session',
    routePrefix: '/v1/accounts',
    kvPrefix: 'test:',
    superadminEmails: [],
    plans: {
      defaultPlan: 'free',
      paidPlan: 'pro',
      plans: {
        free: { id: 'free', name: 'Free', priceLabel: '$0', blurb: '', features: [], limits: {} },
        pro: { id: 'pro', name: 'Pro', priceLabel: '$29', blurb: '', features: [], limits: {} },
      },
    },
    stripe: { priceIdEnvNames: {}, successPath: '/', cancelPath: '/', portalReturnPath: '/' },
    mail: { from: 'noreply@example.org', brand: 'Test' },
    jwtSecretEnvName: 'JWT_SECRET',
    hub: {
      clientName: 'Test App',
      defaultOrigin: 'https://hub.example.org',
      onHubSignIn: async ({ account, identity }) => {
        const org = await ensureHubLinkedOrg(db, {
          hubRoomSlug: identity.orgSlug,
          ownerAccountId: account.id,
          name: identity.orgName,
        })
        return { orgSlug: org?.hubRoomSlug || org?.slug || identity.orgSlug, hubRole: identity.hubRole }
      },
    },
  })

  const env = {
    DB: db,
    JWT_SECRET: jwtSecret,
    HUB: {
      async fetch(input) {
        const u = new URL(typeof input === 'string' ? input : input.url)
        if (u.pathname === '/api/v1/_oauth/register') {
          return new Response(JSON.stringify({ client_id: 'ssc_test.sig' }), { status: 200 })
        }
        if (u.pathname === '/api/v1/_oauth/token') {
          return new Response(JSON.stringify({
            scope: 'signin',
            user: {
              sub: 'op:member@room.org',
              kind: 'email',
              email: 'member@room.org',
              email_verified: true,
              role: 'operator',
              orgSlug: 'my-room',
              orgName: 'My Room',
              plan: { room: 'my-room', tier: 'business', onPlan: true },
            },
          }), { status: 200 })
        }
        return new Response('Not found', { status: 404 })
      },
    },
  }

  const startRes = await accounts.handleRequest(
    new Request('https://app.example.org/v1/accounts/auth/hub'),
    env,
    '/v1/accounts/auth/hub',
  )
  assert.equal(startRes.status, 302)
  const authUrl = new URL(startRes.headers.get('location'))
  const state = authUrl.searchParams.get('state')
  const stateCookie = startRes.headers.get('set-cookie').split(';')[0]

  const cbRes = await accounts.handleRequest(
    new Request(`https://app.example.org/v1/accounts/signin/callback?code=code123&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: stateCookie },
    }),
    env,
    '/v1/accounts/signin/callback',
  )
  assert.equal(cbRes.status, 302)
  const sessionCookieHeader = cbRes.headers.get('set-cookie')
  const jwt = sessionCookieHeader.match(/test_session=([^;]+)/)[1]
  const payload = await verifySession(jwtSecret, jwt)
  assert.equal(payload.hubOrgSlug, 'my-room')
  assert.equal(payload.hubRole, 'operator')

  const linkedOrg = await db.prepare("SELECT * FROM orgs WHERE hub_room_slug = 'my-room'").first()
  assert.ok(linkedOrg)
  assert.equal(linkedOrg.name, 'My Room')
})

test('stateless Hub SSO start, callback, fail-closed 503, and verifyStatelessHubSession', async () => {
  const jwtSecret = 'stateless-secret-0123456789'
  const mockHub = {
    async fetch(input) {
      const u = new URL(typeof input === 'string' ? input : input.url)
      if (u.pathname === '/api/v1/_oauth/register') {
        return new Response(JSON.stringify({ client_id: 'ssc_stateless.sig' }), { status: 200 })
      }
      if (u.pathname === '/api/v1/_oauth/token') {
        return new Response(JSON.stringify({
          scope: 'signin',
          user: {
            sub: 'op:dj@setandsignal.com',
            kind: 'email',
            email: 'dj@setandsignal.com',
            role: 'exec',
            plan: { room: '', tier: 'house', onPlan: true },
          },
        }), { status: 200 })
      }
      return new Response('Not found', { status: 404 })
    },
  }
  const opts = { clientName: 'Comms Engine', cookieName: 'comms_hub' }

  const startRes = await startStatelessHubSignIn(
    new Request('https://comms.setandsignal.com/auth/hub'),
    { HUB: mockHub, JWT_SECRET: jwtSecret },
    opts,
  )
  assert.equal(startRes.status, 302)
  const state = new URL(startRes.headers.get('location')).searchParams.get('state')
  const stateCookie = startRes.headers.get('set-cookie').split(';')[0]

  // Missing JWT_SECRET fails closed with 503
  const missingSecretRes = await finishStatelessHubSignIn(
    new Request(`https://comms.setandsignal.com/signin/callback?code=c1&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: stateCookie },
    }),
    { HUB: mockHub },
    opts,
  )
  assert.equal(missingSecretRes.status, 503)

  const okRes = await finishStatelessHubSignIn(
    new Request(`https://comms.setandsignal.com/signin/callback?code=c1&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: stateCookie },
    }),
    { HUB: mockHub, JWT_SECRET: jwtSecret },
    opts,
  )
  assert.equal(okRes.status, 302)
  const cookieHeader = okRes.headers.get('set-cookie')
  const token = cookieHeader.match(/comms_hub=([^;]+)/)[1]
  const verified = await verifyStatelessHubSession(
    new Request('https://comms.setandsignal.com/api/me', { headers: { Cookie: `comms_hub=${token}` } }),
    { JWT_SECRET: jwtSecret },
    opts,
  )
  assert.ok(verified)
  assert.equal(verified.email, 'dj@setandsignal.com')
  assert.equal(verified.hubOrgSlug, 'setandsignal')
  assert.equal(verified.hubRole, 'exec')
})

test('resolveVerifiedOrgContext enforces fail-closed auth, key/session org lock, and dev bypass', async () => {
  const jwtSecret = 'ctx-secret-0123456789'
  const env = {
    ENVIRONMENT: 'production',
    PLATFORM_ADMIN_TOKEN: 'plat-secret',
    ORG_API_KEYS: JSON.stringify({ sk_live_room_a: 'room-a' }),
    JWT_SECRET: jwtSecret,
    DEV_MODE: 'true', // Ignored because ENVIRONMENT === 'production'
  }

  // Unauthenticated -> 401 even when DEV_MODE='true' in production
  const anon = await resolveVerifiedOrgContext(
    new Request('https://app.test/v1/items', { headers: { 'X-Org-Id': 'room-a' } }),
    env,
  )
  assert.equal(anon.ok, false)
  assert.equal(anon.status, 401)

  // Admin token allows requested org
  const adminOk = await resolveVerifiedOrgContext(
    new Request('https://app.test/v1/items', {
      headers: { Authorization: 'Bearer plat-secret', 'X-Org-Id': 'room-b' },
    }),
    env,
  )
  assert.equal(adminOk.ok, true)
  assert.equal(adminOk.context.orgId, 'room-b')
  assert.equal(adminOk.context.via, 'admin')

  // Scoped API key locked to room-a; room-b -> 403
  const keyOk = await resolveVerifiedOrgContext(
    new Request('https://app.test/v1/items', { headers: { Authorization: 'Bearer sk_live_room_a' } }),
    env,
  )
  assert.equal(keyOk.ok, true)
  assert.equal(keyOk.context.orgId, 'room-a')
  const keyMismatch = await resolveVerifiedOrgContext(
    new Request('https://app.test/v1/items', {
      headers: { Authorization: 'Bearer sk_live_room_a', 'X-Org-Id': 'room-b' },
    }),
    env,
  )
  assert.equal(keyMismatch.ok, false)
  assert.equal(keyMismatch.status, 403)

  // Hub session JWT locked to session's org
  const jwt = await signSession(jwtSecret, {
    sub: 'op:a@test',
    email: 'a@test',
    hubOrgSlug: 'room-a',
    hubRole: 'operator',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })
  const sessOk = await resolveVerifiedOrgContext(
    new Request('https://app.test/v1/items', { headers: { Cookie: `ss_hub_session=${jwt}` } }),
    env,
  )
  assert.equal(sessOk.ok, true)
  assert.equal(sessOk.context.orgId, 'room-a')
  assert.equal(sessOk.context.via, 'hub-session')

  const sessMismatch = await resolveVerifiedOrgContext(
    new Request('https://app.test/v1/items', {
      headers: { Cookie: `ss_hub_session=${jwt}`, 'X-Org-Id': 'room-b' },
    }),
    env,
  )
  assert.equal(sessMismatch.ok, false)
  assert.equal(sessMismatch.status, 403)

  // Non-production dev bypass
  const devRes = await resolveVerifiedOrgContext(
    new Request('https://app.test/v1/items', { headers: { 'X-Org-Id': 'local-room' } }),
    { ENVIRONMENT: 'development', DEV_MODE: 'true' },
  )
  assert.equal(devRes.ok, true)
  assert.equal(devRes.context.orgId, 'local-room')
  assert.equal(devRes.context.via, 'dev-bypass')
})

test('non-prod openModeAllowed does not elevate authenticated viewer/free sessions or bogus tokens to superadmin', async () => {
  const { readFileSync } = await import('node:fs')
  const originTagsSrc = readFileSync(new URL('../src/checkout/origin-tags.ts', import.meta.url), 'utf8')
  assert.equal(originTagsSrc.includes('L0H1ZV96VH5N6'), false, 'origin-tags.ts must not contain literal Square location ID')

  const db = createOrgTestDb()
  const jwtSecret = 'open-mode-test-secret-0123456789'
  const accounts = createAccounts({
    tablePrefix: 'test_',
    cookieName: 'test_session',
    routePrefix: '/v1/accounts',
    kvPrefix: 'test:',
    superadminEmails: ['owner@example.org'],
    plans: {
      defaultPlan: 'free',
      paidPlan: 'pro',
      plans: {
        free: { id: 'free', name: 'Free', priceLabel: '$0', blurb: '', features: [], limits: { maxOrgs: 1 } },
        pro: { id: 'pro', name: 'Pro', priceLabel: '$29', blurb: '', features: [], limits: { maxOrgs: 99 } },
      },
    },
    stripe: { priceIdEnvNames: {}, successPath: '/', cancelPath: '/', portalReturnPath: '/' },
    mail: { from: 'noreply@example.org', brand: 'Test' },
    jwtSecretEnvName: 'JWT_SECRET',
  })

  const viewerAcct = await accounts.store({ DB: db }).upsertByEmail('viewer@room.org', false)
  const viewerJwt = await signSession(jwtSecret, {
    sub: viewerAcct.id,
    email: viewerAcct.email,
    hubSub: 'op:viewer@room.org',
    hubOrgSlug: 'room-a',
    hubRole: 'viewer',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })

  // Even with ADMIN_TOKEN unset and ENVIRONMENT='development', viewer session must NOT be superadmin
  const nonProdEnv = { DB: db, JWT_SECRET: jwtSecret, ENVIRONMENT: 'development' }
  const viewerReq = new Request('https://app.test/v1/org/mine', {
    headers: { Cookie: `test_session=${viewerJwt}` },
  })
  const entViewer = await accounts.entitlementFor(viewerReq, nonProdEnv)
  assert.equal(entViewer.superadmin, false)
  assert.equal(entViewer.plan, 'free')
  const ctxViewer = await accounts.operatorContext(viewerReq, nonProdEnv)
  assert.ok(ctxViewer)
  assert.equal(ctxViewer.superadmin, false)
  assert.equal(ctxViewer.accountId, viewerAcct.id)

  // Superadmin email with restricted hubRole='viewer' also must NOT be superadmin
  const restrictedSuperJwt = await signSession(jwtSecret, {
    sub: 'acc_super',
    email: 'owner@example.org',
    hubOrgSlug: 'room-a',
    hubRole: 'viewer',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })
  const restrictedEnt = await accounts.entitlementFor(
    new Request('https://app.test/v1/org/mine', { headers: { Cookie: `test_session=${restrictedSuperJwt}` } }),
    nonProdEnv,
  )
  assert.equal(restrictedEnt.superadmin, false)

  // Invalid session cookie or bogus Bearer token must fail closed (not open mode)
  const badCookieReq = new Request('https://app.test/v1/org/mine', {
    headers: { Cookie: 'test_session=invalid.jwt.token' },
  })
  assert.equal((await accounts.entitlementFor(badCookieReq, nonProdEnv)).superadmin, false)
  assert.equal(await accounts.operatorContext(badCookieReq, nonProdEnv), null)

  const bogusBearerReq = new Request('https://app.test/v1/org/mine', {
    headers: { Authorization: 'Bearer bogus-token' },
  })
  assert.equal(accounts.isAdminAuthorized(bogusBearerReq, nonProdEnv), false)
  assert.equal((await accounts.entitlementFor(bogusBearerReq, nonProdEnv)).superadmin, false)
  assert.equal(await accounts.operatorContext(bogusBearerReq, nonProdEnv), null)

  // Unauthenticated local dev open mode (no cookie, no Bearer, no ADMIN_TOKEN) still works
  const anonReq = new Request('https://app.test/v1/org/mine')
  assert.equal(accounts.isAdminAuthorized(anonReq, nonProdEnv), true)
  assert.equal((await accounts.entitlementFor(anonReq, nonProdEnv)).superadmin, true)
  assert.equal((await accounts.operatorContext(anonReq, nonProdEnv))?.superadmin, true)
})
