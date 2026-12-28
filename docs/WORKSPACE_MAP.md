# Canonical Workspace Map — Hounds & Houses + Set & Signal

**Root folder:** `/Users/thedavidteter/Documents/S&S Antigravity/`  
**Updated:** 2026-12-26

Every active Hounds & Houses, Set & Signal, and shared-core repo lives side by side in this single workspace so edits never land in the wrong copy and shared cores are always updated **upstream first**.

---

## 1. Shared Cores (edit here FIRST, then re-vendor)

| Folder | Repo | Version / Role | How Consumers Sync |
| --- | --- | --- | --- |
| `platform-core/` | `thedavidteter/platform-core` | `0.9.0` — Accounts, Hub SSO, orgs, API keys, vault, webhooks, federation, checkout (`src/checkout/`), comms urgency policy (`src/comms/`), SEO/OG (`src/seo/`), Help (`src/help/`), UI resilience (`src/ui/`), OG PNGs (`og-cards/`) | `node ../platform-core/scripts/build.mjs [--ts] --out <dest>` |
| `growth-core/` | `thedavidteter/growth-core` | `0.1.0` — Strategy compiler, beyond-CTR outcome metrics, weekly sellout retro | Vendored via `growth-core/scripts/vendor.mjs` |
| `scan-sdk/` | `thedavidteter/scan-sdk` | `0.3.0` — Zero-dep AR room scanner, multi-scan wall-cell fusion, venue seating SDK | `scan-sdk/scripts/vendor.sh <target>` + `MANIFEST.sha256` |

> Never edit vendored copies in place (`src/platform-core/`, `public/scan-sdk/`, etc.). Fix upstream, verify, then re-vendor.

---

## 2. Marketing & Creative Engine

| Folder | Repo | Worker / Origin | Responsibility |
| --- | --- | --- | --- |
| `social-engine/` | `thedavidteter/social-engine` | `social.setandsignal.com` | Canonical multi-tenant **marketing engine**: organic Meta publishing (zero ads — feed, albums, **reels**), double opt-in newsletters, and **video reel orchestration** (`src/clips.js`) for H&H, GEM, TYS, Set & Signal, and external orgs |
| `clips/` | `thedavidteter/clips` | `clips.setandsignal.com` (`clips-renderer`) | Stateless **heavy-compute video renderer** (`resvg` + `ffmpeg` + ONNX vision models) called by `social-engine` (`POST /v1/jobs`) and `setandsignal` (`CLIPS` DO binding) |
| `studio/` | `thedavidteter/studio` | `studio.setandsignal.com` | OpenStudio poster/SVG renderer, template library, and marketplace |
| `darkroom/` | `thedavidteter/darkroom` | `darkroom.setandsignal.com` | Event photo culling, ranking, proofing, and fast gallery delivery |

---

## 3. Operations, Booking & Delivery

| Folder | Repo | Worker / Origin | Responsibility |
| --- | --- | --- | --- |
| `field-media/` | `thedavidteter/field-media` | `fieldmedia.setandsignal.com` | Multi-tenant service booking, NOAA solar/twilight scheduling, travel math, credit ledger, 6-step delivery portal, strictly unbranded MLS view |
| `ticketing/` | `thedavidteter/ticketing` | `tickets.setandsignal.com` | OpenTix headless ticketing engine |
| `box-office/` | `thedavidteter/box-office` | `boxoffice.setandsignal.com` | Retail counters, ticket stock, will-call, settlements |
| `photobooth/` | `thedavidteter/photobooth` | `togetherplease.setandsignal.com` | Together, Please iPad/phone booth & galleries |
| `song-appeal/` | `thedavidteter/song-appeal` | `songappeal.setandsignal.com` | Song requests, karaoke, silent disco, `/glow` cues |
| `ss-toolbox/` | `thedavidteter/ss-toolbox` | `toolbox.setandsignal.com` | Live captions, room displays, trivia, interactive games |
| `run-of-show/` | `thedavidteter/run-of-show` | `runofshow.setandsignal.com` | Shared timelines & crew cues |
| `logistics/` | `thedavidteter/logistics` | `layout.setandsignal.com` | Floor/table/gear layout mapping |
| `partners/` | `thedavidteter/partners` | `partners.setandsignal.com` | Sponsor & promoter portals |
| `dmx-god/` | `thedavidteter/dmx-god` | `dmx.setandsignal.com` | Stage lighting cues & show rooms |
| `QR-Gen/` | `thedavidteter/QR-Gen` | `qr.setandsignal.com` | Batch printable QR labels |

---

## 4. Control Plane & Brand Hosts

| Folder | Repo | Origin / Role | Notes |
| --- | --- | --- | --- |
| `bench-ops/` | `thedavidteter/bench-ops` | `bench.setandsignal.com` (live) | Cross-fleet telemetry, quoting, SaaS billing rollups, MCP |
| `stateman/` | `thedavidteter/stateman` | `stateman.setandsignal.com` (live) | Static website builder, environments/versioning, custom-domain edge host |
| `indie-webring/` | `thedavidteter/indie-webring` | `webring.teter.rocks` (live) | Indie webring directory & badge service |
| `setandsignal/` | `thedavidteter/setandsignal` | `setandsignal.com` (+ `comms-engine`, `talent-crm`) | Set & Signal Hub, Console, federation client |
| `ss-mcp/` | `thedavidteter/ss-mcp` | `mcp.setandsignal.com` | MCP remote front door for Set & Signal |
| `teter-hnh-gem-tys-web/` | `thedavidteter/teter-hnh-gem-tys-web` | `houndsandhousesmedia.com`, `greyteventmedia.com`, `765treatyourselfie.com` | Brand sites + `photo-engine/` + `floorplan/` research *(do NOT duplicate app features here)* |
| `mobile/` | `thedavidteter/mobile` | Phone app shell | Thin native adapters (ArScan, MediaImport, Cast) |

---

## 5. Where Does New Code Go?

- **Auth, orgs, API keys, vault, webhooks, federation, checkout, `<ss-checkout>`, comms urgency policy (`src/comms/`)** → `platform-core/`
- **Booking, scheduling, twilight math, invoicing, paywalled/MLS delivery** → `field-media/`
- **Organic social posts, newsletters, reel queues, Meta publishing** → `social-engine/`
- **Video templates, motion graphics, `resvg`/`ffmpeg`/ONNX rendering** → `clips/`
- **Posters, SVG templates, marketplace, hand-drawn layers** → `studio/`
- **AR scanning, wall-cell fusion, venue seating** → `scan-sdk/`
- **Strategy compiler, sellout pacing, weekly retro metrics** → `growth-core/`
- **Brand copy, landing pages, H&H `photo-engine/` / `floorplan/` ML research** → `teter-hnh-gem-tys-web/`
- **Cross-app telemetry / operator quotes** → `bench-ops/`

---

## 6. Quick Drift Check Across `platform-core` Consumers

```bash
cd "/Users/thedavidteter/Documents/S&S Antigravity/platform-core"
node scripts/build.mjs --check --out ../field-media/src/platform-core
node scripts/build.mjs --check --out ../social-engine/src/platform-core
```
