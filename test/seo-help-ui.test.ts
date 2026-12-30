import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  PLATFORM_CORE_VERSION,
  renderRobotsTxt,
  renderSitemapXml,
  textResponse,
  canonicalUrl,
  buildSoftwareAppJsonLd,
  buildFaqPageJsonLd,
  renderSeoHeadTags,
  buildOgCardSvg,
  renderSupportFooterHtml,
  renderHelpPageHtml,
  UI_RESILIENCE_CSS,
  SS_UI_JS,
  renderProgressBarHtml,
  renderErrorBannerHtml,
  renderFtuCardHtml,
} from '../src/index.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const EXPECTED_SURFACES = [
  'setandsignal',
  'comms-engine',
  'talent-crm',
  'ticketing',
  'studio',
  'photobooth',
  'song-appeal',
  'ss-toolbox',
  'run-of-show',
  'logistics',
  'box-office',
  'partners',
  'dmx-god',
  'QR-Gen',
  'darkroom',
  'social-engine',
  'field-media',
]

test('PLATFORM_CORE_VERSION is 0.10.0 and matches package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(PLATFORM_CORE_VERSION, '0.10.0')
  assert.equal(pkg.version, '0.10.0')
  assert.equal(pkg.exports['./seo'], './src/seo/index.ts')
  assert.equal(pkg.exports['./help'], './src/help/index.ts')
  assert.equal(pkg.exports['./ui'], './src/ui/index.ts')
  assert.equal(pkg.exports['./events'], './src/events/index.ts')
  assert.equal(pkg.exports['./mark-place'], './src/mark-place/index.ts')
})

test('seo/robots-sitemap generates robots.txt, valid sitemap.xml, and nosniff Response', async () => {
  const robots = renderRobotsTxt({ origin: 'https://tickets.setandsignal.com/' })
  assert.match(robots, /^User-agent: \*\nAllow: \/\n/)
  assert.match(robots, /Disallow: \/api\//)
  assert.match(robots, /Disallow: \/_platform\//)
  assert.match(robots, /Sitemap: https:\/\/tickets\.setandsignal\.com\/sitemap\.xml\n$/)

  const xml = renderSitemapXml('https://tickets.setandsignal.com/', [
    '/',
    '/about',
    '/about/',
    { path: '/help?ref=nav', changefreq: 'weekly', priority: 1.5 },
    { path: '/events/a&b', lastmod: '2026-12-24', priority: -0.2 },
  ])
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/)
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/)
  // Deduplicated /about
  assert.equal(xml.match(/https:\/\/tickets\.setandsignal\.com\/about<\/loc>/g)?.length, 1)
  assert.match(xml, /<loc>https:\/\/tickets\.setandsignal\.com\/help<\/loc>/)
  assert.match(xml, /<priority>1\.0<\/priority>/)
  assert.match(xml, /<loc>https:\/\/tickets\.setandsignal\.com\/events\/a&amp;b<\/loc>/)
  assert.match(xml, /<priority>0\.0<\/priority>/)

  const res = textResponse(robots, 'text/plain; charset=utf-8', 600)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff')
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=600')
  assert.equal(await res.text(), robots)
})

test('seo/head generates canonical URL, OG/Twitter tags, and escaped JSON-LD', () => {
  assert.equal(canonicalUrl('https://qr.setandsignal.com/', '/'), 'https://qr.setandsignal.com/')
  assert.equal(canonicalUrl('https://qr.setandsignal.com/', '/about/?utm=1#top'), 'https://qr.setandsignal.com/about')

  const appLd = buildSoftwareAppJsonLd({
    name: 'OpenTix',
    description: 'Zero-junk-fee <b>ticketing</b>.',
    url: 'https://tickets.setandsignal.com/',
    featureList: ['Door PWA', 'Stripe & Square'],
  })
  assert.equal(appLd['@type'], 'SoftwareApplication')
  assert.equal(appLd.description, 'Zero-junk-fee ticketing.')

  const faqLd = buildFaqPageJsonLd([
    { question: 'How fast is payout?', answer: 'Payouts go <strong>direct</strong> to your account.' },
  ])
  assert.equal(faqLd['@type'], 'FAQPage')

  const head = renderSeoHeadTags({
    title: 'OpenTix — Ticketing',
    description: 'Sell tickets <script>alert(1)</script> cleanly.',
    origin: 'https://tickets.setandsignal.com',
    path: '/about/',
    siteName: 'OpenTix',
    jsonLd: [appLd, faqLd, { evil: '</script>' }],
  })
  assert.match(head, /<meta name="color-scheme" content="light dark">/)
  assert.match(head, /<link rel="canonical" href="https:\/\/tickets\.setandsignal\.com\/about">/)
  assert.match(head, /<meta property="og:image" content="https:\/\/tickets\.setandsignal\.com\/og-card\.png">/)
  assert.match(head, /<meta property="og:image:width" content="1200">/)
  assert.match(head, /<meta property="og:image:height" content="630">/)
  assert.match(head, /<meta name="twitter:card" content="summary_large_image">/)
  assert.doesNotMatch(head, /<\/script><script>alert/)
  assert.match(head, /\\u003c\/script>/)
})

test('seo/og-card produces deterministic 1200x630 Studio-styled SVG', () => {
  const svg = buildOgCardSvg({
    appId: 'QR-Gen',
    domain: 'qr.setandsignal.com',
    title: 'QR Studio',
    eyebrow: 'FREE COMMUNITY TOOL',
    subtitle: 'Free QR codes & print sheets.',
    accentHex: '#0284C7',
    monogram: 'QR',
    badges: ['Custom Logos', 'Batch Labels'],
    footerNote: 'Provided free to the community by Set & Signal',
  })
  assert.match(svg, /width="1200" height="630" viewBox="0 0 1200 630"/)
  assert.match(svg, /QR STUDIO/)
  assert.match(svg, /qr\.setandsignal\.com/)
  assert.match(svg, /#0284C7/)
})

test('help/help-page renders accessible landmarks, FAQs, ecosystem flows, and attribution modes', () => {
  const html = renderHelpPageHtml({
    appName: 'Song Appeal',
    tagline: 'Live song requests & karaoke.',
    origin: 'https://songappeal.setandsignal.com',
    accentHex: '#ff6600',
    steps: [
      { title: 'Sign in', bodyHtml: 'Open <a href="/app">your dashboard</a>.' },
      { title: 'Create event', bodyHtml: 'Share your request QR code.' },
      { title: 'Run queue', bodyHtml: 'Approve requests in real time.' },
    ],
    faqs: [
      { question: 'Do tips require Stripe?', answerHtml: 'No, pledges work out of the box.' },
    ],
    ecosystemFlows: [
      { name: 'Set & Signal Toolbox', href: 'https://toolbox.setandsignal.com', role: 'Pair TV screens' },
    ],
  })
  assert.match(html, /<header class="ss-help-header">/)
  assert.match(html, /<nav class="ss-help-nav" aria-label="Primary">/)
  assert.match(html, /<main id="main-content">/)
  assert.match(html, /<footer class="ss-support-footer" role="contentinfo">/)
  assert.equal(html.match(/<h1\b/g)?.length, 1)
  assert.match(html, /<details class="ss-help-faq"><summary/)
  assert.match(html, /How this connects across the ecosystem/)
  assert.match(html, /SoftwareApplication/)
  assert.match(html, /FAQPage/)
  assert.match(html, /mailto:hello@setandsignal\.com/)
  assert.match(html, /href="\/help"/)
  assert.match(html, /prefers-color-scheme:\s*dark/)

  const subtle = renderSupportFooterHtml({ appName: 'QR Studio', hubAttribution: 'subtle' })
  assert.match(subtle, /Provided free to the community by/)
  assert.match(subtle, /hello@setandsignal\.com/)

  const whiteLabel = renderSupportFooterHtml({ appName: 'Field Media', hubAttribution: 'none' })
  assert.doesNotMatch(whiteLabel, /Set &amp; Signal/)
  assert.match(whiteLabel, /hello@setandsignal\.com/)
  assert.match(whiteLabel, /href="\/help"/)
})

test('ui/resilience exports CSS, HTML primitives, and verbatim SS_UI_JS === ss-ui.js', () => {
  const jsPath = path.join(ROOT, 'src', 'ui', 'ss-ui.js')
  const jsFile = fs.readFileSync(jsPath, 'utf8')
  assert.equal(SS_UI_JS, jsFile)
  assert.doesNotMatch(jsFile, /innerHTML|outerHTML|document\.write/)
  execFileSync(process.execPath, ['--check', jsPath])

  for (const token of [
    'overflow-x: clip',
    '[class*="card"]',
    '[class*="panel"]',
    'h1,\nh2,',
    'overflow-wrap: anywhere',
    '.ss-truncate',
    '.truncate',
    '.ss-wrap-anywhere',
    '.ss-min-0',
    '.ss-skeleton',
    '.ss-spinner',
    '[aria-busy="true"]',
    '.ss-progress',
    'progress.ss-progress-bar',
    '.ss-alert[role="alert"]',
    '.ss-ftu-card',
    '.ss-ftu-steps',
    'prefers-color-scheme: dark',
    'prefers-reduced-motion: reduce',
    'color-scheme: light dark',
    'interpolate-size: allow-keywords',
    '@view-transition',
    'text-wrap: balance',
    'text-wrap: pretty',
    ':user-invalid',
    'field-sizing: content',
    'scrollbar-color:',
    '@supports not (scrollbar-color: auto)',
    'content-visibility: auto',
    'container-type: inline-size',
    '100cqi',
  ]) {
    assert.ok(UI_RESILIENCE_CSS.includes(token), `Missing CSS token: ${token}`)
  }

  const det = renderProgressBarHtml({ label: 'Exporting kit', value: 3, max: 5 })
  assert.match(det, /role="progressbar"/)
  assert.match(det, /aria-valuenow="3"/)
  assert.match(det, /aria-valuemax="5"/)
  assert.match(det, /width:60%/)

  const ind = renderProgressBarHtml({ label: 'Loading events', indeterminate: true })
  assert.match(ind, /data-indeterminate="true"/)
  assert.doesNotMatch(ind, /aria-valuenow=/)

  const err = renderErrorBannerHtml({ message: 'Network offline', retryId: 'retryBtn' })
  assert.match(err, /role="alert"/)
  assert.match(err, /id="retryBtn"/)
  assert.match(err, /href="\/help"/)
  assert.match(err, /mailto:hello@setandsignal\.com/)

  const ftu = renderFtuCardHtml({
    title: 'Your first event',
    steps: [
      { title: 'Create event', desc: 'Name your night.' },
      { title: 'Add tickets', desc: 'Set capacity.' },
      { title: 'Share link', desc: 'Publish QR.' },
    ],
    ctaLabel: 'Create event',
  })
  assert.match(ftu, /class="ss-ftu-card"/)
  assert.equal(ftu.match(/class="ss-ftu-step /g)?.length, 3)
})

test('ss-ui.js runtime mutates DOM cleanly without innerHTML', () => {
  // Minimal DOM mock for Node test runner
  function createMockElement(tagName: string) {
    const attrs = new Map<string, string>()
    const listeners = new Map<string, Array<() => void>>()
    const classes = new Set<string>()
    const el: any = {
      tagName: tagName.toUpperCase(),
      children: [] as any[],
      style: {} as Record<string, string>,
      _className: '',
      _textContent: '',
      get className() {
        return [...classes].join(' ')
      },
      set className(v: string) {
        classes.clear()
        for (const c of String(v).split(/\s+/).filter(Boolean)) classes.add(c)
      },
      classList: {
        add(c: string) { classes.add(c) },
        remove(c: string) { classes.delete(c) },
        contains(c: string) { return classes.has(c) },
      },
      get firstChild() {
        return el.children[0] || null
      },
      get textContent() {
        return el._textContent
      },
      set textContent(v: string) {
        el._textContent = String(v)
      },
      appendChild(child: any) {
        el.children.push(child)
        return child
      },
      removeChild(child: any) {
        const idx = el.children.indexOf(child)
        if (idx >= 0) el.children.splice(idx, 1)
        return child
      },
      setAttribute(k: string, v: string) {
        attrs.set(k, String(v))
      },
      getAttribute(k: string) {
        return attrs.has(k) ? attrs.get(k)! : null
      },
      removeAttribute(k: string) {
        attrs.delete(k)
      },
      addEventListener(ev: string, fn: () => void) {
        const arr = listeners.get(ev) || []
        arr.push(fn)
        listeners.set(ev, arr)
      },
      click() {
        for (const fn of listeners.get('click') || []) fn()
      },
      querySelector(sel: string): any {
        const match = (node: any): boolean => {
          if (sel === 'progress, [role="progressbar"]') {
            return node.tagName === 'PROGRESS' || node.getAttribute('role') === 'progressbar'
          }
          if (sel.startsWith('.')) return node.classList.contains(sel.slice(1))
          if (sel === '[data-ss-busy-text]') return node.getAttribute('data-ss-busy-text') !== null
          return false
        }
        const walk = (node: any): any => {
          for (const ch of node.children) {
            if (match(ch)) return ch
            const deep = walk(ch)
            if (deep) return deep
          }
          return null
        }
        return walk(el)
      },
    }
    return el
  }

  const prevDoc = (globalThis as any).document
  const prevWin = (globalThis as any).window
  try {
    ;(globalThis as any).document = { createElement: createMockElement }
    ;(globalThis as any).window = globalThis
    const fn = new Function(SS_UI_JS)
    fn()
    const SSUI = (globalThis as any).SSUI
    assert.ok(SSUI)

    const box = createMockElement('div')
    SSUI.setBusy(box, true, 'Saving')
    assert.equal(box.getAttribute('aria-busy'), 'true')
    SSUI.setBusy(box, false)
    assert.equal(box.getAttribute('aria-busy'), null)

    const prog = createMockElement('div')
    prog.setAttribute('role', 'progressbar')
    const fill = createMockElement('div')
    fill.className = 'ss-progress-fill'
    prog.appendChild(fill)
    SSUI.setProgress(prog, 2, 4, 'Uploading')
    assert.equal(prog.getAttribute('aria-valuenow'), '2')
    assert.equal(prog.getAttribute('aria-valuemax'), '4')
    assert.equal(fill.style.width, '50%')

    SSUI.setIndeterminate(prog, true, 'Loading')
    assert.equal(prog.getAttribute('data-indeterminate'), 'true')
    assert.equal(prog.getAttribute('aria-valuenow'), null)

    let retried = false
    const alertHost = createMockElement('div')
    const banner = SSUI.showAlert(alertHost, {
      title: 'Sync failed',
      message: 'Try again.',
      onRetry: () => { retried = true },
    })
    assert.equal(banner.getAttribute('role'), 'alert')
    assert.equal(alertHost.getAttribute('role'), 'alert')
    assert.equal(alertHost.getAttribute('aria-live'), 'assertive')
    const btn = banner.querySelector('.ss-alert-retry')
    btn.click()
    assert.equal(retried, true)
    SSUI.clearAlert(alertHost)
    assert.equal(alertHost.children.length, 0)
    assert.equal(alertHost.getAttribute('role'), 'alert')

    assert.equal(SSUI.isImeComposing({ isComposing: true }), true)
    assert.equal(SSUI.isImeComposing({ nativeEvent: { isComposing: true } }), true)
    assert.equal(SSUI.isImeComposing({ keyCode: 229 }), true)
    assert.equal(SSUI.isImeComposing({ isComposing: false, keyCode: 13 }), false)
    assert.equal(typeof SSUI.bindLightDismiss, 'function')

    const ftuHost = createMockElement('div')
    const card = SSUI.renderFtu(ftuHost, {
      title: 'Start here',
      steps: [
        { title: 'One', desc: 'First' },
        { title: 'Two', desc: 'Second' },
        { title: 'Three', desc: 'Third' },
      ],
      ctaLabel: 'Go',
    })
    assert.equal(card.querySelector('.ss-ftu-steps').children.length, 3)
  } finally {
    ;(globalThis as any).document = prevDoc
    ;(globalThis as any).window = prevWin
    delete (globalThis as any).SSUI
  }
})

test('new seo/help/ui & og-cards TS modules compile cleanly under ES2020 + noUnusedLocals + no DOM globals', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-es2020-'))
  try {
    // Minimal Response-only stub (mirrors @cloudflare/workers-types without DOM window/document)
    const stubPath = path.join(tmpDir, 'worker-response.d.ts')
    fs.writeFileSync(
      stubPath,
      `declare class Response {
  constructor(body?: string | Uint8Array | null, init?: { status?: number; headers?: Record<string, string> })
  readonly status: number
  readonly headers: { get(name: string): string | null }
  text(): Promise<string>
}
`,
      'utf8',
    )
    const inputs = [
      stubPath,
      path.join(ROOT, 'src/seo/index.ts'),
      path.join(ROOT, 'src/help/index.ts'),
      path.join(ROOT, 'src/ui/index.ts'),
      ...EXPECTED_SURFACES.map((id) => path.join(ROOT, 'og-cards', `${id}.ts`)),
    ]
    const tscBin = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
    execFileSync(
      process.execPath,
      [
        tscBin,
        '--noEmit',
        '--strict',
        '--target',
        'ES2020',
        '--lib',
        'ES2020',
        '--module',
        'ESNext',
        '--moduleResolution',
        'bundler',
        '--allowImportingTsExtensions',
        '--noUnusedLocals',
        '--noUnusedParameters',
        '--skipLibCheck',
        ...inputs,
      ],
      { cwd: ROOT, stdio: 'pipe' },
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('og-cards/ contains valid 1200x630 PNGs & TS/JS modules for all 17 surfaces with brand guardrails', async () => {
  const ogDir = path.join(ROOT, 'og-cards')
  const manifest = JSON.parse(fs.readFileSync(path.join(ogDir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.count, 17)
  const ids = manifest.cards.map((c: any) => c.appId).sort()
  assert.deepEqual(ids, [...EXPECTED_SURFACES].sort())

  for (const id of EXPECTED_SURFACES) {
    const pngBytes = fs.readFileSync(path.join(ogDir, `${id}.png`))
    assert.deepEqual([...pngBytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength)
    assert.equal(view.getUint32(16, false), 1200, `${id} width`)
    assert.equal(view.getUint32(20, false), 630, `${id} height`)

    const jsMod = await import(pathToFileURL(path.join(ogDir, `${id}.js`)).href)
    assert.equal(jsMod.OG_CARD_APP_ID, id)
    assert.equal(jsMod.OG_CARD_WIDTH, 1200)
    assert.equal(jsMod.OG_CARD_HEIGHT, 630)
    const decoded: Uint8Array = jsMod.decodeOgCardPng()
    assert.equal(Buffer.compare(Buffer.from(decoded), pngBytes), 0, `${id}.js decoded bytes match PNG`)

    const res: Response = jsMod.ogCardPngResponse()
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('Content-Type'), 'image/png')
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff')

    if (id === 'social-engine' || id === 'field-media') {
      const tsSrc = fs.readFileSync(path.join(ogDir, `${id}.ts`), 'utf8')
      assert.doesNotMatch(tsSrc, /hounds\s*&?\s*houses|houndsandhouses|greyt|treat\s*your\s*selfie/i)
    }
  }
})
