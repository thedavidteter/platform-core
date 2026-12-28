# Fleet SMS Urgency & Free-Channel-First Policy

**Module:** `src/comms/urgency.ts` (`platform-core/comms`)  
**Status:** Active canon for `platform-core` and all Set & Signal fleet Workers.

Paid SMS is reserved for urgent alerts, auth credentials, human-typed replies, and opted-in guest notifications. Non-urgent operator notices and digests always route **Push → Email**, never SMS.

---

## 1. Fleet Comms Connection Map

| Repo / Service | Origin | Current Comms State |
| --- | --- | --- |
| `setandsignal` (Hub) | `setandsignal.com` | Live Twilio/Email/Web Push owner (`services/sms.ts`, `comms-line.ts`, `sms-governor.ts`, `reminders.ts`). PR #1551 enforced (`notifyOnDutyEmailFirst`, `alertOnCall` allowlist, `scripts/test/sms-urgency.test.mjs`). Vendors `platform-core`. |
| `comms-engine` (`packages/extract-comms`) | `comms.setandsignal.com` | Standalone outbound email/SMS guard Worker (`/v1/send`, global `cd:resend:<dest>` cooldown, global SMS STOP opt-out, 0 paid SMS in preview, `422 non_urgent_operator_sms` gate). Vendors `platform-core`. |
| `photobooth` | `togetherplease.setandsignal.com` | Guest photo delivery via `sendSms`/`sendEmail` bindings (`togetherplease.js`, `setandsignal.js` -> hub `/booth/send`). |
| `ss-mcp` | `mcp.setandsignal.com` | Operator reply tools calling hub `/api/v1/_comms/send` (inherits `typed: true`). |
| `field-media` | `fieldmedia.setandsignal.com` | `src/vault.js` has optional hot-swappable Twilio/Telnyx SMS keys + `EMAIL` binding (`booking.js`). Vendors `platform-core`. |
| `bench-ops` | `bench.setandsignal.com` | `src/alerts/email-service.ts` (email only); no SMS sender. Vendors `platform-core`. |
| `social-engine` | `social.setandsignal.com` | `EMAIL` binding (`newsletter.js`, `index.js`); no SMS sender. Vendors `platform-core`. |
| `ticketing` | `tickets.setandsignal.com` | No SMS sender yet; vendors `platform-core`. |
| `song-appeal` | `songappeal.setandsignal.com` | `send_email` binding (`src/api/email.ts`, `src/accounts/email.ts`); no SMS sender. Vendors `platform-core`. |
| `ss-toolbox` | `toolbox.setandsignal.com` | UI stage cues only (no SMS sender); vendors `platform-core`. |
| `run-of-show` | `runofshow.setandsignal.com` | Planned caller of `comms-engine` `/v1/send`. |
| `box-office` | `boxoffice.setandsignal.com` | No SMS sender. |
| `partners` | `partners.setandsignal.com` | Partner UTM links only (`utm_source=sms`); no SMS sender. |
| `stateman` | `stateman.setandsignal.com` | Registry pointer to `comms.setandsignal.com`; vendors `platform-core`. |

---

## 2. The 6 Non-Negotiable Fleet SMS Invariants

1. **Non-urgent operator notices & digests = Push → Email, NEVER SMS.**  
   Routine status updates, daily summaries, booking digests, and back-office reminders must use `notifyEmailFirst()` and `routeNotificationChannel({ audience: 'operator', urgency: 'normal' | 'digest' })`.
2. **Explicit urgent allowlist.**  
   Only live show-day failures, human-escalation pages, and broken-mail alerts may page operators via SMS fallback. New SMS call sites require an explicit allowlist entry.
3. **Forward `urgent: true` or `typed: true` to the SMS governor.**  
   Pass `urgent: true` for truly urgent alerts and auth magic links/2FA, and `typed: true` for human-typed replies so the governor distinguishes intentional sends from automated background noise.
4. **Never fall back to email on dedupe, blackout, or person refusal.**  
   `sms-dedupe` (already sent within 5 min) and `holiday-blackout` (marketing pause) **NEVER** fall back to email; neither do person refusals (`opted-out`, `forgotten`, `consent-unreadable`). Gate all email fallbacks through `mayFallBackToEmail(result)`.
5. **Zero direct Twilio/Telnyx `.send()` bypasses.**  
   All outbound SMS must pass through the single central SMS seam (`setandsignal` hub governor or `comms-engine` `/v1/send`). Do not construct direct provider HTTP calls inside feature routes.
6. **GSM-7 ASCII only on authored SMS copy.**  
   Avoid em dashes (`—`), en dashes (`–`), curly quotes (`‘’“”`), ellipses (`…`), middle dots (`·`), and non-breaking spaces (`\u00A0`) so messages stay 160/153 chars/segment instead of dropping to 70/67 UCS-2. Run authored copy through `isGsm7()` / `sanitizeGsm7()` / `estimateSmsSegments()`.

---

## 3. Integration Guide for Split-Out Apps

### Using `platform-core/comms` helpers

After vendoring `platform-core` (`node ../platform-core/scripts/build.mjs --ts --out src/platform-core`), import from the vendored seam:

```ts
import {
  routeNotificationChannel,
  notifyEmailFirst,
  mayFallBackToEmail,
  isGsm7,
  sanitizeGsm7,
  estimateSmsSegments,
} from './platform-core/comms/index.ts'

// 1. Decide channel plan
const plan = routeNotificationChannel({ audience: 'operator', urgency: 'normal' })
// -> { primary: 'push', fallback: 'email', smsAllowed: false, reason: 'non_urgent_operator_notice' }

// 2. Non-urgent operator delivery (never touches SMS)
await notifyEmailFirst({
  recipients: onDutyEmails,
  sendPush: (email) => pushToUser(email, payload),
  sendEmail: (email) => sendEmail(email, subject, body),
})

// 3. Guard email fallback after an SMS attempt
const smsResult = await sendViaGovernor(msg)
if (mayFallBackToEmail(smsResult)) {
  await sendEmailFallback(msg)
}

// 4. Keep authored SMS templates GSM-7 single-segment safe
const body = sanitizeGsm7(templateText)
const { encoding, units, segments } = estimateSmsSegments(body)
```

### Calling `comms.setandsignal.com/v1/send`

Standalone Workers without direct Twilio bindings call `comms-engine` `POST https://comms.setandsignal.com/v1/send` with explicit `audience` and `urgency`:

```json
{
  "audience": "operator",
  "urgency": "normal",
  "to": "ops@example.com",
  "subject": "Nightly settlement ready",
  "text": "Review tonight's summary in the Console."
}
```

Requests combining `"audience": "operator"` with `"channel": "sms"` and non-urgent `"urgency"` (missing/normal/digest) are rejected with `422 non_urgent_operator_sms`.

### Static Guard Test Recipe

Mirror `setandsignal`'s `scripts/test/sms-urgency.test.mjs` in each consumer repo:

1. Scan worker source files for direct Twilio/Telnyx endpoint URLs outside the single approved SMS seam and fail if any bypass appears.
2. Scan non-urgent notification handlers and verify they call `notifyEmailFirst` (or `routeNotificationChannel`) rather than `sendSms`.
3. Run `isGsm7()` and `estimateSmsSegments()` over static SMS copy templates to catch accidental em dashes, curly quotes, ellipses, middle dots, or multi-segment bloat before deploy.
4. Assert `mayFallBackToEmail({ sent: false, reason })` is `false` for `sms-dedupe`, `holiday-blackout`, `opted-out`, `forgotten`, and `consent-unreadable`.
