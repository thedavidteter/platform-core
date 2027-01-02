/**
 * media-intake.ts — Canonical cross-device media intake (`ss.media.intake/1`) and
 * partial floorplan scan bundle (`hh.scan.bundle/1`) contracts & validators (MIT).
 *
 * Zero dependencies; pure ES2022. Shared by Set & Signal Worker, Photobooth LAN Hub,
 * Clips Renderer container, Mobile Capacitor shell, Darkroom, Logistics, and Hounds & Houses.
 */

export const SS_MEDIA_INTAKE_SCHEMA = 'ss.media.intake/1' as const
export const MEDIA_INTAKE_MAX_DIRECT_BYTES = 4 * 1024 * 1024

export const MEDIA_INTAKE_SCOPES = ['event', 'property_order', 'shoot', 'talent'] as const
export type MediaIntakeScopeType = (typeof MEDIA_INTAKE_SCOPES)[number]

export const MEDIA_INTAKE_KINDS = ['photo', 'video', 'audio', '360_pano', 'floorplan_bundle'] as const
export type MediaIntakeKind = (typeof MEDIA_INTAKE_KINDS)[number]

export const MEDIA_INTAKE_ROLES = [
  'primary',
  'b_roll',
  'board_mix',
  'room_mic',
  'voice_guestbook',
  'composite',
  'clean_cut',
  'raw',
] as const
export type MediaIntakeRole = (typeof MEDIA_INTAKE_ROLES)[number]

export const MEDIA_INTAKE_USAGES = ['internal', 'cleared', 'restricted'] as const
export type MediaIntakeUsage = (typeof MEDIA_INTAKE_USAGES)[number]

export interface MediaIntakeContributor {
  id?: string
  name?: string
  handle?: string
  phone?: string
  email?: string
  role?: string
}

export interface MediaIntakeRoomPin {
  zone?: string
  floor?: string
  x?: number
  z?: number
  yaw?: number
  label?: string
}

export interface MediaIntakeRawRef {
  r2Key?: string
  uploadId?: string
  sha256?: string
  bytes?: number
  mime?: string
  filename?: string
  partCount?: number
  dataUrl?: string
}

export interface MediaIntakeEnvelope {
  schema: typeof SS_MEDIA_INTAKE_SCHEMA
  tenant: string
  scopeType: MediaIntakeScopeType
  scopeId: string
  clientId: string
  contributor?: MediaIntakeContributor
  deviceId: string
  kind: MediaIntakeKind
  role: MediaIntakeRole
  deviceCapturedAtMs: number
  clockOffsetMs: number
  roomPin?: MediaIntakeRoomPin | string | null
  usage: MediaIntakeUsage
  taggedHandles: string[]
  rawRef?: MediaIntakeRawRef
  source?: string
  caption?: string
  metadata?: Record<string, unknown>
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: string[] }

const CLIENT_ID_RE = /^[A-Za-z0-9_.:-]{4,120}$/
const SHA256_RE = /^[0-9a-f]{64}$/i
const HANDLE_RE = /^@?([A-Za-z0-9._]{1,40})$/

export function measureUtf8Bytes(input: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input).byteLength
  }
  let bytes = 0
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    if (c < 0x80) bytes += 1
    else if (c < 0x800) bytes += 2
    else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i += 1 }
    else bytes += 3
  }
  return bytes
}

export function normalizeMediaIntakeUsage(raw: unknown, fallback: MediaIntakeUsage = 'internal'): MediaIntakeUsage {
  const s = String(raw ?? '').trim().toLowerCase()
  return (MEDIA_INTAKE_USAGES as readonly string[]).includes(s) ? (s as MediaIntakeUsage) : fallback
}

export function normalizeTaggedHandles(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    const m = HANDLE_RE.exec(String(item ?? '').trim())
    if (!m) continue
    const h = '@' + m[1].toLowerCase()
    if (!seen.has(h)) {
      seen.add(h)
      out.push(h)
    }
    if (out.length >= 24) break
  }
  return out
}

export function normalizedCapturedAtMs(envelope: { deviceCapturedAtMs: number; clockOffsetMs: number }): number {
  const dev = Number.isFinite(envelope.deviceCapturedAtMs) ? envelope.deviceCapturedAtMs : Date.now()
  const off = Number.isFinite(envelope.clockOffsetMs) ? envelope.clockOffsetMs : 0
  return Math.round(dev + off)
}

export function validateMediaIntakeEnvelope(input: unknown): ValidationResult<MediaIntakeEnvelope> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Envelope must be a non-null JSON object.'] }
  }
  const o = input as Record<string, unknown>
  const errors: string[] = []

  if (o.schema !== undefined && o.schema !== SS_MEDIA_INTAKE_SCHEMA) {
    errors.push(`Invalid schema "${String(o.schema)}"; expected "${SS_MEDIA_INTAKE_SCHEMA}".`)
  }
  const scopeType = String(o.scopeType ?? '').trim() as MediaIntakeScopeType
  if (!(MEDIA_INTAKE_SCOPES as readonly string[]).includes(scopeType)) {
    errors.push(`Invalid scopeType "${scopeType}"; expected one of ${MEDIA_INTAKE_SCOPES.join(', ')}.`)
  }
  const scopeId = String(o.scopeId ?? '').trim()
  if (!scopeId || scopeId.length > 128) {
    errors.push('scopeId must be a non-empty string (<= 128 chars).')
  }
  const clientId = String(o.clientId ?? '').trim()
  if (!CLIENT_ID_RE.test(clientId)) {
    errors.push('clientId must match ^[A-Za-z0-9_.:-]{4,120}$.')
  }
  const deviceId = String(o.deviceId ?? '').trim()
  if (!deviceId || deviceId.length > 96) {
    errors.push('deviceId must be a non-empty string (<= 96 chars).')
  }
  const kind = String(o.kind ?? '').trim() as MediaIntakeKind
  if (!(MEDIA_INTAKE_KINDS as readonly string[]).includes(kind)) {
    errors.push(`Invalid kind "${kind}"; expected one of ${MEDIA_INTAKE_KINDS.join(', ')}.`)
  }
  const role = String(o.role ?? 'primary').trim() as MediaIntakeRole
  if (!(MEDIA_INTAKE_ROLES as readonly string[]).includes(role)) {
    errors.push(`Invalid role "${role}"; expected one of ${MEDIA_INTAKE_ROLES.join(', ')}.`)
  }

  const deviceCapturedAtMs = Number(o.deviceCapturedAtMs)
  if (!Number.isFinite(deviceCapturedAtMs) || deviceCapturedAtMs <= 0) {
    errors.push('deviceCapturedAtMs must be a positive finite timestamp in ms.')
  }
  const clockOffsetMs = o.clockOffsetMs === undefined ? 0 : Number(o.clockOffsetMs)
  if (!Number.isFinite(clockOffsetMs) || Math.abs(clockOffsetMs) > 365 * 86400 * 1000) {
    errors.push('clockOffsetMs must be a finite number of milliseconds.')
  }

  const usageRaw = o.usage === undefined ? 'internal' : String(o.usage).trim().toLowerCase()
  if (!(MEDIA_INTAKE_USAGES as readonly string[]).includes(usageRaw)) {
    errors.push(`Invalid usage "${usageRaw}"; expected internal | cleared | restricted.`)
  }

  let rawRef: MediaIntakeRawRef | undefined
  if (o.rawRef !== undefined && o.rawRef !== null) {
    if (typeof o.rawRef !== 'object' || Array.isArray(o.rawRef)) {
      errors.push('rawRef must be an object when provided.')
    } else {
      const r = o.rawRef as Record<string, unknown>
      const sha = r.sha256 !== undefined ? String(r.sha256).trim().toLowerCase() : undefined
      if (sha && !SHA256_RE.test(sha)) {
        errors.push('rawRef.sha256 must be a 64-char hex SHA-256 digest.')
      }
      const bytes = r.bytes !== undefined ? Number(r.bytes) : undefined
      if (bytes !== undefined && (!Number.isFinite(bytes) || bytes < 0)) {
        errors.push('rawRef.bytes must be a non-negative finite number.')
      }
      rawRef = {
        ...(r.r2Key ? { r2Key: String(r.r2Key).trim().slice(0, 320) } : {}),
        ...(r.uploadId ? { uploadId: String(r.uploadId).trim().slice(0, 200) } : {}),
        ...(sha ? { sha256: sha } : {}),
        ...(bytes !== undefined ? { bytes: Math.round(bytes) } : {}),
        ...(r.mime ? { mime: String(r.mime).trim().slice(0, 120) } : {}),
        ...(r.filename ? { filename: String(r.filename).trim().slice(0, 160) } : {}),
        ...(r.partCount !== undefined && Number.isFinite(Number(r.partCount))
          ? { partCount: Math.max(0, Math.round(Number(r.partCount))) }
          : {}),
        ...(typeof r.dataUrl === 'string' && r.dataUrl ? { dataUrl: r.dataUrl } : {}),
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors }

  let contributor: MediaIntakeContributor | undefined
  if (o.contributor && typeof o.contributor === 'object' && !Array.isArray(o.contributor)) {
    const c = o.contributor as Record<string, unknown>
    contributor = {
      ...(c.id ? { id: String(c.id).trim().slice(0, 64) } : {}),
      ...(c.name ? { name: String(c.name).trim().slice(0, 80) } : {}),
      ...(c.handle ? { handle: String(c.handle).trim().slice(0, 50) } : {}),
      ...(c.phone ? { phone: String(c.phone).trim().slice(0, 32) } : {}),
      ...(c.email ? { email: String(c.email).trim().slice(0, 160) } : {}),
      ...(c.role ? { role: String(c.role).trim().slice(0, 40) } : {}),
    }
  }

  let roomPin: MediaIntakeRoomPin | string | null | undefined = o.roomPin as MediaIntakeRoomPin | string | null | undefined
  if (roomPin && typeof roomPin === 'object' && !Array.isArray(roomPin)) {
    const rp = roomPin as Record<string, unknown>
    roomPin = {
      ...(rp.zone ? { zone: String(rp.zone).trim().slice(0, 80) } : {}),
      ...(rp.floor ? { floor: normalizeFloorHint(rp.floor) } : {}),
      ...(Number.isFinite(Number(rp.x)) ? { x: Number(rp.x) } : {}),
      ...(Number.isFinite(Number(rp.z)) ? { z: Number(rp.z) } : {}),
      ...(Number.isFinite(Number(rp.yaw)) ? { yaw: Number(rp.yaw) } : {}),
      ...(rp.label ? { label: String(rp.label).trim().slice(0, 80) } : {}),
    }
  } else if (typeof roomPin === 'string') {
    roomPin = roomPin.trim().slice(0, 120)
  } else if (roomPin !== null && roomPin !== undefined) {
    roomPin = undefined
  }

  const envelope: MediaIntakeEnvelope = {
    schema: SS_MEDIA_INTAKE_SCHEMA,
    tenant: String(o.tenant ?? '').trim().toLowerCase().slice(0, 64),
    scopeType,
    scopeId,
    clientId,
    ...(contributor ? { contributor } : {}),
    deviceId,
    kind,
    role,
    deviceCapturedAtMs: Math.round(deviceCapturedAtMs),
    clockOffsetMs: Math.round(clockOffsetMs),
    ...(roomPin !== undefined ? { roomPin } : {}),
    usage: usageRaw as MediaIntakeUsage,
    taggedHandles: normalizeTaggedHandles(o.taggedHandles),
    ...(rawRef ? { rawRef } : {}),
    ...(o.source ? { source: String(o.source).trim().slice(0, 64) } : {}),
    ...(o.caption ? { caption: String(o.caption).trim().slice(0, 300) } : {}),
    ...(o.metadata && typeof o.metadata === 'object' && !Array.isArray(o.metadata)
      ? { metadata: o.metadata as Record<string, unknown> }
      : {}),
  }

  return { ok: true, value: envelope }
}

// ---------------------------------------------------------------------------
// Hounds & Houses Cross-Device Scan Bundle (`hh.scan.bundle/1`)
// ---------------------------------------------------------------------------

export const HH_SCAN_BUNDLE_SCHEMA = 'hh.scan.bundle/1' as const
export const HH_SCAN_BUNDLE_MAX_TIER_A_BYTES = 150 * 1024

export const HH_FLOOR_HINTS = ['Basement', 'Main', 'Upper', 'Third', 'Garage'] as const
export type FloorHint = (typeof HH_FLOOR_HINTS)[number]

export const HH_DEVICE_KINDS = ['lidar_roomplan', 'arcore_phone', 'x3_360', 'photo_pin'] as const
export type ScanDeviceKind = (typeof HH_DEVICE_KINDS)[number]

export const HH_ZONE_CLAIM_STATES = ['pending', 'scanning', 'bundled', 'merged', 'conflict'] as const
export type ZoneClaimState = (typeof HH_ZONE_CLAIM_STATES)[number]

export interface ScanBundleAnchor {
  tagId: string
  pose: [number, number, number, number] // [x, y, z, yaw]
  conf: number
  sizeM?: number
  laser_edge?: {
    a: [number, number]
    b: [number, number]
    lengthM?: number
    confidence?: number
  }
  door_pair?: {
    id?: string
    widthM?: number
    swing?: string
    connectingZone?: string
  }
}

export interface ScanBundleBevPatch {
  resM: number
  originM: [number, number]
  width: number
  height: number
  channels: number
  encoding: 'f32_b64' | 'u8_b64' | 'dense'
  data: string | number[][]
}

export interface HhScanBundle {
  schema: typeof HH_SCAN_BUNDLE_SCHEMA
  jobId: string
  bundleId: string
  floorHint: FloorHint
  zoneLabel: string
  device: {
    id: string
    kind: ScanDeviceKind
    operator?: string
    fixed?: boolean
  }
  clock: {
    startedAtMs: number
    offsetMs: number
  }
  anchors: ScanBundleAnchor[]
  partial: {
    capture?: unknown
    scanMap?: {
      cell?: number
      freeCell?: number
      angle?: number
      w?: unknown[]
      f?: unknown[]
      d?: unknown[]
      p?: unknown[]
    }
    bevPatch?: ScanBundleBevPatch
  }
  rawRef?: {
    r2Key?: string
    files?: Array<{ name: string; key?: string; bytes?: number; sha256?: string; kind?: string }>
    uploadStatus?: 'pending' | 'uploading' | 'complete' | 'error'
  }
}

export function normalizeFloorHint(raw: unknown): FloorHint {
  const s = String(raw ?? '').trim().toLowerCase()
  if (!s || s === 'main' || s === 'first' || s === '1' || s === 'ground' || s === 'floor1' || s === 'floor_1') {
    return 'Main'
  }
  if (s === 'basement' || s === 'bsmt' || s === 'lower' || s === 'cellar' || s === '0' || s === '-1') {
    return 'Basement'
  }
  if (s === 'upper' || s === 'up' || s === 'second' || s === '2' || s === 'upstairs' || s === 'floor2') {
    return 'Upper'
  }
  if (s === 'third' || s === '3' || s === '3rd' || s === 'attic' || s === 'floor3') {
    return 'Third'
  }
  if (s === 'garage' || s === 'gar') {
    return 'Garage'
  }
  return 'Main'
}

export function validateScanBundle(
  input: unknown,
  opts: { maxBytes?: number } = {},
): ValidationResult<HhScanBundle> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Scan bundle must be a non-null JSON object.'] }
  }
  const maxBytes = typeof opts.maxBytes === 'number' && opts.maxBytes > 0
    ? opts.maxBytes
    : HH_SCAN_BUNDLE_MAX_TIER_A_BYTES
  const byteSize = measureUtf8Bytes(JSON.stringify(input))
  if (byteSize > maxBytes) {
    return {
      ok: false,
      errors: [`Tier A bundle exceeds ${maxBytes} bytes (${byteSize} bytes); move heavy blobs to rawRef.`],
    }
  }

  const o = input as Record<string, unknown>
  const errors: string[] = []
  if (o.schema !== HH_SCAN_BUNDLE_SCHEMA) {
    errors.push(`Invalid schema "${String(o.schema)}"; expected "${HH_SCAN_BUNDLE_SCHEMA}".`)
  }
  const jobId = String(o.jobId ?? '').trim()
  const bundleId = String(o.bundleId ?? '').trim()
  const zoneLabel = String(o.zoneLabel ?? '').trim()
  if (!jobId) errors.push('jobId is required.')
  if (!bundleId) errors.push('bundleId is required.')
  if (!zoneLabel) errors.push('zoneLabel is required.')

  const floorHintRaw = String(o.floorHint ?? '').trim()
  if (floorHintRaw && !(HH_FLOOR_HINTS as readonly string[]).includes(floorHintRaw)) {
    errors.push(`Invalid floorHint "${floorHintRaw}"; expected one of ${HH_FLOOR_HINTS.join(', ')}.`)
  }

  const dev = o.device && typeof o.device === 'object' && !Array.isArray(o.device)
    ? (o.device as Record<string, unknown>)
    : null
  if (!dev || !String(dev.id ?? '').trim()) {
    errors.push('device.id is required.')
  }
  const devKind = dev ? String(dev.kind ?? '').trim() as ScanDeviceKind : ('' as ScanDeviceKind)
  if (!(HH_DEVICE_KINDS as readonly string[]).includes(devKind)) {
    errors.push(`Invalid device.kind "${devKind}"; expected one of ${HH_DEVICE_KINDS.join(', ')}.`)
  }

  const clk = o.clock && typeof o.clock === 'object' && !Array.isArray(o.clock)
    ? (o.clock as Record<string, unknown>)
    : null
  if (!clk || !Number.isFinite(Number(clk.startedAtMs)) || !Number.isFinite(Number(clk.offsetMs ?? 0))) {
    errors.push('clock.startedAtMs and clock.offsetMs must be finite numbers.')
  }

  const anchorsRaw = Array.isArray(o.anchors) ? o.anchors : []
  const anchors: ScanBundleAnchor[] = []
  for (let i = 0; i < anchorsRaw.length; i++) {
    const a = anchorsRaw[i]
    if (!a || typeof a !== 'object' || Array.isArray(a)) {
      errors.push(`anchors[${i}] must be an object.`)
      continue
    }
    const ao = a as Record<string, unknown>
    const tagId = String(ao.tagId ?? '').trim()
    const pose = Array.isArray(ao.pose) ? ao.pose.map(Number) : []
    const conf = Number(ao.conf ?? 1)
    if (!tagId) errors.push(`anchors[${i}].tagId is required.`)
    if (pose.length !== 4 || !pose.every(Number.isFinite)) {
      errors.push(`anchors[${i}].pose must be [x, y, z, yaw].`)
    }
    if (!Number.isFinite(conf) || conf < 0 || conf > 1) {
      errors.push(`anchors[${i}].conf must be in [0, 1].`)
    }
    if (tagId && pose.length === 4 && pose.every(Number.isFinite) && Number.isFinite(conf)) {
      anchors.push({
        tagId,
        pose: pose as [number, number, number, number],
        conf,
        ...(Number.isFinite(Number(ao.sizeM)) ? { sizeM: Number(ao.sizeM) } : {}),
        ...(ao.laser_edge && typeof ao.laser_edge === 'object'
          ? { laser_edge: ao.laser_edge as ScanBundleAnchor['laser_edge'] }
          : {}),
        ...(ao.door_pair && typeof ao.door_pair === 'object'
          ? { door_pair: ao.door_pair as ScanBundleAnchor['door_pair'] }
          : {}),
      })
    }
  }

  const partialRaw = o.partial
  if (!partialRaw || typeof partialRaw !== 'object' || Array.isArray(partialRaw)) {
    errors.push('partial object is required.')
  }

  if (errors.length > 0) return { ok: false, errors }

  const floorHint: FloorHint = (HH_FLOOR_HINTS as readonly string[]).includes(floorHintRaw)
    ? (floorHintRaw as FloorHint)
    : 'Main'

  const bundle: HhScanBundle = {
    schema: HH_SCAN_BUNDLE_SCHEMA,
    jobId,
    bundleId,
    floorHint,
    zoneLabel,
    device: {
      id: String(dev!.id).trim(),
      kind: devKind,
      ...(dev!.operator ? { operator: String(dev!.operator).trim() } : {}),
      ...(dev!.fixed !== undefined ? { fixed: Boolean(dev!.fixed) } : {}),
    },
    clock: {
      startedAtMs: Math.round(Number(clk!.startedAtMs)),
      offsetMs: Math.round(Number(clk!.offsetMs ?? 0)),
    },
    anchors,
    partial: { ...(partialRaw as HhScanBundle['partial']) },
    ...(o.rawRef && typeof o.rawRef === 'object' && !Array.isArray(o.rawRef)
      ? { rawRef: o.rawRef as HhScanBundle['rawRef'] }
      : {}),
  }

  return { ok: true, value: bundle }
}
