import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  MAX_ZIP_ENTRIES,
  MAX_ZIP_TOTAL_BYTES,
  SS_ZIP_JS,
  buildZipStore,
  crc32,
  crc32Final,
  crc32Init,
  crc32Update,
  imageExt,
  sanitizeZipEntryName,
  zipStream,
} from '../src/zip/index.ts'
import * as zipExport from 'platform-core/zip'
import { buildZipStore as buildZipFromRoot, zipStream as zipStreamFromRoot } from '../src/index.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const enc = new TextEncoder()
const dec = new TextDecoder()

const dvOf = (buf) => new DataView(buf.buffer, buf.byteOffset, buf.byteLength)

async function streamToBytes(stream) {
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function parseZip(buf) {
  const tail = buf.subarray(buf.length - 22)
  const ev = dvOf(tail)
  assert.equal(ev.getUint32(0, true), 0x06054b50, 'bad EOCD signature')
  const count = ev.getUint16(10, true)
  const cdSize = ev.getUint32(12, true)
  const cdOffset = ev.getUint32(16, true)
  assert.equal(buf.length, cdOffset + cdSize + 22, 'buffer length mismatch')

  const entries = []
  let p = cdOffset
  for (let i = 0; i < count; i++) {
    const cv = dvOf(buf.subarray(p, p + 46))
    assert.equal(cv.getUint32(0, true), 0x02014b50, 'bad central directory signature')
    const flag = cv.getUint16(8, true)
    const method = cv.getUint16(10, true)
    const crc = cv.getUint32(16, true)
    const compSize = cv.getUint32(20, true)
    const uncompSize = cv.getUint32(24, true)
    const nameLen = cv.getUint16(28, true)
    const localOffset = cv.getUint32(42, true)
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen

    assert.equal(method, 0, 'must be STORE method 0')
    assert.equal(compSize, uncompSize)

    const lv = dvOf(buf.subarray(localOffset, localOffset + 30))
    assert.equal(lv.getUint32(0, true), 0x04034b50, 'bad local header signature')
    const localFlag = lv.getUint16(6, true)
    const localNameLen = lv.getUint16(26, true)
    const dataOffset = localOffset + 30 + localNameLen
    const data = buf.subarray(dataOffset, dataOffset + uncompSize)
    assert.equal(crc32(data), crc, `CRC mismatch for ${name}`)

    let descriptor = null
    if ((localFlag & 0x0008) !== 0) {
      assert.equal(lv.getUint32(14, true), 0)
      assert.equal(lv.getUint32(18, true), 0)
      assert.equal(lv.getUint32(22, true), 0)
      const dd = dvOf(buf.subarray(dataOffset + uncompSize, dataOffset + uncompSize + 16))
      assert.equal(dd.getUint32(0, true), 0x08074b50, 'missing data descriptor signature')
      descriptor = {
        crc: dd.getUint32(4, true),
        compSize: dd.getUint32(8, true),
        uncompSize: dd.getUint32(12, true),
      }
      assert.equal(descriptor.crc, crc)
      assert.equal(descriptor.compSize, uncompSize)
      assert.equal(descriptor.uncompSize, uncompSize)
    }

    entries.push({ name, flag, crc, size: uncompSize, data, descriptor })
  }
  return { count, entries }
}

test('zip module exports cleanly from root and package.json ./zip', () => {
  assert.equal(buildZipFromRoot, buildZipStore)
  assert.equal(zipStreamFromRoot, zipStream)
  assert.equal(zipExport.buildZipStore, buildZipStore)
  assert.equal(zipExport.zipStream, zipStream)
  assert.equal(MAX_ZIP_ENTRIES, 250)
  assert.equal(MAX_ZIP_TOTAL_BYTES, 100 * 1024 * 1024)
})

test('crc32 and incremental crc32 helpers match IEEE 802.3 spec', () => {
  assert.equal(crc32(enc.encode('123456789')), 0xcbf43926)
  assert.equal(crc32(new Uint8Array(0)), 0)
  assert.equal(crc32(null), 0)

  let c = crc32Init()
  c = crc32Update(c, enc.encode('1234'))
  c = crc32Update(c, enc.encode('56789'))
  assert.equal(crc32Final(c), 0xcbf43926)
})

test('sanitizeZipEntryName prevents path traversal while supporting optional preserveDirs', () => {
  assert.equal(sanitizeZipEntryName('../../etc/passwd'), 'passwd')
  assert.equal(sanitizeZipEntryName('..\\..\\evil\\photo <1>.jpg'), 'photo-1-.jpg')
  assert.equal(sanitizeZipEntryName('   '), 'media-file.jpg')
  assert.equal(sanitizeZipEntryName('', 'fallback.bin'), 'fallback.bin')
  assert.equal(sanitizeZipEntryName('_INCOMPLETE.txt'), '_INCOMPLETE.txt')

  assert.equal(
    sanitizeZipEntryName('/MLS_Photos/../Floor_Plans/01 kitchen?.jpg', 'out.jpg', { preserveDirs: true }),
    'MLS_Photos/Floor_Plans/01-kitchen-.jpg',
  )
})

test('buildZipStore builds valid STORE archives, dedupes case-insensitively, and enforces limits', () => {
  const fixedDate = new Date('2026-10-15T14:30:20Z')
  const zip = buildZipStore(
    [
      { name: 'Hero.jpg', data: enc.encode('alpha') },
      { name: 'hero.JPG', data: enc.encode('beta') },
      { name: '../../HERO.jpg', data: enc.encode('gamma') },
    ],
    { modifiedAt: fixedDate },
  )
  const parsed = parseZip(zip)
  assert.equal(parsed.count, 3)
  assert.deepEqual(
    parsed.entries.map((e) => e.name),
    ['Hero.jpg', 'hero-2.JPG', 'HERO-3.jpg'],
  )
  assert.equal(dec.decode(parsed.entries[0].data), 'alpha')
  assert.equal(dec.decode(parsed.entries[1].data), 'beta')
  assert.equal(dec.decode(parsed.entries[2].data), 'gamma')

  assert.throws(
    () => buildZipStore([{ name: 'a.bin', data: new Uint8Array(1) }, { name: 'b.bin', data: new Uint8Array(1) }], { maxEntries: 1 }),
    RangeError,
  )
  assert.throws(
    () => buildZipStore([{ name: 'big.bin', data: new Uint8Array(20) }], { maxBytes: 10 }),
    RangeError,
  )
})

test('zipStream emits bit 0x0808 + 0x08074b50 descriptors, handles chunked streams, null skips, and byteCeiling/onTruncate', async () => {
  const chunked = new ReadableStream({
    start(controller) {
      controller.enqueue(enc.encode('hello '))
      controller.enqueue(enc.encode('world!'))
      controller.close()
    },
  })

  const full = await streamToBytes(
    zipStream([
      async () => ({ name: 'DEMO/01.jpg', stream: chunked, size: 12 }),
      async () => null,
      { name: 'DEMO/02.txt', data: enc.encode('second-entry') },
    ]),
  )
  const parsed = parseZip(full)
  assert.equal(parsed.count, 2)
  assert.equal(parsed.entries[0].name, 'DEMO/01.jpg')
  assert.equal(parsed.entries[0].flag & 0x0808, 0x0808)
  assert.equal(dec.decode(parsed.entries[0].data), 'hello world!')
  assert.equal(parsed.entries[1].name, 'DEMO/02.txt')
  assert.equal(dec.decode(parsed.entries[1].data), 'second-entry')

  // Zero entries -> valid 22-byte EOCD
  const emptyZip = await streamToBytes(zipStream([]))
  assert.equal(emptyZip.length, 22)
  assert.equal(parseZip(emptyZip).count, 0)

  // byteCeiling + onTruncate deterministic check
  let truncateCalled = 0
  const truncatedZip = await streamToBytes(
    zipStream(
      [
        { name: 'DEMO/one.jpg', data: enc.encode('a'.repeat(10)) },
        { name: 'DEMO/two.jpg', data: enc.encode('b'.repeat(20)) },
        { name: 'DEMO/three.jpg', data: enc.encode('c'.repeat(30)) },
      ],
      {
        byteCeiling: 25,
        onTruncate: ({ writtenEntries, totalBytes }) => {
          truncateCalled += 1
          assert.equal(writtenEntries, 2)
          assert.equal(totalBytes, 30)
          return { name: '_INCOMPLETE.txt', data: enc.encode('1 omitted') }
        },
      },
    ),
  )
  assert.equal(truncateCalled, 1)
  const truncParsed = parseZip(truncatedZip)
  assert.deepEqual(
    truncParsed.entries.map((e) => e.name),
    ['DEMO/one.jpg', 'DEMO/two.jpg', '_INCOMPLETE.txt'],
  )

  // Truncated stream error aborts cleanly
  const badStream = new ReadableStream({
    start(c) {
      c.enqueue(enc.encode('abc'))
      c.close()
    },
  })
  await assert.rejects(
    () => streamToBytes(zipStream([() => ({ name: 'bad.bin', stream: badStream, size: 10 })])),
    /truncated/i,
  )

  assert.equal(imageExt('image/png'), 'png')
  assert.equal(imageExt('image/webp'), 'webp')
  assert.equal(imageExt('application/pdf'), 'pdf')
  assert.equal(imageExt(undefined), 'jpg')
})

test('ss-zip.js matches SS_ZIP_JS verbatim, passes node --check, and produces byte-identical ZIPs', () => {
  const jsPath = path.join(ROOT, 'src/zip/ss-zip.js')
  const jsDisk = fs.readFileSync(jsPath, 'utf8')
  assert.equal(SS_ZIP_JS, jsDisk)
  execFileSync(process.execPath, ['--check', jsPath])

  const sandbox = {
    window: null,
    TextEncoder,
    Uint8Array,
    ArrayBuffer,
    DataView,
    Set,
    Date,
    Math,
    Blob: globalThis.Blob,
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  vm.runInNewContext(jsDisk, sandbox)

  const SSZip = sandbox.SSZip
  assert.equal(SSZip.crc32(enc.encode('123456789')), 0xcbf43926)
  assert.equal(SSZip.sanitizeZipEntryName('../../bad/img.jpg'), 'img.jpg')

  const stamp = new Date('2026-12-20T08:15:30Z')
  const entries = [
    { name: 'Kitchen.jpg', data: enc.encode('k-bytes') },
    { name: 'kitchen.JPG', data: enc.encode('k2-bytes') },
  ]
  const nodeBytes = buildZipStore(entries, { modifiedAt: stamp })
  const browserBytes = SSZip.buildZipStore(entries, { modifiedAt: stamp })
  assert.equal(Buffer.compare(Buffer.from(browserBytes), Buffer.from(nodeBytes)), 0)

  const blob = SSZip.zipBlob(entries, { modifiedAt: stamp })
  assert.equal(blob.type, 'application/zip')
  assert.equal(blob.size, nodeBytes.byteLength)

  // Regression: 65,535 16-bit EOCD entry cap enforced even when maxEntries > 65535 is requested
  const tooMany = Array.from({ length: 65536 }, () => ({ name: 'a.bin', data: new Uint8Array(0) }))
  assert.throws(() => buildZipStore(tooMany, { maxEntries: 100000 }), RangeError)
  assert.throws(
    () => SSZip.buildZipStore(tooMany, { maxEntries: 100000 }),
    { name: 'RangeError', message: /65535/ },
  )

  // Regression: zipStream chunked-stream size guard uses bytes.byteLength (not cumulative length double-count)
  const zipSrc = fs.readFileSync(path.join(ROOT, 'src/zip/index.ts'), 'utf8')
  assert.ok(zipSrc.includes('offset + bytes.byteLength + 16 > 0xffffffff'))
  assert.ok(!zipSrc.includes('offset + length + 16 > 0xffffffff') || zipSrc.split('offset + length + 16 > 0xffffffff').length === 2)
})

test('scripts/build.mjs copies ss-zip.js, ss-lightbox.js, and ss-gallery-select.js verbatim in --ts and JS modes', () => {
  const srcZip = fs.readFileSync(path.join(ROOT, 'src/zip/ss-zip.js'), 'utf8')
  const srcLb = fs.readFileSync(path.join(ROOT, 'src/ui/ss-lightbox.js'), 'utf8')
  const srcGs = fs.readFileSync(path.join(ROOT, 'src/ui/ss-gallery-select.js'), 'utf8')
  const buildScript = path.join(ROOT, 'scripts/build.mjs')

  const tmpJsOut = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-gallery-js-'))
  const tmpTsOut = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-gallery-ts-'))
  try {
    execFileSync(process.execPath, [buildScript, '--out', tmpJsOut], { stdio: 'pipe' })
    execFileSync(process.execPath, [buildScript, '--check', '--out', tmpJsOut], { stdio: 'pipe' })
    assert.equal(fs.readFileSync(path.join(tmpJsOut, 'zip/ss-zip.js'), 'utf8'), srcZip)
    assert.equal(fs.readFileSync(path.join(tmpJsOut, 'ui/ss-lightbox.js'), 'utf8'), srcLb)
    assert.equal(fs.readFileSync(path.join(tmpJsOut, 'ui/ss-gallery-select.js'), 'utf8'), srcGs)

    execFileSync(process.execPath, [buildScript, '--ts', '--out', tmpTsOut], { stdio: 'pipe' })
    execFileSync(process.execPath, [buildScript, '--ts', '--check', '--out', tmpTsOut], { stdio: 'pipe' })
    assert.equal(fs.readFileSync(path.join(tmpTsOut, 'zip/ss-zip.js'), 'utf8'), srcZip)
    assert.equal(fs.readFileSync(path.join(tmpTsOut, 'ui/ss-lightbox.js'), 'utf8'), srcLb)
    assert.equal(fs.readFileSync(path.join(tmpTsOut, 'ui/ss-gallery-select.js'), 'utf8'), srcGs)
  } finally {
    fs.rmSync(tmpJsOut, { recursive: true, force: true })
    fs.rmSync(tmpTsOut, { recursive: true, force: true })
  }
})
