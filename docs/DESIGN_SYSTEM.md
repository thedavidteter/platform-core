# Set & Signal Canonical Design System (10-Year-Craft Standard)

Every surface in the Set & Signal ecosystem (`setandsignal.com` and all federated Workers) shares these non-negotiable UI & accessibility standards. They directly address every recurring defect caught by our 43-URL Playwright audit across desktop (`1440×900`) and mobile (`390×844`).

## 1. Spacing Rhythm (`4px / 8px`)

Use predictable multiples of `4px`:
- Micro gap (icon-to-label): `4px` (`--ss-space-1`)
- Tight control gap: `8px` (`--ss-space-2`)
- Card inner gap: `12px` (`--ss-space-3`)
- Standard padding / mobile gutter: `16px` (`--ss-space-4`)
- Desktop section / card padding: `24px` (`--ss-space-6`)
- Band / empty-state breathing room: `32px+` (`--ss-space-8`)

## 2. Typography & Fluid Ramp

- **Hard floor:** Never render readable UI text below **`11px`** (prefer **`12px`** minimum on mobile footers, badges, and table headers).
- **Body:** `14px–16px`, line-height `1.5`, max readable measure `~68ch`.
- **Semantic headings:** Exactly **one `<h1>`** per page (`clamp(1.45rem, 2.5vw, 2.25rem)`), clean descending hierarchy (`h1 → h2 → h3`).
- **Numeric alignment:** Always apply `font-variant-numeric: tabular-nums` (`.ss-tabular` / `.num`) to revenue, MRR, prices, clocks, timers, BPM, and table counts so digits never jitter on live updates.

## 3. Color, Contrast & Solid Fallbacks (WCAG AA)

- **Minimum contrast:**
  - Normal text & buttons: **`>= 4.5:1`**
  - Large headings (`>= 24px` or `>= 18.66px` bold) & UI borders/icons: **`>= 3.0:1`**
- **Solid `background-color` fallback behind gradients:** Always declare a solid high-contrast `background-color` before any `linear-gradient(...)` so both users and automated contrast probes see `>= 4.5:1` instead of `1.04:1`.
- **Dark-mode parity:** Support `@media (prefers-color-scheme: dark)` with crisp ink/surface separation (`#0b0f17` / `#131926` / `#e8edf5` / `#9aa7bd`). Never place near-black text on dark cards or dim `1.4:1` fader labels.

## 4. Touch Targets & Focus Rings

- **Touch targets:** **`min-height: 44px`** for primary buttons, mobile navigation links, counter tiles, and form controls (`40px` minimum only for dense desktop-only toolbar icon buttons).
- **Focus visibility:** Every interactive element (`a`, `button`, `input`, `select`, `textarea`, `summary`, `[tabindex]`) MUST show a crisp `:focus-visible` ring (`2px solid`, `outline-offset: 2px`).
- **Reduced motion:** Respect `@media (prefers-reduced-motion: reduce)` by disabling non-essential transitions/animations.

## 5. Action Hierarchy & Labeling

- **One primary CTA per view or band.** Demote secondary actions to calm outline or ghost buttons so visitors never face 3–4 competing filled accent buttons.
- **Zero unlabeled controls:** Every `<input>`, `<select>`, `<textarea>`, and icon-only `<button>` must have a visible `<label for="...">` or descriptive `aria-label`.

## 6. Five-State Completeness Matrix

Every data-driven view must design all five states intentionally (never blank black rectangles or raw strings like `"true"`):

| State | Requirement |
| --- | --- |
| **Initial / Empty** | Friendly card via `renderEmptyStateHtml()` with title, 1-line explanation, and 1 primary action (or inviting starter preview for canvas editors). |
| **Loading** | Skeleton or subtle pulse — never faint unreadable copy or layout shift. |
| **Loaded / Active** | Crisp `tabular-nums` alignment, unmistakable active/LIVE indicator where applicable. |
| **Error / Recovery** | Accessible `role="alert"` banner with plain-English message and Retry/Support action. Never fire unauthenticated `401` fetches on public pages. |
| **Offline / Degraded** | Compact non-blocking banner showing cached/local mode without wiping user drafts. |

## 7. Feedback & Responsive Tables

- **Non-blocking toasts + Undo:** Prefer polite `aria-live="polite"` toasts (`renderToastRegionHtml()` + `buildToastPayload()`) and undo links over blocking `alert()` / `confirm()` popups.
- **Keyboard dialogs:** Every dialog must set `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, a labelled close button, and close on `Escape` (`isEscapeKey()`).
- **Mobile tables:** Wrap every data or comparison `<table>` in `.ss-table-wrap` (`overflow-x: auto; -webkit-overflow-scrolling: touch;`) or render stacked cards below `640px` so mobile `390×844` has **zero** horizontal overflow.

## 8. Reusable Primitives (`platform-core/src/ui/`)

- `UI_RESILIENCE_CSS` + `ss-ui.js` — overflow guards, progress bars, `role="alert"` banners, 3-step FTU cards.
- `UI_CRAFT_CSS` + `src/ui/craft.ts` — spacing/focus tokens, `.ss-tabular`, `.ss-touch`, `.ss-table-wrap`, `renderEmptyStateHtml()`, `renderToastRegionHtml()`, `renderAccessibleDialogHtml()`, `buildToastPayload()`, `isEscapeKey()`.
