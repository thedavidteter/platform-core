# Shared Libraries & Fleet Ownership

Every shared algorithm in the Set & Signal fleet has **one owning repository**. Consumer repos vendor a stamped snapshot and verify it with `--check` — never hand-edit vendored `platform-core/` copies.

## 1. Fleet Ownership Table

| Repo | Owns | Key Shared Modules |
| --- | --- | --- |
| `thedavidteter/platform-core` | Zero-dependency MIT Worker & browser primitives | `accounts/`, `org/`, `connect/`, `webhooks/`, `events/`, `domains/`, `federation/`, `passkeys/`, `access/`, `oauth/`, `vault/`, `checkout/`, `seo/`, `help/`, `ui/`, `comms/`, **`mark-place/`** (smart watermark placement & WCAG contrast), **`photo-rating/`** (1-5 star grading, 0-100 ranking & retention protection, Laplacian sharpness, 64-bit dHash burst dedup, timeline chapter ordering) |
| `thedavidteter/studio` | Poster layouts, SVG renderer, print & reel templates | `svg/` renderer, reusable template library (`VERSION`-pinned) |
| `thedavidteter/photobooth` | Booth capture UI, hardware agents, booth galleries | Capture flow, kiosk/print/power agents, `/booth` app bundle |
| `thedavidteter/clips` | Heavy-compute media & vision renderer | `resvg` + `ffmpeg` + ONNX vision models (`clips-renderer` container + Worker queue) |
| `thedavidteter/darkroom` | Event photo culling, proofing & fast gallery delivery | Proof sheets, client selects/favorites, keepsake photo book assembly |
| `thedavidteter/setandsignal` | Central Hub, Console, tenancy & fleet orchestration | `/api/*` Worker, Console, fleet registry (`apps.ts`), D1 schema, Hub SSO & federation client |

> **Rule:** Never hand-edit a vendored `platform-core/` copy inside any consumer repo. Change upstream in `thedavidteter/platform-core`, land on `main`, and re-vendor with `scripts/build.mjs`.

## 2. Build & Vendoring Contract

`scripts/build.mjs` supports two output modes, both stamped with `PLATFORM_CORE_VERSION`:

- **TypeScript Workers (`--ts`):** copies `.ts`, `.js`, and `.md` sources verbatim from `src/` into `<dest>`. Zero build dependencies required.
  ```bash
  node scripts/build.mjs --ts --out <dest>
  node scripts/build.mjs --ts --check --out <dest>
  ```
- **JavaScript Workers (default, no `--ts`):** compiles `.ts` -> `.js` + `.d.ts` via `typescript` and copies runtime `.js` twins (including `mark-place-esm.js` and `photo-rating-esm.js`) verbatim into `<dest>`.
  ```bash
  node scripts/build.mjs --out <dest>
  node scripts/build.mjs --check --out <dest>
  ```

`--check` exits non-zero if any file in `<dest>` is missing, drifted, or unexpected.

## 3. One-Command Vendoring Recipes

Run from the root of each consumer repo (with `../platform-core` checked out at `main`):

| Consumer Repo | Mode | Destination | Update Command | Drift Check Command |
| --- | --- | --- | --- | --- |
| `bench-ops` | `--ts` | `src/platform-core` | `npm run vendor:platform-core` | `npm run vendor:check` |
| `darkroom` | `--ts` | `worker/src/platform-core` | `node ../platform-core/scripts/build.mjs --ts --out worker/src/platform-core` | `node ../platform-core/scripts/build.mjs --ts --check --out worker/src/platform-core` |
| `setandsignal` | `--ts` | `packages/workers/src/platform-core` | `node ../platform-core/scripts/build.mjs --ts --out packages/workers/src/platform-core` | `node ../platform-core/scripts/build.mjs --ts --check --out packages/workers/src/platform-core` |
| `clips/worker` | `--ts` | `src/platform-core` | `node ../../platform-core/scripts/build.mjs --ts --out src/platform-core` | `node ../../platform-core/scripts/build.mjs --ts --check --out src/platform-core` |
| `stateman` | JS | `src/platform-core` | `node ../platform-core/scripts/build.mjs --out src/platform-core` | `node ../platform-core/scripts/build.mjs --check --out src/platform-core` |
| `photobooth` | JS | `cloud/src/platform-core` | `node ../platform-core/scripts/build.mjs --out cloud/src/platform-core` | `node ../platform-core/scripts/build.mjs --check --out cloud/src/platform-core` |

### Parity Twin Rule

Browser/plain-JS modules under `src/` that ship an `-esm.js` runtime twin (such as `src/mark-place/mark-place-esm.js` and `src/photo-rating/photo-rating-esm.js`) must remain behaviorally identical to their canonical `.ts` source. Every twin is verified by `assert.deepEqual` parity tests in `test/`.
