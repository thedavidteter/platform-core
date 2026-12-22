/**
 * platform-contract.ts — Uniform fleet federation endpoints (`/_platform/*`) (MIT).
 * Lets the central /platform console and MCP inspect & moderate orgs across standalone Workers
 * via Service Bindings or HTTPS without merging D1 databases.
 */

import { constantTimeEqual } from '../org/org.ts'

export interface PlatformOrgRecord {
  id: string
  slug: string
  name: string
  plan: string
  status: 'active' | 'suspended' | string
  ownerAccountId?: string | null
  hubRoomSlug?: string | null
  customHostname?: string | null
  syndicatePublic?: boolean
  syndicateVerified?: boolean
  syndicateMuted?: boolean
  stripeConnected?: boolean
  squareConnected?: boolean
  createdAt: string
}

export interface PlatformSummary {
  app: string
  version: string
  counts: {
    orgs: number
    activeOrgs: number
    verifiedOrgs: number
    [key: string]: number
  }
  metrics: Record<string, number>
}

export interface PlatformOrgPatch {
  status?: 'active' | 'suspended'
  plan?: string
  syndicateVerified?: boolean
  syndicateMuted?: boolean
}

export interface PlatformFederationAdapter {
  app: string
  version: string
  getSummary(): Promise<PlatformSummary>
  listOrgs(): Promise<PlatformOrgRecord[]>
  patchOrg(id: string, patch: PlatformOrgPatch): Promise<PlatformOrgRecord | null>
}

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

function readBearer(request: Request): string {
  const h = request.headers.get('Authorization') || ''
  return h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : ''
}

function readAdminSecret(env: Record<string, unknown>): string {
  const p = String(env.PLATFORM_ADMIN_TOKEN || '').trim()
  if (p) return p
  return String(env.ADMIN_TOKEN || '').trim()
}

export async function handlePlatformFederation(
  request: Request,
  env: Record<string, unknown>,
  pathname: string,
  adapter: PlatformFederationAdapter,
): Promise<Response | null> {
  if (!pathname.startsWith('/_platform/')) return null

  // Fail closed when no admin secret is configured.
  const secret = readAdminSecret(env)
  const tok = readBearer(request)
  if (!secret || !constantTimeEqual(secret, tok)) {
    return jsonResp({ error: 'Unauthorized' }, 401)
  }

  if (pathname === '/_platform/summary' && request.method === 'GET') {
    const summary = await adapter.getSummary()
    return jsonResp(summary, 200)
  }

  if (pathname === '/_platform/orgs' && request.method === 'GET') {
    const orgs = await adapter.listOrgs()
    return jsonResp({ app: adapter.app, orgs }, 200)
  }

  const patchMatch = /^\/_platform\/orgs\/([^/]+)$/.exec(pathname)
  if (patchMatch && request.method === 'PATCH') {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const patch: PlatformOrgPatch = {}
    if (body.status === 'active' || body.status === 'suspended') patch.status = body.status
    if (typeof body.plan === 'string' && body.plan.trim()) patch.plan = body.plan.trim().toLowerCase()
    if (typeof body.syndicateVerified === 'boolean') patch.syndicateVerified = body.syndicateVerified
    if (typeof body.syndicateMuted === 'boolean') patch.syndicateMuted = body.syndicateMuted
    const updated = await adapter.patchOrg(decodeURIComponent(patchMatch[1]), patch)
    if (!updated) return jsonResp({ error: 'Organization not found' }, 404)
    return jsonResp({ ok: true, org: updated }, 200)
  }

  return jsonResp({ error: 'Not found' }, 404)
}
