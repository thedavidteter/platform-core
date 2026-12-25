import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FOCUSABLE_SELECTOR,
  UI_CRAFT_CSS,
  buildToastPayload,
  isEscapeKey,
  renderAccessibleDialogHtml,
  renderEmptyStateHtml,
  renderSuiteActionBar,
  renderToastRegionHtml,
  sanitizeCraftHref,
} from '../src/ui/index.ts'
import {
  SS_UI_JS,
  renderSuiteActionBar as renderSuiteActionBarFromRoot,
} from '../src/index.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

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
  assert.ok(UI_CRAFT_CSS.includes('.ss-confirm-dialog'))
  assert.ok(UI_CRAFT_CSS.includes('.ss-confirm-dialog__btn--danger'))
  assert.ok(UI_CRAFT_CSS.includes('.ss-shortcut-dialog'))
  assert.ok(UI_CRAFT_CSS.includes('.ss-shortcut-dialog__kbd'))
  assert.ok(UI_CRAFT_CSS.includes('.ss-suite-bar'))
  assert.ok(UI_CRAFT_CSS.includes('.ss-suite-bar__item'))
  assert.ok(UI_CRAFT_CSS.includes('prefers-color-scheme: dark'))
})

test('renderSuiteActionBar is re-exported from root, escapes content, blocks unsafe URLs, and shows context', () => {
  assert.equal(renderSuiteActionBarFromRoot, renderSuiteActionBar)
  const html = renderSuiteActionBar(
    [
      { label: 'Tickets <VIP>', href: '/events/spring-gala/tickets', icon: '🎟️', badge: 42, active: true },
      { label: 'Live Wall', href: 'https://wall.setandsignal.com/spring-gala', external: true },
      { label: 'Bad JS', href: 'javascript:alert(1)' },
      { label: 'Bad Proto', href: '//evil.example/x' },
      { label: 'Bad CRLF', href: '/ok\r\nHeader: 1' },
    ],
    {
      id: 'suite-bar-1',
      ariaLabel: 'Event <suite> actions',
      contextLabel: 'Event',
      contextValue: 'Spring <Gala>',
      slug: 'spring-gala',
    },
  )

  assert.ok(html.includes('<nav id="suite-bar-1" class="ss-suite-bar"'))
  assert.ok(html.includes('aria-label="Event &lt;suite&gt; actions"'))
  assert.ok(html.includes('ss-suite-bar__context-label">Event<'))
  assert.ok(html.includes('ss-suite-bar__context-value ss-tabular">Spring &lt;Gala&gt;<'))
  assert.ok(html.includes('ss-suite-bar__slug ss-tabular">spring-gala<'))
  assert.ok(html.includes('Tickets &lt;VIP&gt;'))
  assert.ok(html.includes('ss-suite-bar__badge ss-tabular">42<'))
  assert.ok(html.includes('is-active'))
  assert.ok(html.includes('aria-current="page"'))
  assert.ok(html.includes('target="_blank" rel="noopener noreferrer"'))
  assert.ok(!html.includes('javascript:'))
  assert.ok(!html.includes('evil.example'))
  assert.ok(!html.includes('Header: 1'))
  assert.ok(!html.includes('<Gala>'))
})

test('ss-ui.js passes syntax & zero-innerHTML checks and exposes ssConfirm, ssShortcuts, and createSuiteActionBar', async () => {
  const jsPath = path.join(ROOT, 'src', 'ui', 'ss-ui.js')
  const jsFile = fs.readFileSync(jsPath, 'utf8')
  assert.equal(SS_UI_JS, jsFile)
  assert.doesNotMatch(jsFile, /innerHTML|outerHTML|document\.write/)
  execFileSync(process.execPath, ['--check', jsPath])

  function createMockEl(tagName: string) {
    const attrs = new Map<string, string>()
    const listeners = new Map<string, Array<(e?: any) => void>>()
    const classes = new Set<string>()
    const el: any = {
      tagName: tagName.toUpperCase(),
      children: [] as any[],
      parentNode: null as any,
      id: '',
      href: '',
      type: '',
      open: false,
      returnValue: '',
      isContentEditable: false,
      _textContent: '',
      get className() { return [...classes].join(' ') },
      set className(v: string) {
        classes.clear()
        for (const c of String(v).split(/\s+/).filter(Boolean)) classes.add(c)
      },
      classList: {
        add(c: string) { classes.add(c) },
        remove(c: string) { classes.delete(c) },
        contains(c: string) { return classes.has(c) },
      },
      get firstChild() { return el.children[0] || null },
      get textContent() { return el._textContent },
      set textContent(v: string) { el._textContent = String(v) },
      appendChild(child: any) {
        child.parentNode = el
        el.children.push(child)
        return child
      },
      removeChild(child: any) {
        const idx = el.children.indexOf(child)
        if (idx >= 0) {
          el.children.splice(idx, 1)
          child.parentNode = null
        }
        return child
      },
      setAttribute(k: string, v: string) { attrs.set(k, String(v)) },
      getAttribute(k: string) { return attrs.has(k) ? attrs.get(k)! : null },
      removeAttribute(k: string) { attrs.delete(k) },
      addEventListener(ev: string, fn: (e?: any) => void) {
        const arr = listeners.get(ev) || []
        arr.push(fn)
        listeners.set(ev, arr)
      },
      removeEventListener(ev: string, fn: (e?: any) => void) {
        const arr = listeners.get(ev) || []
        listeners.set(ev, arr.filter((f) => f !== fn))
      },
      dispatch(ev: string, payload: any = {}) {
        for (const fn of [...(listeners.get(ev) || [])]) fn(payload)
      },
      click() { el.dispatch('click', {}) },
      focus() {},
      showModal() {
        el.open = true
        el.setAttribute('open', '')
      },
      close(val?: string) {
        if (val !== undefined) el.returnValue = val
        el.open = false
        el.removeAttribute('open')
        el.dispatch('close', {})
      },
      findAll(pred: (n: any) => boolean): any[] {
        const res: any[] = []
        const walk = (n: any) => {
          if (pred(n)) res.push(n)
          for (const ch of n.children) walk(ch)
        }
        walk(el)
        return res
      },
    }
    return el
  }

  const prevDoc = (globalThis as any).document
  const prevWin = (globalThis as any).window
  const prevSSUI = (globalThis as any).SSUI
  const prevConfirm = (globalThis as any).ssConfirm
  const prevShortcuts = (globalThis as any).ssShortcuts
  const prevBar = (globalThis as any).createSuiteActionBar

  const docListeners = new Map<string, Array<(e?: any) => void>>()
  const body = createMockEl('body')
  const mockDoc = {
    body,
    activeElement: null,
    createElement: createMockEl,
    addEventListener(ev: string, fn: (e?: any) => void) {
      const arr = docListeners.get(ev) || []
      arr.push(fn)
      docListeners.set(ev, arr)
    },
    removeEventListener(ev: string, fn: (e?: any) => void) {
      const arr = docListeners.get(ev) || []
      docListeners.set(ev, arr.filter((f) => f !== fn))
    },
    dispatch(ev: string, payload: any) {
      for (const fn of [...(docListeners.get(ev) || [])]) fn(payload)
    },
  }

  try {
    ;(globalThis as any).document = mockDoc
    ;(globalThis as any).window = globalThis
    const fn = new Function(SS_UI_JS)
    fn()

    const ssConfirm = (globalThis as any).ssConfirm
    const ssShortcuts = (globalThis as any).ssShortcuts
    const createSuiteActionBar = (globalThis as any).createSuiteActionBar
    assert.equal(typeof ssConfirm, 'function')
    assert.equal((globalThis as any).SSUI.ssConfirm, ssConfirm)
    assert.equal(typeof ssShortcuts.register, 'function')
    assert.equal(typeof ssShortcuts.open, 'function')
    assert.equal((globalThis as any).SSUI.ssShortcuts, ssShortcuts)
    assert.equal(typeof createSuiteActionBar, 'function')
    assert.equal((globalThis as any).SSUI.createSuiteActionBar, createSuiteActionBar)

    // ssConfirm -> confirm resolves true
    const pConfirm = ssConfirm({
      title: 'Delete <event>?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      cancelLabel: 'Keep',
      tone: 'danger',
    })
    assert.equal(body.children.length, 1)
    const dlg1 = body.children[0]
    assert.equal(dlg1.tagName, 'DIALOG')
    assert.ok(dlg1.classList.contains('ss-confirm-dialog'))
    assert.ok(dlg1.classList.contains('ss-confirm-dialog--danger'))
    assert.equal(dlg1.getAttribute('closedby'), 'any')
    const confirmBtn = dlg1.findAll((n: any) => n.classList.contains('ss-confirm-dialog__btn--confirm'))[0]
    assert.ok(confirmBtn.classList.contains('ss-touch'))
    assert.ok(confirmBtn.classList.contains('ss-confirm-dialog__btn--danger'))
    confirmBtn.click()
    assert.equal(await pConfirm, true)
    assert.equal(body.children.length, 0)

    // ssConfirm -> cancel / Escape resolves false
    const pCancel = ssConfirm({ title: 'Publish show?', message: 'Go live now.' })
    const dlg2 = body.children[0]
    dlg2.dispatch('cancel', { preventDefault() {} })
    assert.equal(await pCancel, false)
    assert.equal(body.children.length, 0)

    // ssShortcuts -> register, '?' ignores inputs, opens on non-editable, Ctrl+K / Meta+K invokes onQuickJump
    let quickJumps = 0
    ssShortcuts.register(
      [
        { keys: 'G D', label: 'Go to Dashboard' },
        { keys: 'N', label: 'New event' },
      ],
      { onQuickJump: () => { quickJumps += 1 } },
    )
    assert.equal(ssShortcuts.list().length, 2)

    const inputEl = createMockEl('input')
    mockDoc.dispatch('keydown', { key: '?', target: inputEl, preventDefault() {} })
    assert.equal(body.children.length, 0)

    const editableDiv = createMockEl('div')
    editableDiv.setAttribute('contenteditable', 'true')
    const nestedSpan = createMockEl('span')
    editableDiv.appendChild(nestedSpan)
    mockDoc.dispatch('keydown', { key: '?', target: nestedSpan, preventDefault() {} })
    assert.equal(body.children.length, 0)

    mockDoc.dispatch('keydown', { key: 'k', metaKey: true, target: body, preventDefault() {} })
    assert.equal(quickJumps, 1)
    mockDoc.dispatch('keydown', { key: 'K', ctrlKey: true, target: body, preventDefault() {} })
    assert.equal(quickJumps, 2)

    mockDoc.dispatch('keydown', { key: '?', target: body, preventDefault() {} })
    assert.equal(body.children.length, 1)
    const scDlg = body.children[0]
    assert.ok(scDlg.classList.contains('ss-shortcut-dialog'))
    const kbdEls = scDlg.findAll((n: any) => n.tagName === 'KBD')
    assert.ok(kbdEls.some((k: any) => k.textContent === 'G D'))
    assert.ok(kbdEls.some((k: any) => k.textContent === '?'))
    ssShortcuts.close()
    assert.equal(body.children.length, 0)

    // createSuiteActionBar -> pure DOM nav, validates hrefs safely
    const nav = createSuiteActionBar(
      [
        { label: 'Overview', href: '/events/fall-fest', active: true, badge: 3 },
        { label: 'External', href: 'https://tickets.setandsignal.com/fall-fest', external: true },
        { label: 'Unsafe', href: 'javascript:alert(1)' },
        { label: 'ProtoRel', href: '//evil.example/x' },
      ],
      { contextLabel: 'Event', contextValue: 'Fall <Fest>', slug: 'fall-fest' },
    )
    assert.equal(nav.tagName, 'NAV')
    assert.ok(nav.classList.contains('ss-suite-bar'))
    const links = nav.findAll((n: any) => n.tagName === 'A')
    assert.equal(links.length, 2)
    assert.equal(links[0].getAttribute('href'), '/events/fall-fest')
    assert.equal(links[0].getAttribute('aria-current'), 'page')
    assert.equal(links[1].getAttribute('target'), '_blank')
    const ctxVal = nav.findAll((n: any) => n.classList.contains('ss-suite-bar__context-value'))[0]
    assert.equal(ctxVal.textContent, 'Fall <Fest>')
  } finally {
    ;(globalThis as any).document = prevDoc
    ;(globalThis as any).window = prevWin
    ;(globalThis as any).SSUI = prevSSUI
    ;(globalThis as any).ssConfirm = prevConfirm
    ;(globalThis as any).ssShortcuts = prevShortcuts
    ;(globalThis as any).createSuiteActionBar = prevBar
  }
})
