# Ecosystem Moat & Cross-App Handoff Architecture

`platform-core` turns 20 independent Cloudflare Workers into a single **compounding operating system** where every event, capture, graphic, clip, QR code, and ticket order feeds the next app automatically — without merging D1 databases or creating single-vendor lock-in.

## Why Competitors Cannot Easily Replicate This

Standalone SaaS tools optimize one silo and break attribution at every copy/paste boundary:

| Silo | Standalone Tool Tax | Set & Signal Connected Moat (`platform-core`) |
| --- | --- | --- |
| Identity & Tenancy | Separate logins, billing seats, and org tables per vendor | Shared magic-link/Passkey/Hub SSO (`hub_sub`), scoped `pk_live_`/`sk_live_` keys, and uniform `/_platform/*` federation |
| Photobooth → Design → Video | Manual Dropbox export from Fiesta/LumaBooth into Canva into CapCut | `photobooth.session.captured` → `studio.template.exported` / `studio.asset.rendered` → `clips.highlight.rendered` carrying `org_slug` & `event_id` |
| Social → Ticketing Attribution | Bitly guesses + broken Meta pixel attribution | `social.post.published` & `qr.scan.attributed` carry UTM and event tags directly into `opentix.order.completed` & `partner.referral.converted` |
| Audience Capture | Opt-ins stranded inside booth or CSV downloads | `photobooth.guest.opted_in` & `social.subscriber.confirmed` propagate SHA-256 `contact_hash` + explicit consent timestamp to CRM & Comms |
| Live Event Delivery | One-off webhooks with no replay guard or agent safety | SEP-3415 (`2026-07-28`) event log, Standard Webhooks (`whsec_`) dual-secret rotation, SSRF/DoH guard, and allowlisted `suggested_next_tool` |
| Marginal Cost Structure | Per-seat SaaS fees + runaway AI/SMS bills | Zero-dependency Workers/D1 architecture with `$0` Free-tier cost locks and fail-closed auth (`PLATFORM_ADMIN_TOKEN`) |

## The Flywheel (`HANDOFF_FLYWHEEL_EDGES`)

```text
Together, Please (Photobooth)
   ├─ photobooth.session.captured ──► OpenStudio (frames/posters)
   │                              ──► Clips (9:16 recap reels)
   └─ photobooth.guest.opted_in   ──► CRM / Social Engine (double opt-in)
                                          │
OpenStudio                                │
   ├─ studio.template.exported ──► Together, Please (2×6 & 4×6 overlays)
   └─ studio.asset.rendered    ──► Social Engine (approved graphics)
                                          │
Clips                                     │
   └─ clips.highlight.rendered ──► Social Engine (9:16 Reels/Stories)
                                          │
Social Engine & QR-Gen                    ▼
   ├─ social.post.published    ──► OpenTix (UTM-attributed ticket demand)
   ├─ qr.scan.attributed       ──► OpenTix / Photobooth / Bench Ops
   └─ social.subscriber.confirmed ► CRM / Comms Engine
                                          │
OpenTix                                   ▼
   ├─ opentix.order.completed  ──► CRM / Bench Ops (realized P&L & velocity)
   ├─ opentix.checkin.scanned  ──► CRM / Set & Signal Toolbox / Photobooth
   └─ partner.referral.converted ► Partners & Bench Ops (commission ledger)
```

## Canonical Contract (`src/events/handoff-schemas.ts`)

- **Schema version:** `HANDOFF_SCHEMA_VERSION = '1.0.0'`
- **Additive by design:** Consumers must ignore unknown extra payload fields so upstream apps can evolve without breaking older subscribers.
- **Privacy-safe dedupe:** Guest/buyer events carry `contact_hash` / `buyer_hash` (SHA-256 of normalized email/phone) rather than raw PII in fan-out logs.
- **Security invariants:**
  - `suggested_next_tool` is strictly validated against the static `HANDOFF_SUGGESTED_TOOLS` allowlist inside `buildHandoffEvent()`.
  - `safe_to_auto_run` is declared on the descriptor itself — never trusted from incoming payload JSON.
  - Webhook delivery reuses `deliverStandardWebhook()` (256 KiB cap, SSRF + DoH validation, `redirect: 'manual'`, terminal stop on `410`/`413`).
