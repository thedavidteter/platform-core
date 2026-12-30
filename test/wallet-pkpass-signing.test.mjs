import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  appleSigningReady,
  buildAppleEventPassJson,
  buildSignedApplePkpass,
  pkpassCrc32,
  zipStoreBytes,
} from '../src/integrations/wallet-pass.ts'

function parseZipEntries(zip) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const dec = new TextDecoder()
  const entries = new Map()
  let offset = 0
  while (offset + 4 <= zip.length) {
    const sig = view.getUint32(offset, true)
    if (sig === 0x02014b50 || sig === 0x06054b50) break
    assert.equal(sig, 0x04034b50, 'expected local file header magic')
    const crc = view.getUint32(offset + 14, true)
    const size = view.getUint32(offset + 18, true)
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)
    const nameStart = offset + 30
    const name = dec.decode(zip.subarray(nameStart, nameStart + nameLen))
    const dataStart = nameStart + nameLen + extraLen
    const data = zip.subarray(dataStart, dataStart + size)
    assert.equal(pkpassCrc32(data), crc, `CRC32 mismatch for ${name}`)
    entries.set(name, data)
    offset = dataStart + size
  }
  return entries
}

function generateEphemeralCerts() {
  const dir = mkdtempSync(join(tmpdir(), 'pkpass-test-'))
  try {
    const keyPath = join(dir, 'key.pem')
    const certPath = join(dir, 'cert.pem')
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', keyPath,
      '-out', certPath,
      '-days', '1',
      '-subj', '/CN=OpenTix Test Pass',
    ], { stdio: 'ignore' })
    const keyPem = readFileSync(keyPath, 'utf8')
    const certPem = readFileSync(certPath, 'utf8')
    return { keyPem, certPem, wwdrCertPem: certPem }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('appleSigningReady validates all required fields', () => {
  assert.equal(appleSigningReady(null), false)
  const { keyPem, certPem, wwdrCertPem } = generateEphemeralCerts()
  assert.equal(appleSigningReady({
    passTypeIdentifier: 'pass.com.setandsignal.ticket',
    teamIdentifier: 'ABCDE12345',
    certPem,
    keyPem,
    wwdrCertPem,
  }), true)
  assert.equal(appleSigningReady({
    passTypeIdentifier: 'invalid.id',
    teamIdentifier: 'ABCDE12345',
    certPem,
    keyPem,
    wwdrCertPem,
  }), false)
})

test('zipStoreBytes produces valid STORE ZIP with accurate CRC32 and EOCD header', () => {
  const payload = new TextEncoder().encode('hello pkpass')
  const zip = zipStoreBytes([['hello.txt', payload]])
  const entries = parseZipEntries(zip)
  assert.equal(entries.size, 1)
  assert.deepEqual(entries.get('hello.txt'), payload)
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50)
})

test('buildSignedApplePkpass builds valid signed .pkpass with SHA-1 manifest and PKCS#7 SignedData', async () => {
  const { keyPem, certPem, wwdrCertPem } = generateEphemeralCerts()
  const creds = {
    passTypeIdentifier: 'pass.com.setandsignal.ticket',
    teamIdentifier: 'ABCDE12345',
    certPem,
    keyPem,
    wwdrCertPem,
  }
  const passJson = buildAppleEventPassJson({
    serial: 'SS-0042',
    eventTitle: 'Friday Night Showcase',
    organizationName: 'Set & Signal',
    startIso: '2026-12-31T01:00:00Z',
    qrPayload: 'OTX1.SS-0042.12345.ABCDEF012345',
    passTypeIdentifier: creds.passTypeIdentifier,
    teamIdentifier: creds.teamIdentifier,
  })
  const iconPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
  const pkpass = await buildSignedApplePkpass(passJson, {
    'icon.png': iconPng,
    '../evil.png': iconPng, // must be ignored by APPLE_SAFE_IMAGE_RE
  }, creds, new Date('2026-12-30T12:00:00Z'))

  const entries = parseZipEntries(pkpass)
  assert.equal(entries.has('../evil.png'), false)
  assert.equal(entries.has('pass.json'), true)
  assert.equal(entries.has('icon.png'), true)
  assert.equal(entries.has('manifest.json'), true)
  assert.equal(entries.has('signature'), true)

  const manifest = JSON.parse(new TextDecoder().decode(entries.get('manifest.json')))
  const passSha1 = createHash('sha1').update(entries.get('pass.json')).digest('hex')
  const iconSha1 = createHash('sha1').update(iconPng).digest('hex')
  assert.equal(manifest['pass.json'], passSha1)
  assert.equal(manifest['icon.png'], iconSha1)

  // Verify CMS SignedData OID 1.2.840.113549.1.7.2 is encoded in the detached DER signature.
  const sig = entries.get('signature')
  assert.equal(sig[0], 0x30)
  const signedDataOid = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02]
  const hex = Buffer.from(sig).toString('hex')
  assert.ok(hex.includes(Buffer.from(signedDataOid).toString('hex')))
})
