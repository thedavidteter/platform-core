import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import {
  RETENTION_CSS,
  SS_UI_JS,
  auditDarkPatterns,
  computeSmartEventDefaults,
  renderGoalGradientHtml,
  renderOwnershipBarHtml,
} from '../src/ui/index.ts'
import {
  RETENTION_CSS as RETENTION_CSS_ROOT,
  auditDarkPatterns as auditDarkPatternsRoot,
  computeSmartEventDefaults as computeSmartEventDefaultsRoot,
  renderGoalGradientHtml as renderGoalGradientHtmlRoot,
  renderOwnershipBarHtml as renderOwnershipBarHtmlRoot,
} from '../src/index.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function createMockElement(tagName) {
  const attrs = new Map()
  const listeners = new Map()
  const classes = new Set()
  const el = {
    tagName: tagName.toUpperCase(),
    id: '',
    href: '',
    type: '',
    hidden: false,
    children: [],
    style: {},
    value: '',
    checked: false,
    name: '',
    _textContent: '',
    get className() {
      return [...classes].join(' ')
    },
    set className(v) {
      classes.clear()
      for (const c of String(v).split(/\s+/).filter(Boolean)) classes.add(c)
    },
    get firstChild() {
      return el.children[0] || null
    },
    get textContent() {
      return el._textContent
    },
    set textContent(v) {
      el._textContent = String(v)
    },
    appendChild(child) {
      el.children.push(child)
      return child
    },
    removeChild(child) {
      const idx = el.children.indexOf(child)
      if (idx >= 0) el.children.splice(idx, 1)
      return child
    },
    replaceChildren() {
      el.children = []
    },
    setAttribute(k, v) {
      attrs.set(k, String(v))
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null
    },
    removeAttribute(k) {
      attrs.delete(k)
    },
    addEventListener(ev, fn) {
      const arr = listeners.get(ev) || []
      arr.push(fn)
      listeners.set(ev, arr)
    },
    removeEventListener(ev, fn) {
      const arr = listeners.get(ev) || []
      listeners.set(
        ev,
        arr.filter((item) => item !== fn),
      )
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) || []) fn(ev)
    },
    click() {
      for (const fn of listeners.get('click') || []) fn({ type: 'click', target: el })
    },
    querySelectorAll(sel) {
      const out = []
      const wanted = sel.split(',').map((s) => s.trim().toUpperCase())
      const walk = (node) => {
        if (wanted.includes(node.tagName)) out.push(node)
        for (const c of node.children || []) walk(c)
      }
      for (const c of el.children) walk(c)
      return out
    },
  }
  return el
}

function loadSsUiRuntime(withLocalStorage = true) {
  const storageMap = new Map()
  const mockLocalStorage = {
    getItem(k) {
      return storageMap.has(k) ? storageMap.get(k) : null
    },
    setItem(k, v) {
      storageMap.set(k, String(v))
    },
    removeItem(k) {
      storageMap.delete(k)
    },
  }
  const win = {
    document: {
      createElement: createMockElement,
      addEventListener() {},
    },
  }
  if (withLocalStorage) win.localStorage = mockLocalStorage
  win.window = win
  vm.runInNewContext(SS_UI_JS, win)
  return { SSUI: win.SSUI, storageMap }
}

test('retention exports are re-exported from root and ui index', () => {
  assert.equal(computeSmartEventDefaultsRoot, computeSmartEventDefaults)
  assert.equal(RETENTION_CSS_ROOT, RETENTION_CSS)
  assert.equal(renderGoalGradientHtmlRoot, renderGoalGradientHtml)
  assert.equal(renderOwnershipBarHtmlRoot, renderOwnershipBarHtml)
  assert.equal(auditDarkPatternsRoot, auditDarkPatterns)
})

test('computeSmartEventDefaults picks next Friday 20:00 or tonight if Friday before 17:00', () => {
  // Monday 2026-12-21 10:00 local -> Friday 2026-12-25 20:00 (doors 19:00)
  const monday = new Date(2026, 11, 21, 10, 0, 0)
  const fromMon = computeSmartEventDefaults(monday)
  assert.equal(fromMon.startsAtLocal, '2026-12-25T20:00')
  assert.equal(fromMon.doorsOpenLocal, '2026-12-25T19:00')
  assert.equal(typeof fromMon.timezone, 'string')
  assert.ok(fromMon.timezone.length > 0)
  assert.equal(fromMon.priceCents, 2000)
  assert.equal(fromMon.capacity, 100)
  assert.equal(fromMon.absorbFees, true)
  assert.equal(fromMon.marketingOptIn, false)

  // Friday 2026-12-25 16:59 local -> tonight 20:00
  const friEarly = new Date(2026, 11, 25, 16, 59, 0)
  const fromFriEarly = computeSmartEventDefaults(friEarly)
  assert.equal(fromFriEarly.startsAtLocal, '2026-12-25T20:00')
  assert.equal(fromFriEarly.doorsOpenLocal, '2026-12-25T19:00')

  // Friday 2026-12-25 17:00 local -> next Friday 2027-01-01 20:00
  const friLate = new Date(2026, 11, 25, 17, 0, 0)
  const fromFriLate = computeSmartEventDefaults(friLate)
  assert.equal(fromFriLate.startsAtLocal, '2027-01-01T20:00')
  assert.equal(fromFriLate.doorsOpenLocal, '2027-01-01T19:00')

  // Saturday 2026-12-26 12:00 local -> next Friday 2027-01-01 20:00
  const sat = new Date(2026, 11, 26, 12, 0, 0)
  const fromSat = computeSmartEventDefaults(sat)
  assert.equal(fromSat.startsAtLocal, '2027-01-01T20:00')
  assert.equal(fromSat.doorsOpenLocal, '2027-01-01T19:00')
})

test('RETENTION_CSS includes theme-aware styles, 44px touch targets, and reduced motion', () => {
  for (const token of [
    '.ss-goal-card',
    '.ss-goal-bar',
    '.ss-goal-steps',
    '.ss-own-bar',
    'min-height: 44px',
    'prefers-color-scheme: dark',
    'prefers-reduced-motion: reduce',
    ':focus-visible',
  ]) {
    assert.ok(RETENTION_CSS.includes(token), `Missing RETENTION_CSS token: ${token}`)
  }
})

test('renderGoalGradientHtml shows endowed progress, safe next CTA, escaping, and neutral dismiss', () => {
  const html = renderGoalGradientHtml({
    id: 'setup-goal',
    title: 'Launch <Night>',
    subtitle: 'Two starter defaults are already set.',
    steps: [
      { id: 'acct', label: 'Account ready', done: true, endowed: true },
      { id: 'defaults', label: 'Smart Friday defaults', done: true, endowed: true },
      { id: 'venue', label: 'Add venue', done: false, href: '/events/new#venue', actionId: 'go-venue' },
      { id: 'bad', label: 'Bad <link>', done: false, href: 'javascript:alert(1)' },
      { id: 'publish', label: 'Publish page', done: false },
    ],
    dismissId: 'hide-goal',
  })
  assert.match(html, /id="setup-goal"/)
  assert.match(html, /Launch &lt;Night&gt;/)
  assert.match(html, /2 of 5 ready — 40% there/)
  assert.match(html, /aria-valuenow="2"/)
  assert.match(html, /aria-valuemax="5"/)
  assert.match(html, /width:40%/)
  assert.match(html, /data-endowed="true"/)
  assert.match(html, /Starter ready/)
  assert.match(html, /<a class="ss-goal-cta" id="go-venue" href="\/events\/new#venue"/)
  assert.match(html, /Next: Add venue/)
  assert.match(html, /id="hide-goal"/)
  assert.match(html, />Hide checklist<\/button>/)
  assert.equal(auditDarkPatterns(html).length, 0)

  // Unsafe href on next step falls back to a button
  const unsafeHtml = renderGoalGradientHtml({
    title: 'Check',
    steps: [{ id: 'x', label: 'Do thing', done: false, href: 'javascript:alert(1)', actionId: 'btn-x' }],
  })
  assert.ok(!unsafeHtml.includes('javascript:'))
  assert.match(unsafeHtml, /<button type="button" class="ss-goal-cta" id="btn-x"/)
})

test('renderOwnershipBarHtml renders Your Work Is Yours bar safely with exports & exit note', () => {
  const html = renderOwnershipBarHtml({
    id: 'own-1',
    exports: [
      { id: 'exp-csv', label: 'Export CSV', href: '/api/export.csv' },
      { id: 'exp-json', label: 'Download JSON' },
      { id: 'exp-bad', label: 'Unsafe', href: '//evil.example/x' },
    ],
    exitNote: 'Cancel or delete your workspace anytime in Settings.',
    savedLocallyLabel: 'Saved locally',
  })
  assert.match(html, /id="own-1"/)
  assert.match(html, /Your Work Is Yours/)
  assert.match(html, /Saved locally/)
  assert.match(html, /Cancel or delete your workspace anytime/)
  assert.match(html, /<a class="ss-own-export-btn" id="exp-csv" href="\/api\/export\.csv"/)
  assert.match(html, /<button type="button" class="ss-own-export-btn" id="exp-json"/)
  assert.ok(!html.includes('//evil.example'))
  assert.equal(auditDarkPatterns(html).length, 0)
})

test('auditDarkPatterns detects all dark pattern categories (positive cases)', () => {
  const dirty = `
    <form>
      <input type="checkbox" id="mkt" name="marketingOptIn" checked>
      <label><input type="checkbox" checked> Send me weekly newsletter digests</label>
      <input type="checkbox" id="smsBox" checked="checked"><label for="smsBox">Text alerts via SMS</label>
      <input type="checkbox" id="textIt" checked>
      <input type="checkbox" name="promo_emails" checked>
      <input type="checkbox" name="productUpdates" checked>
      <input type="checkbox" name="specialOffers" checked>
      <button>No thanks, I hate saving money</button>
      <a href="#">I don't want to save on fees</a>
      <a href="#">I prefer paying more</a>
      <a href="#">Keep overpaying</a>
      <a href="#">No, I like losing my audience</a>
      <span>Only 3 left!</span>
      <p>Act now before prices rise</p>
      <p>Spots disappearing fast</p>
      <p>Pay $49 to release the guests' photos</p>
      <p>Upgrade to remove the watermark</p>
      <p>Upgrade to export your attendee list</p>
      <p>Upgrade to download CSV</p>
      <p>Contact us to cancel your plan</p>
      <p>Contact support to delete your account</p>
    </form>
  `
  const findings = auditDarkPatterns(dirty)
  const prechecked = findings.filter((f) => f.kind === 'prechecked_opt_in')
  const shaming = findings.filter((f) => f.kind === 'confirmshaming')
  const urgency = findings.filter((f) => f.kind === 'fake_urgency')
  const hostage = findings.filter((f) => f.kind === 'hostage_copy')

  assert.equal(prechecked.length, 7)
  assert.equal(shaming.length, 5)
  assert.equal(urgency.length, 3)
  assert.equal(hostage.length, 6)
  for (const f of findings) {
    assert.ok(f.match.length > 0)
    assert.ok(f.snippet.length > 0)
  }
})

test('auditDarkPatterns allows clean ethical markup (negative cases)', () => {
  const clean = `
    <form>
      <input type="checkbox" id="marketing" name="marketing">
      <label for="marketing">Send me optional email updates</label>
      <input type="checkbox" id="showGrid" name="showGrid" checked>
      <label for="showGrid">Show alignment grid overlay</label>
      <input type="checkbox" id="newsletter" name="newsletter" data-unchecked="true">
      <button type="button">Hide checklist</button>
      <p>100 tickets available. Export CSV or delete your account anytime in Settings.</p>
    </form>
  `
  assert.deepEqual(auditDarkPatterns(clean), [])
})

test('ss-ui.js matches SS_UI_JS verbatim and exposes no innerHTML', () => {
  const onDisk = fs.readFileSync(path.join(ROOT, 'src/ui/ss-ui.js'), 'utf8')
  assert.equal(SS_UI_JS, onDisk)
  assert.ok(!onDisk.includes('innerHTML'))
})

test('SSUI.draftStore, renderGoalGradient, and renderOwnershipBar work via pure DOM', () => {
  const { SSUI, storageMap } = loadSsUiRuntime(true)

  // draftStore with localStorage
  const store = SSUI.draftStore('evt-draft', { title: 'Untitled', capacity: 100, marketingOptIn: false })
  assert.deepEqual({ ...store.load() }, { title: 'Untitled', capacity: 100, marketingOptIn: false })
  store.save({ title: 'Friday Show', capacity: 150 })
  assert.ok(storageMap.has('evt-draft'))
  assert.equal(store.load().title, 'Friday Show')
  assert.equal(store.patch({ capacity: 200 }).capacity, 200)
  assert.equal(store.load().capacity, 200)

  // bindForm restores and listens for changes
  const form = createMockElement('form')
  const titleInput = createMockElement('input')
  titleInput.name = 'title'
  const optInInput = createMockElement('input')
  optInInput.name = 'marketingOptIn'
  optInInput.type = 'checkbox'
  form.appendChild(titleInput)
  form.appendChild(optInInput)
  const unbind = store.bindForm(form)
  assert.equal(titleInput.value, 'Friday Show')
  assert.equal(optInInput.checked, false)
  titleInput.value = 'Late Night Jam'
  form.dispatchEvent({ type: 'input', target: titleInput })
  assert.equal(store.load().title, 'Late Night Jam')
  unbind()

  store.clear()
  assert.equal(storageMap.has('evt-draft'), false)
  assert.equal(store.load().title, 'Untitled')

  // draftStore memory fallback when localStorage is absent
  const memRuntime = loadSsUiRuntime(false)
  const memStore = memRuntime.SSUI.draftStore('mem-key', { a: 1 })
  memStore.patch({ a: 2 })
  assert.equal(memStore.load().a, 2)
  memStore.clear()
  assert.equal(memStore.load().a, 1)

  // renderGoalGradient
  const goalHost = createMockElement('div')
  let dismissed = false
  let actedStep = null
  const goalCard = SSUI.renderGoalGradient(goalHost, {
    id: 'g1',
    title: 'Setup',
    subtitle: 'Almost there',
    steps: [
      { id: 's1', label: 'Defaults ready', done: true, endowed: true },
      { id: 's2', label: 'Add venue', done: false, actionId: 'act-s2' },
    ],
    dismissId: 'dis-g1',
    onAction(step) {
      actedStep = step.id
    },
    onDismiss() {
      dismissed = true
    },
  })
  assert.equal(goalCard.className, 'ss-goal-card')
  const buttons = goalCard.querySelectorAll('button')
  const dismissBtn = buttons.find((b) => b.id === 'dis-g1')
  const actionBtn = buttons.find((b) => b.id === 'act-s2')
  assert.ok(dismissBtn)
  assert.ok(actionBtn)
  actionBtn.click()
  assert.equal(actedStep, 's2')
  dismissBtn.click()
  assert.equal(dismissed, true)
  assert.equal(goalCard.hidden, true)

  // renderOwnershipBar
  const ownHost = createMockElement('div')
  let exported = null
  const ownBar = SSUI.renderOwnershipBar(ownHost, {
    id: 'o1',
    savedLocallyLabel: 'Saved locally',
    exitNote: 'Leave anytime.',
    exports: [
      { id: 'e1', label: 'Export CSV', href: '/export.csv' },
      { id: 'e2', label: 'Backup JSON' },
      { id: 'e3', label: 'Bad Link', href: 'javascript:alert(1)' },
    ],
    onExport(item) {
      exported = item.id
    },
  })
  assert.equal(ownBar.className, 'ss-own-bar')
  const expBtns = ownBar.querySelectorAll('button')
  const jsonBtn = expBtns.find((b) => b.id === 'e2')
  assert.ok(jsonBtn)
  jsonBtn.click()
  assert.equal(exported, 'e2')
  const badBtn = expBtns.find((b) => b.id === 'e3')
  assert.ok(badBtn)
})
