import test from 'node:test'
import assert from 'node:assert/strict'
import {
  APP_PAIRINGS,
  STACKS_BASE_URL,
  WORKFLOW_STACKS,
  getAppPairing,
  getWorkflowStack,
  renderPairsWellHtml,
} from '../src/ui/pairings.ts'

test('all 6 canonical workflow stacks have >= 2 apps, 3 steps, and valid HTTPS URLs', () => {
  const expectedSlugs = [
    'small-producers',
    'djs-and-nightlife',
    'booth-and-photo',
    'live-venues',
    'street-and-door',
    'print-and-flyers',
  ]
  assert.deepEqual(
    WORKFLOW_STACKS.map((s) => s.slug),
    expectedSlugs
  )

  for (const stack of WORKFLOW_STACKS) {
    assert.ok(stack.apps.length >= 2, `${stack.slug} must have at least 2 apps`)
    assert.equal(stack.workflowSteps.length, 3, `${stack.slug} must have 3 workflow steps`)
    assert.ok(stack.replaces.length >= 2, `${stack.slug} must list what it replaces`)
    assert.ok(stack.ecosystemNote.length > 20, `${stack.slug} must include a calm ecosystem note`)
    for (const app of stack.apps) {
      assert.match(app.url, /^https:\/\//, `${stack.slug}/${app.slug} url must be https`)
      assert.match(app.aboutUrl, /^https:\/\//, `${stack.slug}/${app.slug} aboutUrl must be https`)
      assert.ok(!app.url.includes('clips.setandsignal.com/about'), 'no dead clips /about links')
      assert.ok(!app.aboutUrl.includes('clips.setandsignal.com/about'), 'no dead clips /about links')
    }
  }
})

test('every app pairing resolves to an existing stack and valid sibling URLs', () => {
  const slugs = Object.keys(APP_PAIRINGS)
  assert.ok(slugs.length >= 15, `expected >= 15 app pairings, got ${slugs.length}`)

  for (const slug of slugs) {
    const pairing = getAppPairing(slug)
    assert.ok(pairing, `getAppPairing(${slug}) should resolve`)
    assert.equal(pairing.appSlug, slug)
    assert.ok(getWorkflowStack(pairing.stackSlug), `${slug} -> unknown stack ${pairing.stackSlug}`)
    assert.ok(pairing.siblings.length >= 1, `${slug} must list at least 1 sibling`)
    for (const sib of pairing.siblings) {
      assert.match(sib.url, /^https:\/\//)
      assert.match(sib.aboutUrl, /^https:\/\//)
      assert.ok(!sib.aboutUrl.includes('clips.setandsignal.com/about'))
    }
  }
  assert.equal(getAppPairing('does-not-exist'), undefined)
  assert.equal(getWorkflowStack('does-not-exist'), undefined)
})

test('renderPairsWellHtml outputs accessible HTML with sibling & stack links and escapes base URL', () => {
  const html = renderPairsWellHtml('opentix')
  assert.match(html, /Pairs well with OpenStudio &amp; Social Engine/)
  assert.match(html, /https:\/\/studio\.setandsignal\.com\/about/)
  assert.match(html, /https:\/\/social-engine\.david-2be\.workers\.dev\/about/)
  assert.match(html, new RegExp(`${STACKS_BASE_URL.replaceAll('.', '\\.')}/small-producers`))
  assert.ok(!html.includes('Explore Set &amp; Signal'))
  assert.ok(!html.includes('clips.setandsignal.com/about'))

  const escaped = renderPairsWellHtml('song-appeal', {
    stacksBaseUrl: 'https://example.com/"onclick="alert(1)',
    sectionClass: 'extra"class',
  })
  assert.ok(!escaped.includes('"onclick="alert(1)'))
  assert.ok(escaped.includes('&quot;onclick=&quot;alert(1)'))
  assert.ok(escaped.includes('extra&quot;class'))

  assert.equal(renderPairsWellHtml('unknown-app'), '')
})
