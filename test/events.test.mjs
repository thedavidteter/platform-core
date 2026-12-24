import test from 'node:test'
import assert from 'node:assert/strict'
import {
  D1EventLogStore,
  MAX_EVENT_PAYLOAD_BYTES,
  RETRY_DELAYS_SECONDS,
  SEP_3415_CAPABILITY_KEY,
  SEP_3415_PROTOCOL,
  buildEventsCapability,
  capItemsByByteSize,
  clampSubscriptionTtl,
  decodeCursor,
  deliverStandardWebhook,
  encodeCursor,
  isBlockedHostname,
  isBlockedIp,
  mintWhsecSecret,
  nextRetryAtIso,
  normalizeActionMetadata,
  resolveAndValidateWebhookUrl,
  sanitizeSummary,
  shouldStopRetrying,
  signStandardWebhook,
  validateWebhookUrl,
  verifyStandardWebhook,
  verifyWebhookEndpoint,
} from '../src/events/index.ts'

// Lightweight in-memory mock matching D1DatabaseLike for D1EventLogStore unit tests.
function createMockD1() {
  let nextSeq = 1
  const eventLog = []
  const meta = new Map()
  const subs = new Map()
  const deliveries = new Map()

  const parseInList = (sql, startIdx, params) => {
    const m = /type IN \(([^)]+)\)/.exec(sql)
    if (!m) return null
    const count = m[1].split(',').length
    return params.slice(startIdx, startIdx + count).map(String)
  }

  return {
    _eventLog: eventLog,
    _meta: meta,
    _subs: subs,
    _deliveries: deliveries,
    prepare(query) {
      const sql = query.replace(/\s+/g, ' ').trim()
      return {
        _params: [],
        bind(...values) {
          this._params = values
          return this
        },
        async run() {
          const p = this._params
          if (/^CREATE (TABLE|INDEX)/i.test(sql)) return { success: true, meta: { changes: 0 } }

          if (/^INSERT OR IGNORE INTO \w+_event_log /.test(sql)) {
            const [id, event_id, tenant, type, entity_type, entity_id, severity, action_state, summary, dedupe_key, action_json, data_json, source, created_at] = p
            if (eventLog.some((r) => r.tenant === tenant && r.event_id === event_id)) {
              return { success: true, meta: { changes: 0 } }
            }
            eventLog.push({ seq: nextSeq++, id, event_id, tenant, type, entity_type, entity_id, severity, action_state, summary, dedupe_key, action_json, data_json, source, created_at })
            return { success: true, meta: { changes: 1 } }
          }

          if (/^UPDATE \w+_event_log SET action_state = \? WHERE tenant = \? AND event_id = \?/.test(sql)) {
            const [state, tenant, eventId] = p
            let changes = 0
            for (const r of eventLog) if (r.tenant === tenant && r.event_id === eventId) { r.action_state = state; changes++ }
            return { success: true, meta: { changes } }
          }

          if (/^UPDATE \w+_event_log SET action_state = \? WHERE tenant = \? AND dedupe_key = \?/.test(sql)) {
            const [state, tenant, dedupeKey] = p
            let changes = 0
            for (const r of eventLog) if (r.tenant === tenant && r.dedupe_key === dedupeKey) { r.action_state = state; changes++ }
            return { success: true, meta: { changes } }
          }

          if (/^DELETE FROM \w+_event_log WHERE tenant = \? AND created_at < \?/.test(sql)) {
            const [tenant, cutoff] = p
            const before = eventLog.length
            for (let i = eventLog.length - 1; i >= 0; i--) {
              if (eventLog[i].tenant === tenant && eventLog[i].created_at < cutoff) eventLog.splice(i, 1)
            }
            return { success: true, meta: { changes: before - eventLog.length } }
          }

          if (/^INSERT INTO \w+_event_log_meta /.test(sql)) {
            const [tenant, min_retained_seq, last_pruned_at] = p
            const prev = meta.get(tenant)
            meta.set(tenant, {
              tenant,
              min_retained_seq: prev ? Math.max(prev.min_retained_seq, min_retained_seq) : min_retained_seq,
              last_pruned_at,
            })
            return { success: true, meta: { changes: 1 } }
          }

          if (/^INSERT INTO mcp_event_subscriptions /.test(sql)) {
            const [id, tenant, url, secret, events_json, filter_json, verified_at, expires_at, refresh_before, created_at, updated_at] = p
            subs.set(id, { id, tenant, url, secret, prev_secret: null, prev_secret_expires_at: null, events_json, filter_json, active: 1, verified_at, expires_at, refresh_before, last_error: null, created_at, updated_at })
            return { success: true, meta: { changes: 1 } }
          }

          if (/^UPDATE mcp_event_subscriptions SET secret = \?, prev_secret = \?/.test(sql)) {
            const [secret, prev_secret, prev_secret_expires_at, expires_at, refresh_before, updated_at, id, tenant] = p
            const row = subs.get(id)
            if (!row || row.tenant !== tenant) return { success: true, meta: { changes: 0 } }
            Object.assign(row, { secret, prev_secret, prev_secret_expires_at, active: 1, expires_at, refresh_before, updated_at })
            return { success: true, meta: { changes: 1 } }
          }

          if (/^UPDATE mcp_event_subscriptions SET active = 0, updated_at = \? WHERE active = 1 AND expires_at <= \?/.test(sql)) {
            const [updated_at, nowIso] = p
            let changes = 0
            for (const row of subs.values()) {
              if (row.active === 1 && row.expires_at <= nowIso) { row.active = 0; row.updated_at = updated_at; changes++ }
            }
            return { success: true, meta: { changes } }
          }

          if (/^UPDATE mcp_event_subscriptions SET active = 0, last_error = 'http_410_gone'/.test(sql)) {
            const [updated_at, id] = p
            const row = subs.get(id)
            if (row) Object.assign(row, { active: 0, last_error: 'http_410_gone', updated_at })
            return { success: true, meta: { changes: row ? 1 : 0 } }
          }

          if (/^UPDATE mcp_event_subscriptions SET last_error = \?, updated_at = \? WHERE id = \?/.test(sql)) {
            const [last_error, updated_at, id] = p
            const row = subs.get(id)
            if (row) Object.assign(row, { last_error, updated_at })
            return { success: true, meta: { changes: row ? 1 : 0 } }
          }

          if (/^DELETE FROM mcp_event_subscriptions WHERE id = \? AND tenant = \?/.test(sql)) {
            const [id, tenant] = p
            const row = subs.get(id)
            if (row && row.tenant === tenant) { subs.delete(id); return { success: true, meta: { changes: 1 } } }
            return { success: true, meta: { changes: 0 } }
          }

          if (/^INSERT OR IGNORE INTO mcp_event_deliveries /.test(sql)) {
            const [id, subscription_id, tenant, event_id, webhook_id, payload_json, next_retry_at, created_at] = p
            for (const d of deliveries.values()) {
              if (d.subscription_id === subscription_id && d.event_id === event_id) return { success: true, meta: { changes: 0 } }
            }
            deliveries.set(id, { id, subscription_id, tenant, event_id, webhook_id, payload_json, status: 'pending', status_code: null, error: null, attempts: 0, terminal: 0, next_retry_at, delivered_at: null, created_at })
            return { success: true, meta: { changes: 1 } }
          }

          if (/^UPDATE mcp_event_deliveries SET status = 'delivered'/.test(sql)) {
            const [status_code, attempts, delivered_at, id] = p
            const d = deliveries.get(id)
            if (d) Object.assign(d, { status: 'delivered', status_code, attempts, error: null, delivered_at })
            return { success: true, meta: { changes: d ? 1 : 0 } }
          }

          if (/^UPDATE mcp_event_deliveries SET status = 'pending'/.test(sql)) {
            const [status_code, attempts, error, next_retry_at, id] = p
            const d = deliveries.get(id)
            if (d) Object.assign(d, { status: 'pending', status_code, attempts, error, next_retry_at })
            return { success: true, meta: { changes: d ? 1 : 0 } }
          }

          if (/^UPDATE mcp_event_deliveries SET status = 'failed'/.test(sql)) {
            const [status_code, attempts, error, id] = p
            const d = deliveries.get(id)
            if (d) Object.assign(d, { status: 'failed', status_code, attempts, terminal: 1, error })
            return { success: true, meta: { changes: d ? 1 : 0 } }
          }

          if (/^UPDATE mcp_event_deliveries SET status = 'dropped'/.test(sql)) {
            const [id] = p
            const d = deliveries.get(id)
            if (d) Object.assign(d, { status: 'dropped', terminal: 1, error: 'subscription_inactive' })
            return { success: true, meta: { changes: d ? 1 : 0 } }
          }

          throw new Error('Unhandled mock SQL run: ' + sql)
        },
        async first() {
          const p = this._params
          if (/^SELECT \* FROM \w+_event_log WHERE tenant = \? AND event_id = \?/.test(sql)) {
            return eventLog.find((r) => r.tenant === p[0] && r.event_id === p[1]) || null
          }
          if (/^SELECT min_retained_seq FROM \w+_event_log_meta WHERE tenant = \?/.test(sql)) {
            return meta.get(p[0]) || null
          }
          if (/^SELECT MAX\(seq\) AS max_seq FROM \w+_event_log WHERE tenant = \?/.test(sql)) {
            const rows = eventLog.filter((r) => r.tenant === p[0])
            return { max_seq: rows.length ? Math.max(...rows.map((r) => r.seq)) : null }
          }
          if (/^SELECT MIN\(seq\) AS min_seq FROM \w+_event_log WHERE tenant = \?/.test(sql)) {
            const rows = eventLog.filter((r) => r.tenant === p[0])
            return { min_seq: rows.length ? Math.min(...rows.map((r) => r.seq)) : null }
          }
          if (/^SELECT \* FROM mcp_event_subscriptions WHERE id = \? AND tenant = \?/.test(sql)) {
            const row = subs.get(p[0])
            return row && row.tenant === p[1] ? row : null
          }
          throw new Error('Unhandled mock SQL first: ' + sql)
        },
        async all() {
          const p = this._params
          if (/^SELECT \* FROM \w+_event_log WHERE tenant = \? AND action_state = 'open'/.test(sql)) {
            const [tenant, limit] = p
            return { results: eventLog.filter((r) => r.tenant === tenant && r.action_state === 'open').sort((a, b) => b.seq - a.seq).slice(0, limit) }
          }
          if (/^SELECT \* FROM \w+_event_log WHERE tenant = \? AND seq > \?/.test(sql)) {
            const tenant = p[0]
            const afterSeq = p[1]
            let idx = 2
            const types = parseInList(sql, idx, p)
            if (types) idx += types.length
            const entityType = sql.includes('entity_type = ?') ? p[idx++] : null
            const limit = p[idx]
            let rows = eventLog.filter((r) => r.tenant === tenant && r.seq > afterSeq)
            if (types) rows = rows.filter((r) => types.includes(r.type))
            if (entityType) rows = rows.filter((r) => r.entity_type === entityType)
            rows.sort((a, b) => a.seq - b.seq)
            return { results: rows.slice(0, limit) }
          }
          if (/^SELECT \* FROM mcp_event_subscriptions WHERE tenant = \? AND active = 1 AND expires_at > \?/.test(sql)) {
            return { results: [...subs.values()].filter((r) => r.tenant === p[0] && r.active === 1 && r.expires_at > p[1]) }
          }
          if (/^SELECT \* FROM mcp_event_subscriptions WHERE tenant = \?/.test(sql)) {
            return { results: [...subs.values()].filter((r) => r.tenant === p[0]) }
          }
          if (/^SELECT \* FROM mcp_event_deliveries WHERE status = 'pending'/.test(sql)) {
            const [nowIso, limit] = p
            return { results: [...deliveries.values()].filter((d) => d.status === 'pending' && d.terminal === 0 && (!d.next_retry_at || d.next_retry_at <= nowIso)).slice(0, limit) }
          }
          throw new Error('Unhandled mock SQL all: ' + sql)
        },
      }
    },
  }
}

test('opaque cursor encode/decode round-trip and validation', () => {
  const c = encodeCursor(42, 'house')
  assert.ok(c.startsWith('cur_'))
  assert.deepEqual(decodeCursor(c), { v: 1, s: 42, t: 'house' })
  assert.equal(decodeCursor(''), null)
  assert.equal(decodeCursor('latest'), 'latest')
  assert.throws(() => decodeCursor('not_a_cursor'), /Invalid cursor/)
  assert.throws(() => decodeCursor('cur_!!!'), /Invalid cursor/)
})

test('untrusted summary sanitization and action metadata allowlist', () => {
  assert.equal(sanitizeSummary('hello\r\n\t\x00world   test'), 'hello world test')
  assert.ok(sanitizeSummary('a'.repeat(500), 100).length === 100)
  const allowed = new Set(['list_mail_in', 'approvals_waiting'])
  const meta = normalizeActionMetadata(
    { suggested_next_tool: 'rm_everything', deep_link: 'javascript:alert(1)', safe_to_auto_run: true },
    { allowedTools: allowed, fallbackDedupeKey: 'k1' },
  )
  assert.equal(meta.suggested_next_tool, null)
  assert.equal(meta.deep_link, '')
  assert.equal(meta.safe_to_auto_run, false)
  assert.equal(meta.dedupe_key, 'k1')

  const okMeta = normalizeActionMetadata(
    { suggested_next_tool: 'list_mail_in', deep_link: 'https://setandsignal.com/console' },
    { allowedTools: allowed, fallbackDedupeKey: 'k2' },
  )
  assert.equal(okMeta.suggested_next_tool, 'list_mail_in')
  assert.equal(okMeta.safe_to_auto_run, false)
})

test('256 KiB byte cap splits pages cleanly', () => {
  const big = 'x'.repeat(100_000)
  const res = capItemsByByteSize([{ a: big }, { a: big }, { a: big }], MAX_EVENT_PAYLOAD_BYTES)
  assert.equal(res.items.length, 2)
  assert.equal(res.truncatedByBytes, true)
})

test('SSRF guards block private IPv4, IPv6, mapped IPv6, obfuscated hosts, and redirects', async () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::10.0.0.1']) {
    assert.equal(isBlockedIp(ip), true, `expected ${ip} blocked`)
  }
  for (const ip of ['93.184.216.34', '1.1.1.1', '2606:2800:220:1:248:1893:25c8:1946']) {
    assert.equal(isBlockedIp(ip), false, `expected ${ip} allowed`)
  }
  for (const host of ['localhost', 'foo.localhost', 'printer.local', 'svc.internal', 'metadata.google.internal', '2130706433', '0x7f000001', '0177.0.0.1', '[::1]']) {
    assert.equal(isBlockedHostname(host), true, `expected host ${host} blocked`)
  }
  assert.equal(validateWebhookUrl('http://example.com/hook').ok, false)
  assert.equal(validateWebhookUrl('https://user:pass@example.com/hook').ok, false)
  assert.equal(validateWebhookUrl('https://example.com:8443/hook').ok, false)
  assert.equal(validateWebhookUrl('https://example.com/hook').ok, true)

  // Delivery-time DoH rebinding check blocks private resolved IP
  const rebindRes = await resolveAndValidateWebhookUrl('https://hooks.example.com/mcp', {
    fetcher: async () => new Response(JSON.stringify({ Answer: [{ type: 1, data: '127.0.0.1' }] }), { status: 200 }),
  })
  assert.equal(rebindRes.ok, false)

  const okRes = await resolveAndValidateWebhookUrl('https://hooks.example.com/mcp', {
    fetcher: async (u) => {
      if (String(u).includes('type=A')) return new Response(JSON.stringify({ Answer: [{ type: 1, data: '93.184.216.34' }] }), { status: 200 })
      return new Response(JSON.stringify({ Answer: [] }), { status: 200 })
    },
  })
  assert.equal(okRes.ok, true)
  assert.equal(shouldStopRetrying(410), true)
  assert.equal(shouldStopRetrying(413), true)
  assert.equal(shouldStopRetrying(500), false)
  assert.equal(RETRY_DELAYS_SECONDS.length, 3)
  assert.ok(nextRetryAtIso(1, 0))
  assert.equal(nextRetryAtIso(4, 0), null)
})

test('Standard Webhooks HMAC signing, dual-secret rotation, and replay skew protection', async () => {
  const s1 = mintWhsecSecret()
  const s2 = mintWhsecSecret()
  const raw = '{"eventId":"evt_1","name":"mail.in_failed"}'
  const ts = 1_760_000_000
  const sig = await signStandardWebhook(s2, 'msg_unique_1', ts, raw, s1)
  assert.equal(sig.split(' ').length, 2)
  assert.ok(sig.startsWith('v1,'))

  const headers = { 'webhook-id': 'msg_unique_1', 'webhook-timestamp': String(ts), 'webhook-signature': sig }
  assert.equal((await verifyStandardWebhook(s2, headers, raw, { nowSeconds: ts + 10 })).ok, true)
  assert.equal((await verifyStandardWebhook(s1, headers, raw, { nowSeconds: ts + 10 })).ok, true)
  assert.equal((await verifyStandardWebhook(mintWhsecSecret(), headers, raw, { nowSeconds: ts + 10 })).ok, false)
  assert.equal((await verifyStandardWebhook(s2, headers, raw, { nowSeconds: ts + 400 })).reason, 'timestamp_out_of_window')
  assert.equal((await verifyStandardWebhook(s2, headers, raw + ' ', { nowSeconds: ts + 10 })).reason, 'signature_mismatch')
})

test('SEP-3415 capability, TTL clamping, endpoint verification, and delivery', async () => {
  const cap = buildEventsCapability({ poll: true, webhook: true, stream: false })
  assert.equal(SEP_3415_PROTOCOL, '2026-07-28')
  assert.deepEqual(cap[SEP_3415_CAPABILITY_KEY], { poll: true, stream: false, webhook: true })

  const ttl = clampSubscriptionTtl(999_999_999, 1_760_000_000_000)
  assert.equal(ttl.ttlSeconds, 604800)
  assert.ok(Date.parse(ttl.refreshBefore) < Date.parse(ttl.expiresAt))

  const secret = mintWhsecSecret()
  // Allowlist verification
  const a1 = await verifyWebhookEndpoint({
    url: 'https://receiver.example.com/hook',
    secret,
    subscriptionId: 'sub_1',
    allowlist: ['https://receiver.example.com'],
    skipDnsCheck: true,
  })
  assert.deepEqual(a1, { ok: true, method: 'allowlist' })

  // .well-known verification
  const a2 = await verifyWebhookEndpoint({
    url: 'https://receiver.example.com/hook',
    secret,
    subscriptionId: 'sub_2',
    skipDnsCheck: true,
    fetcher: async (u) => {
      if (String(u).endsWith('/.well-known/mcp-webhook-receiver.json')) {
        return new Response(JSON.stringify({ receivers: ['https://receiver.example.com/hook'] }), { status: 200 })
      }
      return new Response('nope', { status: 404 })
    },
  })
  assert.deepEqual(a2, { ok: true, method: 'well-known' })

  // Echo challenge verification
  const a3 = await verifyWebhookEndpoint({
    url: 'https://receiver.example.com/hook',
    secret,
    subscriptionId: 'sub_3',
    skipDnsCheck: true,
    fetcher: async (u, init) => {
      if (String(u).includes('.well-known')) return new Response('', { status: 404 })
      const body = JSON.parse(init.body)
      return new Response(JSON.stringify({ challenge: body.challenge }), { status: 200 })
    },
  })
  assert.deepEqual(a3, { ok: true, method: 'echo' })

  // Delivery blocks 3xx redirects and uses unique webhook-id !== eventId
  let seenHeaders = null
  const dOk = await deliverStandardWebhook({
    url: 'https://receiver.example.com/hook',
    secret,
    subscriptionId: 'sub_3',
    event: { eventId: 'evt_abc', name: 'mail.in_failed' },
    skipDnsCheck: true,
    fetcher: async (_u, init) => {
      seenHeaders = init.headers
      return new Response('ok', { status: 200 })
    },
  })
  assert.equal(dOk.ok, true)
  assert.notEqual(seenHeaders['webhook-id'], 'evt_abc')
  assert.equal(seenHeaders['X-MCP-Subscription-Id'], 'sub_3')

  const dRedir = await deliverStandardWebhook({
    url: 'https://receiver.example.com/hook',
    secret,
    event: { eventId: 'evt_abc' },
    skipDnsCheck: true,
    fetcher: async () => new Response('', { status: 302, headers: { location: 'https://127.0.0.1/' } }),
  })
  assert.equal(dRedir.ok, false)
  assert.equal(dRedir.error, 'redirect_blocked')
})

test('D1EventLogStore supports idempotent append, tenant isolation, quiet poll, truncation, and 410 stop', async () => {
  const db = createMockD1()
  let tenant = ''
  const store = new D1EventLogStore(db, {
    tablePrefix: 'ss',
    getTenant: () => tenant,
    allowedTools: new Set(['list_mail_in']),
    nextToolByEvent: { 'mail.in_failed': 'list_mail_in' },
    skipDnsCheck: true,
  })

  const e1 = await store.append({ event_id: 'm1', type: 'mail.in_failed', entity_type: 'mail', entity_id: 'm1', severity: 'error', summary: 'Forward failed', created_at: '2026-01-01T00:00:00Z' })
  assert.equal(e1.inserted, true)
  assert.equal(e1.row.action.suggested_next_tool, 'list_mail_in')
  const e1Dup = await store.append({ event_id: 'm1', type: 'mail.in_failed', entity_type: 'mail', entity_id: 'm1', severity: 'error', summary: 'Forward failed' })
  assert.equal(e1Dup.inserted, false)

  // Different tenant is isolated
  tenant = 'room-a'
  const rPoll = await store.poll()
  assert.equal(rPoll.events.length, 0)
  tenant = ''

  const p1 = await store.poll()
  assert.equal(p1.events.length, 1)
  assert.equal(p1.truncated, false)

  // Quiet poll returns [] and keeps cursor unchanged
  const quiet = await store.poll({ cursor: p1.next_cursor })
  assert.deepEqual(quiet.events, [])
  assert.equal(quiet.next_cursor, p1.next_cursor)
  assert.equal(quiet.has_more, false)

  // Prune old event and verify truncation flag on stale cursor
  await store.append({ event_id: 'm2', type: 'mail.in_failed', entity_type: 'mail', entity_id: 'm2', severity: 'warn', summary: 'Recent', created_at: '2026-12-20T00:00:00Z' })
  const pruned = await store.pruneOlderThan(90, { nowMs: Date.parse('2026-12-24T00:00:00Z') })
  assert.equal(pruned.deleted, 1)
  const afterPrune = await store.poll({ cursor: encodeCursor(0) })
  assert.equal(afterPrune.truncated, true)
  assert.equal(afterPrune.events.length, 1)
  assert.equal(afterPrune.events[0].eventId, 'm2')

  // Subscription delivery stops and deactivates on HTTP 410
  const secret = mintWhsecSecret()
  const subRes = await store.createSubscription({ url: 'https://rx.example.com/hook', secret, events: ['mail.in_failed'], skipVerification: true })
  assert.equal(subRes.ok, true)
  const e3 = await store.append({ event_id: 'm3', type: 'mail.in_failed', entity_type: 'mail', entity_id: 'm3', severity: 'error', summary: 'Test 410' })
  assert.equal(await store.enqueueDeliveriesForEvent(e3.row), 1)
  const proc = await store.processPendingDeliveries({ fetcher: async () => new Response('gone', { status: 410 }) })
  assert.equal(proc.stopped, 1)
  const subsAfter = await store.listSubscriptions()
  assert.equal(subsAfter[0].active, false)
  assert.equal(subsAfter[0].lastError, 'http_410_gone')
})
