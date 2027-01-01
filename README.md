# platform-core

Zero-dependency **MIT** shared platform seam for Cloudflare Workers across all 17 Set & Signal surfaces (`setandsignal`, `comms-engine`, `talent-crm`, `ticketing` / OpenTix, `studio`, `photobooth` / Together Please, `song-appeal`, `ss-toolbox` / Set & Signal Toolbox, `run-of-show`, `logistics`, `box-office`, `partners`, `dmx-god`, `QR-Gen` / QR Studio, `darkroom`, `social-engine`, and `field-media`).

## Modules (`v0.9.0`)

| Module | Export | Purpose |
|---|---|---|
| `src/accounts/` | `./accounts` | Passwordless magic-link sign-in, HS256 JWT sessions, optional OAuth 2.1 + PKCE Hub SSO (`hub_sub`), Stripe & Square subscription billing, fail-closed prod gates, schema renderer |
| `src/org/` | `./org` | Multi-tenant org types, plan limits (`free` / `starter` / `pro`), scoped API key minting (`pk_live_` / `sk_live_` / `dk_live_`), SHA-256 & constant-time compare |
| `src/connect/` | `./connect` | Stripe Connect Standard (fail-closed welded key `sk_live_...\|acct_...`) & Square OAuth URL + token exchange |
| `src/webhooks/` | `./webhooks` | Canonical HMAC-SHA256 webhook signing & verification (`t=<unix>,v1=<hex>`) with replay protection, plus Standard Webhooks re-exports |
| `src/events/` | `./events` | Append-only D1 event log, opaque monotonic cursors, normalized action metadata, SSRF/DoH guard, Standard Webhooks `whsec_` signing (with dual-rotation), and SEP-3415 (`2026-07-28`) helpers |
| `src/domains/` | `./domains` | Custom hostname validation, reserved labels, per-isolate TTL cache, Cloudflare for SaaS API helpers |
| `src/federation/` | `./federation` | Uniform `/_platform/summary`, `/_platform/orgs`, `PATCH /_platform/orgs/:id`, and audited `POST /_platform/orgs/:id/support-session` |
| `src/passkeys/` | `./passkeys` | Zero-dep WebAuthn Passkeys verifier (ES256/RS256, CBOR, clone-counter check, D1 schema) |
| `src/access/` | `./access` | Zero-account expiring/revocable scoped access codes (`door`, `talent`, `venue`, `booth`, `screen`, `printer`, `partner`) |
| `src/oauth/` | `./oauth` | Stateless-client OAuth 2.1 + PKCE server (`mcp`, `platform`, and `signin` scopes) |
| `src/vault/` | `./vault` | Encrypted Connections Vault (AES-256-GCM credentials storage) |
| `src/checkout/` | `./checkout` | Unified multi-line Stripe & Square cart checkouts, Connect fees, `[app:<slug>]` origin tagging, fail-closed webhook normalization, `billing_events` D1 ledger, unified refunds, and `<ss-checkout>` Web Component |
| `src/seo/` | `./seo` | Zero-dep `robots.txt` + `sitemap.xml` (`textResponse` with `nosniff`), canonical/OG/Twitter/JSON-LD (`SoftwareApplication`, `FAQPage`) `<head>` builders, Studio-aligned `1200x630` OG card SVG generator (`buildOgCardSvg`) |
| `src/help/` | `./help` | Accessible `/help` quickstart + `<details>` FAQ + ecosystem connection flow page (`renderHelpPageHtml`) and standardized support footer (`renderSupportFooterHtml` with `hubAttribution: 'full' \| 'subtle' \| 'none'`) |
| `src/ui/` | `./ui` | Shared UI resilience CSS (`UI_RESILIENCE_CSS`), determinate/indeterminate progress bar + `role="alert"` Retry/Support + 3-step FTU HTML helpers, and zero-`innerHTML` browser runtime (`ss-ui.js` / `SS_UI_JS`) |
| `src/mark-place/` | `./mark-place` | Zero-dep smart adaptive watermark placement & WCAG 7:1 contrast engine (`mark-place.ts`), pure ES module twin (`mark-place-esm.js`), and strict-CSP browser Canvas runtime (`ss-mark-place.js` / `window.SSMarkPlace`) |

See [docs/UI_SEO_HELP.md](docs/UI_SEO_HELP.md) for the v0.7.0 rollout guide, OG card PNG workflow, and ecosystem naming conventions, and [docs/ECOSYSTEM_ROADMAP.md](docs/ECOSYSTEM_ROADMAP.md) for the storage audit.

## Vendoring & Drift Check (`--ts` vs JS)

Consumers vendor **either** raw TypeScript sources (`--ts`) **or** compiled JS + `.d.ts` (default):

```bash
# TypeScript Workers (--ts): setandsignal, comms-engine, talent-crm, ticketing, studio, partners, QR-Gen, darkroom
node scripts/build.mjs --ts --out ../ticketing/src/platform-core
node scripts/build.mjs --ts --check --out ../ticketing/src/platform-core

# JavaScript Workers (compiled dist): photobooth, song-appeal, ss-toolbox, run-of-show, logistics, box-office, dmx-god, social-engine, field-media
node scripts/build.mjs --out ../song-appeal/src/platform-core
node scripts/build.mjs --check --out ../song-appeal/src/platform-core

# Selective vendoring (auto-resolves cross-module deps, prunes index.ts/js, writes PLATFORM_CORE_MODULES):
node scripts/build.mjs --modules accounts,checkout,federation,help,mark-place,org,seo,ui,vault,webhooks --out ../field-media/src/platform-core
node scripts/build.mjs --check --out ../field-media/src/platform-core
```

Both `--ts` and JS modes copy `ui/ss-ui.js`, `checkout/embed/ss-checkout.js`, `mark-place/mark-place-esm.js`, and `mark-place/ss-mark-place.js` verbatim alongside `PLATFORM_CORE_VERSION`.

## Studio-Backed OG PNG Cards (`og-cards/`)

Generate `1200x630` PNG OG cards and compact `.ts` / `.js` base64 response modules (`OG_CARD_PNG_BASE64`, `decodeOgCardPng()`, `ogCardPngResponse()`) for all 17 surfaces using `studio/svg/text.mjs`, bundled Studio fonts, and `studio/svg/vendor/resvg/` WASM:

```bash
node --experimental-strip-types scripts/generate-og-cards.mjs
```

Generated assets live in `og-cards/` (outside `dist/` so `npm run check` keeps `dist/` clean). Copy `<surface>.png` into static assets or import `<surface>.ts` / `<surface>.js` in your Worker to serve `GET /og-card.png` (`200 image/png`).

## Development & Verification

```bash
npm run build   # compile dist/
npm test        # run unit, ES2020 tsc, ss-ui.js, and og-cards tests
npm run check   # verify dist/ matches src/
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/WORKSPACE_MAP.md](docs/WORKSPACE_MAP.md) for fleet tenancy, federation, and workspace boundaries.

## License

MIT
