# n8n, Zapier, Make & Home Assistant Connector Pack

Every brick in the ecosystem speaks the exact same contract:
- **Discovery:** `GET {origin}/api/automation/manifest` & `GET {origin}/openapi.json`
- **Auth:** `Authorization: Bearer sk_live_...` (or OAuth 2.1 + PKCE via `/.well-known/oauth-authorization-server`)
- **Webhooks:** Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature` with `v1,<hmac-sha256-b64>`) verified via `verify-webhook.mjs` (5-minute replay tolerance, constant-time check).

## Ready-to-Import Recipes
- `recipes/opentix-order-to-sheets-discord.n8n.json` — OpenTix `order.paid` → Google Sheets row + Discord alert
- `recipes/photobooth-gallery-to-social-draft.n8n.json` — Together Please `gallery.ready` → Social Engine draft post
- `recipes/runofshow-cue-to-home-assistant.yaml` — Run of Show cue change → Home Assistant house lights scene
