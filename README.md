# platform-core

Zero-dependency **MIT** shared platform seam for Cloudflare Workers across the fleet (`ticketing` / OpenTix, `song-appeal`, `photobooth`, `ss-toolbox`, and future apps).

## Modules

| Module | Export | Purpose |
|---|---|---|
| `src/accounts/` | `./accounts` | Passwordless magic-link sign-in, HS256 JWT sessions, optional OAuth 2.1 + PKCE Hub SSO (`hub_sub`), Stripe & Square subscription billing, fail-closed prod gates, schema renderer |
| `src/org/` | `./org` | Multi-tenant org types, plan limits (`free` / `starter` / `pro`), scoped API key minting (`pk_live_` / `sk_live_` / `dk_live_`), SHA-256 & constant-time compare |
| `src/connect/` | `./connect` | Stripe Connect Standard (fail-closed welded key `sk_live_...|acct_...`) & Square OAuth URL + token exchange |
| `src/webhooks/` | `./webhooks` | Canonical HMAC-SHA256 webhook signing & verification (`t=<unix>,v1=<hex>`) with replay protection |
| `src/domains/` | `./domains` | Custom hostname validation, reserved labels, per-isolate TTL cache, Cloudflare for SaaS API helpers |
| `src/federation/` | `./federation` | Uniform `/_platform/summary`, `/_platform/orgs`, `PATCH /_platform/orgs/:id`, and audited `POST /_platform/orgs/:id/support-session` |
| `src/passkeys/` | `./passkeys` | Zero-dep WebAuthn Passkeys verifier (ES256/RS256, CBOR, clone-counter check, D1 schema) |
| `src/access/` | `./access` | Zero-account expiring/revocable scoped access codes (`door`, `talent`, `venue`, `booth`, `screen`, `printer`, `partner`) |
| `src/oauth/` | `./oauth` | Stateless-client OAuth 2.1 + PKCE server (`mcp`, `platform`, and `signin` scopes) |
| `src/vault/` | `./vault` | Encrypted Connections Vault (AES-256-GCM credentials storage) |
| `src/checkout/` | `./checkout` | Unified multi-line Stripe & Square cart checkouts, Connect fees, `[app:<slug>]` origin tagging, fail-closed webhook normalization, `billing_events` D1 ledger + Pillar 5 30d summary, unified refunds, and `<ss-checkout>` Web Component |

See [docs/ECOSYSTEM_ROADMAP.md](docs/ECOSYSTEM_ROADMAP.md) for the 12-repo storage audit and strangler-fig migration plan.

## Vendoring & Drift Check

```bash
# Vendor TypeScript sources + PLATFORM_CORE_VERSION stamp into a consumer Worker
node scripts/build.mjs --ts --out ../ticketing/src/platform-core

# Verify zero drift
node scripts/build.mjs --ts --check --out ../ticketing/src/platform-core
```

## Vendoring `v0.5.0` Rollout Guide

```bash
# Vendor TypeScript sources + ss-checkout.js + PLATFORM_CORE_VERSION stamp
node scripts/build.mjs --ts --out ../field-media/src/platform-core
node scripts/build.mjs --ts --out ../social-engine/src/platform-core
node scripts/build.mjs --ts --out ../ticketing/src/platform-core
node scripts/build.mjs --ts --out ../box-office/worker/src/platform-core

# Verify zero drift
node scripts/build.mjs --ts --check --out ../ticketing/src/platform-core
```

1. Run `BILLING_EVENTS_SQL` (or `ensureBillingEventsTable(db)`) as an additive migration in each consumer D1 database.
2. Switch subscription webhooks to `syncOrgSubscriptionPlan()` and expose `computeBillingSummary30d(db)` from `/_platform/summary`.
3. Mount `POST /api/checkout` calling `createCartCheckout()` with the app's `appSlug` (e.g. `field-media`, `social-engine`, `opentix`, `box-office`), then drop `<ss-checkout>` onto Show-Night QR Merch or Local Retail Pickup pages.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the locked fleet tenancy & federation decisions.

## License

MIT
