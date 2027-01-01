/**
 * booth-enhance.ts — Adaptive, non-destructive asynchronous booth photo enhancement (v2).
 *
 * Zero-dependency canonical module shared between hub and standalone photobooth Workers.
 * Uses minimal structural interfaces (`ImagesLike`, `KvPutLike`) so callers compile without
 * coupling to a specific `@cloudflare/workers-types` version.
 *
 * Enhanced copies live beside raw originals under `<key>.eh`. Raw uploads are NEVER overwritten.
 */

import { type DecodedPng8, decodePng8 } from './png-decode.ts'

export const ENHANCE_SUFFIX = '.eh'
export const ENHANCE_MAX_BYTES = 10 * 1024 * 1024
export const ENHANCE_VERSION = 2

export const ENHANCE_MODES = ['auto', 'low-light', 'bright', 'studio', 'off'] as const
export type EnhanceMode = (typeof ENHANCE_MODES)[number]
export type EnhanceScene = 'very-dark' | 'dim' | 'high-contrast' | 'balanced' | 'bright'

/** Fallback mild preset used when probing is unavailable or unsupported. */
export const ENHANCE_TRANSFORM = {
  brightness: 1.05,
  contrast: 1.06,
  gamma: 1.04,
  saturation: 1.05,
  sharpen: 1.15,
} as const

export interface PhotoTelemetry {
  width: number
  height: number
  meanLuma: number
  p05: number
  p50: number
  p95: number
  clipPct: number
  crushPct: number
  dynamicRange: number
  noiseScore: number
  warmth: number
}

export interface EnhancePlan {
  mode: EnhanceMode
  scene: EnhanceScene
  transform: {
    brightness: number
    contrast: number
    gamma: number
    saturation: number
    sharpen: number
  }
  denoiseOpacity: number
  upscale: { width: number; height: number; scale: number } | null
}

export interface EnhanceOptions {
  mode?: unknown
  allowUpscale?: boolean
}

export interface EnhanceResult {
  buffer: ArrayBuffer
  scene: EnhanceScene
  mode: EnhanceMode
  denoiseOpacity: number
  upscaled: boolean
  width?: number
  height?: number
}

export interface ImageTransformResultLike {
  response(): Response
}

export interface ImageTransformerLike {
  transform(opts: Record<string, unknown>): ImageTransformerLike
  draw?(source: ImageTransformerLike, opts?: { opacity?: number }): ImageTransformerLike
  output(opts: { format: string; quality?: number }): Promise<ImageTransformResultLike>
}

export interface ImagesLike {
  info?(stream: ReadableStream<Uint8Array>): Promise<{ width?: number; height?: number }>
  input(stream: ReadableStream<Uint8Array>): ImageTransformerLike
}

export interface KvPutLike {
  put(key: string, value: ArrayBuffer | Uint8Array, opts?: { metadata?: Record<string, unknown> }): Promise<void>
}

const ENHANCEABLE_SUB_RE = /^[A-Z0-9-]{1,24}\/ph-[A-Za-z0-9-]{4,40}(?:\.feed|\.o[1-4])?$/
const RASTER_CT_RE = /^image\/(?:jpeg|png|webp)$/i

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
const r2 = (v: number): number => Math.round(v * 100) / 100

export function isEnhanceableBoothSub(sub: string): boolean {
  if (!sub || sub.includes('..')) return false
  return ENHANCEABLE_SUB_RE.test(sub)
}

export function isEnhanceableBoothKey(key: string): boolean {
  if (!key || !key.startsWith('booth/')) return false
  return isEnhanceableBoothSub(key.slice('booth/'.length))
}

export function enhancedKeyOf(key: string): string {
  return key + ENHANCE_SUFFIX
}

export function normalizeEnhanceMode(raw: unknown): EnhanceMode {
  if (raw === false) return 'off'
  const s = String(raw || '').trim().toLowerCase()
  return (ENHANCE_MODES as readonly string[]).includes(s) ? (s as EnhanceMode) : 'auto'
}

export function analyzeBoothPhotoPixels(
  decoded: DecodedPng8,
  nativeDims?: { width?: number; height?: number },
): PhotoTelemetry {
  const { width: w, height: h, chans, stride, raw } = decoded
  const total = w * h
  const hist = new Uint32Array(256)
  const lumaBuf = new Float32Array(total)

  let sumLuma = 0
  let sumR = 0
  let sumG = 0
  let clip = 0
  let crush = 0

  for (let y = 0; y < h; y++) {
    const ro = y * (stride + 1) + 1
    const rowIdx = y * w
    for (let x = 0; x < w; x++) {
      const p = ro + x * chans
      const r = raw[p]
      const g = chans >= 3 ? raw[p + 1] : r
      const b = chans >= 3 ? raw[p + 2] : r
      const L = 0.299 * r + 0.587 * g + 0.114 * b
      lumaBuf[rowIdx + x] = L
      hist[clamp(Math.round(L), 0, 255)]++
      sumLuma += L
      sumR += r
      sumG += g
      if (L >= 245) clip++
      if (L <= 16) crush++
    }
  }

  const pct = (q: number): number => {
    if (!total) return 0
    const target = q * total
    let acc = 0
    for (let v = 0; v < 256; v++) {
      acc += hist[v]
      if (acc >= target) return v
    }
    return 255
  }

  const p05 = pct(0.05)
  const p50 = pct(0.50)
  const p95 = pct(0.95)
  const meanLuma = total ? sumLuma / total : 128
  const meanR = total ? sumR / total : 128
  const meanG = total ? sumG / total : 128

  let noiseSum = 0
  let noiseCount = 0
  if (w >= 3 && h >= 3) {
    for (let y = 1; y < h - 1; y++) {
      const row = y * w
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x
        const c = lumaBuf[idx]
        const l = lumaBuf[idx - 1]
        const r = lumaBuf[idx + 1]
        const u = lumaBuf[idx - w]
        const d = lumaBuf[idx + w]
        const maxJump = Math.max(Math.abs(c - l), Math.abs(c - r), Math.abs(c - u), Math.abs(c - d))
        if (maxJump > 28) continue
        noiseSum += Math.abs(4 * c - l - r - u - d) * 0.25
        noiseCount++
      }
    }
  }

  const outW = Number(nativeDims?.width) > 0 ? Math.round(Number(nativeDims!.width)) : w
  const outH = Number(nativeDims?.height) > 0 ? Math.round(Number(nativeDims!.height)) : h

  return {
    width: outW,
    height: outH,
    meanLuma: r2(meanLuma),
    p05,
    p50,
    p95,
    clipPct: total ? Math.round((clip / total) * 10000) / 10000 : 0,
    crushPct: total ? Math.round((crush / total) * 10000) / 10000 : 0,
    dynamicRange: Math.max(0, p95 - p05),
    noiseScore: noiseCount ? r2(noiseSum / noiseCount) : 0,
    warmth: meanG > 1 ? r2(meanR / meanG) : 1,
  }
}

export function classifyPhotoScene(t: PhotoTelemetry): EnhanceScene {
  if (t.p50 > 158) return 'bright'
  if (t.p05 <= 24 && t.p95 >= 232 && t.p50 < 125) return 'high-contrast'
  if (t.clipPct >= 0.08) return 'bright'
  if (t.p50 < 78) return 'very-dark'
  if (t.p50 < 108) return 'dim'
  return 'balanced'
}

export function planAdaptiveEnhance(t: PhotoTelemetry | null, opts?: EnhanceOptions): EnhancePlan {
  const mode = normalizeEnhanceMode(opts?.mode)
  if (mode === 'off') {
    return {
      mode: 'off',
      scene: 'balanced',
      transform: { brightness: 1, contrast: 1, gamma: 1, saturation: 1, sharpen: 0 },
      denoiseOpacity: 0,
      upscale: null,
    }
  }
  if (!t) {
    return {
      mode,
      scene: 'balanced',
      transform: { ...ENHANCE_TRANSFORM },
      denoiseOpacity: 0,
      upscale: null,
    }
  }

  let scene = classifyPhotoScene(t)
  if (mode === 'low-light' && (scene === 'balanced' || scene === 'dim')) scene = 'dim'
  if (mode === 'bright' && scene !== 'very-dark') scene = 'bright'

  const headroom = clamp((248 - t.p95) / 55, 0, 1)
  let gamma = 1.04
  let brightness = 1.01
  let contrast = 1.07
  let saturation = 1.05

  if (scene === 'very-dark') {
    gamma = r2(1.18 + 0.07 * clamp((78 - t.p50) / 40, 0, 1))
    brightness = r2(1.06 + 0.07 * headroom)
    contrast = 1.05
    saturation = 1.08
  } else if (scene === 'dim') {
    gamma = r2(1.09 + 0.07 * clamp((108 - t.p50) / 30, 0, 1))
    brightness = r2(1.03 + 0.05 * headroom)
    contrast = 1.06
    saturation = 1.06
  } else if (scene === 'high-contrast') {
    gamma = r2(1.12 + 0.05 * clamp((125 - t.p50) / 50, 0, 1))
    brightness = r2(0.99 + 0.03 * headroom)
    contrast = 1.03
    saturation = 1.05
  } else if (scene === 'bright') {
    gamma = t.clipPct > 0.12 ? 0.96 : 0.99
    brightness = t.p50 > 175 ? 0.96 : 0.99
    contrast = 1.05
    saturation = 1.03
  } else {
    gamma = 1.04
    brightness = r2(1.01 + 0.03 * headroom)
    contrast = mode === 'studio' ? 1.08 : 1.07
    saturation = mode === 'studio' ? 1.06 : 1.05
  }

  const wantsDenoise =
    t.noiseScore >= 6.5
    || scene === 'very-dark'
    || (scene === 'dim' && t.noiseScore >= 4.5)
    || mode === 'low-light'
  const denoiseOpacity = wantsDenoise
    ? r2(clamp(
      0.14
      + Math.max(0, t.noiseScore - 4) * 0.022
      + (scene === 'very-dark' ? 0.08 : scene === 'dim' ? 0.04 : 0),
      0.16,
      0.36,
    ))
    : 0

  const sharpen = denoiseOpacity >= 0.28 ? 0.85 : denoiseOpacity > 0 ? 1.0 : 1.2

  let upscale: EnhancePlan['upscale'] = null
  if (opts?.allowUpscale !== false && t.width > 0 && t.height > 0) {
    const maxDim = Math.max(t.width, t.height)
    const minDim = Math.min(t.width, t.height)
    if (maxDim >= 240 && maxDim < 1440 && minDim >= 200) {
      const scale = Math.min(1.5, 1600 / maxDim)
      if (scale >= 1.15) {
        upscale = {
          width: Math.round(t.width * scale),
          height: Math.round(t.height * scale),
          scale: r2(scale),
        }
      }
    }
  }

  return {
    mode,
    scene,
    transform: { brightness, contrast, gamma, saturation, sharpen },
    denoiseOpacity,
    upscale,
  }
}

async function probeBoothPhoto(
  images: ImagesLike,
  bytes: Uint8Array | ArrayBuffer,
): Promise<PhotoTelemetry | null> {
  try {
    let nativeW = 0
    let nativeH = 0
    if (typeof images.info === 'function') {
      try {
        const infoStream = new Response(bytes as BodyInit).body
        if (infoStream) {
          const info = await images.info(infoStream)
          nativeW = Number(info?.width) || 0
          nativeH = Number(info?.height) || 0
        }
      } catch { /* fall back to thumbnail dimensions */ }
    }
    const stream = new Response(bytes as BodyInit).body
    if (!stream) return null
    const out = await images
      .input(stream)
      .transform({ width: 96, fit: 'scale-down' })
      .output({ format: 'image/png' })
    const res = out.response()
    if (!res || !res.ok) return null
    const decoded = await decodePng8(new Uint8Array(await res.arrayBuffer()))
    if (!decoded) return null
    return analyzeBoothPhotoPixels(decoded, { width: nativeW, height: nativeH })
  } catch {
    return null
  }
}

export async function enhanceBoothImageDetailed(
  images: ImagesLike | undefined,
  bytes: Uint8Array | ArrayBuffer,
  contentType: string,
  opts?: EnhanceOptions,
): Promise<EnhanceResult | null> {
  if (!images || typeof images.input !== 'function') return null
  if (!contentType || !RASTER_CT_RE.test(contentType)) return null
  const len = bytes.byteLength
  if (!len || len > ENHANCE_MAX_BYTES) return null

  const mode = normalizeEnhanceMode(opts?.mode)
  if (mode === 'off') return null

  const telemetry = await probeBoothPhoto(images, bytes)
  const plan = planAdaptiveEnhance(telemetry, { mode, allowUpscale: opts?.allowUpscale })
  if (plan.mode === 'off') return null

  const runPipeline = async (useUpscale: boolean, useDenoise: boolean): Promise<ArrayBuffer | null> => {
    const stream = new Response(bytes as BodyInit).body
    if (!stream) return null
    let chain = images.input(stream)
    if (useUpscale && plan.upscale) {
      chain = chain.transform({
        width: plan.upscale.width,
        height: plan.upscale.height,
        fit: { mode: 'scale-up', upscale: 'generate' },
      })
    }
    if (useDenoise && plan.denoiseOpacity > 0 && typeof chain.draw === 'function') {
      const smoothStream = new Response(bytes as BodyInit).body
      if (smoothStream) {
        let smooth = images.input(smoothStream)
        if (useUpscale && plan.upscale) {
          smooth = smooth.transform({
            width: plan.upscale.width,
            height: plan.upscale.height,
            fit: 'contain',
          })
        }
        smooth = smooth.transform({ blur: 1 })
        chain = chain.draw(smooth, { opacity: plan.denoiseOpacity })
      }
    }
    const out = await chain
      .transform({ ...plan.transform })
      .output({ format: 'image/jpeg', quality: 90 })
    const res = out.response()
    if (!res || !res.ok) return null
    const buf = await res.arrayBuffer()
    return buf.byteLength > 0 ? buf : null
  }

  const attempts: Array<{ useUpscale: boolean; useDenoise: boolean }> = []
  attempts.push({ useUpscale: !!plan.upscale, useDenoise: plan.denoiseOpacity > 0 })
  if (plan.upscale) attempts.push({ useUpscale: false, useDenoise: plan.denoiseOpacity > 0 })
  if (plan.denoiseOpacity > 0) attempts.push({ useUpscale: false, useDenoise: false })

  for (const a of attempts) {
    try {
      const buffer = await runPipeline(a.useUpscale, a.useDenoise)
      if (buffer) {
        return {
          buffer,
          scene: plan.scene,
          mode: plan.mode,
          denoiseOpacity: a.useDenoise ? plan.denoiseOpacity : 0,
          upscaled: a.useUpscale && !!plan.upscale,
          ...(a.useUpscale && plan.upscale
            ? { width: plan.upscale.width, height: plan.upscale.height }
            : (telemetry ? { width: telemetry.width, height: telemetry.height } : {})),
        }
      }
    } catch { /* fall through to simpler pipeline */ }
  }
  return null
}

export async function enhanceBoothImage(
  images: ImagesLike | undefined,
  bytes: Uint8Array | ArrayBuffer,
  contentType: string,
  opts?: EnhanceOptions,
): Promise<ArrayBuffer | null> {
  const res = await enhanceBoothImageDetailed(images, bytes, contentType, opts)
  return res ? res.buffer : null
}

export async function enhanceAndStoreBoothPhoto(
  env: { IMAGES?: ImagesLike; PHOTOBOOTH_MEDIA?: KvPutLike },
  key: string,
  bytes: Uint8Array | ArrayBuffer,
  contentType: string,
  meta?: Record<string, unknown>,
  opts?: EnhanceOptions,
): Promise<boolean> {
  if (!env?.IMAGES || !env?.PHOTOBOOTH_MEDIA || !isEnhanceableBoothKey(key)) return false
  const res = await enhanceBoothImageDetailed(env.IMAGES, bytes, contentType, opts)
  if (!res) return false
  try {
    await env.PHOTOBOOTH_MEDIA.put(enhancedKeyOf(key), res.buffer, {
      metadata: {
        ...(meta || {}),
        contentType: 'image/jpeg',
        enhanced: true,
        ehVersion: ENHANCE_VERSION,
        scene: res.scene,
        mode: res.mode,
        denoise: res.denoiseOpacity,
        upscaled: res.upscaled,
      },
    })
    return true
  } catch {
    return false
  }
}
