#!/usr/bin/env node
/**
 * connectors/live-room/osc-bridge/osc-bridge.mjs — Pure-Node OSC 1.0 UDP bridge (MIT).
 * Zero external dependencies (`node:dgram`). Bridges QLab / Ableton / MA / ChamSys OSC packets
 * straight into Run of Show, DMX-God, Song Appeal, and Together Please HTTP endpoints.
 */
import dgram from 'node:dgram'

function pad4(n) {
  return (4 - (n % 4)) % 4
}

export function encodeOscString(str) {
  const raw = Buffer.from(String(str) + '\0', 'utf8')
  const pad = pad4(raw.length)
  return pad ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw
}

/** Encode a minimal OSC 1.0 message supporting string, int32, and float32 arguments. */
export function encodeOscMessage(address, args = []) {
  const addrBuf = encodeOscString(address)
  let tags = ','
  const parts = []
  for (const arg of args) {
    if (typeof arg === 'number') {
      if (Number.isInteger(arg)) {
        tags += 'i'
        const b = Buffer.alloc(4)
        b.writeInt32BE(arg, 0)
        parts.push(b)
      } else {
        tags += 'f'
        const b = Buffer.alloc(4)
        b.writeFloatBE(arg, 0)
        parts.push(b)
      }
    } else {
      tags += 's'
      parts.push(encodeOscString(String(arg)))
    }
  }
  return Buffer.concat([addrBuf, encodeOscString(tags), ...parts])
}

function readOscString(buf, offset) {
  const end = buf.indexOf(0, offset)
  if (end === -1) throw new Error('Malformed OSC string: missing null terminator')
  const value = buf.toString('utf8', offset, end)
  const next = end + 1 + pad4(end + 1)
  return { value, next }
}

/** Decode an OSC 1.0 binary message into `{ address, args }`. */
export function decodeOscMessage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) throw new Error('Invalid OSC packet')
  const addr = readOscString(buf, 0)
  if (!addr.value.startsWith('/')) throw new Error('OSC address must start with /')
  let offset = addr.next
  if (offset >= buf.length || buf[offset] !== 0x2c) {
    return { address: addr.value, args: [] }
  }
  const typeTag = readOscString(buf, offset)
  offset = typeTag.next
  const args = []
  for (let i = 1; i < typeTag.value.length; i++) {
    const tag = typeTag.value[i]
    if (tag === 'i') {
      args.push(buf.readInt32BE(offset))
      offset += 4
    } else if (tag === 'f') {
      args.push(buf.readFloatBE(offset))
      offset += 4
    } else if (tag === 's') {
      const s = readOscString(buf, offset)
      args.push(s.value)
      offset = s.next
    }
  }
  return { address: addr.value, args }
}

/** Map an incoming OSC address to a live-room HTTP route descriptor. */
export function resolveOscRoute(address, targets = {}) {
  if (address === '/ros/next') return { target: 'run-of-show', url: `${targets.ros || 'https://runofshow.setandsignal.com'}/api/cues/next`, method: 'POST' }
  if (address === '/ros/prev') return { target: 'run-of-show', url: `${targets.ros || 'https://runofshow.setandsignal.com'}/api/cues/prev`, method: 'POST' }
  if (address === '/dmx/blackout') return { target: 'dmx-god', url: `${targets.dmx || 'https://dmx.setandsignal.com'}/api/blackout`, method: 'POST' }
  if (address.startsWith('/dmx/scene/')) {
    const id = encodeURIComponent(address.slice('/dmx/scene/'.length))
    return { target: 'dmx-god', url: `${targets.dmx || 'https://dmx.setandsignal.com'}/api/scenes/${id}/trigger`, method: 'POST' }
  }
  if (address === '/song/next') return { target: 'song-appeal', url: `${targets.song || 'https://songappeal.setandsignal.com'}/api/queue/next`, method: 'POST' }
  if (address === '/booth/shutter') return { target: 'photobooth', url: `${targets.booth || 'https://togetherplease.setandsignal.com'}/api/v1/remote/shutter`, method: 'POST' }
  return null
}

/** Start a local UDP listener (`osc-bridge.mjs --port 9000 --dry-run`). */
export function startOscBridge({ port = 9000, dryRun = false, token = '', targets = {} } = {}) {
  const socket = dgram.createSocket('udp4')
  socket.on('message', async (msg) => {
    try {
      const parsed = decodeOscMessage(msg)
      const route = resolveOscRoute(parsed.address, targets)
      if (!route) return
      if (dryRun) {
        console.log('[osc-dry-run]', parsed.address, '->', route.method, route.url, parsed.args)
        return
      }
      const headers = { 'Content-Type': 'application/json' }
      if (token) headers.Authorization = `Bearer ${token}`
      await fetch(route.url, { method: route.method, headers, body: JSON.stringify({ args: parsed.args }) })
    } catch (err) {
      console.error('[osc-error]', err.message)
    }
  })
  socket.bind(port)
  return socket
}
