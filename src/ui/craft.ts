/**
 * ui/craft.ts — Canonical 10-year-craft UI helper primitives (MIT).
 * Zero runtime dependencies, ES2020-safe, no DOM globals, strict XSS escaping.
 * Complements `ui/resilience.ts` and `docs/DESIGN_SYSTEM.md`.
 */

export type ToastTone = 'info' | 'success' | 'warn' | 'error'

export interface ToastPayload {
  id: string
  message: string
  tone: ToastTone
  durationMs: number
  undoLabel: string | null
}

export interface EmptyStateOptions {
  title: string
  description: string
  icon?: string
  ctaLabel?: string
  ctaHref?: string
  ctaAriaLabel?: string
  secondaryLabel?: string
  secondaryHref?: string
}

export interface AccessibleDialogOptions {
  id: string
  title: string
  bodyHtml: string
  closeLabel?: string
  open?: boolean
  closedBy?: 'any' | 'closerequest' | 'none'
}

export interface SuiteActionItem {
  label: string
  href: string
  icon?: string
  badge?: string | number
  active?: boolean
  external?: boolean
  ariaLabel?: string
}

export interface SuiteActionBarOptions {
  id?: string
  ariaLabel?: string
  contextLabel?: string
  contextValue?: string
  slug?: string
  className?: string
}

export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Allow only single-slash relative paths or http/https URLs (ES2020, no DOM globals). */
export function sanitizeCraftHref(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = String(raw).trim()
  if (!trimmed || /[\r\n\\\u0000-\u001f]/.test(trimmed)) return null
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed
  }
  const match = /^https?:\/\/([^/?#\s]+)(?:[/?#][^\s]*)?$/i.exec(trimmed)
  if (!match) return null
  const host = match[1]
  if (!host || host.includes('@')) return null
  return trimmed
}

/** Pure keyboard check for dismissing dialogs/menus with Escape. */
export function isEscapeKey(key: string | null | undefined): boolean {
  return key === 'Escape' || key === 'Esc'
}

/** Normalize a non-blocking toast payload with safe defaults. */
export function buildToastPayload(
  message: string,
  tone: ToastTone = 'info',
  options: { id?: string; durationMs?: number; undoLabel?: string | null } = {},
): ToastPayload {
  const cleanMessage = String(message || '').trim().slice(0, 280)
  const validTone: ToastTone =
    tone === 'success' || tone === 'warn' || tone === 'error' ? tone : 'info'
  const rawDuration = Number(options.durationMs)
  const durationMs =
    Number.isFinite(rawDuration) && rawDuration >= 1000
      ? Math.min(30000, Math.round(rawDuration))
      : validTone === 'error'
        ? 7000
        : 4000
  const undo = typeof options.undoLabel === 'string' && options.undoLabel.trim()
    ? options.undoLabel.trim().slice(0, 32)
    : null
  const id = typeof options.id === 'string' && options.id.trim()
    ? options.id.trim().slice(0, 64)
    : `toast-${cleanMessage.length}-${durationMs}`

  return {
    id,
    message: cleanMessage,
    tone: validTone,
    durationMs,
    undoLabel: undo,
  }
}

/**
 * Shared additive CSS embodying docs/DESIGN_SYSTEM.md:
 * - 4/8px spacing rhythm, 11px hard floor (12px preferred for captions/footers)
 * - tabular-nums utility for KPIs, pricing, clocks, and counters
 * - 44px touch targets & crisp :focus-visible rings
 * - horizontal scroll wrapper for responsive mobile tables
 * - accessible empty-state card & non-blocking toast region
 */
export const UI_CRAFT_CSS = `
:root {
  --ss-space-1: 4px;
  --ss-space-2: 8px;
  --ss-space-3: 12px;
  --ss-space-4: 16px;
  --ss-space-6: 24px;
  --ss-space-8: 32px;
  --ss-touch-min: 44px;
  --ss-font-floor: 11px;
  --ss-caption-min: 12px;
  --ss-focus-ring: 2px solid var(--ss-ui-focus, #2563eb);
  --ss-focus-offset: 2px;
}

.ss-tabular {
  font-variant-numeric: tabular-nums;
}

.ss-touch {
  min-height: var(--ss-touch-min);
  min-width: var(--ss-touch-min);
}

:where(a, button, input, select, textarea, summary, [tabindex]):focus-visible {
  outline: var(--ss-focus-ring);
  outline-offset: var(--ss-focus-offset);
}

.ss-table-wrap {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

.ss-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: var(--ss-space-3);
  padding: var(--ss-space-8) var(--ss-space-6);
  border: 1px dashed var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  border-radius: 12px;
  background: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
}

.ss-empty-state__icon {
  font-size: 1.75rem;
  line-height: 1;
}

.ss-empty-state__title {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 700;
  line-height: 1.3;
}

.ss-empty-state__desc {
  margin: 0;
  max-width: 46ch;
  font-size: 0.9375rem;
  color: var(--ss-ui-muted, #57534a);
}

.ss-empty-state__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--ss-space-2);
  margin-top: var(--ss-space-2);
}

.ss-btn-primary-solid {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--ss-touch-min);
  padding: 0 var(--ss-space-4);
  border-radius: 8px;
  border: 1px solid #c2410c;
  background-color: #c2410c;
  color: #ffffff;
  font-weight: 600;
  font-size: 0.9375rem;
  text-decoration: none;
  cursor: pointer;
}

.ss-btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--ss-touch-min);
  padding: 0 var(--ss-space-4);
  border-radius: 8px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: transparent;
  color: var(--ss-ui-ink, #17150f);
  font-weight: 600;
  font-size: 0.9375rem;
  text-decoration: none;
  cursor: pointer;
}

.ss-toast-region {
  position: fixed;
  right: var(--ss-space-4);
  bottom: var(--ss-space-4);
  z-index: 900;
  display: flex;
  flex-direction: column;
  gap: var(--ss-space-2);
  max-width: min(420px, calc(100vw - 32px));
  pointer-events: none;
}

.ss-toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ss-space-3);
  padding: var(--ss-space-3) var(--ss-space-4);
  border-radius: 10px;
  background-color: #17150f;
  color: #f3f1ea;
  font-size: 0.875rem;
  border: 1px solid rgba(243, 241, 234, 0.2);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
}

.ss-dialog {
  width: min(560px, calc(100vw - 32px));
  border-radius: 12px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  padding: var(--ss-space-6);
  opacity: 0;
  transform: translateY(6px) scale(0.985);
  transition:
    opacity 0.18s ease,
    transform 0.18s ease,
    overlay 0.18s,
    display 0.18s;
  transition-behavior: allow-discrete;
}

.ss-dialog:open,
.ss-dialog[open] {
  opacity: 1;
  transform: translateY(0) scale(1);
}

@starting-style {
  .ss-dialog:open,
  .ss-dialog[open] {
    opacity: 0;
    transform: translateY(6px) scale(0.985);
  }
}

dialog:modal {
  overscroll-behavior: contain;
}

dialog::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
}

.ss-dialog::backdrop {
  background: rgba(17, 17, 16, 0);
  transition:
    background-color 0.18s ease,
    overlay 0.18s,
    display 0.18s;
  transition-behavior: allow-discrete;
}

.ss-dialog:open::backdrop,
.ss-dialog[open]::backdrop {
  background: rgba(17, 17, 16, 0.54);
}

@starting-style {
  .ss-dialog:open::backdrop,
  .ss-dialog[open]::backdrop {
    background: rgba(17, 17, 16, 0);
  }
}

.ss-dialog__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ss-space-3);
  margin-bottom: var(--ss-space-4);
}

.ss-confirm-dialog {
  width: min(440px, calc(100vw - 32px));
  border-radius: 14px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  padding: var(--ss-space-6);
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.28);
}

.ss-confirm-dialog--danger {
  border-color: var(--ss-ui-danger-border, #dc2626);
}

.ss-confirm-dialog__title {
  margin: 0 0 var(--ss-space-2);
  font-size: 1.125rem;
  font-weight: 700;
  line-height: 1.3;
}

.ss-confirm-dialog__message {
  margin: 0 0 var(--ss-space-6);
  font-size: 0.9375rem;
  line-height: 1.5;
  color: var(--ss-ui-muted, #57534a);
}

.ss-confirm-dialog__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--ss-space-2);
}

.ss-confirm-dialog__btn {
  min-height: var(--ss-touch-min);
  min-width: var(--ss-touch-min);
  padding: 0 var(--ss-space-4);
  border-radius: 8px;
  font-size: 0.9375rem;
  font-weight: 600;
  cursor: pointer;
}

.ss-confirm-dialog__btn:focus-visible {
  outline: var(--ss-focus-ring);
  outline-offset: var(--ss-focus-offset);
}

.ss-confirm-dialog__btn--danger {
  border: 1px solid #b91c1c;
  background-color: #b91c1c;
  color: #ffffff;
}

.ss-confirm-dialog__btn--danger:hover {
  background-color: #991b1b;
  border-color: #991b1b;
}

.ss-shortcut-dialog {
  width: min(520px, calc(100vw - 32px));
  border-radius: 14px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  padding: var(--ss-space-6);
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.28);
}

.ss-shortcut-dialog__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ss-space-3);
  margin-bottom: var(--ss-space-4);
}

.ss-shortcut-dialog__title {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 700;
  line-height: 1.3;
}

.ss-shortcut-dialog__close {
  min-height: var(--ss-touch-min);
  min-width: var(--ss-touch-min);
}

.ss-shortcut-dialog__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--ss-space-2);
}

.ss-shortcut-dialog__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ss-space-3);
  padding: var(--ss-space-2) var(--ss-space-3);
  border-radius: 8px;
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
  font-size: 0.875rem;
}

.ss-shortcut-dialog__desc {
  color: var(--ss-ui-ink, #17150f);
}

.ss-shortcut-dialog__kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 28px;
  padding: 0 var(--ss-space-2);
  border-radius: 6px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: max(var(--ss-caption-min, 12px), 0.75rem);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ss-suite-bar {
  display: flex;
  align-items: center;
  gap: var(--ss-space-3);
  width: 100%;
  min-height: var(--ss-touch-min);
  padding: var(--ss-space-1) var(--ss-space-3);
  border-radius: 10px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.16));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  font-size: 0.875rem;
}

.ss-suite-bar__context {
  display: inline-flex;
  align-items: center;
  gap: var(--ss-space-2);
  flex-shrink: 0;
  padding-right: var(--ss-space-3);
  border-right: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.16));
  white-space: nowrap;
}

.ss-suite-bar__context-label {
  font-size: max(var(--ss-caption-min, 12px), 0.75rem);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--ss-ui-muted, #57534a);
}

.ss-suite-bar__context-value {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--ss-ui-ink, #17150f);
}

.ss-suite-bar__slug {
  display: inline-flex;
  align-items: center;
  padding: 2px var(--ss-space-2);
  border-radius: 999px;
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
  color: var(--ss-ui-muted, #57534a);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: max(var(--ss-caption-min, 12px), 0.75rem);
  font-variant-numeric: tabular-nums;
}

.ss-suite-bar__actions {
  display: inline-flex;
  align-items: center;
  gap: var(--ss-space-1);
  flex-wrap: nowrap;
  flex-shrink: 0;
}

.ss-suite-bar__item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--ss-space-2);
  min-height: var(--ss-touch-min);
  min-width: var(--ss-touch-min);
  padding: 0 var(--ss-space-3);
  border-radius: 8px;
  border: 1px solid transparent;
  background-color: transparent;
  color: var(--ss-ui-ink, #17150f);
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.ss-suite-bar__item:hover {
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
}

.ss-suite-bar__item.is-active {
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
  border-color: var(--ss-ui-border, rgba(23, 21, 15, 0.24));
}

.ss-suite-bar__item:focus-visible {
  outline: var(--ss-focus-ring);
  outline-offset: var(--ss-focus-offset);
}

.ss-suite-bar__icon {
  display: inline-flex;
  align-items: center;
  line-height: 1;
}

.ss-suite-bar__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  padding: 1px 6px;
  border-radius: 999px;
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
  color: var(--ss-ui-ink, #17150f);
  font-size: max(var(--ss-caption-min, 12px), 0.75rem);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

@media (prefers-color-scheme: dark) {
  .ss-confirm-dialog,
  .ss-shortcut-dialog,
  .ss-suite-bar {
    background-color: var(--ss-ui-surface, #1b1a17);
    color: var(--ss-ui-ink, #f3f1ea);
    border-color: var(--ss-ui-border, rgba(243, 241, 234, 0.2));
  }

  .ss-confirm-dialog__message,
  .ss-suite-bar__context-label,
  .ss-suite-bar__slug {
    color: var(--ss-ui-muted, #b8b3a6);
  }

  .ss-shortcut-dialog__item,
  .ss-suite-bar__slug,
  .ss-suite-bar__item:hover,
  .ss-suite-bar__item.is-active,
  .ss-suite-bar__badge {
    background-color: var(--ss-ui-surface-alt, #24221e);
  }

  .ss-shortcut-dialog__kbd {
    background-color: var(--ss-ui-surface, #1b1a17);
    color: var(--ss-ui-ink, #f3f1ea);
    border-color: var(--ss-ui-border, rgba(243, 241, 234, 0.24));
  }
}

@media (prefers-reduced-motion: reduce) {
  .ss-toast,
  .ss-dialog,
  .ss-dialog::backdrop,
  .ss-confirm-dialog,
  .ss-confirm-dialog::backdrop,
  .ss-confirm-dialog__btn,
  .ss-shortcut-dialog,
  .ss-shortcut-dialog::backdrop,
  .ss-suite-bar__item,
  .ss-btn-primary-solid,
  .ss-btn-ghost {
    transition: none;
    animation: none;
  }
}
`

/** Render an inviting, accessible empty-state card with at most one primary CTA. */
export function renderEmptyStateHtml(opts: EmptyStateOptions): string {
  const iconHtml = opts.icon
    ? `<div class="ss-empty-state__icon" aria-hidden="true">${escapeHtml(opts.icon)}</div>`
    : ''
  const primaryHref = sanitizeCraftHref(opts.ctaHref)
  const secondaryHref = sanitizeCraftHref(opts.secondaryHref)
  const actions: string[] = []
  if (opts.ctaLabel && primaryHref) {
    const aria = opts.ctaAriaLabel ? ` aria-label="${escapeHtml(opts.ctaAriaLabel)}"` : ''
    actions.push(
      `<a class="ss-btn-primary-solid" href="${escapeHtml(primaryHref)}"${aria}>${escapeHtml(opts.ctaLabel)}</a>`,
    )
  }
  if (opts.secondaryLabel && secondaryHref) {
    actions.push(
      `<a class="ss-btn-ghost" href="${escapeHtml(secondaryHref)}">${escapeHtml(opts.secondaryLabel)}</a>`,
    )
  }
  const actionsHtml = actions.length > 0
    ? `<div class="ss-empty-state__actions">${actions.join('')}</div>`
    : ''

  return `<section class="ss-empty-state" role="status" aria-live="polite">${iconHtml}<h2 class="ss-empty-state__title">${escapeHtml(opts.title)}</h2><p class="ss-empty-state__desc">${escapeHtml(opts.description)}</p>${actionsHtml}</section>`
}

/** Render an empty polite live region for non-blocking toast notifications. */
export function renderToastRegionHtml(id = 'ss-toast-region'): string {
  return `<div id="${escapeHtml(id)}" class="ss-toast-region" role="status" aria-live="polite" aria-atomic="false"></div>`
}

/** Render an accessible native dialog shell with light-dismiss closedby, labelled close button, and Escape hook. */
export function renderAccessibleDialogHtml(opts: AccessibleDialogOptions): string {
  const titleId = `${opts.id}-title`
  const closeLabel = opts.closeLabel || 'Close dialog'
  const openAttr = opts.open ? ' open' : ''
  const closedBy = opts.closedBy === 'closerequest' || opts.closedBy === 'none' ? opts.closedBy : 'any'
  return `<dialog id="${escapeHtml(opts.id)}" class="ss-dialog" closedby="${closedBy}" aria-labelledby="${escapeHtml(titleId)}"${openAttr}><div class="ss-dialog__header"><h2 id="${escapeHtml(titleId)}" class="ss-empty-state__title">${escapeHtml(opts.title)}</h2><button type="button" class="ss-btn-ghost ss-touch" data-ss-dialog-close aria-label="${escapeHtml(closeLabel)}">&times;</button></div><div class="ss-dialog__body">${opts.bodyHtml}</div></dialog>`
}

/** Render a compact horizontal suite action bar with active event/slug context and strict href sanitization. */
export function renderSuiteActionBar(
  items: ReadonlyArray<SuiteActionItem>,
  opts: SuiteActionBarOptions = {},
): string {
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const ariaLabel = opts.ariaLabel || 'Suite quick actions'
  const classes = opts.className ? `ss-suite-bar ${opts.className.trim()}` : 'ss-suite-bar'

  const contextParts: string[] = []
  const ctxLabel = opts.contextLabel ? String(opts.contextLabel).trim() : ''
  const ctxValue = opts.contextValue ? String(opts.contextValue).trim() : ''
  const ctxSlug = opts.slug ? String(opts.slug).trim() : ''

  if (ctxLabel) {
    contextParts.push(`<span class="ss-suite-bar__context-label">${escapeHtml(ctxLabel)}</span>`)
  }
  if (ctxValue) {
    contextParts.push(
      `<span class="ss-suite-bar__context-value ss-tabular">${escapeHtml(ctxValue)}</span>`,
    )
  }
  if (ctxSlug && ctxSlug !== ctxValue) {
    contextParts.push(`<span class="ss-suite-bar__slug ss-tabular">${escapeHtml(ctxSlug)}</span>`)
  }
  const contextHtml =
    contextParts.length > 0 ? `<div class="ss-suite-bar__context">${contextParts.join('')}</div>` : ''

  const links: string[] = []
  for (const item of items) {
    if (!item) continue
    const safeHref = sanitizeCraftHref(item.href)
    const label = item.label !== undefined && item.label !== null ? String(item.label).trim() : ''
    if (!safeHref || !label) continue

    const itemCls = item.active ? 'ss-suite-bar__item is-active' : 'ss-suite-bar__item'
    const currentAttr = item.active ? ' aria-current="page"' : ''
    const itemAria = item.ariaLabel ? ` aria-label="${escapeHtml(item.ariaLabel)}"` : ''
    const externalAttrs = item.external ? ' target="_blank" rel="noopener noreferrer"' : ''
    const iconHtml = item.icon
      ? `<span class="ss-suite-bar__icon" aria-hidden="true">${escapeHtml(item.icon)}</span>`
      : ''
    const badgeStr =
      item.badge !== undefined && item.badge !== null ? String(item.badge).trim() : ''
    const badgeHtml = badgeStr
      ? `<span class="ss-suite-bar__badge ss-tabular">${escapeHtml(badgeStr)}</span>`
      : ''

    links.push(
      `<a class="${itemCls}" href="${escapeHtml(safeHref)}"${currentAttr}${itemAria}${externalAttrs}>${iconHtml}<span class="ss-suite-bar__label">${escapeHtml(label)}</span>${badgeHtml}</a>`,
    )
  }

  return `<nav${idAttr} class="${escapeHtml(classes)}" aria-label="${escapeHtml(ariaLabel)}">${contextHtml}<div class="ss-suite-bar__actions">${links.join('')}</div></nav>`
}
