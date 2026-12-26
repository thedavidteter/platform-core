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
  TOOLBOX_RIBBON_CSS,
  UI_CRAFT_CSS,
  buildHubConsoleHref,
  buildToastPayload,
  buildToolboxHref,
  buildToolboxRibbonScript,
  canonicalCleanUrlRedirect,
  isEscapeKey,
  renderAccessibleDialogHtml,
  renderEmptyStateHtml,
  renderSuiteActionBar,
  renderToastRegionHtml,
  renderToolboxBreadcrumb,
  renderToolboxRibbonHtml,
  sanitizeCraftHref,
} from '../src/ui/index.ts'
import {
  SS_UI_JS,
  TOOLBOX_APPS as TOOLBOX_APPS_FROM_ROOT,
  TOOLBOX_PHASES as TOOLBOX_PHASES_FROM_ROOT,
  TOOLBOX_RIBBON_CSS as TOOLBOX_RIBBON_CSS_FROM_ROOT,
  buildHubConsoleHref as buildHubConsoleHrefFromRoot,
  buildToolboxHref as buildToolboxHrefFromRoot,
  buildToolboxRibbonScript as buildToolboxRibbonScriptFromRoot,
  canonicalCleanUrlRedirect as canonicalCleanUrlRedirectFromRoot,
  renderSuiteActionBar as renderSuiteActionBarFromRoot,
  renderToolboxBreadcrumb as renderToolboxBreadcrumbFromRoot,
  renderToolboxRibbonHtml as renderToolboxRibbonHtmlFromRoot,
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
  assert.equal(TOOLBOX_APPS.length, 22)
  const ids = new Set(TOOLBOX_APPS.map((a) => a.id))
  assert.equal(ids.size, TOOLBOX_APPS.length)
  assert.ok(ids.has('advance'))
  assert.ok(ids.has('social-engine'))
  assert.ok(ids.has('settlement'))
  assert.ok(ids.has('darkroom'))
  assert.ok(ids.has('stateman'))
  assert.ok(ids.has('indie-webring'))

  const expectedFeatures: Record<string, string> = {
    opentix: 'ticketing',
    door: 'ticketing',
    settlement: 'ticketing',
    photobooth: 'booth',
    darkroom: 'darkroom',
    'social-engine': 'social',
    openstudio: 'studio',
    'qr-studio': 'qr',
    advance: 'advance',
    sponsors: 'sponsors',
    partners: 'partners',
    stateman: 'sites',
    'indie-webring': 'webring',
    'run-of-show': 'stage',
    toolbox: 'stage',
    'dmx-god': 'stage',
    layout: 'stage',
    'song-appeal': 'songappeal',
    'box-office': 'retail',
    'clips-desk': 'clips',
    'talent-roster': 'console',
    venues: 'console',
  }
  for (const app of TOOLBOX_APPS) {
    assert.equal(typeof app.feature, 'string', `missing feature on ${app.id}`)
    assert.ok(app.feature!.length > 0, `empty feature on ${app.id}`)
    assert.equal(app.feature, expectedFeatures[app.id], `wrong feature on ${app.id}`)
  }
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

test('buildHubConsoleHref and buildToolboxHref forward theme, from, hub/console, and social-engine event id', () => {
  assert.equal(buildHubConsoleHrefFromRoot, buildHubConsoleHref)
  assert.equal(renderToolboxRibbonHtmlFromRoot, renderToolboxRibbonHtml)
  assert.equal(buildToolboxRibbonScriptFromRoot, buildToolboxRibbonScript)
  assert.equal(TOOLBOX_RIBBON_CSS_FROM_ROOT, TOOLBOX_RIBBON_CSS)

  // Bare Hub link
  assert.equal(buildHubConsoleHref(), 'https://setandsignal.com/console')
  assert.equal(buildHubConsoleHref(null), 'https://setandsignal.com/console')
  assert.equal(buildHubConsoleHref({}), 'https://setandsignal.com/console')

  // With event id and theme
  assert.equal(
    buildHubConsoleHref({ id: 'ev/42', theme: 'dark' }),
    'https://setandsignal.com/console?event=ev%2F42&theme=dark',
  )
  assert.equal(
    buildHubConsoleHref({ theme: 'light' }, { hubOrigin: 'https://hub.example///' }),
    'https://hub.example/console?theme=light',
  )

  // Unsafe hubOrigin and invalid theme rejected
  assert.equal(
    buildHubConsoleHref({ id: 'e-1', theme: 'neon' as any }, { hubOrigin: 'javascript:alert(1)' }),
    'https://setandsignal.com/console?event=e-1',
  )
  assert.equal(
    buildHubConsoleHref({ id: 'e-1', theme: 'dark' }, { hubOrigin: '//evil.example' }),
    'https://setandsignal.com/console?event=e-1&theme=dark',
  )
  assert.equal(
    buildHubConsoleHref({ id: 'e-1' }, { hubOrigin: 'https://evil.example/path' }),
    'https://setandsignal.com/console?event=e-1',
  )

  // buildToolboxHref supports 'hub' and 'console'
  assert.equal(
    buildToolboxHref('hub', { id: 'h-9', theme: 'dark' }),
    'https://setandsignal.com/console?event=h-9&theme=dark',
  )
  assert.equal(
    buildToolboxHref('console', { id: 'c-2', theme: 'light' }, { hubOrigin: 'https://staging.setandsignal.com/' }),
    'https://staging.setandsignal.com/console?event=c-2&theme=light',
  )

  // buildToolboxHref forwards theme & safe from, drops unsafe from/theme
  assert.equal(
    buildToolboxHref('advance', { id: 'ev-7', theme: 'dark', from: 'hub' }),
    '/advance?event=ev-7&theme=dark&from=hub',
  )
  assert.equal(
    buildToolboxHref('opentix', { id: 'ev-7', theme: 'purple' as any, from: 'bad value!' }),
    'https://tickets.setandsignal.com/admin?event=ev-7',
  )

  // social-engine includes event id alongside prefill_* params, plus theme & from
  const socialUrl = new URL(
    buildToolboxHref('social-engine', {
      id: 'ev-77',
      title: 'Friday Show',
      date: '2026-12-01',
      venue: 'Main Room',
      theme: 'dark',
      from: 'hub',
    }),
  )
  assert.equal(socialUrl.searchParams.get('event'), 'ev-77')
  assert.equal(socialUrl.searchParams.get('prefill_title'), 'Friday Show')
  assert.equal(socialUrl.searchParams.get('prefill_date'), '2026-12-01')
  assert.equal(socialUrl.searchParams.get('prefill_venue'), 'Main Room')
  assert.equal(socialUrl.searchParams.get('prefill_url'), 'https://setandsignal.com/n/ev-77')
  assert.equal(socialUrl.searchParams.get('theme'), 'dark')
  assert.equal(socialUrl.searchParams.get('from'), 'hub')
})

test('TOOLBOX_RIBBON_CSS and renderToolboxRibbonHtml satisfy design, theme, print, and XSS requirements', () => {
  assert.ok(TOOLBOX_RIBBON_CSS.includes('#0B0D10'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('#FF6600'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('data-ss-theme="dark"'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('data-ss-theme="light"'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('@media (prefers-color-scheme: light)'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('@media print'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('height: 40px'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('min-width: 1024px'))
  assert.doesNotMatch(TOOLBOX_RIBBON_CSS, /\bnight\b/i)

  const ribbonSrc = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'toolbox-ribbon.ts'), 'utf8')
  assert.doesNotMatch(ribbonSrc, /\bnight\b/i)
  assert.doesNotMatch(ribbonSrc, /innerHTML|outerHTML|document\.write/)

  const html = renderToolboxRibbonHtml(
    'settlement',
    { id: 'ev-9', title: 'Gala <Show>', date: '2026-12-10', theme: 'dark' },
    { conditional: 'hub-or-auth', hubOrigin: 'https://setandsignal.com' },
  )
  assert.ok(html.includes('<nav id="ss-toolbox-ribbon"'))
  assert.ok(html.includes('data-ss-app="settlement"'))
  assert.ok(html.includes('data-ss-conditional="hub-or-auth"'))
  assert.ok(html.includes(' hidden '))
  assert.ok(html.includes('[S&amp;S]'))
  assert.ok(html.includes('← Hub'))
  assert.ok(html.includes('Gala &lt;Show&gt; · 2026-12-10'))
  assert.ok(!html.includes('<Show>'))
  assert.ok(html.includes('data-ss-tb-phase="close" aria-current="true"'))
  assert.ok(html.includes('https://setandsignal.com/console?event=ev-9&amp;theme=dark'))

  const escaped = renderToolboxRibbonHtml('"><script>alert(1)</script>', null, {
    id: 'rib"id',
    conditional: 'always',
  })
  assert.ok(escaped.includes('id="rib&quot;id"'))
  assert.ok(escaped.includes('data-ss-app="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"'))
  assert.ok(!escaped.includes(' hidden '))
  assert.ok(!escaped.includes('<script>'))
})

test('buildToolboxRibbonScript emits valid safe classic JS and operates cleanly in a DOM mock', () => {
  const script = buildToolboxRibbonScript({
    defaultAppId: 'opentix',
    hubOrigin: 'https://setandsignal.com',
    conditional: 'always',
  })
  assert.doesNotMatch(script, /innerHTML|outerHTML|document\.write/)
  assert.ok(script.includes('ss_toolbox_ctx'))
  assert.ok(script.includes('ss_toolbox_theme'))
  assert.ok(script.includes('SSToolboxRibbon'))
  assert.ok(script.includes('#0B0D10'))
  assert.ok(script.includes('#FF6600'))
  assert.ok(script.includes('social-engine'))
  // Syntax check
  const compiled = new Function(script)
  assert.equal(typeof compiled, 'function')

  function createRibbonEl(tagName: string) {
    const attrs = new Map<string, string>()
    const listeners = new Map<string, Array<(e?: any) => void>>()
    const el: any = {
      tagName: tagName.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      value: '',
      children: [] as any[],
      parentNode: null as any,
      style: {} as Record<string, string>,
      dataset: {} as Record<string, string>,
      isContentEditable: false,
      get firstChild() { return el.children[0] || null },
      appendChild(ch: any) {
        ch.parentNode = el
        el.children.push(ch)
        return ch
      },
      insertBefore(ch: any, ref: any) {
        ch.parentNode = el
        const idx = el.children.indexOf(ref)
        if (idx >= 0) el.children.splice(idx, 0, ch)
        else el.children.push(ch)
        return ch
      },
      removeChild(ch: any) {
        const idx = el.children.indexOf(ch)
        if (idx >= 0) {
          el.children.splice(idx, 1)
          ch.parentNode = null
        }
        return ch
      },
      setAttribute(k: string, v: string) { attrs.set(k, String(v)) },
      getAttribute(k: string) { return attrs.has(k) ? attrs.get(k)! : null },
      removeAttribute(k: string) { attrs.delete(k) },
      addEventListener(ev: string, fn: (e?: any) => void) {
        const arr = listeners.get(ev) || []
        arr.push(fn)
        listeners.set(ev, arr)
      },
      click() {
        for (const fn of [...(listeners.get('click') || [])]) fn({ target: el, stopPropagation() {} })
      },
      focus() {},
      getBoundingClientRect() { return { left: 100, bottom: 40 } },
      querySelector(sel: string): any {
        return el.querySelectorAll(sel)[0] || null
      },
      querySelectorAll(sel: string): any[] {
        const out: any[] = []
        const matches = (n: any) => {
          if (sel === '[data-ss-tb-hub]') return n.getAttribute('data-ss-tb-hub') !== null
          if (sel === '[data-ss-tb-tool]') return n.getAttribute('data-ss-tb-tool') !== null
          if (sel === '.ss-tb-theme') return String(n.className).split(/\s+/).includes('ss-tb-theme')
          if (sel === '[data-ss-toolbox-ribbon]') return n.getAttribute('data-ss-toolbox-ribbon') !== null
          return false
        }
        const walk = (n: any) => {
          for (const ch of n.children) {
            if (matches(ch)) out.push(ch)
            walk(ch)
          }
        }
        walk(el)
        return out
      },
    }
    return el
  }

  function runWithEnv(opts: { search: string; conditional: 'always' | 'hub-or-auth'; authed?: boolean; ground?: string }) {
    const store = new Map<string, string>()
    const head = createRibbonEl('head')
    const body = createRibbonEl('body')
    const docEl = createRibbonEl('html')
    if (opts.ground) docEl.setAttribute('data-ground', opts.ground)
    const docListeners = new Map<string, Array<(e?: any) => void>>()
    const events: any[] = []

    const mockDoc: any = {
      head,
      body,
      documentElement: docEl,
      readyState: 'complete',
      currentScript: null,
      createElement: createRibbonEl,
      getElementById(id: string) {
        const all = [...head.children, ...body.children]
        return all.find((n: any) => n.id === id) || null
      },
      querySelector(sel: string) { return body.querySelector(sel) },
      addEventListener(ev: string, fn: (e?: any) => void) {
        const arr = docListeners.get(ev) || []
        arr.push(fn)
        docListeners.set(ev, arr)
      },
      dispatch(ev: string, payload: any) {
        for (const fn of [...(docListeners.get(ev) || [])]) fn(payload)
      },
    }
    const mockWin: any = {
      location: { search: opts.search, href: 'https://tickets.setandsignal.com/admin' },
      innerWidth: 1280,
      __ssAuthed: opts.authed,
      sessionStorage: {
        getItem: (k: string) => store.has(k) ? store.get(k)! : null,
        setItem: (k: string, v: string) => { store.set(k, String(v)) },
        removeItem: (k: string) => { store.delete(k) },
      },
      matchMedia: () => ({ matches: false }),
      dispatchEvent: (ev: any) => { events.push(ev) },
    }
    mockWin.top = mockWin
    mockWin.self = mockWin

    const s = buildToolboxRibbonScript({
      defaultAppId: 'opentix',
      hubOrigin: 'https://setandsignal.com',
      conditional: opts.conditional,
    })
    const runner = new Function('window', 'document', 'CustomEvent', s)
    runner(
      mockWin,
      mockDoc,
      class MockCustomEvent {
        type: string
        detail: any
        constructor(type: string, init: any) {
          this.type = type
          this.detail = init?.detail
        }
      },
    )
    return { mockWin, mockDoc, head, body, docEl, store, events }
  }

  // Conditional gating: anonymous without query/storage removes static shell & leaves ssTheme untouched
  const gated = runWithEnv({ search: '', conditional: 'hub-or-auth', authed: false })
  assert.equal(gated.mockWin.SSToolboxRibbon, undefined)
  assert.equal(gated.docEl.dataset.ssTheme, undefined)
  assert.equal(gated.body.children.length, 0)

  // Always mode with URL params + paper ground -> dark removes data-ground, light restores it
  const mounted = runWithEnv({
    search: '?event=ev-55&title=Launch%20Party&date=2026-12-20&theme=dark&from=hub',
    conditional: 'hub-or-auth',
    ground: 'paper',
  })
  assert.ok(mounted.mockWin.SSToolboxRibbon)
  assert.equal(mounted.docEl.dataset.ssTheme, 'dark')
  assert.equal(mounted.docEl.getAttribute('data-ground'), null)
  assert.equal(mounted.docEl.getAttribute('data-ss-default-ground'), 'paper')
  assert.equal(mounted.head.children.length, 1)
  assert.equal(mounted.head.children[0].id, 'ss-toolbox-ribbon-css')
  assert.equal(
    mounted.mockWin.SSToolboxRibbon.buildHref('social-engine'),
    'https://social.setandsignal.com/console?event=ev-55&prefill_title=Launch%20Party&prefill_date=2026-12-20&prefill_url=https%3A%2F%2Fsetandsignal.com%2Fn%2Fev-55&theme=dark&from=hub',
  )
  assert.equal(
    mounted.mockWin.SSToolboxRibbon.buildHref('hub'),
    'https://setandsignal.com/console?event=ev-55&theme=dark',
  )
  assert.ok(mounted.store.get('ss_toolbox_ctx')?.includes('ev-55'))
  assert.equal(mounted.store.get('ss_toolbox_theme'), 'dark')

  // Toggle theme to light -> restores data-ground="paper" & fires CustomEvent
  mounted.mockWin.SSToolboxRibbon.setTheme('light')
  assert.equal(mounted.docEl.dataset.ssTheme, 'light')
  assert.equal(mounted.docEl.getAttribute('data-ground'), 'paper')
  assert.equal(mounted.events.length, 1)
  assert.equal(mounted.events[0].type, 'ss-toolbox-theme')
  assert.equal(mounted.events[0].detail.theme, 'light')
  assert.equal(
    mounted.mockWin.SSToolboxRibbon.buildHref('hub'),
    'https://setandsignal.com/console?event=ev-55&theme=light',
  )

  // Command palette opens on Ctrl+K and closes on Escape
  mounted.mockDoc.dispatch('keydown', { key: 'k', ctrlKey: true, target: mounted.body, preventDefault() {} })
  assert.ok(mounted.body.children.some((c: any) => c.className === 'ss-tb-palette'))
  mounted.mockDoc.dispatch('keydown', { key: 'Escape', target: mounted.body })
  assert.ok(!mounted.body.children.some((c: any) => c.className === 'ss-tb-palette'))
})

test('canonicalCleanUrlRedirect handles index, .html, .dc.html, embed, aliases, skips, and malformed input', () => {
  assert.equal(canonicalCleanUrlRedirectFromRoot, canonicalCleanUrlRedirect)

  // /index.html and /<dir>/index.html
  assert.equal(canonicalCleanUrlRedirect('https://setandsignal.com/index.html'), 'https://setandsignal.com/')
  assert.equal(canonicalCleanUrlRedirect('https://setandsignal.com/index.html?a=1&b=2'), 'https://setandsignal.com/?a=1&b=2')
  assert.equal(canonicalCleanUrlRedirect('https://setandsignal.com/dir/index.html'), 'https://setandsignal.com/dir/')
  assert.equal(canonicalCleanUrlRedirect('https://setandsignal.com/a/b/index.html?tab=2'), 'https://setandsignal.com/a/b/?tab=2')

  // .html stripping with query preserved
  assert.equal(canonicalCleanUrlRedirect('https://setandsignal.com/pricing.html?a=1'), 'https://setandsignal.com/pricing?a=1')
  assert.equal(canonicalCleanUrlRedirect('http://localhost:8787/about.html?x=1&y=2'), 'http://localhost:8787/about?x=1&y=2')

  // .dc.html skipped unless stripDcHtml: true
  assert.equal(canonicalCleanUrlRedirect('https://layout.setandsignal.com/layout-editor.dc.html'), null)
  assert.equal(
    canonicalCleanUrlRedirect('https://layout.setandsignal.com/layout-editor.dc.html', { stripDcHtml: true }),
    'https://layout.setandsignal.com/layout-editor',
  )
  assert.equal(
    canonicalCleanUrlRedirect('https://layout.setandsignal.com/layout-editor.dc.html?event=ev-1', { stripDcHtml: true }),
    'https://layout.setandsignal.com/layout-editor?event=ev-1',
  )

  // embed= preserved by default
  assert.equal(
    canonicalCleanUrlRedirect('https://layout.setandsignal.com/layout-editor.dc.html?embed=console', { stripDcHtml: true }),
    null,
  )
  assert.equal(
    canonicalCleanUrlRedirect('https://setandsignal.com/pricing.html?a=1&embed=1'),
    null,
  )
  assert.equal(
    canonicalCleanUrlRedirect('https://layout.setandsignal.com/layout-editor.dc.html?embed=console', {
      stripDcHtml: true,
      preserveEmbed: false,
    }),
    'https://layout.setandsignal.com/layout-editor?embed=console',
  )

  // aliases checked first and preserve query string
  assert.equal(
    canonicalCleanUrlRedirect('https://setandsignal.com/old.html?ref=nav', {
      aliases: { '/old.html': '/new-home' },
    }),
    'https://setandsignal.com/new-home?ref=nav',
  )
  assert.equal(
    canonicalCleanUrlRedirect('https://setandsignal.com/settings?tab=billing', {
      aliases: { '/settings': '/console?view=settings' },
    }),
    'https://setandsignal.com/console?view=settings&tab=billing',
  )
  // unsafe alias target & prototype keys ignored
  assert.equal(
    canonicalCleanUrlRedirect('https://setandsignal.com/toString', {
      aliases: { '/foo': '/bar' },
    }),
    null,
  )
  assert.equal(
    canonicalCleanUrlRedirect('https://setandsignal.com/bad', {
      aliases: { '/bad': '//evil.example' },
    }),
    null,
  )

  // Skipped prefixes
  for (const prefix of ['/api/', '/v1/', '/_platform/', '/vendor/', '/assets/', '/embed/', '/well-known/', '/.well-known/']) {
    assert.equal(canonicalCleanUrlRedirect(`https://setandsignal.com${prefix}foo.html`), null)
  }

  // Already canonical & malformed
  assert.equal(canonicalCleanUrlRedirect('https://setandsignal.com/'), null)
  assert.equal(canonicalCleanUrlRedirect('https://setandsignal.com/pricing?a=1'), null)
  assert.equal(canonicalCleanUrlRedirect(''), null)
  assert.equal(canonicalCleanUrlRedirect('/relative.html'), null)
  assert.equal(canonicalCleanUrlRedirect('javascript:alert(1)'), null)
  assert.equal(canonicalCleanUrlRedirect('https://user@setandsignal.com/pricing.html'), null)
  assert.equal(canonicalCleanUrlRedirect('https://setandsignal.com/pricing.html\r\nInject: 1'), null)
})

test('TOOLBOX_RIBBON_CSS includes Hub Sync, data-mode pills, and manage-apps styles in dark and light themes', () => {
  assert.ok(TOOLBOX_RIBBON_CSS.includes('.ss-tb-sync'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('.ss-tb-mode'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('.ss-tb-mode--live'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('.ss-tb-mode--demo'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('.ss-tb-mode--local'))
  assert.ok(TOOLBOX_RIBBON_CSS.includes('.ss-tb-pop-manage'))
})

test('buildToolboxRibbonScript supports setAccount filtering, Hub Sync, syncConnected: false, persistence, and setDataMode', () => {
  const script = buildToolboxRibbonScript({ defaultAppId: 'opentix', hubOrigin: 'https://setandsignal.com' })
  assert.doesNotMatch(script, /innerHTML|outerHTML|document\.write/)
  assert.doesNotMatch(script, /\bnight\b/i)
  assert.ok(script.includes('ss_toolbox_account'))
  assert.ok(script.includes('"feature":"ticketing"'))
  assert.equal(typeof new Function(script), 'function')

  function createEl(tagName: string) {
    const attrs = new Map<string, string>()
    const listeners = new Map<string, Array<(e?: any) => void>>()
    const el: any = {
      tagName: tagName.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      value: '',
      children: [] as any[],
      parentNode: null as any,
      style: {} as Record<string, string>,
      dataset: {} as Record<string, string>,
      isContentEditable: false,
      get firstChild() { return el.children[0] || null },
      appendChild(ch: any) { ch.parentNode = el; el.children.push(ch); return ch },
      insertBefore(ch: any, ref: any) {
        ch.parentNode = el
        const idx = el.children.indexOf(ref)
        if (idx >= 0) el.children.splice(idx, 0, ch)
        else el.children.push(ch)
        return ch
      },
      removeChild(ch: any) {
        const idx = el.children.indexOf(ch)
        if (idx >= 0) { el.children.splice(idx, 1); ch.parentNode = null }
        return ch
      },
      setAttribute(k: string, v: string) { attrs.set(k, String(v)) },
      getAttribute(k: string) { return attrs.has(k) ? attrs.get(k)! : null },
      removeAttribute(k: string) { attrs.delete(k) },
      addEventListener(ev: string, fn: (e?: any) => void) {
        const arr = listeners.get(ev) || []
        arr.push(fn)
        listeners.set(ev, arr)
      },
      click() {
        for (const fn of [...(listeners.get('click') || [])]) fn({ target: el, stopPropagation() {} })
      },
      focus() {},
      getBoundingClientRect() { return { left: 100, bottom: 40 } },
      findAll(pred: (n: any) => boolean): any[] {
        const out: any[] = []
        const walk = (n: any) => {
          for (const ch of n.children) {
            if (pred(ch)) out.push(ch)
            walk(ch)
          }
        }
        walk(el)
        return out
      },
      querySelector(sel: string): any { return el.querySelectorAll(sel)[0] || null },
      querySelectorAll(sel: string): any[] {
        return el.findAll((n: any) => {
          if (sel === '[data-ss-tb-hub]') return n.getAttribute('data-ss-tb-hub') !== null
          if (sel === '[data-ss-tb-tool]') return n.getAttribute('data-ss-tb-tool') !== null
          if (sel === '.ss-tb-theme') return String(n.className).split(/\s+/).includes('ss-tb-theme')
          if (sel === '[data-ss-toolbox-ribbon]') return n.getAttribute('data-ss-toolbox-ribbon') !== null
          return false
        })
      },
    }
    return el
  }

  function boot(sharedStore?: Map<string, string>) {
    const store = sharedStore || new Map<string, string>()
    const head = createEl('head')
    const body = createEl('body')
    const docEl = createEl('html')
    const docListeners = new Map<string, Array<(e?: any) => void>>()
    const mockDoc: any = {
      head,
      body,
      documentElement: docEl,
      readyState: 'complete',
      currentScript: null,
      createElement: createEl,
      getElementById(id: string) { return [...head.children, ...body.children].find((n: any) => n.id === id) || null },
      querySelector(sel: string) { return body.querySelector(sel) },
      addEventListener(ev: string, fn: (e?: any) => void) {
        const arr = docListeners.get(ev) || []
        arr.push(fn)
        docListeners.set(ev, arr)
      },
      dispatch(ev: string, payload: any) {
        for (const fn of [...(docListeners.get(ev) || [])]) fn(payload)
      },
    }
    const mockWin: any = {
      location: { search: '', href: 'https://tickets.setandsignal.com/admin' },
      innerWidth: 1280,
      sessionStorage: {
        getItem: (k: string) => store.has(k) ? store.get(k)! : null,
        setItem: (k: string, v: string) => { store.set(k, String(v)) },
        removeItem: (k: string) => { store.delete(k) },
      },
      matchMedia: () => ({ matches: false }),
      dispatchEvent() {},
    }
    mockWin.top = mockWin
    mockWin.self = mockWin
    new Function('window', 'document', 'CustomEvent', script)(mockWin, mockDoc, class {
      type: string
      init?: any
      constructor(type: string, init?: any) {
        this.type = type
        this.init = init
      }
    })
    return { api: mockWin.SSToolboxRibbon, body, mockDoc, store }
  }

  const env = boot()
  const nav = () => env.body.children.find((n: any) => n.id === 'ss-toolbox-ribbon')
  const phaseBtns = () => nav().findAll((n: any) => n.getAttribute('data-ss-tb-phase') !== null)
  const phaseIds = () => phaseBtns().map((n: any) => n.getAttribute('data-ss-tb-phase'))

  // Default (no account set): all 4 phases shown, Hub link shown, no Hub Sync pill, no mode pill
  assert.deepEqual(phaseIds(), ['plan', 'sell', 'show', 'close'])
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-hub') !== null).length, 1)
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-sync') !== null).length, 0)
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-mode') !== null).length, 0)
  assert.equal(env.api.getAccount(), null)
  assert.equal(env.api.getDataMode(), null)

  // House account via tier: 'house' -> all 4 phases + Hub Sync pill
  env.api.setAccount({ tier: 'house', enabledApps: ['opentix'], syncConnected: true })
  assert.deepEqual(phaseIds(), ['plan', 'sell', 'show', 'close'])
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-sync') !== null).length, 1)
  assert.ok(nav().findAll((n: any) => n.getAttribute('data-ss-tb-sync') !== null)[0].textContent.includes('Hub Sync'))
  assert.ok(env.store.get('ss_toolbox_account')?.includes('"tier":"house"'))

  // House account via enabledApps: ['*'] and via isHouseOperator: true
  env.api.setAccount({ enabledApps: ['*'] })
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-sync') !== null).length, 1)
  env.api.setAccount({ isHouseOperator: true, enabledApps: ['door'] })
  assert.deepEqual(phaseIds(), ['plan', 'sell', 'show', 'close'])
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-sync') !== null).length, 1)

  // Subset account with enabledApps -> filters phases, keeps currentAppId ('opentix'), hides empty phases, shows + Manage apps
  env.api.setAccount({ tier: 'pro', enabledApps: ['door'], syncConnected: true })
  assert.deepEqual(phaseIds(), ['sell', 'show']) // plan & close hidden (0 visible tools)
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-sync') !== null).length, 0)
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-hub') !== null).length, 1)

  // Inline quick-hops inside active phase ('sell') should have 0 siblings since only 'opentix' is enabled in 'sell'
  assert.equal(nav().findAll((n: any) => String(n.className).includes('ss-tb-inline-link')).length, 0)

  // Open 'sell' popover -> only opentix + Manage apps link
  phaseBtns()[0].click()
  const pop = env.body.children.find((n: any) => n.className === 'ss-tb-pop')
  assert.ok(pop)
  const popTools = pop.findAll((n: any) => n.getAttribute('data-ss-tb-tool') !== null).map((n: any) => n.getAttribute('data-ss-tb-tool'))
  assert.deepEqual(popTools, ['opentix'])
  const manageLink = pop.findAll((n: any) => n.getAttribute('data-ss-tb-manage') !== null)[0]
  assert.ok(manageLink)
  assert.equal(manageLink.textContent, '+ Manage apps')
  assert.equal(manageLink.getAttribute('href'), 'https://setandsignal.com/console?view=settings')

  // Palette also filtered to hub + opentix + door
  env.mockDoc.dispatch('keydown', { key: 'k', ctrlKey: true, target: env.body, preventDefault() {} })
  const palette = env.body.children.find((n: any) => n.className === 'ss-tb-palette')
  const palTools = palette.findAll((n: any) => n.getAttribute('data-ss-tb-tool') !== null).map((n: any) => n.getAttribute('data-ss-tb-tool'))
  assert.deepEqual(palTools, ['hub', 'opentix', 'door'])
  env.mockDoc.dispatch('keydown', { key: 'Escape', target: env.body })

  // Features-based filtering (no enabledApps array)
  env.api.setAccount({ tier: 'custom', features: { stage: false, console: false, advance: false, close: false, clips: false, darkroom: false, ticketing: true, studio: false, social: false, qr: false, sponsors: false, partners: false, songappeal: false, retail: false, booth: false } })
  assert.deepEqual(phaseIds(), ['sell', 'show', 'close']) // ticketing tools: opentix (sell), door (show), settlement (close)

  // Persistence across reload
  const reloaded = boot(env.store)
  assert.deepEqual(
    reloaded.body.children.find((n: any) => n.id === 'ss-toolbox-ribbon')
      .findAll((n: any) => n.getAttribute('data-ss-tb-phase') !== null)
      .map((n: any) => n.getAttribute('data-ss-tb-phase')),
    ['sell', 'show', 'close'],
  )

  // syncConnected: false hides ← Hub link & Hub palette item
  env.api.setAccount({ tier: 'pro', enabledApps: ['opentix'], syncConnected: false })
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-hub') !== null).length, 0)
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-sync') !== null).length, 0)
  assert.equal(nav().findAll((n: any) => String(n.className).includes('ss-tb-brand')).length, 1)
  env.mockDoc.dispatch('keydown', { key: 'k', ctrlKey: true, target: env.body, preventDefault() {} })
  const palNoHub = env.body.children.find((n: any) => n.className === 'ss-tb-palette')
  assert.deepEqual(
    palNoHub.findAll((n: any) => n.getAttribute('data-ss-tb-tool') !== null).map((n: any) => n.getAttribute('data-ss-tb-tool')),
    ['opentix'],
  )
  env.mockDoc.dispatch('keydown', { key: 'Escape', target: env.body })

  // clearAccount restores all 4 phases & Hub link
  env.api.clearAccount()
  assert.deepEqual(phaseIds(), ['plan', 'sell', 'show', 'close'])
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-hub') !== null).length, 1)

  // setDataMode: live / demo / local / custom label / null, positioned to the left of ⌘K
  const assertMode = (expectedMode: string, expectedText: string, expectedCls: string) => {
    const right = nav().findAll((n: any) => n.className === 'ss-tb-right')[0]
    assert.ok(right)
    const modeIdx = right.children.findIndex((n: any) => n.getAttribute('data-ss-tb-mode') === expectedMode)
    const kbdIdx = right.children.findIndex((n: any) => n.className === 'ss-tb-kbd')
    assert.ok(modeIdx >= 0 && modeIdx < kbdIdx, 'mode pill must be left of ⌘K')
    const pill = right.children[modeIdx]
    assert.equal(pill.getAttribute('role'), 'status')
    assert.ok(pill.className.includes(expectedCls))
    assert.equal(pill.textContent, expectedText)
  }

  env.api.setDataMode('live')
  assertMode('live', '● LIVE', 'ss-tb-mode--live')
  assert.deepEqual(env.api.getDataMode(), { mode: 'live', label: 'LIVE' })

  env.api.setDataMode('demo')
  assertMode('demo', '▲ DEMO DATA', 'ss-tb-mode--demo')

  env.api.setDataMode('local')
  assertMode('local', '○ LOCAL DRAFT', 'ss-tb-mode--local')

  env.api.setDataMode('demo', 'SAMPLE CALCULATOR')
  assertMode('demo', '▲ SAMPLE CALCULATOR', 'ss-tb-mode--demo')
  assert.deepEqual(env.api.getDataMode(), { mode: 'demo', label: 'SAMPLE CALCULATOR' })

  env.api.setDataMode('live', 'DOOR PAIRED')
  assertMode('live', '● DOOR PAIRED', 'ss-tb-mode--live')

  env.api.setDataMode('bogus' as any)
  assert.deepEqual(env.api.getDataMode(), { mode: 'live', label: 'DOOR PAIRED' })

  env.api.setDataMode(null)
  assert.equal(env.api.getDataMode(), null)
  assert.equal(nav().findAll((n: any) => n.getAttribute('data-ss-tb-mode') !== null).length, 0)
})
