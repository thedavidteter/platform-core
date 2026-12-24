#!/usr/bin/env node
/**
 * build.mjs — Zero-dependency vendor & drift-check tool for platform-core.
 *
 * Usage:
 *   node scripts/build.mjs --ts --out <dir>      # vendor TS sources + PLATFORM_CORE_VERSION stamp
 *   node scripts/build.mjs --ts --check --out <dir>  # fail if vendored copy drifted
 *   node scripts/build.mjs                       # build JS + .d.ts → dist/ (requires typescript)
 *   node scripts/build.mjs --check               # verify dist/ matches src/
 */
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SRC_DIR = join(ROOT, 'src')
const DEFAULT_OUT = join(ROOT, 'dist')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const STAMP_NAME = 'PLATFORM_CORE_VERSION'

function parseArgs(argv) {
  let outDir = DEFAULT_OUT
  let check = false
  let copyTs = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--check') check = true
    else if (a === '--ts') copyTs = true
    else if (a === '--out') {
      const next = argv[++i]
      if (!next) throw new Error('--out requires a directory path')
      outDir = resolve(process.cwd(), next)
    } else if (a === '--help' || a === '-h') {
      return { help: true, outDir, check, copyTs }
    } else {
      throw new Error(`Unknown flag: ${a}`)
    }
  }
  return { help: false, outDir, check, copyTs }
}

function walkFiles(dir, base = dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, base, acc)
    else acc.push(relative(base, full).replace(/\\/g, '/'))
  }
  return acc.sort()
}

function renderTsFiles() {
  const out = new Map()
  for (const rel of walkFiles(SRC_DIR)) {
    if (!rel.endsWith('.ts') && !rel.endsWith('.md') && !rel.endsWith('.js')) continue
    out.set(rel, readFileSync(join(SRC_DIR, rel), 'utf8'))
  }
  out.set(STAMP_NAME, `${PKG.version}\n`)
  return out
}

function renderJsFiles() {
  let ts
  try {
    ts = require('typescript')
  } catch {
    throw new Error('typescript is not installed; pass --ts to vendor raw TypeScript sources, or install typescript first.')
  }
  const tsFiles = walkFiles(SRC_DIR).filter((r) => r.endsWith('.ts')).map((r) => join(SRC_DIR, r))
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
    if (rel.endsWith('.js')) out.set(rel, readFileSync(join(SRC_DIR, rel), 'utf8'))
  }
  out.set(STAMP_NAME, `${PKG.version}\n`)
  return new Map([...out.entries()].sort((a, b) => a[0].localeCompare(b[0])))
}

function run(opts) {
  const files = opts.copyTs ? renderTsFiles() : renderJsFiles()
  if (opts.check) {
    const drift = []
    if (!existsSync(opts.outDir)) {
      return { ok: false, drift: [`missing output dir: ${opts.outDir}`], count: files.size }
    }
    const existing = new Set(walkFiles(opts.outDir))
    for (const [rel, expected] of files) {
      existing.delete(rel)
      const dest = join(opts.outDir, rel)
      if (!existsSync(dest)) drift.push(`missing: ${rel}`)
      else if (readFileSync(dest, 'utf8') !== expected) drift.push(`drifted: ${rel}`)
    }
    for (const extra of existing) drift.push(`unexpected: ${extra}`)
    return { ok: drift.length === 0, drift, count: files.size }
  }
  rmSync(opts.outDir, { recursive: true, force: true })
  mkdirSync(opts.outDir, { recursive: true })
  for (const [rel, content] of files) {
    const dest = join(opts.outDir, rel)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, content, 'utf8')
  }
  return { ok: true, count: files.size }
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  console.log('Usage: node scripts/build.mjs [--ts] [--check] [--out <dir>]')
  process.exit(0)
}
const res = run(args)
if (args.check) {
  if (!res.ok) {
    console.error(`[platform-core] DRIFT detected in ${args.outDir}:\n- ${res.drift.join('\n- ')}`)
    process.exit(1)
  }
  console.log(`[platform-core] OK (${res.count} files in sync at ${args.outDir})`)
} else {
  console.log(`[platform-core] Wrote ${res.count} files → ${args.outDir}`)
}
