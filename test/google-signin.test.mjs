import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createAccounts,
  resolveGoogleClient,
  startGoogleSignIn,
  finishGoogleSignIn,
  verifyGoogleIdTokenClaims,
  parseGoogleIdTokenClaims,
  renderSchema,
  renderGoogleUpgrade,
  GoogleLinkConflictError,
  b64url,
  verifySession,
} from '../src/accounts/index.ts'

function fakeIdToken(claims) {
  const enc = new TextEncoder()
  const hdr = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })))
  const pay = b64url(enc.encode(JSON.stringify(claims)))
  return `${hdr}.${pay}.sig`
}

function makeFakeStore() {
  const byId = new Map()
  const db = {
    prepare(sql) {
      let args = []
      const stmt = {
        bind(...xs) { args = xs; return stmt },
        async first() {
          const all = [...byId.values()].filter((r) => !r.deleted_at)
          if (/WHERE email = \?/i.test(sql) || /WHERE LOWER\(email\) = \?/i.test(sql)) {
            return all.find((r) => r.email.toLowerCase() === String(args[0]).toLowerCase()) || null
          }
          if (/WHERE google_sub = \?/i.test(sql)) {
            return all.find((r) => r.google_sub === args[0]) || null
          }
          if (/WHERE hub_sub = \?/i.test(sql)) {
            return all.find((r) => r.hub_sub === args[0]) || null
          }
          if (/WHERE id = \?/i.test(sql)) {
            return all.find((r) => r.id === args[0]) || null
          }
          return null
        },
        async run() {
          if (/^INSERT INTO/i.test(sql)) {
            const [id, email, plan, created_at, updated_at] = args
            byId.set(id, { id, email, plan, created_at, updated_at, hub_sub: null, google_sub: null, display_name: null, deleted_at: null })
            return { meta: { changes: 1 } }
          }
          if (/SET google_sub = \?, display_name =/i.test(sql)) {
            const [sub, name, updated_at, id] = args
            const row = byId.get(id)
            if (row && !row.google_sub) {
              row.google_sub = sub
              if (!row.display_name) row.display_name = name
              row.updated_at = updated_at
              return { meta: { changes: 1 } }
            }
            return { meta: { changes: 0 } }
          }
          if (/SET google_sub = \?, updated_at =/i.test(sql)) {
            const [sub, updated_at, id] = args
            const row = byId.get(id)
            if (row && !row.google_sub) {
              row.google_sub = sub
              row.updated_at = updated_at
              return { meta: { changes: 1 } }
            }
            return { meta: { changes: 0 } }
          }
          return { meta: { changes: 0 } }
        },
      }
      return stmt
    },
  }
  return { db, rows: byId }
}

function makeAccounts(extra = {}) {
  return createAccounts({
    tablePrefix: 'app_',
    cookieName: 'app_session',
    routePrefix: '/api/app',
    kvPrefix: 'app:',
    superadminEmails: ['admin@example.com'],
    plans: {
      defaultPlan: 'free',
      paidPlan: 'pro',
      plans: {
        free: { id: 'free', name: 'Free', priceLabel: '$0', blurb: '', features: [], limits: { max: 1 } },
        pro: { id: 'pro', name: 'Pro', priceLabel: '$9', blurb: '', features: [], limits: { max: 99 } },
      },
    },
    stripe: { priceIdEnvNames: {}, successPath: '/ok', cancelPath: '/no', portalReturnPath: '/app' },
    mail: { from: 'login@example.com', brand: 'App' },
    jwtSecretEnvName: 'JWT_SECRET',
    signInRedirect: '/dashboard',
    google: {},
    ...extra,
  })
}

const getSetCookies = (res) => {
  if (typeof res.headers.getSetCookie === 'function') return res.headers.getSetCookie()
  const single = res.headers.get('set-cookie')
  return single ? [single] : []
}

test('resolveGoogleClient checks primary env vars, falls back to GOOGLE_ADS_*, and returns null when missing', () => {
  const acc = makeAccounts()
  assert.equal(resolveGoogleClient(acc.config, {}), null)
  assert.equal(resolveGoogleClient(acc.config, { GOOGLE_CLIENT_ID: 'only-id' }), null)

  const fallback = resolveGoogleClient(acc.config, {
    GOOGLE_ADS_CLIENT_ID: 'ads-id.apps.googleusercontent.com',
    GOOGLE_ADS_CLIENT_SECRET: 'ads-secret',
  })
  assert.equal(fallback?.clientId, 'ads-id.apps.googleusercontent.com')
  assert.equal(fallback?.clientSecret, 'ads-secret')
  assert.equal(fallback?.scope, 'openid email profile')

  const primary = resolveGoogleClient(acc.config, {
    GOOGLE_CLIENT_ID: 'primary-id',
    GOOGLE_CLIENT_SECRET: 'primary-secret',
    GOOGLE_ADS_CLIENT_ID: 'ads-id',
    GOOGLE_ADS_CLIENT_SECRET: 'ads-secret',
  })
  assert.equal(primary?.clientId, 'primary-id')
  assert.equal(primary?.clientSecret, 'primary-secret')
})

test('GET /auth/providers reports enabled login methods without leaking secrets', async () => {
  const acc = makeAccounts({ hub: { clientName: 'App', defaultOrigin: 'https://hub.example' } })
  const { db } = makeFakeStore()
  const off = await acc.handleRequest(new Request('https://app.example/api/app/auth/providers'), { DB: db, JWT_SECRET: 'sec' }, '/api/app/auth/providers')
  assert.equal(off.status, 200)
  assert.deepEqual(await off.json(), { magicLink: true, hub: true, google: false })

  const on = await acc.handleRequest(
    new Request('https://app.example/api/app/auth/providers'),
    { DB: db, JWT_SECRET: 'sec', GOOGLE_ADS_CLIENT_ID: 'cid', GOOGLE_ADS_CLIENT_SECRET: 'csec' },
    '/api/app/auth/providers',
  )
  assert.equal(on.status, 200)
  assert.deepEqual(await on.json(), { magicLink: true, hub: true, google: true })
})

test('GET /auth/google returns 404 when unconfigured and 302 with PKCE S256 + nonce + OIDC-only scope when configured', async () => {
  const acc = makeAccounts()
  const missing = await startGoogleSignIn(acc.config, {}, new Request('https://app.example/api/app/auth/google'))
  assert.equal(missing.status, 404)

  const env = { GOOGLE_ADS_CLIENT_ID: 'cid.example', GOOGLE_ADS_CLIENT_SECRET: 'csec.example' }
  const res = await startGoogleSignIn(acc.config, env, new Request('https://app.example/api/app/auth/google'))
  assert.equal(res.status, 302)
  const loc = new URL(res.headers.get('location'))
  assert.equal(loc.origin + loc.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(loc.searchParams.get('client_id'), 'cid.example')
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://app.example/api/app/auth/google/callback')
  assert.equal(loc.searchParams.get('scope'), 'openid email profile')
  assert.doesNotMatch(loc.searchParams.get('scope') || '', /photospicker/)
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256')
  assert.ok(loc.searchParams.get('code_challenge'))
  assert.ok(loc.searchParams.get('nonce'))

  const cookie = res.headers.get('set-cookie') || ''
  assert.match(cookie, /^app_session_google=[^.]+\.[^.]+\.[^.;]+;/)
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /SameSite=Lax/)
  assert.match(cookie, /Path=\/api\/app/)
  assert.match(cookie, /Secure/)
})

test('verifyGoogleIdTokenClaims enforces iss, aud, exp, nonce, sub, and verified email fail-closed', () => {
  const nowSec = 1_700_000_000
  const base = {
    iss: 'https://accounts.google.com',
    aud: 'my-client',
    exp: nowSec + 300,
    nonce: 'good-nonce',
    sub: 'google-123',
    email: 'User@Example.com',
    email_verified: true,
    name: 'Test User',
  }
  const ok = verifyGoogleIdTokenClaims(base, { clientId: 'my-client', nonce: 'good-nonce', nowSec })
  assert.deepEqual(ok, { ok: true, identity: { googleSub: 'google-123', email: 'user@example.com', emailVerified: true, name: 'Test User' } })

  assert.equal(verifyGoogleIdTokenClaims({ ...base, iss: 'https://evil.example' }, { clientId: 'my-client', nonce: 'good-nonce', nowSec }).ok, false)
  assert.equal(verifyGoogleIdTokenClaims({ ...base, aud: 'other-client' }, { clientId: 'my-client', nonce: 'good-nonce', nowSec }).ok, false)
  assert.equal(verifyGoogleIdTokenClaims({ ...base, exp: nowSec - 120 }, { clientId: 'my-client', nonce: 'good-nonce', nowSec }).ok, false)
  assert.equal(verifyGoogleIdTokenClaims({ ...base, nonce: 'wrong-nonce' }, { clientId: 'my-client', nonce: 'good-nonce', nowSec }).ok, false)
  assert.equal(verifyGoogleIdTokenClaims({ ...base, sub: '' }, { clientId: 'my-client', nonce: 'good-nonce', nowSec }).ok, false)
  assert.deepEqual(verifyGoogleIdTokenClaims({ ...base, email_verified: false }, { clientId: 'my-client', nonce: 'good-nonce', nowSec }), { ok: false, reason: 'no-email' })
  assert.equal(parseGoogleIdTokenClaims('not-a-jwt'), null)
})

test('finishGoogleSignIn handles new user, existing email link, returning google_sub, and all rejection paths', async () => {
  const acc = makeAccounts()
  const { db, rows } = makeFakeStore()
  const secret = 'test-jwt-secret-value'
  const env = { DB: db, JWT_SECRET: secret, GOOGLE_ADS_CLIENT_ID: 'cid-1', GOOGLE_ADS_CLIENT_SECRET: 'csec-1' }
  const b = acc.bindings(env)
  const store = acc.store(env)
  const nowSec = Math.floor(Date.now() / 1000)

  const start = async () => {
    const r = await startGoogleSignIn(acc.config, env, new Request('https://app.example/api/app/auth/google'))
    const loc = new URL(r.headers.get('location'))
    const cookieVal = (r.headers.get('set-cookie') || '').split(';')[0]
    return { state: loc.searchParams.get('state'), nonce: loc.searchParams.get('nonce'), cookieVal }
  }

  const fakeFetch = (claims) => async (_url, init) => {
    assert.match(String(init?.body || ''), /code_verifier=/)
    return new Response(JSON.stringify({ id_token: fakeIdToken(claims) }), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  // 1. Happy path — creates new account with google_sub and display_name
  const s1 = await start()
  const r1 = await finishGoogleSignIn(
    acc.config, b, env, store,
    new Request(`https://app.example/api/app/auth/google/callback?code=c1&state=${encodeURIComponent(s1.state)}`, { headers: { cookie: s1.cookieVal } }),
    { fetcher: fakeFetch({ iss: 'https://accounts.google.com', aud: 'cid-1', exp: nowSec + 300, nonce: s1.nonce, sub: 'g-alice', email: 'alice@example.com', email_verified: true, name: 'Alice' }), nowSec },
  )
  assert.equal(r1.status, 302)
  assert.equal(r1.headers.get('location'), '/dashboard')
  const cookies1 = getSetCookies(r1)
  const sessCookie = cookies1.find((c) => c.startsWith('app_session=')) || ''
  assert.ok(sessCookie)
  const jwt = sessCookie.split(';')[0].slice('app_session='.length)
  const payload = await verifySession(secret, jwt)
  assert.equal(payload?.email, 'alice@example.com')
  assert.equal(payload?.googleSub, 'g-alice')
  assert.equal(rows.get(payload.sub)?.display_name, 'Alice')
  assert.ok(cookies1.some((c) => c.startsWith('app_session_google=;') && c.includes('Max-Age=0')))

  // 2. Returning user matched by google_sub even if email changed
  const s2 = await start()
  const r2 = await finishGoogleSignIn(
    acc.config, b, env, store,
    new Request(`https://app.example/api/app/auth/google/callback?code=c2&state=${encodeURIComponent(s2.state)}`, { headers: { cookie: s2.cookieVal } }),
    { fetcher: fakeFetch({ iss: 'accounts.google.com', aud: 'cid-1', exp: nowSec + 300, nonce: s2.nonce, sub: 'g-alice', email: 'alice-new@example.com', email_verified: true }), nowSec },
  )
  assert.equal(r2.status, 302)
  const p2 = await verifySession(secret, getSetCookies(r2).find((c) => c.startsWith('app_session=')).split(';')[0].slice('app_session='.length))
  assert.equal(p2?.sub, payload?.sub)

  // 3. Existing magic-link account linked automatically by verified email
  const bob = await store.upsertByEmail('bob@example.com', false)
  const s3 = await start()
  const r3 = await finishGoogleSignIn(
    acc.config, b, env, store,
    new Request(`https://app.example/api/app/auth/google/callback?code=c3&state=${encodeURIComponent(s3.state)}`, { headers: { cookie: s3.cookieVal } }),
    { fetcher: fakeFetch({ iss: 'https://accounts.google.com', aud: 'cid-1', exp: nowSec + 300, nonce: s3.nonce, sub: 'g-bob', email: 'bob@example.com', email_verified: true, name: 'Bob' }), nowSec },
  )
  assert.equal(r3.status, 302)
  const p3 = await verifySession(secret, getSetCookies(r3).find((c) => c.startsWith('app_session=')).split(';')[0].slice('app_session='.length))
  assert.equal(p3?.sub, bob.id)
  assert.equal(p3?.googleSub, 'g-bob')

  // 4. Rejections: cancelled, expired, wrong nonce, unverified email, conflict
  const rc = await finishGoogleSignIn(acc.config, b, env, store, new Request('https://app.example/api/app/auth/google/callback?error=access_denied'))
  assert.equal(rc.headers.get('location'), '/dashboard?signin=cancelled')

  const re = await finishGoogleSignIn(acc.config, b, env, store, new Request('https://app.example/api/app/auth/google/callback?code=x&state=wrong', { headers: { cookie: s1.cookieVal } }))
  assert.equal(re.headers.get('location'), '/dashboard?signin=expired')

  const s4 = await start()
  const rn = await finishGoogleSignIn(
    acc.config, b, env, store,
    new Request(`https://app.example/api/app/auth/google/callback?code=c4&state=${encodeURIComponent(s4.state)}`, { headers: { cookie: s4.cookieVal } }),
    { fetcher: fakeFetch({ iss: 'https://accounts.google.com', aud: 'cid-1', exp: nowSec + 300, nonce: 'bad-nonce', sub: 'g-bad', email: 'bad@example.com', email_verified: true }), nowSec },
  )
  assert.equal(rn.headers.get('location'), '/dashboard?signin=failed')

  const s5 = await start()
  const ru = await finishGoogleSignIn(
    acc.config, b, env, store,
    new Request(`https://app.example/api/app/auth/google/callback?code=c5&state=${encodeURIComponent(s5.state)}`, { headers: { cookie: s5.cookieVal } }),
    { fetcher: fakeFetch({ iss: 'https://accounts.google.com', aud: 'cid-1', exp: nowSec + 300, nonce: s5.nonce, sub: 'g-unv', email: 'unv@example.com', email_verified: false }), nowSec },
  )
  assert.equal(ru.headers.get('location'), '/dashboard?signin=no-email')

  const s6 = await start()
  const rcf = await finishGoogleSignIn(
    acc.config, b, env, store,
    new Request(`https://app.example/api/app/auth/google/callback?code=c6&state=${encodeURIComponent(s6.state)}`, { headers: { cookie: s6.cookieVal } }),
    { fetcher: fakeFetch({ iss: 'https://accounts.google.com', aud: 'cid-1', exp: nowSec + 300, nonce: s6.nonce, sub: 'g-evil-different', email: 'bob@example.com', email_verified: true }), nowSec },
  )
  assert.equal(rcf.headers.get('location'), '/dashboard?signin=conflict')
  await assert.rejects(() => store.linkGoogleSub(bob.id, 'g-other'), GoogleLinkConflictError)

  // 5. GET /auth/me surfaces googleSub
  const me = await acc.handleRequest(
    new Request('https://app.example/api/app/auth/me', { headers: { cookie: sessCookie.split(';')[0] } }),
    env, '/api/app/auth/me',
  )
  assert.equal(me.status, 200)
  const meBody = await me.json()
  assert.equal(meBody.googleSub, 'g-alice')
  assert.equal(meBody.account.googleSub, 'g-alice')
})

test('renderSchema includes google_sub column and renderGoogleUpgrade emits ALTER TABLE + index', () => {
  const full = renderSchema({ tablePrefix: 'tix_' })
  assert.match(full, /google_sub TEXT,/)
  assert.match(full, /CREATE INDEX IF NOT EXISTS idx_tix_accounts_google_sub ON tix_accounts\(google_sub\);/)

  const up = renderGoogleUpgrade({ tablePrefix: 'tix_' })
  assert.equal(up, 'ALTER TABLE tix_accounts ADD COLUMN google_sub TEXT;\nCREATE INDEX IF NOT EXISTS idx_tix_accounts_google_sub ON tix_accounts(google_sub);\n')
})
