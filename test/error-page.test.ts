import test from 'node:test'
import assert from 'node:assert/strict'
import {
  errorPageResponse,
  renderErrorPageHtml,
  wantsHtmlError,
} from '../src/ui/error-page.ts'
import type { ErrorPageStatus } from '../src/ui/error-page.ts'
import { auditDarkPatterns } from '../src/ui/retention.ts'
import {
  errorPageResponse as errorPageResponseFromRoot,
  renderErrorPageHtml as renderErrorPageHtmlFromRoot,
} from '../src/index.ts'

test('error-page exports are re-exported from root', () => {
  assert.equal(renderErrorPageHtmlFromRoot, renderErrorPageHtml)
  assert.equal(errorPageResponseFromRoot, errorPageResponse)
})

test('renderErrorPageHtml renders all statuses safely with no dark patterns and strict brand isolation', () => {
  const statuses: ErrorPageStatus[] = [401, 403, 404, 410, 500, 503]
  for (const status of statuses) {
    const html = renderErrorPageHtml({
      status,
      brandName: 'Acme Photo <Booth>',
      title: `Status ${status} "Title"`,
      message: 'Something happened & we can help.',
      accentLight: '#D946EF',
      accentDark: '#F0ABFC',
      iconSvg: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>',
      links: [
        { label: 'Home', href: '/', primary: true },
        { label: 'Evil', href: 'javascript:alert(1)' },
        { label: 'Help', href: 'https://acme.example/help' },
      ],
      supportEmail: 'hello@acme.example',
      footerText: 'Lafayette, IN',
    })
    assert.ok(html.includes(`<div class="ss-err-code">${status}</div>`))
    assert.ok(html.includes('name="robots" content="noindex,nofollow"'))
    assert.ok(html.includes('Acme Photo &lt;Booth&gt;'))
    assert.ok(html.includes('Status ' + status + ' &quot;Title&quot;'))
    assert.ok(html.includes('href="/"'))
    assert.ok(html.includes('href="https://acme.example/help"'))
    assert.ok(!html.includes('javascript:'))
    assert.ok(!/set\s*&\s*signal|765setandsignal|hello@setandsignal\.com/i.test(html))
    assert.equal(auditDarkPatterns(html).length, 0)
  }
})

test('renderErrorPageHtml strips unsafe inline SVG scripts and event handlers', () => {
  const html = renderErrorPageHtml({
    status: 404,
    brandName: 'Clean Brand',
    title: 'Missing',
    message: 'Not here.',
    iconSvg: '<svg onload="alert(1)"><script>alert(1)</script></svg>',
  })
  assert.ok(!html.includes('<script'))
  assert.ok(!html.includes('onload='))
})

test('wantsHtmlError negotiates HTML for browsers and JSON for APIs/assets', () => {
  assert.equal(
    wantsHtmlError(new Request('https://example.com/missing', { headers: { Accept: 'text/html,*/*' } })),
    true,
  )
  assert.equal(
    wantsHtmlError(new Request('https://example.com/api/missing', { headers: { Accept: 'text/html' } })),
    false,
  )
  assert.equal(
    wantsHtmlError(new Request('https://example.com/v1/missing', { headers: { Accept: 'text/html' } })),
    false,
  )
  assert.equal(
    wantsHtmlError(new Request('https://example.com/_platform/summary', { headers: { Accept: 'text/html' } })),
    false,
  )
  assert.equal(
    wantsHtmlError(new Request('https://example.com/missing.json', { headers: { Accept: 'text/html' } })),
    false,
  )
  assert.equal(
    wantsHtmlError(new Request('https://example.com/missing', { headers: { Accept: 'application/json' } })),
    false,
  )
})

test('errorPageResponse sets real status, noindex, nosniff, and no-store for HTML and JSON', async () => {
  const htmlRes = errorPageResponse(
    new Request('https://example.com/nope', { headers: { Accept: 'text/html' } }),
    { status: 404, brandName: 'Test Site', title: 'Not found', message: 'Try home.', links: [{ label: 'Home', href: '/' }] },
  )
  assert.equal(htmlRes.status, 404)
  assert.match(htmlRes.headers.get('Content-Type') || '', /^text\/html/)
  assert.equal(htmlRes.headers.get('X-Robots-Tag'), 'noindex, nofollow')
  assert.equal(htmlRes.headers.get('X-Content-Type-Options'), 'nosniff')
  assert.equal(htmlRes.headers.get('Cache-Control'), 'no-store')
  assert.ok((await htmlRes.text()).includes('Test Site'))

  const jsonRes = errorPageResponse(
    new Request('https://example.com/api/nope', { headers: { Accept: 'text/html' } }),
    { status: 410, brandName: 'Test Site', title: 'Link expired', message: 'Request a new one.' },
  )
  assert.equal(jsonRes.status, 410)
  assert.match(jsonRes.headers.get('Content-Type') || '', /^application\/json/)
  assert.equal(jsonRes.headers.get('Cache-Control'), 'no-store')
  const body = await jsonRes.json()
  assert.deepEqual(body, { ok: false, error: 'gone', message: 'Link expired', status: 410 })
})
