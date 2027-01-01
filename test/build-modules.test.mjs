import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BUILD = path.join(ROOT, 'scripts/build.mjs')

test('build.mjs --modules --ts resolves transitive dependencies, filters index.ts, and verifies --check', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mod-ts-'))
  try {
    const outDir = path.join(tmp, 'platform-core')
    const out = execFileSync(
      process.execPath,
      [BUILD, '--ts', '--modules', 'federation,help,webhooks', '--out', outDir],
      { encoding: 'utf8' },
    )
    assert.match(out, /Wrote \d+ files/)

    // Transitive dependencies:
    // federation -> org -> accounts
    // webhooks -> org, events
    // help -> seo, ui
    const recorded = fs.readFileSync(path.join(outDir, 'PLATFORM_CORE_MODULES'), 'utf8')
      .trim().split('\n')
    assert.deepEqual(recorded, ['accounts', 'events', 'federation', 'help', 'org', 'seo', 'ui', 'webhooks'])

    assert.ok(fs.existsSync(path.join(outDir, 'org/org.ts')))
    assert.ok(fs.existsSync(path.join(outDir, 'accounts/auth.ts')))
    assert.ok(fs.existsSync(path.join(outDir, 'events/standard-webhooks.ts')))
    assert.ok(fs.existsSync(path.join(outDir, 'ui/resilience.ts')))
    assert.ok(!fs.existsSync(path.join(outDir, 'anti-scalping')))
    assert.ok(!fs.existsSync(path.join(outDir, 'media')))

    const indexTs = fs.readFileSync(path.join(outDir, 'index.ts'), 'utf8')
    assert.match(indexTs, /export \* from '\.\/org\/org\.ts'/)
    assert.match(indexTs, /export \* from '\.\/webhooks\/webhooks\.ts'/)
    assert.ok(!indexTs.includes('./anti-scalping/'))
    assert.ok(!indexTs.includes('./media/'))

    // Running --check WITHOUT repeating --modules auto-reads PLATFORM_CORE_MODULES
    const chk = execFileSync(
      process.execPath,
      [BUILD, '--ts', '--check', '--out', outDir],
      { encoding: 'utf8' },
    )
    assert.match(chk, /OK \(\d+ files in sync/)

    // Mismatched explicit --modules or extra files fail --check
    assert.throws(() => {
      execFileSync(process.execPath, [BUILD, '--ts', '--check', '--modules', 'seo', '--out', outDir], { stdio: 'pipe' })
    })
    fs.writeFileSync(path.join(outDir, 'rogue.ts'), 'export {}\n')
    assert.throws(() => {
      execFileSync(process.execPath, [BUILD, '--ts', '--check', '--out', outDir], { stdio: 'pipe' })
    })
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('build.mjs --modules (JS mode) compiles filtered closure + index.js cleanly without excluded exports', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mod-js-'))
  try {
    const outDir = path.join(tmp, 'platform-core')
    execFileSync(
      process.execPath,
      [BUILD, '--modules=org,checkout,seo,ui,vault,webhooks,federation,help,mark-place', '--out', outDir],
      { encoding: 'utf8' },
    )
    const mods = fs.readFileSync(path.join(outDir, 'PLATFORM_CORE_MODULES'), 'utf8').trim().split('\n')
    assert.deepEqual(mods, [
      'accounts', 'checkout', 'connect', 'events', 'federation',
      'help', 'mark-place', 'org', 'seo', 'ui', 'vault', 'webhooks',
    ])

    const indexJs = fs.readFileSync(path.join(outDir, 'index.js'), 'utf8')
    assert.match(indexJs, /PLATFORM_CORE_VERSION/)
    assert.match(indexJs, /export \* from ['"]\.\/org\/org\.js['"]/)
    assert.ok(!indexJs.includes('anti-scalping'))
    assert.ok(!fs.existsSync(path.join(outDir, 'passkeys')))
    assert.ok(fs.existsSync(path.join(outDir, 'mark-place/mark-place-esm.js')))

    const mod = await import(path.join(outDir, 'index.js'))
    assert.equal(mod.PLATFORM_CORE_VERSION, '0.10.0')
    assert.equal(typeof mod.normalizeOrgSlug, 'function')
    assert.equal(typeof mod.renderRobotsTxt, 'function')

    const chk = execFileSync(process.execPath, [BUILD, '--check', '--out', outDir], { encoding: 'utf8' })
    assert.match(chk, /OK \(\d+ files in sync/)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('build.mjs rejects unknown module names cleanly', () => {
  assert.throws(() => {
    execFileSync(process.execPath, [BUILD, '--ts', '--modules', 'nonexistent-module', '--out', '/tmp/pc-bad'], { stdio: 'pipe' })
  })
})
