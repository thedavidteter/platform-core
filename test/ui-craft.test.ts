import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FOCUSABLE_SELECTOR,
  TOOLBOX_APPS,
  TOOLBOX_PHASES,
  UI_CRAFT_CSS,
  buildToastPayload,
  buildToolboxHref,
  isEscapeKey,
  renderAccessibleDialogHtml,
  renderEmptyStateHtml,
  renderSuiteActionBar,
  renderToastRegionHtml,
  renderToolboxBreadcrumb,
  sanitizeCraftHref,
} from '../src/ui/index.ts'
import {
  SS_UI_JS,
  TOOLBOX_APPS as TOOLBOX_APPS_FROM_ROOT,
  TOOLBOX_PHASES as TOOLBOX_PHASES_FROM_ROOT,
  buildToolboxHref as buildToolboxHrefFromRoot,
  renderSuiteActionBar as renderSuiteActionBarFromRoot,
  renderToolboxBreadcrumb as renderToolboxBreadcrumbFromRoot,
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
  assert.ok(UI_CRAFT_CSS.includes('.ss-toolbox-crumb'))
  assert.ok(UI_CRAFT_CSS.includes('scrollbar-width: none'))
  assert.ok(UI_CRAFT_CSS.includes('.ss-toolbox-crumb::-webkit-scrollbar'))
  assert.ok(UI_CRAFT_CSS.includes('min-height: 28px'))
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

test('TOOLBOX_PHASES and TOOLBOX_APPS define ordered 4-phase taxonomy and re-export from root', () => {
  assert.equal(TOOLBOX_PHASES_FROM_ROOT, TOOLBOX_PHASES)
  assert.equal(TOOLBOX_APPS_FROM_ROOT, TOOLBOX_APPS)
  assert.equal(buildToolboxHrefFromRoot, buildToolboxHref)
  assert.equal(renderToolboxBreadcrumbFromRoot, renderToolboxBreadcrumb)

  assert.equal(TOOLBOX_PHASES.length, 4)
  assert.deepEqual(
    TOOLBOX_PHASES.map((p) => [p.id, p.label, p.shortTag, p.order]),
    [
      ['plan', '1 · Plan & Book', 'PLAN', 1],
      ['sell', '2 · Sell & Promote', 'SELL', 2],
      ['show', '3 · Run the Show', 'SHOW', 3],
      ['close', '4 · Capture & Close', 'CLOSE', 4],
    ],
  )
  assert.equal(
    TOOLBOX_APPS.length,
    TOOLBOX_PHASES.reduce((sum, p) => sum + p.apps.length, 0),
  )
  assert.equal(TOOLBOX_APPS.length, 20)
  const ids = new Set(TOOLBOX_APPS.map((a) => a.id))
  assert.equal(ids.size, TOOLBOX_APPS.length)
  assert.ok(ids.has('advance'))
  assert.ok(ids.has('social-engine'))
  assert.ok(ids.has('settlement'))
  assert.ok(ids.has('darkroom'))
})

test('buildToolboxHref handles empty ctx, full ctx, app-specific params, hubOrigin, and XSS rejection', () => {
  // Unknown tool falls back to Hub Console
  assert.equal(buildToolboxHref('nonexistent'), 'https://setandsignal.com/console')

  // Empty / null ctx returns clean base URLs
  assert.equal(buildToolboxHref('advance'), '/advance')
  assert.equal(buildToolboxHref('sponsors', null), '/sponsors')
  assert.equal(buildToolboxHref('clips-desk', {}), '/desk')
  assert.equal(buildToolboxHref('settlement', { id: '   ', title: '' }), 'https://tickets.setandsignal.com/settlement')
  assert.equal(buildToolboxHref('social-engine', {}), 'https://social.setandsignal.com/console')
  assert.equal(buildToolboxHref('door'), 'https://tickets.setandsignal.com/door')

  // hubOrigin prepended for internal paths only when valid http(s) origin
  assert.equal(
    buildToolboxHref('advance', { id: 'ev-42', title: 'Fall Gala', date: '2026-10-15', venue: 'The Vault' }, { hubOrigin: 'https://hub.example/' }),
    'https://hub.example/advance?event=ev-42&title=Fall%20Gala&date=2026-10-15&venue=The%20Vault',
  )
  assert.equal(
    buildToolboxHref('sponsors', { id: 99, title: 'Jazz Night' }, { hubOrigin: 'javascript:alert(1)' }),
    '/sponsors?event=99&title=Jazz%20Night',
  )
  assert.equal(
    buildToolboxHref('settlement', { id: 'show 7' }, { hubOrigin: 'https://hub.example' }),
    'https://tickets.setandsignal.com/settlement?event=show%207&eventId=show%207',
  )

  // Full context for social-engine uses prefill_* with fallback URL
  const socialDefaultUrl = new URL(
    buildToolboxHref('social-engine', {
      id: 'ev/100',
      title: '  Rooftop Set  ',
      date: '2026-11-01',
      venue: 'Main Deck',
    }),
  )
  assert.equal(socialDefaultUrl.origin + socialDefaultUrl.pathname, 'https://social.setandsignal.com/console')
  assert.equal(socialDefaultUrl.searchParams.get('prefill_title'), 'Rooftop Set')
  assert.equal(socialDefaultUrl.searchParams.get('prefill_date'), '2026-11-01')
  assert.equal(socialDefaultUrl.searchParams.get('prefill_venue'), 'Main Deck')
  assert.equal(socialDefaultUrl.searchParams.get('prefill_url'), 'https://setandsignal.com/n/ev%2F100')

  // Explicit safe eventUrl overrides default
  const socialCustomUrl = new URL(
    buildToolboxHref('social-engine', {
      id: 'ev-1',
      title: 'Launch',
      eventUrl: 'https://tickets.setandsignal.com/launch',
    }),
  )
  assert.equal(socialCustomUrl.searchParams.get('prefill_url'), 'https://tickets.setandsignal.com/launch')

  // Unsafe eventUrl is rejected
  const socialBadUrl = buildToolboxHref('social-engine', {
    id: 'ev-1',
    title: 'Launch',
    eventUrl: 'javascript:alert(1)',
  })
  assert.ok(!socialBadUrl.includes('javascript:'))
  assert.equal(new URL(socialBadUrl).searchParams.get('prefill_url'), null)

  const socialProtoRel = buildToolboxHref('social-engine', {
    id: 'ev-1',
    eventUrl: '//evil.example/steal',
  })
  assert.ok(!socialProtoRel.includes('evil.example'))
  assert.equal(new URL(socialProtoRel).searchParams.get('prefill_url'), null)

  // Settlement includes both event and eventId plus title, date, venue
  const settlementUrl = new URL(
    buildToolboxHref('settlement', {
      id: 's-12',
      title: 'Late Show',
      date: '2026-12-31',
      venue: 'Room A',
    }),
  )
  assert.equal(settlementUrl.searchParams.get('event'), 's-12')
  assert.equal(settlementUrl.searchParams.get('eventId'), 's-12')
  assert.equal(settlementUrl.searchParams.get('title'), 'Late Show')
  assert.equal(settlementUrl.searchParams.get('date'), '2026-12-31')
  assert.equal(settlementUrl.searchParams.get('venue'), 'Room A')

  // Minimal-context apps only forward event and title
  const doorUrl = new URL(
    buildToolboxHref('door', {
      id: 'd-5',
      title: 'Doors 8pm',
      date: '2026-12-31',
      venue: 'Ignored Venue',
    }),
  )
  assert.equal(doorUrl.searchParams.get('event'), 'd-5')
  assert.equal(doorUrl.searchParams.get('title'), 'Doors 8pm')
  assert.equal(doorUrl.searchParams.get('date'), null)
  assert.equal(doorUrl.searchParams.get('venue'), null)
})

test('renderToolboxBreadcrumb leads with Hub Console, skips current & console views, forwards ctx, and escapes HTML', () => {
  const html = renderToolboxBreadcrumb(
    'settlement',
    { id: 'ev-1', title: 'Gala <Night>', date: '2026-10-20', venue: 'Hall & Bar' },
    { maxSiblings: 4, hubOrigin: 'https://setandsignal.com' },
  )

  assert.ok(html.startsWith('<nav class="ss-toolbox-crumb" aria-label="Event Toolbox navigation" data-toolbox-current="settlement">'))
  assert.ok(html.includes('<a class="ss-toolbox-crumb__hub" href="https://setandsignal.com/console">← Hub Console</a>'))
  assert.ok(!html.includes('data-toolbox-app="settlement"'))
  assert.ok(!html.includes('data-toolbox-app="talent-roster"'))
  assert.ok(!html.includes('data-toolbox-app="venues"'))
  assert.ok(html.includes('data-toolbox-app="clips-desk"'))
  assert.ok(html.includes('data-toolbox-app="darkroom"'))
  assert.ok(html.includes('rel="noopener noreferrer"'))
  assert.ok(!html.includes('<Night>'))
  assert.ok(html.includes('Gala%20%3CNight%3E'))

  const siblingMatches = html.match(/data-toolbox-app="/g) || []
  assert.equal(siblingMatches.length, 4)

  // Escapes currentAppId & rejects unsafe hubUrl
  const escaped = renderToolboxBreadcrumb('"><script>alert(1)</script>', null, {
    hubUrl: 'javascript:alert(1)',
    maxSiblings: 2,
  })
  assert.ok(escaped.includes('data-toolbox-current="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"'))
  assert.ok(escaped.includes('href="https://setandsignal.com/console">← Hub Console</a>'))
  assert.ok(!escaped.includes('<script>'))
  assert.ok(!escaped.includes('javascript:'))
  assert.equal((escaped.match(/data-toolbox-app="/g) || []).length, 2)
})
