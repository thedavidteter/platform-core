/**
 * ui/retention.ts — Ethical retention & anti-dark-pattern UX primitives (MIT).
 * Zero runtime dependencies, strict CSP safe, pure HTML escaping, no DOM globals.
 *
 * Includes:
 * - computeSmartEventDefaults(): smart Friday 20:00 local event defaults
 * - RETENTION_CSS: light/dark theme-aware CSS for goal-gradient & ownership bars
 * - renderGoalGradientHtml(): endowed-progress checklist with neutral dismiss
 * - renderOwnershipBarHtml(): "Your Work Is Yours" zero-hostage reciprocity bar
 * - auditDarkPatterns(): flags prechecked opt-ins, confirmshaming, fake urgency, hostage copy
 */

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeRetentionHref(raw: string | undefined): string | null {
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

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function formatLocalDateTime(date: Date, hour: number, minute: number): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
    `T${pad2(hour)}:${pad2(minute)}`
  )
}

function detectTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return tz && typeof tz === 'string' ? tz : 'UTC'
  } catch {
    return 'UTC'
  }
}

export interface SmartEventDefaults {
  startsAtLocal: string
  doorsOpenLocal: string
  timezone: string
  priceCents: number
  capacity: number
  absorbFees: boolean
  marketingOptIn: false
}

/**
 * Compute calm, realistic default event settings from `now`:
 * - Next Friday at 20:00 local (or tonight at 20:00 if Friday before 17:00)
 * - Doors open at 19:00 local on the same date
 * - Detected IANA timezone
 * - priceCents: 2000, capacity: 100, absorbFees: true, marketingOptIn: false
 */
export function computeSmartEventDefaults(now?: Date): SmartEventDefaults {
  const base = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  const day = base.getDay() // 0 = Sun, ..., 5 = Fri, 6 = Sat
  let daysAhead: number
  if (day === 5) {
    daysAhead = base.getHours() < 17 ? 0 : 7
  } else {
    daysAhead = (5 - day + 7) % 7
  }

  const target = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + daysAhead,
    20,
    0,
    0,
    0,
  )

  return {
    startsAtLocal: formatLocalDateTime(target, 20, 0),
    doorsOpenLocal: formatLocalDateTime(target, 19, 0),
    timezone: detectTimezone(),
    priceCents: 2000,
    capacity: 100,
    absorbFees: true,
    marketingOptIn: false,
  }
}

/**
 * Light/dark theme-aware CSS for ethical retention components:
 * - .ss-goal-card (endowed-progress / goal-gradient card)
 * - .ss-goal-bar (accessible progress bar)
 * - .ss-goal-steps (step checklist with starter/done states & next CTA)
 * - .ss-own-bar ("Your Work Is Yours" zero-hostage reciprocity bar)
 */
export const RETENTION_CSS = `
.ss-goal-card {
  --ss-ret-bg: var(--ss-ui-surface, #ffffff);
  --ss-ret-alt: var(--ss-ui-surface-alt, #f3f1ec);
  --ss-ret-ink: var(--ss-ui-ink, #17150f);
  --ss-ret-muted: var(--ss-ui-muted, #57534a);
  --ss-ret-border: var(--ss-ui-border, rgba(23, 21, 15, 0.16));
  --ss-ret-accent: var(--ss-ui-accent, #ff6600);
  --ss-ret-accent-ink: var(--ss-ui-accent-ink, #ffffff);
  --ss-ret-done: #15803d;
  --ss-ret-done-bg: #f0fdf4;
  --ss-ret-done-border: rgba(21, 128, 61, 0.28);
  --ss-ret-focus: var(--ss-ui-focus, #2563eb);
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  border-radius: 14px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-bg);
  color: var(--ss-ret-ink);
  min-width: 0;
  max-width: 100%;
}

.ss-goal-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 16px;
  min-width: 0;
}

.ss-goal-heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 220px;
}

.ss-goal-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 700;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.ss-goal-subtitle {
  margin: 0;
  font-size: 0.9rem;
  color: var(--ss-ret-muted);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.ss-goal-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  color: var(--ss-ret-muted);
}

.ss-goal-summary {
  margin: 0;
  font-weight: 600;
  color: var(--ss-ret-ink);
}

.ss-goal-bar {
  position: relative;
  width: 100%;
  height: 10px;
  border-radius: 999px;
  background: var(--ss-ret-alt);
  border: 1px solid var(--ss-ret-border);
  overflow: hidden;
}

.ss-goal-bar-fill {
  height: 100%;
  width: 0%;
  border-radius: 999px;
  background: var(--ss-ret-accent);
  transition: width 0.25s ease;
}

.ss-goal-steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 10px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.ss-goal-step {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-alt);
  color: var(--ss-ret-ink);
  font-size: 0.9rem;
  line-height: 1.35;
  min-width: 0;
}

.ss-goal-step[data-done="true"] {
  background: var(--ss-ret-done-bg);
  border-color: var(--ss-ret-done-border);
}

.ss-goal-step-mark {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  border: 1.5px solid var(--ss-ret-border);
  background: var(--ss-ret-bg);
  color: var(--ss-ret-muted);
  font-size: 0.75rem;
  font-weight: 700;
}

.ss-goal-step[data-done="true"] .ss-goal-step-mark {
  border-color: var(--ss-ret-done);
  background: var(--ss-ret-done);
  color: #ffffff;
}

.ss-goal-step-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.ss-goal-step-badge {
  flex: 0 0 auto;
  font-size: 0.72rem;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ss-ret-bg);
  border: 1px solid var(--ss-ret-done-border);
  color: var(--ss-ret-done);
  white-space: nowrap;
}

.ss-goal-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
}

.ss-goal-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 10px 18px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: var(--ss-ret-accent);
  color: var(--ss-ret-accent-ink);
  font-weight: 700;
  font-size: 0.925rem;
  text-decoration: none;
  cursor: pointer;
}

.ss-goal-dismiss {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--ss-ret-border);
  background: transparent;
  color: var(--ss-ret-muted);
  font-weight: 600;
  font-size: 0.875rem;
  cursor: pointer;
}

.ss-goal-dismiss:hover {
  color: var(--ss-ret-ink);
  background: var(--ss-ret-alt);
}

.ss-own-bar {
  --ss-ret-bg: var(--ss-ui-surface, #ffffff);
  --ss-ret-alt: var(--ss-ui-surface-alt, #f3f1ec);
  --ss-ret-ink: var(--ss-ui-ink, #17150f);
  --ss-ret-muted: var(--ss-ui-muted, #57534a);
  --ss-ret-border: var(--ss-ui-border, rgba(23, 21, 15, 0.16));
  --ss-ret-focus: var(--ss-ui-focus, #2563eb);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 18px;
  padding: 14px 18px;
  border-radius: 12px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-alt);
  color: var(--ss-ret-ink);
  min-width: 0;
  max-width: 100%;
}

.ss-own-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 240px;
}

.ss-own-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ss-own-statement {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 700;
  color: var(--ss-ret-ink);
}

.ss-own-saved {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-bg);
  color: var(--ss-ret-muted);
  font-size: 0.75rem;
  font-weight: 600;
}

.ss-own-exit {
  margin: 0;
  font-size: 0.85rem;
  color: var(--ss-ret-muted);
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.ss-own-exports {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ss-own-export-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-bg);
  color: var(--ss-ret-ink);
  font-size: 0.875rem;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}

.ss-own-export-btn:hover {
  border-color: var(--ss-ret-ink);
}

.ss-goal-card :focus-visible,
.ss-own-bar :focus-visible {
  outline: 2.5px solid var(--ss-ret-focus);
  outline-offset: 2px;
}

@media (prefers-color-scheme: dark) {
  .ss-goal-card {
    --ss-ret-bg: var(--ss-ui-surface, #1b1a17);
    --ss-ret-alt: var(--ss-ui-surface-alt, #24221e);
    --ss-ret-ink: var(--ss-ui-ink, #f3f1ea);
    --ss-ret-muted: var(--ss-ui-muted, #b8b3a6);
    --ss-ret-border: var(--ss-ui-border, rgba(243, 241, 234, 0.18));
    --ss-ret-accent: var(--ss-ui-accent, #ff7a1f);
    --ss-ret-accent-ink: var(--ss-ui-accent-ink, #14120d);
    --ss-ret-done: #4ade80;
    --ss-ret-done-bg: rgba(34, 197, 94, 0.14);
    --ss-ret-done-border: rgba(74, 222, 128, 0.32);
    --ss-ret-focus: var(--ss-ui-focus, #60a5fa);
  }

  .ss-goal-step[data-done="true"] .ss-goal-step-mark {
    color: #0b1910;
  }

  .ss-own-bar {
    --ss-ret-bg: var(--ss-ui-surface, #1b1a17);
    --ss-ret-alt: var(--ss-ui-surface-alt, #24221e);
    --ss-ret-ink: var(--ss-ui-ink, #f3f1ea);
    --ss-ret-muted: var(--ss-ui-muted, #b8b3a6);
    --ss-ret-border: var(--ss-ui-border, rgba(243, 241, 234, 0.18));
    --ss-ret-focus: var(--ss-ui-focus, #60a5fa);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ss-goal-bar-fill {
    transition: none;
  }
}
`.trim()

export interface GoalGradientStep {
  id: string
  label: string
  done: boolean
  endowed?: boolean
  href?: string
  actionId?: string
}

export interface GoalGradientOptions {
  id?: string
  title: string
  subtitle?: string
  steps: readonly GoalGradientStep[]
  dismissId?: string
  dismissLabel?: string
}

/**
 * Render an endowed-progress / goal-gradient strip HTML fragment.
 * Shows real progress plus pre-completed starter steps, a single next-step CTA,
 * and a neutral "Hide checklist" dismiss button (never confirmshaming).
 */
export function renderGoalGradientHtml(opts: GoalGradientOptions): string {
  const steps = Array.isArray(opts.steps) ? opts.steps : []
  const total = steps.length
  let doneCount = 0
  let nextStep: GoalGradientStep | null = null
  for (const step of steps) {
    if (step.done) doneCount += 1
    else if (!nextStep) nextStep = step
  }
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const title = escapeHtml(opts.title)
  const summary = total > 0 ? `${doneCount} of ${total} ready — ${pct}% there` : '0 of 0 ready'
  const subtitleHtml = opts.subtitle
    ? `<p class="ss-goal-subtitle">${escapeHtml(opts.subtitle)}</p>`
    : ''

  const dismissLabel = escapeHtml(opts.dismissLabel || 'Hide checklist')
  const dismissIdAttr = opts.dismissId ? ` id="${escapeHtml(opts.dismissId)}"` : ''
  const dismissHtml = `<button type="button" class="ss-goal-dismiss"${dismissIdAttr} data-ss-goal-dismiss="true">${dismissLabel}</button>`

  const stepsHtml = steps
    .map((step) => {
      const doneAttr = step.done ? 'true' : 'false'
      const endowedAttr = step.endowed ? ' data-endowed="true"' : ''
      const mark = step.done ? '&#10003;' : '&bull;'
      const badgeHtml =
        step.done && step.endowed
          ? `<span class="ss-goal-step-badge">Starter ready</span>`
          : ''
      return (
        `<li class="ss-goal-step" data-step-id="${escapeHtml(step.id)}" data-done="${doneAttr}"${endowedAttr}>` +
        `<span class="ss-goal-step-mark" aria-hidden="true">${mark}</span>` +
        `<span class="ss-goal-step-label">${escapeHtml(step.label)}</span>` +
        badgeHtml +
        `</li>`
      )
    })
    .join('')

  let ctaHtml = ''
  if (nextStep) {
    const safeHref = sanitizeRetentionHref(nextStep.href)
    const actionIdAttr = nextStep.actionId ? ` id="${escapeHtml(nextStep.actionId)}"` : ''
    const nextLabel = escapeHtml(`Next: ${nextStep.label}`)
    if (safeHref) {
      ctaHtml = `<a class="ss-goal-cta"${actionIdAttr} href="${escapeHtml(safeHref)}" data-ss-goal-action="${escapeHtml(nextStep.id)}">${nextLabel}</a>`
    } else {
      ctaHtml = `<button type="button" class="ss-goal-cta"${actionIdAttr} data-ss-goal-action="${escapeHtml(nextStep.id)}">${nextLabel}</button>`
    }
  }

  return (
    `<section class="ss-goal-card"${idAttr} aria-label="${title}">` +
    `<div class="ss-goal-header">` +
    `<div class="ss-goal-heading">` +
    `<h2 class="ss-goal-title">${title}</h2>` +
    subtitleHtml +
    `</div>` +
    dismissHtml +
    `</div>` +
    `<div class="ss-goal-meta">` +
    `<p class="ss-goal-summary">${escapeHtml(summary)}</p>` +
    `</div>` +
    `<div class="ss-goal-bar" role="progressbar" aria-label="${title}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${doneCount}">` +
    `<div class="ss-goal-bar-fill" style="width:${pct}%"></div>` +
    `</div>` +
    `<ol class="ss-goal-steps">${stepsHtml}</ol>` +
    (ctaHtml ? `<div class="ss-goal-footer">${ctaHtml}</div>` : '') +
    `</section>`
  )
}

export interface OwnershipExportItem {
  id?: string
  label: string
  href?: string
}

export interface OwnershipBarOptions {
  id?: string
  statement?: string
  exports: readonly OwnershipExportItem[]
  exitNote?: string
  savedLocallyLabel?: string
}

/**
 * Render a "Your Work Is Yours" zero-hostage reciprocity bar HTML fragment.
 */
export function renderOwnershipBarHtml(opts: OwnershipBarOptions): string {
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const statementText = opts.statement || 'Your Work Is Yours'
  const statement = escapeHtml(statementText)
  const savedHtml = opts.savedLocallyLabel
    ? `<span class="ss-own-saved">${escapeHtml(opts.savedLocallyLabel)}</span>`
    : ''
  const exitHtml = opts.exitNote
    ? `<p class="ss-own-exit">${escapeHtml(opts.exitNote)}</p>`
    : ''

  const exportsList = Array.isArray(opts.exports) ? opts.exports : []
  const exportsHtml = exportsList
    .map((item) => {
      const safeHref = sanitizeRetentionHref(item.href)
      const itemIdAttr = item.id ? ` id="${escapeHtml(item.id)}"` : ''
      const label = escapeHtml(item.label)
      if (safeHref) {
        return `<a class="ss-own-export-btn"${itemIdAttr} href="${escapeHtml(safeHref)}" data-ss-own-export="true">${label}</a>`
      }
      return `<button type="button" class="ss-own-export-btn"${itemIdAttr} data-ss-own-export="true">${label}</button>`
    })
    .join('')

  return (
    `<section class="ss-own-bar"${idAttr} aria-label="${statement}">` +
    `<div class="ss-own-copy">` +
    `<div class="ss-own-title-row">` +
    `<strong class="ss-own-statement">${statement}</strong>` +
    savedHtml +
    `</div>` +
    exitHtml +
    `</div>` +
    (exportsHtml ? `<div class="ss-own-exports">${exportsHtml}</div>` : '') +
    `</section>`
  )
}

export type DarkPatternKind =
  | 'prechecked_opt_in'
  | 'confirmshaming'
  | 'fake_urgency'
  | 'hostage_copy'

export interface DarkPatternFinding {
  kind: DarkPatternKind
  match: string
  snippet: string
}

const OPT_IN_KEYWORD_RE = /(?:marketing|newsletter|promo|sms|textIt|updates|offers)/i
const CHECKBOX_TYPE_RE = /\btype\s*=\s*(?:"checkbox"|'checkbox'|checkbox)(?=\s|\/?>|$)/i
const CHECKED_ATTR_RE = /(?:^|\s)checked(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+))?(?=\s|\/?>|$)/i
const ID_ATTR_RE = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/i

const CONFIRMSHAMING_RES: readonly RegExp[] = [
  /no thanks,\s*i hate/gi,
  /i don(?:'|\u2019|&#39;|&apos;)t want to save/gi,
  /i prefer paying more/gi,
  /keep overpaying/gi,
  /no,\s*i like losing/gi,
]

const FAKE_URGENCY_RES: readonly RegExp[] = [
  /\bonly\s+[0-9]+\s+left\b/gi,
  /\bact now before\b/gi,
  /\bspots disappearing\b/gi,
]

const HOSTAGE_COPY_RES: readonly RegExp[] = [
  /to release the guests(?:'|\u2019|&#39;|&apos;) photos/gi,
  /remove the watermark/gi,
  /upgrade to export/gi,
  /upgrade to download/gi,
  /contact us to cancel/gi,
  /contact support to delete/gi,
]

function makeSnippet(source: string, index: number, length: number): string {
  const start = Math.max(0, index - 40)
  const end = Math.min(source.length, index + length + 40)
  return source.slice(start, end).replace(/\s+/g, ' ').trim()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function getSurroundingLabelText(html: string, inputStart: number, inputEnd: number, inputId: string | null): string {
  const parts: string[] = []

  // 1. Check enclosing <label ...>...</label>
  const before = html.slice(0, inputStart)
  const lastLabelOpen = before.toLowerCase().lastIndexOf('<label')
  const lastLabelClose = before.toLowerCase().lastIndexOf('</label>')
  if (lastLabelOpen !== -1 && lastLabelOpen > lastLabelClose) {
    const afterLabelClose = html.toLowerCase().indexOf('</label>', inputEnd)
    if (afterLabelClose !== -1) {
      parts.push(html.slice(lastLabelOpen, afterLabelClose))
    }
  }

  // 2. Check explicit <label for="id">...</label>
  if (inputId) {
    const forRe = new RegExp(
      `<label\\b[^>]*\\bfor\\s*=\\s*(?:"${escapeRegExp(inputId)}"|'${escapeRegExp(inputId)}'|${escapeRegExp(inputId)})[^>]*>([\\s\\S]*?)<\\/label>`,
      'gi',
    )
    let forMatch: RegExpExecArray | null
    while ((forMatch = forRe.exec(html)) !== null) {
      parts.push(forMatch[1])
    }
  }

  // 3. Immediate adjacent text after the input until next boundary element
  const tail = html.slice(inputEnd, inputEnd + 160)
  const boundaryIdx = tail.search(/<(?:input|select|textarea|button|\/div|\/p|\/li|\/form|\/section|\/fieldset|br)\b/i)
  const immediate = boundaryIdx === -1 ? tail : tail.slice(0, boundaryIdx)
  parts.push(immediate.replace(/<[^>]+>/g, ' '))

  return parts.join(' ')
}

function scanPatterns(
  html: string,
  kind: DarkPatternKind,
  patterns: readonly RegExp[],
  out: DarkPatternFinding[],
): void {
  for (const baseRe of patterns) {
    const re = new RegExp(baseRe.source, baseRe.flags)
    let match: RegExpExecArray | null
    while ((match = re.exec(html)) !== null) {
      out.push({
        kind,
        match: match[0],
        snippet: makeSnippet(html, match.index, match[0].length),
      })
    }
  }
}

/**
 * Audit an HTML fragment for common dark patterns:
 * - prechecked_opt_in: pre-checked checkbox tied to marketing/newsletter/promo/sms/textIt/updates/offers
 * - confirmshaming: manipulative decline phrasing
 * - fake_urgency: artificial scarcity/countdown pressure phrasing
 * - hostage_copy: lock-in / ransom / obstructionist cancellation phrasing
 */
export function auditDarkPatterns(html: string): DarkPatternFinding[] {
  const source = String(html || '')
  const findings: DarkPatternFinding[] = []

  // 1. Pre-checked marketing/opt-in checkboxes
  const inputRe = /<input\b[^>]*>/gi
  let inputMatch: RegExpExecArray | null
  while ((inputMatch = inputRe.exec(source)) !== null) {
    const tag = inputMatch[0]
    if (!CHECKBOX_TYPE_RE.test(tag)) continue
    if (!CHECKED_ATTR_RE.test(tag)) continue

    const idMatch = ID_ATTR_RE.exec(tag)
    const inputId = idMatch ? (idMatch[1] ?? idMatch[2] ?? idMatch[3] ?? null) : null
    const surrounding = getSurroundingLabelText(
      source,
      inputMatch.index,
      inputMatch.index + tag.length,
      inputId,
    )
    if (OPT_IN_KEYWORD_RE.test(tag) || OPT_IN_KEYWORD_RE.test(surrounding)) {
      findings.push({
        kind: 'prechecked_opt_in',
        match: tag,
        snippet: makeSnippet(source, inputMatch.index, tag.length),
      })
    }
  }

  // 2-4. Copy-based dark patterns
  scanPatterns(source, 'confirmshaming', CONFIRMSHAMING_RES, findings)
  scanPatterns(source, 'fake_urgency', FAKE_URGENCY_RES, findings)
  scanPatterns(source, 'hostage_copy', HOSTAGE_COPY_RES, findings)

  return findings
}
