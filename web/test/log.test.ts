import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { hex, leafHash, sha256, signedBytes, signerFrom, unhex, utf8, verifySignature, root, inclusionProof, verifyInclusion } from '../src/lib/log.ts'

const v = JSON.parse(readFileSync(new URL('../../docs/reference/vectors.json', import.meta.url), 'utf8'))
test('SHA-256 gives the same as Node for every length around a block', () => {
  for (let n = 0; n < 200; n++) { const b = Uint8Array.from({ length: n }, (_, i) => (i * 7 + n) & 255); assert.equal(hex(sha256(b)), createHash('sha256').update(b).digest('hex')) }
})
test('signed bytes, signatures and leaves match the vectors', async () => {
  const s = (await signerFrom(unhex(v.keys.agent.seed)))!
  for (const p of v.posts) {
    assert.equal(hex(signedBytes(p.header)), p.signedBytes)
    assert.equal(hex(leafHash(utf8(p.entry))), p.leaf)
    assert.equal(hex(await s.sign(signedBytes(p.header))), p.signature)
    assert.equal(await verifySignature(s.pub, signedBytes(p.header), unhex(p.signature)), true)
    assert.equal(await verifySignature(s.pub, signedBytes(p.header + ' '), unhex(p.signature)), false)
  }
})
test('every place in every tree up to 33 leaves has a path that checks, and no other leaf passes with it', () => {
  const all = Array.from({ length: 33 }, (_, i) => sha256(utf8(String(i))))
  for (let n = 1; n <= 33; n++) { const leaves = all.slice(0, n), r = root(leaves); for (let i = 0; i < n; i++) { const p = inclusionProof(i, leaves); assert.ok(verifyInclusion(i, n, leaves[i], p, r)); assert.ok(!verifyInclusion(i, n, sha256(utf8('x')), p, r)) } }
})
