#!/usr/bin/env node
/**
 * build.mjs — Zero-dependency vendor & drift-check tool for platform-core.
 *
 * Usage:
 *   node scripts/build.mjs --ts --out <dir>                    # vendor all TS sources + PLATFORM_CORE_VERSION
 *   node scripts/build.mjs --modules org,ui --out <dir>        # vendor only selected modules + transitive deps
 *   node scripts/build.mjs --ts --check --out <dir>            # fail if vendored copy drifted
 *   node scripts/build.mjs                                     # build JS + .d.ts → dist/ (requires typescript)
 *   node scripts/build.mjs --check                             # verify dist/ matches src/
 */
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SRC_DIR = join(ROOT, 'src')
const DEFAULT_OUT = join(ROOT, 'dist')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const STAMP_NAME = 'PLATFORM_CORE_VERSION'
const MODULES_STAMP_NAME = 'PLATFORM_CORE_MODULES'

function parseModulesValue(raw) {
  const list = String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!list.length) throw new Error('--modules requires a comma-separated list of module names')
  return [...new Set(list)]
}

function parseArgs(argv) {
  let outDir = DEFAULT_OUT
  let check = false
  let copyTs = false
  let modules = null
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--check') check = true
    else if (a === '--ts') copyTs = true
    else if (a === '--modules') {
      const next = argv[++i]
      if (next === undefined) throw new Error('--modules requires a comma-separated list of module names')
      modules = parseModulesValue(next)
    } else if (a.startsWith('--modules=')) {
      modules = parseModulesValue(a.slice('--modules='.length))
    } else if (a === '--out') {
      const next = argv[++i]
      if (!next) throw new Error('--out requires a directory path')
      outDir = resolve(process.cwd(), next)
    } else if (a === '--help' || a === '-h') {
      return { help: true, outDir, check, copyTs, modules }
    } else {
      throw new Error(`Unknown flag: ${a}`)
    }
  }
  return { help: false, outDir, check, copyTs, modules }
}

function listAvailableModules(srcDir) {
  return readdirSync(srcDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
}

function extractRelativeSpecifiers(sourceText) {
  const specs = []
  const re = /(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g
  for (const m of sourceText.matchAll(re)) specs.push(m[1])
  return specs
}

function buildModuleSelection(srcDir, requested) {
  const available = new Set(listAvailableModules(srcDir))
  const queue = []
  const visited = new Set()
  for (const mod of requested) {
    if (!available.has(mod)) {
      throw new Error(`Unknown platform-core module "${mod}". Available: ${[...available].join(', ')}`)
    }
    if (!visited.has(mod)) {
      visited.add(mod)
      queue.push(mod)
    }
  }

  while (queue.length) {
    const mod = queue.shift()
    const modDir = join(srcDir, mod)
    for (const rel of walkFiles(modDir)) {
      if (!rel.endsWith('.ts') && !rel.endsWith('.js')) continue
      const srcRel = posix.join(mod, rel)
      const content = readFileSync(join(modDir, rel), 'utf8')
      for (const spec of extractRelativeSpecifiers(content)) {
        const targetRel = posix.normalize(posix.join(posix.dirname(srcRel), spec))
        const top = targetRel.split('/')[0]
        if (top && top !== '.' && top !== '..' && available.has(top) && !visited.has(top)) {
          visited.add(top)
          queue.push(top)
        }
      }
    }
  }

  const resolved = [...visited].sort()
  const resolvedSet = new Set(resolved)
  const rawIndex = readFileSync(join(srcDir, 'index.ts'), 'utf8')
  const keptLines = rawIndex.split(/\r?\n/).filter((line) => {
    const m = line.match(/from\s+['"]\.\/([a-z0-9_-]+)(?:\/|['"])/i)
    if (!m) return true
    return resolvedSet.has(m[1])
  })
  const indexTs = keptLines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '\n')
  return {
    resolved,
    resolvedSet,
    indexTs,
    modulesStamp: `${resolved.join('\n')}\n`,
  }
}

function isIncludedInSelection(rel, selection) {
  if (!selection) return true
  if (rel === 'env-types.ts' || rel === 'env-types.js' || rel === 'env-types.d.ts') return true
  if (rel === 'index.ts' || rel === 'index.js' || rel === 'index.d.ts') return true
  const top = rel.split('/')[0]
  return selection.resolvedSet.has(top)
}

function walkFiles(dir, base = dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, base, acc)
    else acc.push(relative(base, full).replace(/\\/g, '/'))
  }
  return acc.sort()
}

function renderTsFiles(selection = null) {
  const out = new Map()
  for (const rel of walkFiles(SRC_DIR)) {
    if (!rel.endsWith('.ts') && !rel.endsWith('.md') && !rel.endsWith('.js')) continue
    if (!isIncludedInSelection(rel, selection)) continue
    if (selection && rel === 'index.ts') {
      out.set(rel, selection.indexTs)
    } else {
      out.set(rel, readFileSync(join(SRC_DIR, rel), 'utf8'))
    }
  }
  out.set(STAMP_NAME, `${PKG.version}\n`)
  if (selection) out.set(MODULES_STAMP_NAME, selection.modulesStamp)
  return new Map([...out.entries()].sort((a, b) => a[0].localeCompare(b[0])))
}

function renderJsFiles(selection = null) {
  let ts
  try {
    ts = require('typescript')
  } catch {
    throw new Error('typescript is not installed; pass --ts to vendor raw TypeScript sources, or install typescript first.')
  }
  const tsFiles = walkFiles(SRC_DIR)
    .filter((r) => r.endsWith('.ts') && isIncludedInSelection(r, selection))
    .map((r) => join(SRC_DIR, r))
  const cfgFile = ts.readConfigFile(join(ROOT, 'tsconfig.json'), (p) => readFileSync(p, 'utf8'))
  if (cfgFile.error) throw new Error('Failed to read tsconfig.json')
  const parsed = ts.parseJsonConfigFileContent(cfgFile.config, ts.sys, ROOT)
  const options = {
    ...parsed.options,
    noEmit: false,
    allowImportingTsExtensions: false,
    rewriteRelativeImportExtensions: true,
    declaration: true,
    declarationMap: false,
    sourceMap: false,
    outDir: '/virtual-out',
    rootDir: SRC_DIR,
  }
  const host = ts.createCompilerHost(options)
  if (selection) {
    const indexPath = resolve(join(SRC_DIR, 'index.ts'))
    const origGetSourceFile = host.getSourceFile.bind(host)
    const origReadFile = host.readFile.bind(host)
    host.readFile = (fileName) => {
      if (resolve(fileName) === indexPath) return selection.indexTs
      return origReadFile(fileName)
    }
    host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
      if (resolve(fileName) === indexPath) {
        return ts.createSourceFile(fileName, selection.indexTs, languageVersion)
      }
      return origGetSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile)
    }
  }
  const out = new Map()
  host.writeFile = (fileName, text) => {
    const rel = relative('/virtual-out', fileName).replace(/\\/g, '/')
    out.set(rel, text)
  }
  const program = ts.createProgram(tsFiles, options, host)
  const diagnostics = ts.getPreEmitDiagnostics(program)
  if (diagnostics.length > 0) {
    throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: (f) => f,
      getCurrentDirectory: () => ROOT,
      getNewLine: () => '\n',
    }))
  }
  const emit = program.emit()
  if (emit.diagnostics.length > 0) {
    throw new Error(ts.formatDiagnosticsWithColorAndContext(emit.diagnostics, {
      getCanonicalFileName: (f) => f,
      getCurrentDirectory: () => ROOT,
      getNewLine: () => '\n',
    }))
  }
  for (const rel of walkFiles(SRC_DIR)) {
    if (rel.endsWith('.js') && isIncludedInSelection(rel, selection)) {
      out.set(rel, readFileSync(join(SRC_DIR, rel), 'utf8'))
    }
  }
  out.set(STAMP_NAME, `${PKG.version}\n`)
  if (selection) out.set(MODULES_STAMP_NAME, selection.modulesStamp)
  return new Map([...out.entries()].sort((a, b) => a[0].localeCompare(b[0])))
}

function readRecordedModules(outDir) {
  const p = join(outDir, MODULES_STAMP_NAME)
  if (!existsSync(p)) return null
  const mods = readFileSync(p, 'utf8')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  return mods.length ? mods : null
}

function run(opts) {
  let requestedModules = opts.modules
  if (!requestedModules && opts.check) {
    requestedModules = readRecordedModules(opts.outDir)
  }
  const selection = requestedModules ? buildModuleSelection(SRC_DIR, requestedModules) : null
  const files = opts.copyTs ? renderTsFiles(selection) : renderJsFiles(selection)
  if (opts.check) {
    const drift = []
    if (!existsSync(opts.outDir)) {
      return { ok: false, drift: [`missing output dir: ${opts.outDir}`], count: files.size, modules: selection ? selection.resolved : null }
    }
    const existing = new Set(walkFiles(opts.outDir))
    for (const [rel, expected] of files) {
      existing.delete(rel)
      const dest = join(opts.outDir, rel)
      if (!existsSync(dest)) drift.push(`missing: ${rel}`)
      else if (readFileSync(dest, 'utf8') !== expected) drift.push(`drifted: ${rel}`)
    }
    for (const extra of existing) drift.push(`unexpected: ${extra}`)
    return { ok: drift.length === 0, drift, count: files.size, modules: selection ? selection.resolved : null }
  }
  rmSync(opts.outDir, { recursive: true, force: true })
  mkdirSync(opts.outDir, { recursive: true })
  for (const [rel, content] of files) {
    const dest = join(opts.outDir, rel)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, content, 'utf8')
  }
  return { ok: true, count: files.size, modules: selection ? selection.resolved : null }
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  console.log('Usage: node scripts/build.mjs [--ts] [--check] [--modules m1,m2] [--out <dir>]')
  process.exit(0)
}
const res = run(args)
const scope = res.modules ? `, modules: ${res.modules.join(',')}` : ''
if (args.check) {
  if (!res.ok) {
    console.error(`[platform-core] DRIFT detected in ${args.outDir}:\n- ${res.drift.join('\n- ')}`)
    process.exit(1)
  }
  console.log(`[platform-core] OK (${res.count} files in sync at ${args.outDir}${scope})`)
} else {
  console.log(`[platform-core] Wrote ${res.count} files → ${args.outDir}${scope}`)
}
