import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FOCUSABLE_SELECTOR,
  UI_CRAFT_CSS,
  buildToastPayload,
  isEscapeKey,
  renderAccessibleDialogHtml,
  renderEmptyStateHtml,
  renderToastRegionHtml,
  sanitizeCraftHref,
} from '../src/ui/index.ts'

test('sanitizeCraftHref allows relative and http(s) URLs only', () => {
  assert.equal(sanitizeCraftHref('/pricing'), '/pricing')
  assert.equal(sanitizeCraftHref('https://setandsignal.com/help'), 'https://setandsignal.com/help')
  assert.equal(sanitizeCraftHref('javascript:alert(1)'), null)
  assert.equal(sanitizeCraftHref('//evil.example/x'), null)
  assert.equal(sanitizeCraftHref('/ok\r\nInject: 1'), null)
})

test('renderEmptyStateHtml escapes content, blocks unsafe URLs, and uses single primary CTA', () => {
  const html = renderEmptyStateHtml({
    title: 'No <shows> yet',
    description: 'Create your first show to unlock live ticket velocity.',
    icon: '🎟️',
    ctaLabel: 'Create Show',
    ctaHref: '/admin/new',
    secondaryLabel: 'Bad Link',
    secondaryHref: 'javascript:alert(1)',
  })
  assert.ok(html.includes('No &lt;shows&gt; yet'))
  assert.ok(html.includes('ss-btn-primary-solid'))
  assert.ok(!html.includes('javascript:'))
  assert.ok(html.includes('role="status"'))
})

test('renderToastRegionHtml, buildToastPayload, and renderAccessibleDialogHtml work safely', () => {
  const region = renderToastRegionHtml('my-toasts')
  assert.ok(region.includes('id="my-toasts"'))
  assert.ok(region.includes('aria-live="polite"'))

  const toast = buildToastPayload('  Saved show  ', 'success', { undoLabel: 'Undo' })
  assert.equal(toast.message, 'Saved show')
  assert.equal(toast.tone, 'success')
  assert.equal(toast.undoLabel, 'Undo')
  assert.equal(toast.durationMs, 4000)

  const errToast = buildToastPayload('Failed', 'error')
  assert.equal(errToast.durationMs, 7000)

  const dialog = renderAccessibleDialogHtml({
    id: 'dlg-1',
    title: 'Edit <Cue>',
    bodyHtml: '<p>Body</p>',
    closeLabel: 'Close cue editor',
  })
  assert.ok(dialog.includes('<dialog id="dlg-1"'))
  assert.ok(dialog.includes('closedby="any"'))
  assert.ok(!dialog.includes('role="dialog"'))
  assert.ok(!dialog.includes('aria-modal="true"'))
  assert.ok(dialog.includes('aria-labelledby="dlg-1-title"'))
  assert.ok(dialog.includes('Edit &lt;Cue&gt;'))
  assert.ok(dialog.includes('aria-label="Close cue editor"'))
  assert.ok(dialog.includes('data-ss-dialog-close'))

  assert.equal(isEscapeKey('Escape'), true)
  assert.equal(isEscapeKey('Esc'), true)
  assert.equal(isEscapeKey('Enter'), false)
  assert.ok(FOCUSABLE_SELECTOR.includes('button:not([disabled])'))
})

test('UI_CRAFT_CSS enforces 44px touch targets, tabular-nums, focus-visible, table wrappers, and modern dialog transitions', () => {
  assert.ok(UI_CRAFT_CSS.includes('--ss-touch-min: 44px'))
  assert.ok(UI_CRAFT_CSS.includes('font-variant-numeric: tabular-nums'))
  assert.ok(UI_CRAFT_CSS.includes(':focus-visible'))
  assert.ok(UI_CRAFT_CSS.includes('.ss-table-wrap'))
  assert.ok(UI_CRAFT_CSS.includes('overflow-x: auto'))
  assert.ok(UI_CRAFT_CSS.includes('prefers-reduced-motion'))
  assert.ok(UI_CRAFT_CSS.includes('dialog:modal'))
  assert.ok(UI_CRAFT_CSS.includes('overscroll-behavior: contain'))
  assert.ok(UI_CRAFT_CSS.includes('@starting-style'))
  assert.ok(UI_CRAFT_CSS.includes('transition-behavior: allow-discrete'))
})
