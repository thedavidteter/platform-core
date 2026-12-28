# Fleet Platform & Tenancy Architecture

Locked decisions governing how standalone Workers and the central Hub operate together:

1. **Identity & Control Plane:** `setandsignal.com` acts as the Phase 1 Identity (`OAuth 2.1 + PKCE`, `scope=signin`, canonical `hub_sub`) and `/platform` Hub. Standalone apps stay neutral on their own domains with optional Hub SSO so self-hosters need zero Hub dependency.
2. **Hybrid Funnel:** Standalone apps (OpenTix, Together Please, Song Appeal, Toolbox) are the public wedge & WordPress/embed play; Hub Rooms (`<slug>.setandsignal.com`) are the invite-only / Pro full producer console.
3. **Person-Centric Linking:** Standalone apps own local orgs/workspaces (`owner_account_id`) with an optional `hub_room_slug` link for hosted users whose Hub SSO claim includes a room.
4. **Shared Seam Packaging:** This repo (`platform-core`, MIT) consolidates human accounts/SSO/billing (`src/accounts/`) and orgs/Connect/webhooks/domains/federation (`src/org/`, `src/connect/`, `src/webhooks/`, `src/domains/`, `src/federation/`). Consumers vendor a stamped copy checked via `scripts/build.mjs --ts --check`.
5. **Dual Payment Processors:** Both **Stripe** (Billing + Connect Standard) and **Square** (Subscriptions + OAuth) are first-class from day 1.
6. **All-In Pricing:** Zero buyer junk fees. Standalone apps offer flat monthly Free / Starter / Pro plans; Hub Rooms offer producer bundles that unlock standalone Pro entitlements via Hub SSO.
7. **Domains & Isolation:** Staging D1 stays separate from prod. Cloudflare for SaaS (Custom Hostnames) enables Pro orgs to point `tickets.theirvenue.com` directly at their workspace.
8. **Two-Tier Syndication Trust:** Every public org gets its own RSS/JSON-LD feed immediately. Inclusion in global/regional discovery feeds requires either a connected Stripe/Square payout account **or** explicit verification via `/_platform/orgs/:id` (with a mute override).
9. **Federation Without Merging DBs:** Every standalone Worker exposes `/_platform/summary`, `/_platform/orgs`, and `PATCH /_platform/orgs/:id` (authenticated via `PLATFORM_ADMIN_TOKEN || ADMIN_TOKEN`) so `/platform` and `ss-mcp` manage the whole fleet from one view.
10. **SMS Urgency & Free-Channel-First Policy:** Non-urgent operator notices and digests route Push -> Email (never SMS); paid SMS is restricted to an explicit urgent allowlist, auth credentials, human-typed replies, and opted-in guest notices, with GSM-7 copy discipline and strict fallback rules enforced via [`src/comms/`](../src/comms/) and [`docs/COMMS_URGENCY_POLICY.md`](COMMS_URGENCY_POLICY.md).
