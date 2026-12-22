import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CustomHostnameCache,
  deleteCustomHostname,
  getCustomHostnameStatus,
  isValidCustomHostname,
  registerCustomHostname,
} from '../src/domains/custom-hostname.ts'
import { handlePlatformFederation } from '../src/federation/platform-contract.ts'

test('custom hostname validation, reserved labels, and TTL cache', () => {
  assert.deepEqual(isValidCustomHostname('Tickets.MyVenue.org.', 'opentix.app'), { ok: true, hostname: 'tickets.myvenue.org' })
  assert.equal(isValidCustomHostname('https://tickets.myvenue.org').ok, false)
  assert.equal(isValidCustomHostname('127.0.0.1').ok, false)
  assert.equal(isValidCustomHostname('opentix.app', 'opentix.app').ok, false)
  assert.equal(isValidCustomHostname('billing.opentix.app', 'opentix.app').ok, false)
  assert.equal(isValidCustomHostname('a.b.opentix.app', 'opentix.app').ok, false)
  assert.equal(isValidCustomHostname('civic.opentix.app', 'opentix.app').ok, true)

  const cache = new CustomHostnameCache(1000)
  cache.set('tickets.myvenue.org', 'org_1', 100)
  assert.deepEqual(cache.get('tickets.myvenue.org', 500), { hit: true, value: 'org_1' })
  assert.deepEqual(cache.get('tickets.myvenue.org', 1200), { hit: false, value: null })
})

test('Cloudflare for SaaS API helpers', async () => {
  const cfg = { zoneId: 'zone_1', apiToken: 'tok_1' }
  const reg = await registerCustomHostname(cfg, 'tickets.myvenue.org', async (_u, init) => {
    assert.equal(init.method, 'POST')
    return new Response(JSON.stringify({ success: true, result: { id: 'ch_1', hostname: 'tickets.myvenue.org', status: 'pending', ssl: { status: 'pending_validation' } } }))
  })
  assert.equal(reg.ok, true)
  if (reg.ok) assert.equal(reg.record.id, 'ch_1')

  const st = await getCustomHostnameStatus(cfg, 'tickets.myvenue.org', async () =>
    new Response(JSON.stringify({ success: true, result: [{ id: 'ch_1', hostname: 'tickets.myvenue.org', status: 'active', ssl: { status: 'active' } }] })),
  )
  assert.equal(st.ok, true)
  if (st.ok) assert.equal(st.record?.sslStatus, 'active')

  const del = await deleteCustomHostname(cfg, 'ch_1', async (_u, init) => {
    assert.equal(init.method, 'DELETE')
    return new Response(JSON.stringify({ success: true }))
  })
  assert.equal(del.ok, true)
})

test('handlePlatformFederation enforces fail-closed Bearer auth and serves summary/orgs/patch', async () => {
  const orgs = [{ id: 'org_1', slug: 'civic', name: 'Civic', plan: 'free', status: 'active', syndicateVerified: false, createdAt: '2026-12-22T00:00:00Z' }]
  const adapter = {
    app: 'opentix',
    version: '0.1.0',
    async getSummary() { return { app: 'opentix', version: '0.1.0', counts: { orgs: 1, activeOrgs: 1, verifiedOrgs: 0 }, metrics: { orders: 3 } } },
    async listOrgs() { return orgs },
    async patchOrg(id, patch) {
      const o = orgs.find((x) => x.id === id)
      if (!o) return null
      Object.assign(o, patch)
      return o
    },
  }

  // Fails closed with no token configured
  const noCfg = await handlePlatformFederation(new Request('https://x/_platform/summary'), {}, '/_platform/summary', adapter)
  assert.equal(noCfg.status, 401)

  const env = { PLATFORM_ADMIN_TOKEN: 'plat_sec_1' }
  const badTok = await handlePlatformFederation(new Request('https://x/_platform/summary', { headers: { Authorization: 'Bearer wrong' } }), env, '/_platform/summary', adapter)
  assert.equal(badTok.status, 401)

  const sumRes = await handlePlatformFederation(new Request('https://x/_platform/summary', { headers: { Authorization: 'Bearer plat_sec_1' } }), env, '/_platform/summary', adapter)
  assert.equal(sumRes.status, 200)
  assert.equal((await sumRes.json()).metrics.orders, 3)

  const patchRes = await handlePlatformFederation(
    new Request('https://x/_platform/orgs/org_1', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer plat_sec_1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ syndicateVerified: true }),
    }),
    env,
    '/_platform/orgs/org_1',
    adapter,
  )
  assert.equal(patchRes.status, 200)
  assert.equal((await patchRes.json()).org.syndicateVerified, true)
})
