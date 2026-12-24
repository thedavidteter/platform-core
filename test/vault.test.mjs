import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import {
  clearHubCredentialsCache,
  computeVaultHint,
  createVaultOverlay,
  decryptVaultValue,
  encryptVaultValue,
  handleVaultRequest,
  renderVaultSchema,
  validateVaultValue,
} from '../src/vault/vault.ts'

function d1(db) {
  return {
    prepare(sql) {
      let b = []
      const st = {
        bind(...a) { b = a; return st },
        async first() { return db.prepare(sql).get(...b) ?? null },
        async all() { return { results: db.prepare(sql).all(...b) } },
        async run() {
          const r = db.prepare(sql).run(...b)
          return { success: true, meta: { changes: Number(r.changes) } }
        },
      }
      return st
    },
  }
}

const GROUPS = [
  { id: 'core', title: 'Core Integrations', description: 'Primary keys and URLs.' },
]

const ALLOWLIST = {
  API_SECRET: { group: 'core', label: 'API Secret', secret: true, kind: 'secret' },
  WEBHOOK_URL: { group: 'core', label: 'Webhook URL', secret: false, kind: 'url' },
  NOTIFY_EMAIL: { group: 'core', label: 'Notify Email', secret: false, kind: 'email' },
  ALERT_PHONE: { group: 'core', label: 'Alert Phone', secret: false, kind: 'phone' },
  GOOGLE_SA_JSON: { group: 'core', label: 'Service Account', secret: true, kind: 'json' },
  EXTRA_JSON: { group: 'core', label: 'Extra JSON', secret: true, kind: 'json', jsonShape: 'object' },
}

const PASS_KEY = 'passphrase-lockbox-key-0123456789'
const HEX_KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'

test('encryptVaultValue / decryptVaultValue round-trip with passphrase & 64-hex key and enforce AAD binding', async () => {
  for (const key of [PASS_KEY, HEX_KEY]) {
    const enc = await encryptVaultValue(key, 'API_SECRET', 'super-secret-value-9999')
    assert.match(enc, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
    assert.equal(await decryptVaultValue(key, 'API_SECRET', enc), 'super-secret-value-9999')
    // AAD mismatch across key names returns null
    assert.equal(await decryptVaultValue(key, 'OTHER_SECRET', enc), null)
    // Wrong encryption key returns null
    assert.equal(await decryptVaultValue('wrong-lockbox-key-0123456789', 'API_SECRET', enc), null)
    // Corrupt ciphertext / bad version returns null
    assert.equal(await decryptVaultValue(key, 'API_SECRET', 'v2.abc.def'), null)
    assert.equal(await decryptVaultValue(key, 'API_SECRET', enc.slice(0, -4) + 'XXXX'), null)
  }

  await assert.rejects(() => encryptVaultValue('short', 'API_SECRET', 'val'))
})

test('validateVaultValue and computeVaultHint enforce url, email, phone, json, and safe hints', () => {
  assert.equal(validateVaultValue('WEBHOOK_URL', ALLOWLIST.WEBHOOK_URL, 'https://example.com/hook'), null)
  assert.equal(validateVaultValue('WEBHOOK_URL', ALLOWLIST.WEBHOOK_URL, 'http://localhost:8787/hook'), null)
  assert.ok(validateVaultValue('WEBHOOK_URL', ALLOWLIST.WEBHOOK_URL, 'http://example.com/hook'))
  assert.ok(validateVaultValue('WEBHOOK_URL', ALLOWLIST.WEBHOOK_URL, 'not-a-url'))

  assert.equal(validateVaultValue('NOTIFY_EMAIL', ALLOWLIST.NOTIFY_EMAIL, 'ops@example.com'), null)
  assert.ok(validateVaultValue('NOTIFY_EMAIL', ALLOWLIST.NOTIFY_EMAIL, 'not-an-email'))

  assert.equal(validateVaultValue('ALERT_PHONE', ALLOWLIST.ALERT_PHONE, '+17655550100'), null)
  assert.ok(validateVaultValue('ALERT_PHONE', ALLOWLIST.ALERT_PHONE, '765-555-0100'))
  assert.ok(validateVaultValue('ALERT_PHONE', ALLOWLIST.ALERT_PHONE, '123'))

  const sa = JSON.stringify({ client_email: 'svc@proj.iam.gserviceaccount.com', private_key: 'pem' })
  assert.equal(validateVaultValue('GOOGLE_SA_JSON', ALLOWLIST.GOOGLE_SA_JSON, sa), null)
  assert.ok(validateVaultValue('GOOGLE_SA_JSON', ALLOWLIST.GOOGLE_SA_JSON, '{}'))
  assert.equal(validateVaultValue('EXTRA_JSON', ALLOWLIST.EXTRA_JSON, '{"ok":true}'), null)
  assert.ok(validateVaultValue('EXTRA_JSON', ALLOWLIST.EXTRA_JSON, '[1,2]'))

  assert.equal(computeVaultHint('API_SECRET', ALLOWLIST.API_SECRET, 'abcdef1234'), '••••1234')
  assert.equal(computeVaultHint('API_SECRET', ALLOWLIST.API_SECRET, 'abc'), '••••')
  assert.equal(computeVaultHint('GOOGLE_SA_JSON', ALLOWLIST.GOOGLE_SA_JSON, sa), 'sa:svc@proj.iam.gserviceaccount.com')
  assert.equal(computeVaultHint('WEBHOOK_URL', ALLOWLIST.WEBHOOK_URL, 'https://example.com'), null)
})

test('createVaultOverlay safely skips missing tables, corrupt rows, and non-allowlisted keys', async () => {
  // Missing table -> safe no-op
  const emptyDb = new DatabaseSync(':memory:')
  const baseEnv = { DB: d1(emptyDb), LOCKBOX_KEY: PASS_KEY, API_SECRET: 'from-env-0001' }
  const noTable = await createVaultOverlay(baseEnv, { allowlist: ALLOWLIST })
  assert.equal(noTable.API_SECRET, 'from-env-0001')

  // Migrated table with valid row, corrupt row, and forbidden key
  emptyDb.exec(renderVaultSchema())
  const validEnc = await encryptVaultValue(PASS_KEY, 'API_SECRET', 'from-vault-7777')
  const forbiddenEnc = await encryptVaultValue(PASS_KEY, 'JWT_SECRET', 'should-never-overlay')
  emptyDb.prepare('INSERT INTO integration_secrets (key, value_enc, hint) VALUES (?, ?, ?)').run('API_SECRET', validEnc, '••••7777')
  emptyDb.prepare('INSERT INTO integration_secrets (key, value_enc, hint) VALUES (?, ?, ?)').run('NOTIFY_EMAIL', 'v1.bad.blob', null)
  emptyDb.prepare('INSERT INTO integration_secrets (key, value_enc, hint) VALUES (?, ?, ?)').run('JWT_SECRET', forbiddenEnc, '••••rlay')

  const overlaid = await createVaultOverlay({ ...baseEnv, JWT_SECRET: 'real-jwt' }, { allowlist: ALLOWLIST })
  assert.equal(overlaid.API_SECRET, 'from-vault-7777')
  assert.equal(overlaid.JWT_SECRET, 'real-jwt')
  assert.equal(overlaid.NOTIFY_EMAIL, undefined)
  assert.deepEqual(Object.keys(overlaid).includes('__vaultMeta'), false)
  assert.deepEqual(Object.keys(overlaid).includes('__rawEnv'), false)
  assert.equal(overlaid.__vaultMeta.API_SECRET.hint, '••••7777')
  assert.equal(overlaid.__rawEnv.API_SECRET, 'from-env-0001')

  // Missing lockbox key -> safe no-op
  const noKey = await createVaultOverlay({ DB: d1(emptyDb), API_SECRET: 'env-only' }, { allowlist: ALLOWLIST })
  assert.equal(noKey.API_SECRET, 'env-only')
})

test('handleVaultRequest enforces 401/403 guards, hides secrets on GET, validates PUT, clears, and audits safely', async () => {
  const db = new DatabaseSync(':memory:')
  db.exec(renderVaultSchema())
  const rawEnv = { DB: d1(db), LOCKBOX_KEY: PASS_KEY, API_SECRET: 'env-secret-1111' }
  const overlaid = await createVaultOverlay(rawEnv, { allowlist: ALLOWLIST })
  const auditEvents = []

  // 401 unauthenticated
  const unauth = await handleVaultRequest(new Request('https://x/api/settings/connections'), overlaid, {
    allowlist: ALLOWLIST,
    groups: GROUPS,
    isAuthenticated: false,
  })
  assert.equal(unauth.status, 401)

  // 403 support session
  const sup = await handleVaultRequest(new Request('https://x/api/settings/connections'), overlaid, {
    allowlist: ALLOWLIST,
    groups: GROUPS,
    isAuthenticated: true,
    isSupportSession: true,
    actor: 'support:david',
  })
  assert.equal(sup.status, 403)

  // GET shows env source with hint and NEVER returns plaintext secret
  const get1 = await handleVaultRequest(new Request('https://x/api/settings/connections'), overlaid, {
    allowlist: ALLOWLIST,
    groups: GROUPS,
    isAuthenticated: true,
    isDirectOperator: true,
    actor: 'ops@example.com',
  })
  assert.equal(get1.status, 200)
  const g1 = await get1.json()
  assert.equal(g1.lockbox_ready, true)
  assert.equal(g1.items.API_SECRET.source, 'env')
  assert.equal(g1.items.API_SECRET.value, null)
  assert.equal(g1.items.API_SECRET.hint, '••••1111')
  assert.equal(g1.items.WEBHOOK_URL.source, null)
  assert.ok(!JSON.stringify(g1).includes('env-secret-1111'))

  // PUT rejects non-allowlisted key
  const badKey = await handleVaultRequest(
    new Request('https://x/api/settings/connections', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ values: { JWT_SECRET: 'nope' } }),
    }),
    overlaid,
    { allowlist: ALLOWLIST, groups: GROUPS, isAuthenticated: true, isDirectOperator: true },
  )
  assert.equal(badKey.status, 400)

  // PUT rejects bad phone / url / email
  for (const values of [
    { ALERT_PHONE: '765-555-0100' },
    { WEBHOOK_URL: 'http://evil.example/hook' },
    { NOTIFY_EMAIL: 'bad' },
  ]) {
    const r = await handleVaultRequest(
      new Request('https://x/api/settings/connections', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ values }),
      }),
      overlaid,
      { allowlist: ALLOWLIST, groups: GROUPS, isAuthenticated: true, isDirectOperator: true },
    )
    assert.equal(r.status, 400)
  }

  // PUT saves encrypted secrets and calls audit callback with zero secret values
  const put1 = await handleVaultRequest(
    new Request('https://x/api/settings/connections', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        values: {
          API_SECRET: 'vault-secret-9876',
          WEBHOOK_URL: 'https://bench.example/hook',
          ALERT_PHONE: '+17655550100',
        },
      }),
    }),
    overlaid,
    {
      allowlist: ALLOWLIST,
      groups: GROUPS,
      isAuthenticated: true,
      isDirectOperator: true,
      actor: 'ops@example.com',
      onAudit: (entry) => auditEvents.push(entry),
    },
  )
  assert.equal(put1.status, 200)
  const p1Text = await put1.text()
  const p1 = JSON.parse(p1Text)
  assert.equal(p1.items.API_SECRET.source, 'vault')
  assert.equal(p1.items.API_SECRET.value, null)
  assert.equal(p1.items.API_SECRET.hint, '••••9876')
  assert.equal(p1.items.WEBHOOK_URL.value, 'https://bench.example/hook')
  assert.equal(p1.items.ALERT_PHONE.value, '+17655550100')
  assert.ok(!p1Text.includes('vault-secret-9876'))
  assert.deepEqual(auditEvents, [
    { keys: ['API_SECRET', 'WEBHOOK_URL', 'ALERT_PHONE'], cleared: [], actor: 'ops@example.com' },
  ])

  // PUT clears on null / empty string
  const put2 = await handleVaultRequest(
    new Request('https://x/api/settings/connections', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ values: { API_SECRET: null, WEBHOOK_URL: '   ' } }),
    }),
    rawEnv,
    {
      allowlist: ALLOWLIST,
      groups: GROUPS,
      isAuthenticated: true,
      isDirectOperator: true,
      actor: 'ops@example.com',
      onAudit: (entry) => auditEvents.push(entry),
    },
  )
  assert.equal(put2.status, 200)
  const p2 = await put2.json()
  assert.equal(p2.items.API_SECRET.source, 'env')
  assert.equal(p2.items.WEBHOOK_URL.source, null)
  assert.deepEqual(auditEvents[1], { keys: [], cleared: ['API_SECRET', 'WEBHOOK_URL'], actor: 'ops@example.com' })

  // 405 on unsupported method
  const del = await handleVaultRequest(
    new Request('https://x/api/settings/connections', { method: 'DELETE' }),
    rawEnv,
    { allowlist: ALLOWLIST, groups: GROUPS, isAuthenticated: true, isDirectOperator: true },
  )
  assert.equal(del.status, 405)

  // 503 when LOCKBOX_KEY missing on PUT
  const noLock = await handleVaultRequest(
    new Request('https://x/api/settings/connections', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ values: { WEBHOOK_URL: 'https://bench.example/hook' } }),
    }),
    { DB: d1(db) },
    { allowlist: ALLOWLIST, groups: GROUPS, isAuthenticated: true, isDirectOperator: true },
  )
  assert.equal(noLock.status, 503)
})

test('hubShared fallback obeys precedence vault > env > hub, caches, masks secrets, and fails safely', async () => {
  clearHubCredentialsCache()
  const db = new DatabaseSync(':memory:')
  db.exec(renderVaultSchema())
  const LOCK = 'hub-fallback-lockbox-key-0123456789'
  const enc = await encryptVaultValue(LOCK, 'LOCAL_ONLY', 'from-vault-value')
  db.prepare('INSERT INTO integration_secrets (key, value_enc, hint) VALUES (?, ?, ?)').run('LOCAL_ONLY', enc, '••••alue')

  const ALLOW = {
    LOCAL_ONLY: { group: 'g', label: 'Local Only', secret: true, kind: 'secret' },
    ENV_ONLY: { group: 'g', label: 'Env Only', secret: false, kind: 'plain' },
    HUB_SECRET: { group: 'g', label: 'Hub Secret', secret: true, kind: 'secret' },
    HUB_PLAIN: { group: 'g', label: 'Hub Plain', secret: false, kind: 'plain' },
  }
  const GRPS = [{ id: 'g', title: 'Group', description: 'Desc' }]

  let calls = 0
  let shouldFail = false
  const mockHub = {
    async fetch(url, init) {
      calls++
      assert.ok(String(url).includes('/_platform/shared-app-credentials?keys='))
      assert.equal(init.headers.Authorization, 'Bearer hub-token-123')
      assert.ok(!String(url).includes('LOCAL_ONLY'), 'vault key must not be requested from Hub')
      assert.ok(!String(url).includes('ENV_ONLY'), 'env key must not be requested from Hub')
      if (shouldFail) return new Response('boom', { status: 500 })
      return new Response(JSON.stringify({
        ok: true,
        credentials: {
          HUB_SECRET: 'hub-super-secret-7788',
          HUB_PLAIN: 'hub-client-id-abc',
          UNALLOWED_KEY: 'must-be-ignored',
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  }

  const rawEnv = {
    DB: d1(db),
    LOCKBOX_KEY: LOCK,
    ENV_ONLY: 'from-env',
    HUB: mockHub,
    HUB_ORIGIN: 'https://hub.example',
    PLATFORM_ADMIN_TOKEN: 'hub-token-123',
  }

  const ov1 = await createVaultOverlay(rawEnv, { allowlist: ALLOW, hubShared: true })
  assert.equal(calls, 1)
  assert.equal(ov1.LOCAL_ONLY, 'from-vault-value')
  assert.equal(ov1.ENV_ONLY, 'from-env')
  assert.equal(ov1.HUB_SECRET, 'hub-super-secret-7788')
  assert.equal(ov1.HUB_PLAIN, 'hub-client-id-abc')
  assert.equal(ov1.UNALLOWED_KEY, undefined)

  // Cache hit avoids extra Hub round-trip
  const ov2 = await createVaultOverlay(rawEnv, { allowlist: ALLOW, hubShared: true })
  assert.equal(calls, 1)
  assert.equal(ov2.HUB_PLAIN, 'hub-client-id-abc')

  // Summary marks hub source properly and never leaks secret values
  const getRes = await handleVaultRequest(
    new Request('https://x/api/settings/connections', { method: 'GET' }),
    ov2,
    { allowlist: ALLOW, groups: GRPS, hubShared: true, isAuthenticated: true, isDirectOperator: true },
  )
  const getText = await getRes.text()
  const getJson = JSON.parse(getText)
  assert.equal(getJson.items.LOCAL_ONLY.source, 'vault')
  assert.equal(getJson.items.ENV_ONLY.source, 'env')
  assert.equal(getJson.items.HUB_SECRET.source, 'hub')
  assert.equal(getJson.items.HUB_SECRET.value, null)
  assert.equal(getJson.items.HUB_SECRET.hint, '••••7788')
  assert.equal(getJson.items.HUB_PLAIN.source, 'hub')
  assert.equal(getJson.items.HUB_PLAIN.value, 'hub-client-id-abc')
  assert.ok(!getText.includes('hub-super-secret-7788'))

  // Local PUT override beats hub, and clearing falls back cleanly to hub
  const put1 = await (await handleVaultRequest(
    new Request('https://x/api/settings/connections', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ values: { HUB_PLAIN: 'local-override-id' } }),
    }),
    rawEnv,
    { allowlist: ALLOW, groups: GRPS, hubShared: true, isAuthenticated: true, isDirectOperator: true },
  )).json()
  assert.equal(put1.items.HUB_PLAIN.source, 'vault')
  assert.equal(put1.items.HUB_PLAIN.value, 'local-override-id')

  const put2 = await (await handleVaultRequest(
    new Request('https://x/api/settings/connections', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ values: { HUB_PLAIN: null } }),
    }),
    rawEnv,
    { allowlist: ALLOW, groups: GRPS, hubShared: true, isAuthenticated: true, isDirectOperator: true },
  )).json()
  assert.equal(put2.items.HUB_PLAIN.source, 'hub')
  assert.equal(put2.items.HUB_PLAIN.value, 'hub-client-id-abc')

  // Fails safely when Hub returns 500
  clearHubCredentialsCache()
  shouldFail = true
  const ovFail = await createVaultOverlay(rawEnv, { allowlist: ALLOW, hubShared: true })
  assert.equal(ovFail.LOCAL_ONLY, 'from-vault-value')
  assert.equal(ovFail.ENV_ONLY, 'from-env')
  assert.equal(ovFail.HUB_SECRET, undefined)
  clearHubCredentialsCache()
})
