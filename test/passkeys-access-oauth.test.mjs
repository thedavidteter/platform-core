import test from 'node:test'
import assert from 'node:assert/strict'
import {
  b64urlEncode,
  cborDecode,
  renderPasskeysSchema,
  rpIdFor,
  verifyAssertion,
  verifyRegistration,
} from '../src/passkeys/webauthn.ts'
import {
  accessCodeAllowed,
  generateAccessCode,
  hashAccessCode,
  isAccessCodeActive,
  renderAccessCodesSchema,
} from '../src/access/access-codes.ts'
import {
  SIGNIN_SCOPE,
  approveAuthorize,
  exchangeToken,
  registerClient,
  readOAuthRequest,
  revokeToken,
  startAuthorize,
  userinfo,
} from '../src/oauth/oauth-server.ts'
import { createAccounts, signSession } from '../src/accounts/index.ts'
import { handlePlatformFederation, renderSupportLogSchema } from '../src/federation/platform-contract.ts'

// Minimal CBOR encoder for test fixtures (positive/negative ints, bytes, text, map).
function cborEnc(v) {
  const head = (major, n) => {
    if (n < 24) return Uint8Array.from([(major << 5) | n])
    if (n < 256) return Uint8Array.from([(major << 5) | 24, n])
    return Uint8Array.from([(major << 5) | 25, n >> 8, n & 0xff])
  }
  const concat = (arrs) => {
    const total = arrs.reduce((s, a) => s + a.length, 0)
    const out = new Uint8Array(total)
    let p = 0
    for (const a of arrs) { out.set(a, p); p += a.length }
    return out
  }
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v)
  if (v instanceof Uint8Array) return concat([head(2, v.length), v])
  if (typeof v === 'string') { const b = new TextEncoder().encode(v); return concat([head(3, b.length), b]) }
  if (v instanceof Map) {
    const parts = [head(5, v.size)]
    for (const [k, val] of v.entries()) { parts.push(cborEnc(k)); parts.push(cborEnc(val)) }
    return concat(parts)
  }
  throw new Error('unsupported test cbor')
}

test('passkeys: CBOR decode, ES256 registration, assertion & clone counter rejection', async () => {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey)
  const b64ToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0))
  const cose = new Map([[1, 2], [3, -7], [-1, 1], [-2, b64ToBytes(jwk.x)], [-3, b64ToBytes(jwk.y)]])
  const coseBytes = cborEnc(cose)
  assert.ok(cborDecode(coseBytes).value instanceof Map)

  const rpId = rpIdFor('www.example.org:443')
  assert.equal(rpId, 'example.org')
  const rpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId)))
  const credId = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8])

  const buildAuthData = (count, withAttested) => {
    const head = new Uint8Array(37)
    head.set(rpHash, 0)
    head[32] = withAttested ? 0x45 : 0x05 // UP + UV (+ AT)
    head[33] = (count >>> 24) & 0xff
    head[34] = (count >>> 16) & 0xff
    head[35] = (count >>> 8) & 0xff
    head[36] = count & 0xff
    if (!withAttested) return head
    const tail = new Uint8Array(head.length + 16 + 2 + credId.length + coseBytes.length)
    tail.set(head, 0)
    tail[head.length + 17] = credId.length
    tail.set(credId, head.length + 18)
    tail.set(coseBytes, head.length + 18 + credId.length)
    return tail
  }

  const regChallenge = 'reg_challenge_123'
  const regCd = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.create', challenge: regChallenge, origin: 'https://example.org' }))
  const attObj = cborEnc(new Map([['fmt', 'none'], ['authData', buildAuthData(1, true)]]))
  const reg = await verifyRegistration(
    { clientDataJSON: b64urlEncode(regCd), attestationObject: b64urlEncode(attObj) },
    { challenge: regChallenge, rpId },
  )
  assert.equal(reg.id, b64urlEncode(credId))
  assert.equal(reg.signCount, 1)

  const getChallenge = 'get_challenge_456'
  const getCd = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: getChallenge, origin: 'https://example.org' }))
  const authGet = buildAuthData(2, false)
  const signed = new Uint8Array(authGet.length + 32)
  signed.set(authGet, 0)
  signed.set(new Uint8Array(await crypto.subtle.digest('SHA-256', getCd)), authGet.length)
  const rawSig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, signed))

  const ok = await verifyAssertion(
    { clientDataJSON: b64urlEncode(getCd), authenticatorData: b64urlEncode(authGet), signature: b64urlEncode(rawSig) },
    { key: reg.key, signCount: reg.signCount },
    { challenge: getChallenge, rpId },
  )
  assert.equal(ok.signCount, 2)
  assert.equal(ok.uv, true)

  // Clone detection: counter going backwards (2 -> 2) rejects
  await assert.rejects(
    verifyAssertion(
      { clientDataJSON: b64urlEncode(getCd), authenticatorData: b64urlEncode(authGet), signature: b64urlEncode(rawSig) },
      { key: reg.key, signCount: 2 },
      { challenge: getChallenge, rpId },
    ),
    /counter went backwards/,
  )
  assert.match(renderPasskeysSchema({ tablePrefix: 'ot_' }), /CREATE TABLE IF NOT EXISTS ot_passkeys/)
})

test('auth_min_iat instant break-glass revocation fails open on KV error', async () => {
  const mem = new Map()
  const kv = {
    async get(k) { return mem.get(k) ?? null },
    async put(k, v) { mem.set(k, v) },
    async delete(k) { mem.delete(k) },
  }
  const accounts = createAccounts({
    tablePrefix: 't_',
    cookieName: 't_sess',
    routePrefix: '/v1/accounts',
    kvPrefix: 't:',
    superadminEmails: [],
    plans: { defaultPlan: 'free', paidPlan: 'pro', plans: { free: { id: 'free', name: 'Free', priceLabel: '$0', blurb: '', features: [], limits: {} }, pro: { id: 'pro', name: 'Pro', priceLabel: '$1', blurb: '', features: [], limits: {} } } },
    stripe: { priceIdEnvNames: {}, successPath: '/', cancelPath: '/', portalReturnPath: '/' },
    mail: { from: 'a@b.c', brand: 'Test' },
    jwtSecretEnvName: 'JWT_SECRET',
  })
  const now = Math.floor(Date.now() / 1000)
  const oldTok = await signSession('sec', { sub: 'u1', email: 'u@example.org', iat: now - 10, exp: now + 3600 })
  const newTok = await signSession('sec', { sub: 'u1', email: 'u@example.org', iat: now + 5, exp: now + 3600 })
  const env = { JWT_SECRET: 'sec', CACHE: kv }

  await accounts.revokeSessionsBefore(env, undefined, now)
  assert.equal(await accounts.currentSession(new Request('https://x/', { headers: { Cookie: `t_sess=${oldTok}` } }), env), null)
  assert.ok(await accounts.currentSession(new Request('https://x/', { headers: { Cookie: `t_sess=${newTok}` } }), env))

  // KV blip fails open so venues aren't locked out mid-show
  const brokenEnv = { JWT_SECRET: 'sec', CACHE: { async get() { throw new Error('kv down') }, async put() {}, async delete() {} } }
  assert.ok(await accounts.currentSession(new Request('https://x/', { headers: { Cookie: `t_sess=${oldTok}` } }), brokenEnv))
})

test('scoped access codes generation, hashing, expiry, revocation & schema', async () => {
  const code = generateAccessCode('DOOR')
  assert.match(code, /^DOOR-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
  const h1 = await hashAccessCode(code)
  const h2 = await hashAccessCode(code.toLowerCase())
  assert.equal(h1, h2)

  const rec = { role: 'door', surface: 'checkin', revokedAt: null, expiresAt: new Date(Date.now() + 60_000).toISOString() }
  assert.equal(isAccessCodeActive(rec), true)
  assert.equal(accessCodeAllowed(rec, 'door', 'checkin'), true)
  assert.equal(accessCodeAllowed(rec, 'door', 'billing'), false)
  assert.equal(accessCodeAllowed(rec, 'talent'), false)
  assert.equal(accessCodeAllowed({ ...rec, revokedAt: new Date().toISOString() }, 'door'), false)
  assert.equal(accessCodeAllowed({ ...rec, expiresAt: new Date(Date.now() - 1000).toISOString() }, 'door'), false)
  assert.match(renderAccessCodesSchema({ tablePrefix: 'ot_' }), /CREATE TABLE IF NOT EXISTS ot_access_codes/)
})

test('OAuth 2.1 + PKCE server covers mcp refresh rotation, revoke, and signin userinfo', async () => {
  const kvMap = new Map()
  let pats = {}
  const deps = {
    secret: 'oauth-test-secret',
    kv: { async get(k) { return kvMap.get(k) ?? null }, async put(k, v) { kvMap.set(k, v) }, async delete(k) { kvMap.delete(k) } },
    kvKey: (k) => 't:' + k,
    loadPats: async () => pats,
    savePats: async (r) => { pats = { ...r } },
    mint: async (claims) => `jwt_${claims.pat}_${claims.scope || 'op'}`,
    roleOk: (r) => r === 'door',
    identify: async (s) => ({ sub: s.sub, email: 'op@example.org', name: 'Operator' }),
    siteHost: 'hub.example.org',
  }

  const reg = await registerClient(deps, { client_name: 'Claude', redirect_uris: ['https://app.example.org/signin/callback'] })
  assert.equal(reg.status, 201)
  const clientId = reg.body.client_id

  const verifier = 'v'.repeat(43)
  const challengeBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const challenge = b64urlEncode(challengeBytes)

  // 1) MCP scope: authorize -> approve -> token -> refresh -> revoke
  const authStart = await startAuthorize(deps, new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: 'https://app.example.org/signin/callback',
    state: 's1', scope: 'mcp', code_challenge: challenge, code_challenge_method: 'S256',
  }))
  const rid = new URL('https://hub.example.org' + authStart.location).searchParams.get('req')
  const approved = await approveAuthorize(deps, rid, { sub: 'op:op@example.org', permissions: ['*'] }, true)
  const code = new URL(approved.body.redirect).searchParams.get('code')
  const tokRes = await exchangeToken(deps, new URLSearchParams({
    grant_type: 'authorization_code', code, client_id: clientId,
    redirect_uri: 'https://app.example.org/signin/callback', code_verifier: verifier,
  }), 'https://hub.example.org')
  assert.equal(tokRes.status, 200)
  assert.match(tokRes.body.refresh_token, /^pcr_pat_/)

  const refRes = await exchangeToken(deps, new URLSearchParams({
    grant_type: 'refresh_token', refresh_token: tokRes.body.refresh_token, client_id: clientId,
  }), 'https://hub.example.org')
  assert.equal(refRes.status, 200)

  await revokeToken(deps, new URLSearchParams({ token: refRes.body.refresh_token }))
  const afterRevoke = await exchangeToken(deps, new URLSearchParams({
    grant_type: 'refresh_token', refresh_token: refRes.body.refresh_token, client_id: clientId,
  }), 'https://hub.example.org')
  assert.equal(afterRevoke.status, 400)

  // 2) signin scope -> opaque ssi_ token + userinfo
  const siStart = await startAuthorize(deps, new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: 'https://app.example.org/signin/callback',
    state: 's2', scope: SIGNIN_SCOPE, code_challenge: challenge, code_challenge_method: 'S256',
  }))
  const siRid = new URL('https://hub.example.org' + siStart.location).searchParams.get('req')
  const siApp = await approveAuthorize(deps, siRid, { sub: 'op:op@example.org', permissions: ['*'] }, true)
  const siCode = new URL(siApp.body.redirect).searchParams.get('code')
  const siTok = await exchangeToken(deps, new URLSearchParams({
    grant_type: 'authorization_code', code: siCode, client_id: clientId,
    redirect_uri: 'https://app.example.org/signin/callback', code_verifier: verifier,
  }), 'https://hub.example.org')
  assert.match(siTok.body.access_token, /^ssi_/)
  const ui = await userinfo(deps, `Bearer ${siTok.body.access_token}`)
  assert.equal(ui.status, 200)
  assert.equal(ui.body.user.email, 'op@example.org')
})

test('federation POST /_platform/orgs/:id/support-session requires reason and logs', async () => {
  const logged = []
  const adapter = {
    app: 'opentix',
    version: '0.2.0',
    async getSummary() { return { app: 'opentix', version: '0.2.0', counts: { orgs: 1, activeOrgs: 1, verifiedOrgs: 1 }, metrics: {} } },
    async listOrgs() { return [] },
    async patchOrg() { return null },
    async createSupportSession(orgId, req) {
      logged.push({ orgId, ...req })
      return { token: 'sup_tok_1', expiresAt: new Date(Date.now() + req.minutes * 60_000).toISOString(), logged: true }
    },
  }
  const env = { PLATFORM_ADMIN_TOKEN: 'adm' }
  const noReason = await handlePlatformFederation(
    new Request('https://x/_platform/orgs/org_1/support-session', {
      method: 'POST', headers: { Authorization: 'Bearer adm', 'Content-Type': 'application/json' }, body: JSON.stringify({}),
    }),
    env,
    '/_platform/orgs/org_1/support-session',
    adapter,
  )
  assert.equal(noReason.status, 400)

  const ok = await handlePlatformFederation(
    new Request('https://x/_platform/orgs/org_1/support-session', {
      method: 'POST', headers: { Authorization: 'Bearer adm', 'Content-Type': 'application/json' },
      body: JSON.stringify({ by: 'david', reason: 'Fix door scan', minutes: 120 }),
    }),
    env,
    '/_platform/orgs/org_1/support-session',
    adapter,
  )
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).logged, true)
  assert.equal(logged[0].minutes, 60) // clamped to max 60
  assert.match(renderSupportLogSchema({ tablePrefix: 'ot_' }), /CREATE TABLE IF NOT EXISTS ot_support_log/)
})

test('buildHubAuthorizeUrl and startAuthorize propagate prompt=login and disable silent first-party auto-approve', async () => {
  const { buildHubAuthorizeUrl, normalizeHubPrompt } = await import('../src/accounts/hub.ts')
  assert.equal(normalizeHubPrompt('login'), 'login')
  assert.equal(normalizeHubPrompt('SELECT_ACCOUNT'), 'select_account')
  assert.equal(normalizeHubPrompt('invalid'), undefined)

  const authUrl = await buildHubAuthorizeUrl(
    { origin: 'https://setandsignal.com', fetcher: { fetch } },
    {
      clientId: 'ssc_test.sig',
      redirectUri: 'https://stateman.setandsignal.com/signin/callback',
      state: 'st1',
      verifier: 'v'.repeat(48),
      scope: 'signin',
      prompt: 'login',
    },
  )
  assert.equal(new URL(authUrl).searchParams.get('prompt'), 'login')

  const store = new Map()
  const kv = {
    async get(k) { return store.get(k) ?? null },
    async put(k, v) { store.set(k, v) },
    async delete(k) { store.delete(k) },
  }
  const deps = {
    kv,
    kvKey: (k) => k,
    siteHost: 'setandsignal.com',
    secret: 'test-secret-key-0123456789abcdef',
    roleOk: () => true,
    mintJwt: async () => 'jwt',
    loadPats: async () => ({}),
    savePats: async () => {},
  }
  const reg = await registerClient(deps, {
    client_name: 'Stateman',
    redirect_uris: ['https://stateman.setandsignal.com/signin/callback'],
  })
  const challenge = b64urlEncode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('v'.repeat(48)))))
  const res = await startAuthorize(deps, new URLSearchParams({
    response_type: 'code',
    client_id: reg.body.client_id,
    redirect_uri: 'https://stateman.setandsignal.com/signin/callback',
    state: 'st1',
    scope: SIGNIN_SCOPE,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'login',
  }))
  assert.equal(res.status, 302)
  const rid = new URL(res.location, 'https://setandsignal.com').searchParams.get('req')
  const saved = await readOAuthRequest(deps, rid)
  assert.equal(saved.prompt, 'login')
  assert.equal(saved.first, false)
})
