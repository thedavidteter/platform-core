/**
 * connectors/automation/n8n-node/verify-webhook.mjs — Pure-Node Standard Webhooks HMAC verifier (MIT).
 * Zero dependencies. Used by the n8n Trigger node and Zapier/Make/custom webhook receivers.
 */
import crypto from 'node:crypto'

export function verifyStandardWebhookSignature({ secret, webhookId, timestamp, rawBody, signatureHeader, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000) }) {
  if (!secret || !webhookId || !timestamp || !signatureHeader) {
    return { ok: false, reason: 'missing_required_header' }
  }
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > toleranceSec) {
    return { ok: false, reason: 'timestamp_out_of_tolerance' }
  }
  const rawSecret = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8')
  const signedContent = `${webhookId}.${timestamp}.${rawBody}`
  const expected = crypto.createHmac('sha256', rawSecret).update(signedContent).digest('base64')
  const expectedBuf = Buffer.from(expected, 'utf8')

  const candidates = String(signatureHeader)
    .split(/\s+/)
    .map((part) => (part.startsWith('v1,') ? part.slice(3) : ''))
    .filter(Boolean)

  for (const sig of candidates) {
    const sigBuf = Buffer.from(sig, 'utf8')
    if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return { ok: true }
    }
  }
  return { ok: false, reason: 'invalid_signature' }
}
