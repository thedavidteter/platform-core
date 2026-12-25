import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { verifyStandardWebhookSignature } from '../connectors/automation/n8n-node/verify-webhook.mjs'
import { dispatchCompanionAction } from '../connectors/live-room/companion/index.js'
import { encodeOscMessage, decodeOscMessage, resolveOscRoute } from '../connectors/live-room/osc-bridge/osc-bridge.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('wp-shell generator stays in sync across all 7 WordPress plugins with strict escaping hygiene', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'connectors/wp-shell/build.mjs'), '--check'], { stdio: 'pipe' })
  const distDir = path.join(ROOT, 'connectors/wp-shell/dist')
  const plugins = fs.readdirSync(distDir).sort()
  assert.deepEqual(plugins, [
    'field-media-wp',
    'openstudio-wp',
    'opentix-wp',
    'setandsignal-suite-wp',
    'social-engine-wp',
    'songappeal-wp',
    'togetherplease-wp',
  ])
  for (const id of plugins) {
    const php = fs.readFileSync(path.join(distDir, id, `${id}.php`), 'utf8')
    assert.ok(php.includes("if ( ! defined( 'ABSPATH' ) )"), `${id} checks ABSPATH`)
    assert.ok(php.includes('wp_oembed_add_provider'), `${id} registers oEmbed`)
    assert.ok(php.includes('check_admin_referer'), `${id} checks nonce`)
    assert.ok(php.includes("current_user_can( 'manage_options' )"), `${id} checks capability`)
    assert.ok(!php.includes('$wpdb->'), `${id} uses zero custom DB tables`)
    const js = fs.readFileSync(path.join(distDir, id, 'assets/ss-widget.js'), 'utf8')
    assert.ok(!js.includes('innerHTML'), `${id} embed avoids innerHTML`)
  }
})

test('n8n Standard Webhooks verifier enforces HMAC-SHA256 signature and replay tolerance', () => {
  const secretRaw = crypto.randomBytes(24).toString('base64')
  const secret = `whsec_${secretRaw}`
  const webhookId = 'msg_123'
  const timestamp = String(1_700_000_000)
  const rawBody = '{"type":"order.paid"}'
  const sig = crypto.createHmac('sha256', Buffer.from(secretRaw, 'base64')).update(`${webhookId}.${timestamp}.${rawBody}`).digest('base64')

  assert.deepEqual(
    verifyStandardWebhookSignature({ secret, webhookId, timestamp, rawBody, signatureHeader: `v1,${sig}`, nowSec: 1_700_000_060 }),
    { ok: true },
  )
  assert.equal(
    verifyStandardWebhookSignature({ secret, webhookId, timestamp, rawBody, signatureHeader: `v1,${sig}`, nowSec: 1_700_000_999 }).ok,
    false,
  )
  assert.equal(
    verifyStandardWebhookSignature({ secret, webhookId, timestamp, rawBody: '{"tampered":true}', signatureHeader: `v1,${sig}`, nowSec: 1_700_000_060 }).ok,
    false,
  )
})

test('Companion module dispatches authenticated HTTP actions and OSC 1.0 packets round-trip', async () => {
  const calls = []
  const res = await dispatchCompanionAction(
    'dmx_scene',
    { origin: 'https://dmx.setandsignal.com', token: 'tok_test' },
    { sceneId: 'warm wash' },
    async (url, init) => {
      calls.push({ url, init })
      return { ok: true, status: 200 }
    },
  )
  assert.equal(res.ok, true)
  assert.equal(calls[0].url, 'https://dmx.setandsignal.com/api/scenes/warm%20wash/trigger')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok_test')

  const pkt = encodeOscMessage('/dmx/scene/show1', [1, 0.5, 'fade'])
  const decoded = decodeOscMessage(pkt)
  assert.equal(decoded.address, '/dmx/scene/show1')
  assert.deepEqual(decoded.args, [1, 0.5, 'fade'])
  assert.equal(resolveOscRoute('/ros/next').url, 'https://runofshow.setandsignal.com/api/cues/next')
  assert.equal(resolveOscRoute('/booth/shutter').target, 'photobooth')
  assert.equal(resolveOscRoute('/unknown'), null)
})
