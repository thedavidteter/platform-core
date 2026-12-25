/**
 * connectors/live-room/companion/index.js — Zero-dep Bitfocus Companion v3 module (MIT).
 * Controls Run of Show cues, DMX-God scenes/blackout, Song Appeal queue, Set & Signal Toolbox lower-thirds,
 * and Together Please shutter from a physical Stream Deck / Companion console.
 */

export const COMPANION_ACTIONS = {
  ros_next_cue: {
    name: 'Run of Show: Next Cue',
    method: 'POST',
    path: '/api/cues/next',
  },
  ros_prev_cue: {
    name: 'Run of Show: Previous Cue',
    method: 'POST',
    path: '/api/cues/prev',
  },
  dmx_scene: {
    name: 'DMX-God: Trigger Scene',
    method: 'POST',
    path: '/api/scenes/{sceneId}/trigger',
  },
  dmx_blackout: {
    name: 'DMX-God: Blackout Toggle',
    method: 'POST',
    path: '/api/blackout',
  },
  song_next: {
    name: 'Song Appeal: Advance Queue',
    method: 'POST',
    path: '/api/queue/next',
  },
  booth_shutter: {
    name: 'Together, Please: Fire Shutter',
    method: 'POST',
    path: '/api/v1/remote/shutter',
  },
}

export async function dispatchCompanionAction(actionId, config, options = {}, fetcher = fetch) {
  const spec = COMPANION_ACTIONS[actionId]
  if (!spec) throw new Error(`Unknown Companion action: ${actionId}`)
  const base = String(config.origin || '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(base)) throw new Error('Companion config.origin must be http(s)://')
  const relPath = spec.path.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(String(options[k] ?? '')))
  const headers = { 'Content-Type': 'application/json' }
  if (config.token) headers.Authorization = `Bearer ${config.token}`
  const res = await fetcher(`${base}${relPath}`, {
    method: spec.method,
    headers,
    body: options.body ? JSON.stringify(options.body) : JSON.stringify({ source: 'companion' }),
  })
  return { ok: res.ok, status: res.status, url: `${base}${relPath}` }
}
