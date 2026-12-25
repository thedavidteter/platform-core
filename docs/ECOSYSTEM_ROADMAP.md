# Ecosystem Storage Audit & Platform Convergence Roadmap

Written 2026-12-22 from a direct schema audit of all 12 active repos in the fleet.

> **TL;DR:** The JSON-blob debt is **concentrated in `setandsignal` alone**, not the rest of the ecosystem. The four standalone cloud apps (`ticketing`, `song-appeal`, `photobooth`, `ss-toolbox`) are already normalized D1 SQL databases. The remaining six repos are intentionally DB-less, local-first, or stateless.

---

## 1. Factual Storage Audit (All 12 Repos)

| Repo | Storage Model | Current Footprint | Verdict |
|---|---|---|---|
| **`platform-core`** | Pure SQL schema renderers (MIT) | `accounts`, `passkeys`, `access_codes`, `support_log` | Canonical shared seam |
| **`ticketing` (OpenTix)** | Normalized D1 + DO holds | 13 tables + `InventoryHoldDO` (+ `0003` adds passkeys/access_codes/support_log) | Clean SQL |
| **`song-appeal`** | Normalized D1 | 15 tables (`songappeal_accounts`, `events`, `requests`, `library_tracks`, `crates`, `karaoke_*`, `glow_sessions`, …) | Clean SQL — swap local `src/accounts/` for `platform-core` |
| **`photobooth` (Together, Please)** | Normalized D1 | 30+ tables (`operators`, `events`, `sessions`, `people`, `bookings`, `invoices`, `payments`, `access_codes`, `guests`, …) | Clean SQL — consolidate `cloud/src/accounts.js` onto `platform-core` |
| **`ss-toolbox` (Set & Signal Toolbox)** | Normalized D1 | 17 tables (`users`, `magic_links`, `sessions`, `saved_events`, `user_secrets`, `song_keys`, `trivia_*`, `quip_*`, `usage_*`) | Clean SQL — keep offline `local` tier, adopt `platform-core` for cloud auth |
| **`dmx-god`** | Per-room Durable Object | `ShowRoom` DO (`show`, `roomToken`) | Intentionally DO-backed |
| **`studio`** | Stateless SVG renderer + host/R2 | No DB | Intentionally DB-less (add optional cloud project storage only if standalone SaaS demands it) |
| **`run-of-show`** | Browser `localStorage` + host bridge | No DB | Intentionally offline-first |
| **`logistics`** | Vendored UI + host bridge | No DB yet | Needs standalone D1 seat-map API for OpenTix v2 (`seat_map_ref`) |
| **`clips`** | Stateless container + DO history + R2 | No D1 | Intentionally stateless |
| **`ss-mcp`** | Stateless MCP proxy | No DB | Intentionally stateless — add `/_platform/*` federation tools |
| **`setandsignal`** | **Mixed: `state_kv` JSON blobs + partial SQL** | **205 `ss_*` JSON keys** inside `state_kv`, beside real tables (`stripe_payments`, `ledger_entries`, `ticket_trail`, `tenants`, `app_secrets`, `media*`, `tiktok_handoffs`) and dormant legacy `001`–`003` tables | **Only repo needing strangler-fig data migration** |

---

## 2. Four-Wave Strangler-Fig Migration Plan for `setandsignal`

No big-bang rewrite. Move one bounded family at a time while keeping `state_kv` reads/writes working during dual-write:

1. **Wave 1 — Identity & Auth Core**
   - Deduplicate `webauthn.ts` and `mcp-oauth.ts` onto vendored `platform-core`.
   - Migrate `ss_operators`, `ss_access`, `ss_pats`, `ss_passkeys`, and `ss_support_log` to indexed D1 tables (`*_accounts`/`operators`, `access_codes`, `pats`, `passkeys`, `support_log`) behind thin adapters.
   - Prerequisite: `auth_min_iat` and tenant-stamped JWT claims remain unchanged during cutover.

2. **Wave 2 — Events, Venues, Pricing & Ticketing**
   - Immediate win (zero checkout risk): `/around` consumes OpenTix `/v1/syndication/network.rss`.
   - Once OpenTix v2 ships assigned seating (`logistics` `seat_map_ref`), flex passes, and retail box office parity, cut `setandsignal` over as **OpenTix Tenant #1**.
   - Dual-write/reconcile `ss_ledger` against OpenTix `orders`/`tickets` during transition, then retire duplicate checkout code.

3. **Wave 3 — Audience CRM, Talent Roster & Social Queue**
   - Adopt [`thedavidteter/social-engine`](https://github.com/thedavidteter/social-engine) (`v0.1.0`, `GET /api/contract` `0.1`, `/console?embed=console`) to replace `ss_subscribers` and `ss_social` JSON blobs via strangler-fig dual-write → cutover authenticated by `org_api_keys` `sk_live_` key or Cloudflare Service Binding.
   - Move `ss_talent_people` and `ss_venue_contacts` from full-blob JSON documents to indexed SQL tables so pagination, dedupe, and scheduled queries stop loading megabytes per tick.

4. **Wave 4 — Infrastructure Hygiene**
   - Split staging D1 from production D1 (`wrangler.toml`).
   - Wire Cloudflare for SaaS Custom Hostnames alongside `*.setandsignal.com`.
   - Retire dormant legacy `001`–`003` schema tables (`sessions`, `events`, `users`, `access_codes`, `session_tokens`, `participants`) once Waves 1–3 complete.

---

## 3. Standalone Ecosystem Bricks on `platform-core` v0.3.0

All reusable bricks run independently OR embedded in Set & Signal via `GET /api/contract` (`0.1`) + `?embed=console` + `/_platform/*` fleet federation:

| Brick / Repo | Version | Model | Role |
|---|---|---|---|
| `thedavidteter/social-engine` | `0.1.0` | contract (`0.1`) | Multi-tenant organic Meta publisher (zero ads, `facebook_album`, AES-GCM tokens) + double opt-in newsletter (Wave 3 target for `ss_subscribers` & `ss_social`) |
| `thedavidteter/field-media` | `0.1.0` | contract (`0.1`) | Multi-tenant service booking, NOAA solar/twilight scheduling, travel math, credit ledger, 6-step paywalled delivery portal & unbranded MLS view |
| `thedavidteter/scan-sdk` | `0.3.0` | vendored (`MANIFEST.sha256`) | Standalone AR room scanner + multi-scan wall-cell fusion (`fuseFloorMaps()`, `alignWallMaps()`) + Layout v1 / `hh.venue.pack/1` |
| `thedavidteter/studio` (OpenStudio) | `0.2.0` | contract (`0.1`) | Standalone designer, `studio.template/2` blueprints, PSD/IDML/ORA/SVG layered exchange, Marketplace API, hand-drawn squiggle/corpse engine (`/?embed=console`) |

---

## 3. Cross-Repo Convergence Matrix (`platform-core` v0.2)

`platform-core` v0.2 unifies the best primitives from both `setandsignal` and OpenTix:

| Capability | Module | Adopted by |
|---|---|---|
| Magic-link auth, HS256 JWT, Hub SSO (`hub_sub`), Stripe/Square billing | `src/accounts/` | `ticketing`, `song-appeal`, `photobooth`, `ss-toolbox` |
| Instant break-glass revocation (`auth_min_iat`, fail-open on KV blip) | `src/accounts/auth.ts` | All Workers |
| Zero-dep WebAuthn Passkeys (ES256/RS256, clone counter) | `src/passkeys/webauthn.ts` | `ticketing`, `setandsignal`, `song-appeal`, `photobooth`, `ss-toolbox` |
| Zero-account Scoped Access Codes (`door`, `talent`, `venue`, `booth`, `screen`, `printer`, `partner`) | `src/access/access-codes.ts` | `ticketing`, `setandsignal`, `photobooth`, `song-appeal`, `ss-toolbox` |
| Stateless-client OAuth 2.1 + PKCE Server (`mcp`, `signin`, `platform` scopes) | `src/oauth/oauth-server.ts` | `setandsignal`, `ticketing`, `photobooth`, `song-appeal` |
| Custom Hostnames (Cloudflare for SaaS) | `src/domains/custom-hostname.ts` | `ticketing`, `setandsignal` |
| Federation & Audited Support Sessions (`/_platform/*` + `support_log`) | `src/federation/platform-contract.ts` | All standalone Workers → read by `setandsignal /platform` & `ss-mcp` |
