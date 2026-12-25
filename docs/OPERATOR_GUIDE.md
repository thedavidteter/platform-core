# platform-core Operator Guide

`platform-core` is the zero-dependency MIT seam shared by all Set & Signal Workers. Never edit a vendored copy inside a consumer repo — change code here first, verify, and re-vendor.

## 1. Local Verification

```bash
npm run build      # compiles src/ → dist/ + PLATFORM_CORE_VERSION stamp
npm test           # runs unit, ES2020 tsc, ss-ui.js, og-cards, and handoff schema tests
npm run check      # fails if dist/ drifts from src/
npx tsc --noEmit   # strict ES2022 type check across src/**/*.ts
```

## 2. Vendoring Into Consumer Repos

TypeScript consumers (`setandsignal`, `ticketing`, `studio`, `partners`, `QR-Gen`, `darkroom`, `bench-ops`):

```bash
node scripts/build.mjs --ts --out ../<repo>/src/platform-core
node scripts/build.mjs --ts --check --out ../<repo>/src/platform-core
```

JavaScript consumers (`photobooth`, `song-appeal`, `ss-toolbox`, `run-of-show`, `logistics`, `box-office`, `dmx-god`, `social-engine`, `field-media`):

```bash
node scripts/build.mjs --out ../<repo>/src/platform-core
node scripts/build.mjs --check --out ../<repo>/src/platform-core
```

## 3. Emitting a Cross-App Handoff Event

```ts
import { buildHandoffEvent, D1EventLogStore } from './platform-core/index.ts'

const input = buildHandoffEvent('photobooth.session.captured', {
  eventId: 'evt_pb_01',
  entityId: 'sess_42',
  summary: 'Roam capture completed at Main Room',
  deepLink: 'https://togetherplease.setandsignal.com/e/ABCD',
  payload: {
    org_slug: 'setandsignal',
    event_id: 'night_12',
    session_id: 'sess_42',
    capture_mode: 'roam',
    media_url: 'https://togetherplease.setandsignal.com/m/sess_42.jpg',
    opt_in_count: 2,
  },
})

await eventStore.append(tenant, input)
```

Use `validateHandoffPayload(type, payload)` when receiving an event from another Worker or webhook so malformed payloads fail clearly before mutating state.

## 4. Federation & Secret Hygiene

- Every consumer exposes `/_platform/summary`, `/_platform/orgs`, and `PATCH /_platform/orgs/:id` behind `handlePlatformFederation()`.
- Auth fails **closed** (`401`) when `PLATFORM_ADMIN_TOKEN` (or fallback `ADMIN_TOKEN`) is missing or does not match via constant-time comparison.
- Never print, commit, or overwrite `PLATFORM_ADMIN_TOKEN`, `ADMIN_TOKEN`, Stripe, Square, or Twilio secrets.
- Audited support sessions (`POST /_platform/orgs/:id/support-session`) require a non-empty `reason` and log to `<prefix>support_log`.

## 5. Adding a New Handoff Event Safely

1. Add the event type to `HANDOFF_EVENT_TYPES` and its descriptor to `HANDOFF_EVENT_DESCRIPTORS` in `src/events/handoff-schemas.ts`.
2. Add the directed edge(s) to `HANDOFF_FLYWHEEL_EDGES` with `attributionCarryForward` including `org_slug`.
3. Only reference allowlisted MCP tools in `HANDOFF_SUGGESTED_TOOLS`.
4. Add validation and round-trip tests in `test/handoff-schemas.test.ts`.
5. Run `npm run build && npm test && npm run check && npx tsc --noEmit`.
