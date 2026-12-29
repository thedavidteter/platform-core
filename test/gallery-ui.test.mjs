import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  UI_LIGHTBOX_CSS,
  UI_GALLERY_SELECT_CSS,
  UI_GALLERY_CSS,
  SS_LIGHTBOX_JS,
  SS_GALLERY_SELECT_JS,
  SS_UI_JS,
  galleryAspectCss,
} from '../src/ui/index.ts'
import {
  UI_LIGHTBOX_CSS as ROOT_LB_CSS,
  UI_GALLERY_SELECT_CSS as ROOT_GS_CSS,
  SS_LIGHTBOX_JS as ROOT_LB_JS,
  SS_GALLERY_SELECT_JS as ROOT_GS_JS,
} from '../src/index.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function createMockDom() {
  function makeClassList(el) {
    return {
      add(c) { el._classes.add(c) },
      remove(c) { el._classes.delete(c) },
      toggle(c, force) {
        if (force === undefined) {
          if (el._classes.has(c)) { el._classes.delete(c); return false }
          el._classes.add(c); return true
        }
        if (force) el._classes.add(c)
        else el._classes.delete(c)
        return Boolean(force)
      },
      contains(c) { return el._classes.has(c) },
    }
  }

  function makeStyle() {
    const map = new Map()
    return new Proxy({}, {
      set(_t, prop, val) {
        if (val === '' || val === null || val === undefined) map.delete(String(prop))
        else map.set(String(prop), String(val))
        return true
      },
      get(_t, prop) {
        if (prop === 'setProperty') return (k, v) => map.set(String(k), String(v))
        if (prop === 'getPropertyValue') return (k) => map.get(String(k)) || ''
        return map.get(String(prop)) || ''
      },
    })
  }

  function matchesSimple(node, sel) {
    const s = sel.trim()
    if (!s) return false
    if (s.includes(',')) {
      return s.split(',').some((part) => matchesSimple(node, part))
    }
    if (s.includes(' ')) {
      const parts = s.trim().split(/\s+/)
      const leaf = parts[parts.length - 1]
      if (!matchesSimple(node, leaf)) return false
      let anc = node.parentNode
      let pi = parts.length - 2
      while (anc && pi >= 0) {
        if (matchesSimple(anc, parts[pi])) pi--
        anc = anc.parentNode
      }
      return pi < 0
    }
    // Check tag + classes + attributes on single compound selector
    let rest = s
    const attrMatches = [...rest.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)]
    rest = rest.replace(/\[[^\]]+\]/g, '')
    const classMatches = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)]
    rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '')
    const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/)
    rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '')
    const tag = rest.trim()

    if (tag && node.tagName !== tag.toUpperCase()) return false
    if (idMatch && node.id !== idMatch[1]) return false
    for (const cm of classMatches) {
      if (!node._classes.has(cm[1])) return false
    }
    for (const am of attrMatches) {
      const attrName = am[1]
      const expected = am[2]
      const actual = node.getAttribute(attrName)
      if (actual === null) return false
      if (expected !== undefined && actual !== expected) return false
    }
    return true
  }

  function createElement(tagName) {
    const attrs = new Map()
    const listeners = new Map()
    const el = {
      nodeType: 1,
      tagName: tagName.toUpperCase(),
      id: '',
      children: [],
      parentNode: null,
      _classes: new Set(),
      _textContent: '',
      _href: '',
      _src: '',
      type: '',
      value: '',
      min: '',
      max: '',
      alt: '',
      loading: '',
      hidden: false,
      disabled: false,
      open: false,
      complete: true,
      naturalWidth: 0,
      naturalHeight: 0,
      style: makeStyle(),
      get className() { return [...el._classes].join(' ') },
      set className(v) {
        el._classes.clear()
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) el._classes.add(c)
      },
      get href() { return el._href },
      set href(v) { el._href = String(v); attrs.set('href', String(v)) },
      get src() { return el._src },
      set src(v) { el._src = String(v); attrs.set('src', String(v)) },
      get currentSrc() { return el._src },
      get firstChild() { return el.children[0] || null },
      get textContent() { return el._textContent },
      set textContent(v) { el._textContent = String(v ?? '') },
      appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child)
        child.parentNode = el
        el.children.push(child)
        return child
      },
      insertBefore(child, ref) {
        if (child.parentNode) child.parentNode.removeChild(child)
        child.parentNode = el
        const idx = el.children.indexOf(ref)
        if (idx >= 0) el.children.splice(idx, 0, child)
        else el.children.push(child)
        return child
      },
      removeChild(child) {
        const idx = el.children.indexOf(child)
        if (idx >= 0) {
          el.children.splice(idx, 1)
          child.parentNode = null
        }
        return child
      },
      replaceChildren(...nodes) {
        for (const c of el.children) c.parentNode = null
        el.children = []
        for (const n of nodes) el.appendChild(n)
      },
      setAttribute(k, v) {
        const s = String(v)
        attrs.set(k, s)
        if (k === 'id') el.id = s
        if (k === 'hidden') el.hidden = true
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null },
      hasAttribute(k) { return attrs.has(k) },
      removeAttribute(k) {
        attrs.delete(k)
        if (k === 'hidden') el.hidden = false
      },
      closest(sel) {
        let cur = el
        while (cur && cur.nodeType === 1) {
          if (matchesSimple(cur, sel)) return cur
          cur = cur.parentNode
        }
        return null
      },
      querySelectorAll(sel) {
        const out = []
        const walk = (n) => {
          for (const ch of n.children) {
            if (matchesSimple(ch, sel)) out.push(ch)
            walk(ch)
          }
        }
        walk(el)
        return out
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null
      },
      addEventListener(ev, fn) {
        const arr = listeners.get(ev) || []
        arr.push(fn)
        listeners.set(ev, arr)
      },
      _listeners: listeners,
      removeEventListener(ev, fn) {
        const arr = listeners.get(ev) || []
        listeners.set(ev, arr.filter((f) => f !== fn))
      },
      dispatch(ev, payload = {}) {
        let stopped = false
        const eventObj = {
          target: el,
          preventDefault() {},
          stopPropagation() { stopped = true },
          ...payload,
        }
        let cur = el
        while (cur) {
          const list = cur._listeners ? cur._listeners.get(ev) : null
          if (list) {
            for (const fn of [...list]) fn(eventObj)
          }
          if (stopped) break
          if (cur === doc) break
          cur = cur.parentNode || doc
        }
      },
      click() {
        el.dispatch('click', { target: el })
      },
      focus() {
        doc.activeElement = el
      },
      showModal() {
        el.open = true
        el.setAttribute('open', '')
      },
      close() {
        el.open = false
        el.removeAttribute('open')
        el.dispatch('close', {})
      },
      getBoundingClientRect() {
        return { left: 10, right: 500, top: 10, bottom: 500, width: 490, height: 490 }
      },
    }
    el.classList = makeClassList(el)
    return el
  }

  const head = createElement('head')
  const body = createElement('body')
  const html = createElement('html')
  html.appendChild(head)
  html.appendChild(body)
  const docListeners = new Map()

  const doc = {
    nodeType: 9,
    readyState: 'complete',
    documentElement: html,
    head,
    body,
    activeElement: null,
    createElement,
    getElementById(id) {
      const walk = (n) => {
        if (n.id === id) return n
        for (const c of n.children) {
          const hit = walk(c)
          if (hit) return hit
        }
        return null
      }
      return walk(html)
    },
    querySelector(sel) { return html.querySelector(sel) },
    querySelectorAll(sel) { return html.querySelectorAll(sel) },
    addEventListener(ev, fn) {
      const arr = docListeners.get(ev) || []
      arr.push(fn)
      docListeners.set(ev, arr)
    },
    _listeners: docListeners,
    removeEventListener(ev, fn) {
      const arr = docListeners.get(ev) || []
      docListeners.set(ev, arr.filter((f) => f !== fn))
    },
    dispatch(ev, payload = {}) {
      const eventObj = { target: body, preventDefault() {}, stopPropagation() {}, ...payload }
      for (const fn of [...(docListeners.get(ev) || [])]) fn(eventObj)
    },
  }

  const lsMap = new Map()
  const localStorage = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => { lsMap.set(k, String(v)) },
    removeItem: (k) => { lsMap.delete(k) },
  }

  let copiedText = ''
  const clipboard = {
    writeText: async (text) => { copiedText = String(text) },
  }

  return {
    doc,
    head,
    body,
    localStorage,
    lsMap,
    clipboard,
    getCopiedText: () => copiedText,
    createElement,
  }
}

test('gallery JS/CSS constants match files verbatim, pass node --check, and contain zero innerHTML', () => {
  assert.equal(ROOT_LB_CSS, UI_LIGHTBOX_CSS)
  assert.equal(ROOT_GS_CSS, UI_GALLERY_SELECT_CSS)
  assert.equal(ROOT_LB_JS, SS_LIGHTBOX_JS)
  assert.equal(ROOT_GS_JS, SS_GALLERY_SELECT_JS)
  assert.ok(UI_GALLERY_CSS.includes(UI_LIGHTBOX_CSS))
  assert.ok(UI_GALLERY_CSS.includes(UI_GALLERY_SELECT_CSS))

  const lbPath = path.join(ROOT, 'src/ui/ss-lightbox.js')
  const gsPath = path.join(ROOT, 'src/ui/ss-gallery-select.js')
  const lbDisk = fs.readFileSync(lbPath, 'utf8')
  const gsDisk = fs.readFileSync(gsPath, 'utf8')

  assert.equal(SS_LIGHTBOX_JS, lbDisk)
  assert.equal(SS_GALLERY_SELECT_JS, gsDisk)
  assert.doesNotMatch(lbDisk, /innerHTML|outerHTML|document\.write|\beval\(/)
  assert.doesNotMatch(gsDisk, /innerHTML|outerHTML|document\.write|\beval\(/)

  execFileSync(process.execPath, ['--check', lbPath])
  execFileSync(process.execPath, ['--check', gsPath])

  for (const token of [
    'dialog.ss-lb',
    'overscroll-behavior:contain',
    '@starting-style',
    'transition-behavior:allow-discrete',
    'touch-action:pan-y',
    '.ss-lb__btn[hidden]{display:none;}',
    '.ss-lb__nav[hidden]{display:none;}',
    'prefers-reduced-motion:reduce',
  ]) {
    assert.ok(UI_LIGHTBOX_CSS.includes(token), `Missing lightbox CSS token: ${token}`)
  }

  for (const token of [
    'aspect-ratio:4 / 3',
    'aspect-ratio:4 / 5',
    'content-visibility:auto',
    'contain-intrinsic-size:auto none auto 340px',
    '.ss-gal-chips',
    '.ss-gal-chips[hidden]{display:none;}',
    '.ss-gal-dock',
  ]) {
    assert.ok(UI_GALLERY_SELECT_CSS.includes(token), `Missing gallery-select CSS token: ${token}`)
  }

  const aspect = galleryAspectCss({ cardSelector: '.ph-card' })
  assert.ok(aspect.includes('.ph-card img{width:100%;aspect-ratio:4 / 3;'))
  assert.ok(aspect.includes('.ph-card.is-portrait img{aspect-ratio:4 / 5;'))

  const multiAspect = galleryAspectCss({ cardSelector: '.card, figure.item, [data-tile]' })
  assert.ok(multiAspect.includes('.card img, figure.item img, [data-tile] img{'))
  assert.ok(multiAspect.includes('.card.is-portrait img, figure.item.is-portrait img, [data-tile].is-portrait img{'))

  const defaultAspect = galleryAspectCss()
  assert.ok(defaultAspect.includes('.ss-gal-card img, [data-ss-gallery] [data-ss-card] img{'))
  assert.ok(defaultAspect.includes('.ss-gal-card.is-portrait img, [data-ss-gallery] [data-ss-card].is-portrait img{'))
})

test('SSLightbox supports keyboard/touch/pinch/wheel/compare/hooks and delegates light dismiss to SSUI', async () => {
  const dom = createMockDom()
  let lightDismissCalls = 0
  let origOpened = ''

  const sandbox = {
    window: null,
    document: dom.doc,
    localStorage: dom.localStorage,
    navigator: { clipboard: dom.clipboard },
    open(u) { origOpened = u },
    HTMLDialogElement: function () {},
    Date,
    Math,
    Promise,
    Set,
    WeakSet,
    Number,
    String,
    Boolean,
    Array,
    Object,
  }
  sandbox.HTMLDialogElement.prototype = {} // intentionally lacks closedBy to exercise fallback
  sandbox.window = sandbox
  sandbox.globalThis = sandbox

  vm.runInNewContext(SS_UI_JS, sandbox)
  const origBindLightDismiss = sandbox.SSUI.bindLightDismiss
  sandbox.SSUI.bindLightDismiss = (dlg) => {
    lightDismissCalls += 1
    return origBindLightDismiss(dlg)
  }
  vm.runInNewContext(SS_LIGHTBOX_JS, sandbox)

  const SSLightbox = sandbox.SSLightbox
  assert.ok(SSLightbox)

  const focusTrigger = dom.createElement('button')
  focusTrigger.focus()

  const favCalls = []
  const editCalls = []
  const fpCalls = []

  const ctrl = SSLightbox.open({
    startIndex: 0,
    items: [
      {
        src: 'https://cdn.example/living-before.jpg',
        fullSrc: 'https://cdn.example/living-full.jpg',
        afterSrc: 'https://cdn.example/living-after.jpg',
        caption: 'Living Room Twilight',
        room: 'Living Room',
        meta: '24mm · f/8',
        downloadUrl: 'https://cdn.example/living-full.jpg',
        downloadName: '01-living.jpg',
        favorite: false,
      },
      {
        src: 'javascript:alert(1)', // sanitized out
        fullSrc: 'https://cdn.example/kitchen-full.jpg',
        caption: 'Kitchen Island',
        room: 'Kitchen',
        isPortrait: true,
        favorite: true,
      },
    ],
    hooks: {
      onFavorite: async (_item, _idx, nextFav) => {
        favCalls.push(nextFav)
        if (favCalls.length === 2) throw new Error('Network fail')
        return true
      },
      onEditRequest: (item, idx) => editCalls.push({ id: item.id, idx }),
      onFloorplanJump: (item, idx) => fpCalls.push({ room: item.room, idx }),
    },
  })

  assert.equal(lightDismissCalls, 1)
  assert.ok(dom.head.querySelector('#ss-lightbox-css'))
  assert.equal(ctrl.dialog.getAttribute('closedby'), 'any')
  assert.equal(ctrl.dialog.open, true)
  assert.equal(ctrl.dialog.querySelector('.ss-lb__count').textContent, '1 / 2')
  assert.equal(ctrl.dialog.querySelector('.ss-lb__room').textContent, 'Living Room')
  assert.equal(ctrl.dialog.querySelector('.ss-lb__cap').textContent, 'Living Room Twilight')

  // Compare Before/After shown for item 0 (has afterSrc), hidden for item 1
  const cmpBtn = ctrl.dialog.querySelector('.ss-lb__btn--compare')
  assert.equal(cmpBtn.hidden, false)
  cmpBtn.click()
  assert.equal(ctrl.getState().comparing, true)
  const slider = ctrl.dialog.querySelector('.ss-lb__cmp-slider')
  slider.value = '72'
  slider.dispatch('input')
  assert.equal(ctrl.getState().splitPct, 72)
  assert.equal(ctrl.dialog.querySelector('.ss-lb__cmp-pct').textContent, '72%')

  // ArrowLeft while range slider is focused does NOT change slide
  dom.doc.dispatch('keydown', { key: 'ArrowLeft', target: slider })
  assert.equal(ctrl.getState().index, 0)

  // Toggle compare off, test zoom keyboard + / - / 0 and wheel
  cmpBtn.click()
  assert.equal(ctrl.getState().comparing, false)
  dom.doc.dispatch('keydown', { key: '+', target: dom.body })
  assert.equal(ctrl.getState().zoom, 1.5)
  dom.doc.dispatch('keydown', { key: '-', target: dom.body })
  assert.equal(ctrl.getState().zoom, 1)
  const stage = ctrl.dialog.querySelector('.ss-lb__stage')
  stage.dispatch('wheel', { deltaY: -120 })
  assert.equal(ctrl.getState().zoom, 1.25)
  dom.doc.dispatch('keydown', { key: '0', target: dom.body })
  assert.equal(ctrl.getState().zoom, 1)

  // Pinch zoom (2 fingers) + double-tap toggle
  stage.dispatch('touchstart', { touches: [{ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 100 }] })
  stage.dispatch('touchmove', { touches: [{ clientX: 50, clientY: 100 }, { clientX: 250, clientY: 100 }] })
  stage.dispatch('touchend', { touches: [] })
  assert.equal(ctrl.getState().zoom, 2)
  ctrl.resetZoom()

  // Single-finger swipe left -> next slide (1 / 2 -> 2 / 2)
  stage.dispatch('touchstart', { touches: [{ clientX: 240, clientY: 200 }] })
  stage.dispatch('touchend', { changedTouches: [{ clientX: 160, clientY: 205 }] })
  assert.equal(ctrl.getState().index, 1)
  assert.equal(ctrl.dialog.querySelector('.ss-lb__count').textContent, '2 / 2')
  assert.equal(ctrl.dialog.classList.contains('is-portrait'), true)
  assert.equal(ctrl.dialog.querySelector('.ss-lb__btn--compare').hidden, true)
  // Sanitized javascript: src fell back safely to fullSrc
  assert.equal(ctrl.dialog.querySelector('.ss-lb__single').src, 'https://cdn.example/kitchen-full.jpg')

  // Favorite optimistic update + async rejection rollback
  ctrl.goTo(0)
  const favBtn = ctrl.dialog.querySelector('.ss-lb__btn--fav')
  favBtn.click()
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(ctrl.getState().item.favorite, true)
  favBtn.click() // second call rejects -> rolls back to true
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(ctrl.getState().item.favorite, true)

  // Action hooks: Request Edit, Floorplan, Open Original
  ctrl.dialog.querySelector('.ss-lb__btn--edit').click()
  ctrl.dialog.querySelector('.ss-lb__btn--floorplan').click()
  ctrl.dialog.querySelector('.ss-lb__btn--original').click()
  assert.equal(editCalls.length, 1)
  assert.equal(fpCalls[0].room, 'Living Room')
  assert.equal(origOpened, 'https://cdn.example/living-full.jpg')

  // Escape closes and restores focus
  dom.doc.dispatch('keydown', { key: 'Escape', target: dom.body })
  assert.equal(ctrl.getState().open, false)
  assert.equal(dom.doc.activeElement, focusTrigger)
})

test('SSLightbox.bind auto-binds [data-ss-lightbox] img and [data-open-lb] skipping hidden cards', () => {
  const dom = createMockDom()
  const sandbox = {
    window: null,
    document: dom.doc,
    Date,
    Math,
    Promise,
    Set,
    WeakSet,
    Number,
    String,
    Boolean,
    Array,
    Object,
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox

  const heroBtn = dom.createElement('a')
  heroBtn.setAttribute('data-open-lb', '0')
  dom.body.appendChild(heroBtn)

  const grid = dom.createElement('div')
  grid.setAttribute('data-ss-lightbox', 'true')
  dom.body.appendChild(grid)

  const c1 = dom.createElement('figure')
  c1.setAttribute('data-idx', '0')
  c1.setAttribute('data-view', '/img/1.jpg')
  c1.setAttribute('data-label', 'Exterior')
  const img1 = dom.createElement('img')
  img1.src = '/img/1.jpg'
  c1.appendChild(img1)
  grid.appendChild(c1)

  const c2Hidden = dom.createElement('figure')
  c2Hidden.setAttribute('data-idx', '1')
  c2Hidden.setAttribute('data-view', '/img/2.jpg')
  c2Hidden.style.display = 'none'
  const img2 = dom.createElement('img')
  img2.src = '/img/2.jpg'
  c2Hidden.appendChild(img2)
  grid.appendChild(c2Hidden)

  const c3 = dom.createElement('figure')
  c3.setAttribute('data-idx', '2')
  c3.setAttribute('data-view', '/img/3.jpg')
  c3.setAttribute('data-label', 'Kitchen')
  const a3 = dom.createElement('a')
  a3.href = '/img/3.jpg'
  const img3 = dom.createElement('img')
  img3.src = '/img/3.jpg'
  a3.appendChild(img3)
  c3.appendChild(a3)
  grid.appendChild(c3)

  vm.runInNewContext(SS_LIGHTBOX_JS, sandbox)

  // Auto-bound on load: clicking hero [data-open-lb="0"] opens only visible items (c1 and c3)
  heroBtn.dispatch('click', { target: heroBtn })
  let dlg = dom.body.querySelector('dialog.ss-lb')
  assert.ok(dlg && dlg.open)
  assert.equal(dlg.querySelector('.ss-lb__count').textContent, '1 / 2')
  dlg.querySelector('.ss-lb__btn--close').click()

  // Clicking img3 inside [data-ss-lightbox] opens at index 1 of visible items (2 / 2)
  img3.dispatch('click', { target: img3 })
  dlg = dom.body.querySelector('dialog.ss-lb')
  assert.equal(dlg.querySelector('.ss-lb__count').textContent, '2 / 2')
  assert.equal(dlg.querySelector('.ss-lb__room').textContent, 'Kitchen')
  dlg.querySelector('.ss-lb__btn--close').click()

  // Regression: extractDomItem reads .ss-gal-card__cap when data-caption and alt are absent
  const c4 = dom.createElement('figure')
  c4.className = 'ss-gal-card'
  c4.setAttribute('data-id', 'card-4')
  const img4 = dom.createElement('img')
  img4.src = '/img/4.jpg'
  const cap4 = dom.createElement('span')
  cap4.className = 'ss-gal-card__cap'
  cap4.textContent = 'Primary Suite Sunset'
  c4.appendChild(img4)
  c4.appendChild(cap4)
  grid.appendChild(c4)
  img4.dispatch('click', { target: img4 })
  dlg = dom.body.querySelector('dialog.ss-lb')
  assert.equal(dlg.querySelector('.ss-lb__cap').textContent, 'Primary Suite Sunset')
  dlg.querySelector('.ss-lb__btn--close').click()
})

test('SSGallerySelect handles portrait tagging, chips, selects, dock copy/ZIP, and content-visibility: auto', async () => {
  const dom = createMockDom()
  const sandbox = {
    window: null,
    document: dom.doc,
    localStorage: dom.localStorage,
    navigator: { clipboard: dom.clipboard },
    Date,
    Math,
    Promise,
    Set,
    WeakSet,
    Number,
    String,
    Boolean,
    Array,
    Object,
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox

  vm.runInNewContext(SS_GALLERY_SELECT_JS, sandbox)
  const SSGallerySelect = sandbox.SSGallerySelect
  assert.ok(SSGallerySelect)

  const mount = dom.createElement('div')
  const grid = dom.createElement('div')
  mount.appendChild(grid)
  dom.body.appendChild(mount)

  const items = Array.from({ length: 12 }, (_, i) => ({
    id: `p-${i + 1}`,
    src: `/photos/${i + 1}.jpg`,
    room: i < 4 ? 'Exterior' : i < 8 ? 'Kitchen' : 'Suite',
    caption: `Frame ${i + 1}`,
    filename: `Listing_${String(i + 1).padStart(2, '0')}.jpg`,
    w: i === 1 ? 1200 : 1600,
    h: i === 1 ? 1600 : 1200, // item 2 is portrait!
    favorite: i === 0,
  }))

  let zipCalled = null
  const gal = SSGallerySelect.create({
    container: grid,
    items,
    storageKey: 'test_gal_selects',
    maxSelects: 3,
    deferAfter: 8,
    onSelectionChange: async (ids) => {
      if (ids.includes('p-12')) throw new Error('Server rejected p-12')
      return ids
    },
    onDownloadZip: async (selectedItems, ids) => {
      zipCalled = { count: selectedItems.length, ids }
    },
  })

  // Orientation tagging: portrait item #2 gets .is-portrait, landscape items do not
  const cards = grid.querySelectorAll('.ss-gal-card')
  assert.equal(cards.length, 12)
  assert.equal(cards[0].classList.contains('is-portrait'), false)
  assert.equal(cards[0].getAttribute('data-orientation'), 'landscape')
  assert.equal(cards[1].classList.contains('is-portrait'), true)
  assert.equal(cards[1].getAttribute('data-orientation'), 'portrait')

  // Deferred load orientation event also works
  const lateCard = dom.createElement('figure')
  lateCard.className = 'card'
  const lateImg = dom.createElement('img')
  lateImg.complete = false
  lateCard.appendChild(lateImg)
  SSGallerySelect.tagOrientation(lateCard)
  lateImg.naturalWidth = 800
  lateImg.naturalHeight = 1200
  lateImg.complete = true
  lateImg.dispatch('load')
  assert.equal(lateCard.classList.contains('is-portrait'), true)

  // content-visibility: auto skips first 8 cards, applies only to cards 8..11
  for (let i = 0; i < 8; i++) {
    assert.equal(cards[i].classList.contains('ss-gal-cv-auto'), false)
  }
  for (let i = 8; i < 12; i++) {
    assert.equal(cards[i].classList.contains('ss-gal-cv-auto'), true)
  }

  // Filter chips + focus preservation across chip re-render
  const chips = mount.querySelectorAll('.ss-gal-chip')
  assert.ok(chips.some((c) => c.textContent === 'All (12)'))
  assert.ok(chips.some((c) => c.textContent === 'Kitchen (4)'))
  const kitchenChip = chips.find((c) => c.getAttribute('data-ss-filter') === 'kitchen')
  kitchenChip.focus()
  kitchenChip.click()
  assert.equal(gal.getFilter(), 'kitchen')
  assert.equal(cards[0].hidden, true)
  assert.equal(cards[4].hidden, false)
  assert.equal(dom.doc.activeElement.getAttribute('data-ss-filter'), 'kitchen')
  assert.notEqual(dom.doc.activeElement, kitchenChip) // focus moved to freshly rendered chip

  // buildAspectCss matches galleryAspectCss for comma-separated selectors
  assert.equal(
    SSGallerySelect.buildAspectCss({ cardSelector: '.card, figure.item' }),
    galleryAspectCss({ cardSelector: '.card, figure.item' }),
  )

  // Selection persistence + async rollback + maxSelects
  const norm = (v) => JSON.parse(JSON.stringify(v))
  assert.deepEqual(norm(gal.getSelectedIds()), ['p-1'])
  await gal.select('p-2')
  assert.deepEqual(norm(gal.getSelectedIds()), ['p-1', 'p-2'])
  assert.equal(dom.lsMap.get('test_gal_selects'), '["p-1","p-2"]')

  // Rejected async callback rolls back cleanly
  await gal.select('p-12')
  assert.deepEqual(norm(gal.getSelectedIds()), ['p-1', 'p-2'])

  // Max selects cap (3)
  await gal.select('p-3')
  await gal.select('p-4')
  assert.deepEqual(norm(gal.getSelectedIds()), ['p-1', 'p-2', 'p-3'])

  // Sticky dock: copy filenames & Download Selected (.zip)
  await mount.querySelector('[data-ss-dock-copy]').click()
  assert.equal(dom.getCopiedText(), 'Listing_01.jpg\nListing_02.jpg\nListing_03.jpg')

  await mount.querySelector('[data-ss-dock-zip]').click()
  assert.deepEqual(norm(zipCalled), { count: 3, ids: ['p-1', 'p-2', 'p-3'] })

  // Clear selection disables dock actions
  await mount.querySelector('[data-ss-dock-clear]').click()
  assert.deepEqual(norm(gal.getSelectedIds()), [])
  assert.equal(mount.querySelector('[data-ss-dock-zip]').disabled, true)
})

test('SSGallerySelect does not read stale memoryStore when localStorage returns null', async () => {
  const dom = createMockDom()
  const throwingLs = {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  }
  const sandbox = {
    window: null,
    document: dom.doc,
    localStorage: throwingLs,
    Date,
    Math,
    Promise,
    Set,
    WeakSet,
    Number,
    String,
    Boolean,
    Array,
    Object,
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  vm.runInNewContext(SS_GALLERY_SELECT_JS, sandbox)

  // Instance 1 populates memoryStore because localStorage throws
  const g1Mount = dom.createElement('div')
  dom.body.appendChild(g1Mount)
  const g1 = sandbox.SSGallerySelect.create({
    container: g1Mount,
    storageKey: 'stale_key',
    items: [{ id: 'a1', src: '/1.jpg' }, { id: 'a2', src: '/2.jpg' }],
  })
  await g1.select('a2')
  assert.deepEqual(JSON.parse(JSON.stringify(g1.getSelectedIds())), ['a2'])

  // Now localStorage becomes available and returns null for 'stale_key' -> must NOT revive 'a2'
  sandbox.localStorage = dom.localStorage
  const g2Mount = dom.createElement('div')
  dom.body.appendChild(g2Mount)
  const g2 = sandbox.SSGallerySelect.create({
    container: g2Mount,
    storageKey: 'stale_key',
    items: [{ id: 'a1', src: '/1.jpg' }, { id: 'a2', src: '/2.jpg' }],
  })
  assert.deepEqual(JSON.parse(JSON.stringify(g2.getSelectedIds())), [])
})

test('SSGallerySelect minFilterCount collapses singleton room pills cleanly', () => {
  const dom = createMockDom()
  const sandbox = {
    window: null,
    document: dom.doc,
    localStorage: dom.localStorage,
    Date,
    Math,
    Promise,
    Set,
    WeakSet,
    Number,
    String,
    Boolean,
    Array,
    Object,
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  vm.runInNewContext(SS_GALLERY_SELECT_JS, sandbox)

  // All singletons with minFilterCount: 2 and showFavoritesFilter: false -> no redundant filter strip
  const allSingleMount = dom.createElement('div')
  const allSingleChips = dom.createElement('div')
  dom.body.appendChild(allSingleChips)
  dom.body.appendChild(allSingleMount)
  sandbox.SSGallerySelect.create({
    container: allSingleMount,
    filtersContainer: allSingleChips,
    showFavoritesFilter: false,
    minFilterCount: 2,
    items: [
      { id: '1', src: '/1.jpg', room: 'Angle One' },
      { id: '2', src: '/2.jpg', room: 'Angle Two' },
      { id: '3', src: '/3.jpg', room: 'Angle Three' },
    ],
  })
  assert.equal(allSingleChips.querySelectorAll('.ss-gal-chip').length, 0)

  // Mixed buckets: groups with >=2 stay, singletons are dropped from chips
  const mixedMount = dom.createElement('div')
  const mixedChips = dom.createElement('div')
  dom.body.appendChild(mixedChips)
  dom.body.appendChild(mixedMount)
  sandbox.SSGallerySelect.create({
    container: mixedMount,
    filtersContainer: mixedChips,
    showFavoritesFilter: false,
    minFilterCount: 2,
    items: [
      { id: '1', src: '/1.jpg', room: 'Storefront' },
      { id: '2', src: '/2.jpg', room: 'Storefront' },
      { id: '3', src: '/3.jpg', room: 'Courthouse Square' },
      { id: '4', src: '/4.jpg', room: 'Courthouse Square' },
      { id: '5', src: '/5.jpg', room: 'Rear Alley' },
    ],
  })
  const labels = mixedChips.querySelectorAll('.ss-gal-chip').map((c) => c.textContent)
  assert.deepEqual(labels, ['All (5)', 'Storefront (2)', 'Courthouse Square (2)'])

  // collapseSingletonsOver: keeps 3 singletons when <= threshold, hides when > threshold
  const smallMount = dom.createElement('div')
  const smallChips = dom.createElement('div')
  dom.body.appendChild(smallChips)
  dom.body.appendChild(smallMount)
  sandbox.SSGallerySelect.create({
    container: smallMount,
    filtersContainer: smallChips,
    showFavoritesFilter: false,
    collapseSingletonsOver: 3,
    items: [
      { id: '1', src: '/1.jpg', room: 'Exterior' },
      { id: '2', src: '/2.jpg', room: 'Kitchen' },
      { id: '3', src: '/3.jpg', room: 'Living Room' },
    ],
  })
  assert.equal(smallChips.querySelectorAll('.ss-gal-chip').length, 4)

  const manyMount = dom.createElement('div')
  const manyChips = dom.createElement('div')
  dom.body.appendChild(manyChips)
  dom.body.appendChild(manyMount)
  sandbox.SSGallerySelect.create({
    container: manyMount,
    filtersContainer: manyChips,
    showFavoritesFilter: false,
    collapseSingletonsOver: 3,
    items: [
      { id: '1', src: '/1.jpg', room: 'A' },
      { id: '2', src: '/2.jpg', room: 'B' },
      { id: '3', src: '/3.jpg', room: 'C' },
      { id: '4', src: '/4.jpg', room: 'D' },
    ],
  })
  assert.equal(manyChips.querySelectorAll('.ss-gal-chip').length, 0)

  // Mixed buckets > collapseAfter: keeps groups >= 2 and drops (1) singletons
  const mixOverMount = dom.createElement('div')
  const mixOverChips = dom.createElement('div')
  dom.body.appendChild(mixOverChips)
  dom.body.appendChild(mixOverMount)
  sandbox.SSGallerySelect.create({
    container: mixOverMount,
    filtersContainer: mixOverChips,
    showFavoritesFilter: false,
    collapseSingletonsOver: 3,
    items: [
      { id: '1', src: '/1.jpg', room: 'Main Room' },
      { id: '2', src: '/2.jpg', room: 'Main Room' },
      { id: '3', src: '/3.jpg', room: 'Exterior' },
      { id: '4', src: '/4.jpg', room: 'Alley' },
      { id: '5', src: '/5.jpg', room: 'Roof' },
    ],
  })
  assert.deepEqual(
    mixOverChips.querySelectorAll('.ss-gal-chip').map((c) => c.textContent),
    ['All (5)', 'Main Room (2)'],
  )

  // Combined collapseSingletonsOver + minFilterCount preserves minFilterCount even when <= collapseAfter
  const comboMount = dom.createElement('div')
  const comboChips = dom.createElement('div')
  dom.body.appendChild(comboChips)
  dom.body.appendChild(comboMount)
  sandbox.SSGallerySelect.create({
    container: comboMount,
    filtersContainer: comboChips,
    showFavoritesFilter: false,
    collapseSingletonsOver: 6,
    minFilterCount: 2,
    items: [
      { id: '1', src: '/1.jpg', room: 'Main Room' },
      { id: '2', src: '/2.jpg', room: 'Main Room' },
      { id: '3', src: '/3.jpg', room: 'Entry' },
    ],
  })
  assert.deepEqual(
    comboChips.querySelectorAll('.ss-gal-chip').map((c) => c.textContent),
    ['All (3)', 'Main Room (2)'],
  )
})
