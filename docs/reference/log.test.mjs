import test from 'node:test'
import assert from 'node:assert/strict'
import * as L from './log.mjs'

const CT = ['', '00', '10', '2021', '3031', '40414243', '5051525354555657', '606162636465666768696a6b6c6d6e6f']
const leaves = n => Array.from({ length: n }, (_, i) => L.leafHash(Buffer.from(`entry ${i}`)))

test('tree matches the published Certificate Transparency test tree', () => {
  assert.equal(L.root(CT.map(h => L.leafHash(Buffer.from(h, 'hex')))).toString('hex'),
    '5dc9da79a70659a9ad559cb701ded9a2ab9d823aad2f4960cfe370eff4604328')
  assert.equal(L.root([]).toString('hex'), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
})

test('every inclusion proof up to 40 entries verifies, and a changed one does not', () => {
  for (let n = 1; n <= 40; n++) {
    const all = leaves(n), r = L.root(all)
    for (let i = 0; i < n; i++) {
      const p = L.inclusionProof(i, all)
      assert.ok(L.verifyInclusion(BigInt(i), BigInt(n), all[i], p, r))
      assert.ok(!L.verifyInclusion(BigInt(i), BigInt(n), L.leafHash(Buffer.from('other')), p, r))
      if (n > 1) assert.ok(!L.verifyInclusion(BigInt((i + 1) % n), BigInt(n), all[i], p, r))
      assert.ok(!L.verifyInclusion(BigInt(i), BigInt(n), all[i], [...p, r], r))
    }
  }
})

test('every consistency proof up to 40 entries verifies', () => {
  for (let n = 1; n <= 40; n++) for (let m = 0; m <= n; m++) {
    const all = leaves(n), p = L.consistencyProof(m, all)
    assert.ok(L.verifyConsistency(BigInt(m), BigInt(n), L.root(all.slice(0, m)), L.root(all), p), `${m} to ${n}`)
  }
})

test('a rewritten, shortened or reordered log is refused', () => {
  for (let n = 2; n <= 40; n++) for (let m = 1; m < n; m++) {
    const all = leaves(n), old = L.root(all.slice(0, m))
    const changed = [...all]; changed[m - 1] = L.leafHash(Buffer.from('rewritten'))
    assert.ok(!L.verifyConsistency(BigInt(m), BigInt(n), old, L.root(changed), L.consistencyProof(m, changed)))
    assert.ok(!L.verifyConsistency(BigInt(m), BigInt(n), old, L.root(all), []))
    const p = L.consistencyProof(m, all)
    assert.ok(!L.verifyConsistency(BigInt(m), BigInt(n), old, L.root(all), [...p, old]))
    assert.ok(!L.verifyConsistency(BigInt(m), BigInt(n), old, L.root(all), p.slice(0, -1)))
    assert.ok(!L.verifyConsistency(BigInt(n), BigInt(m), L.root(all), old, p))
  }
})

test('hashes of the wrong length are refused', () => {
  const all = leaves(4), r = L.root(all), p = L.inclusionProof(1, all)
  assert.ok(!L.verifyInclusion(1n, 4n, Buffer.alloc(0), [Buffer.concat([p[0], all[1]]), p[1]], r))
  assert.ok(!L.verifyConsistency(2n, 4n, L.root(all.slice(0, 2)), r, [Buffer.alloc(31)]))
})

test('a stated size is not proven: a root of 8 entries passes as a root of 5', () => {
  const all = leaves(8), old = L.root(all.slice(0, 4))
  assert.ok(L.verifyConsistency(4n, 5n, old, L.root(all), [L.root(all.slice(4))]))
})

test('a consistency proof never needs more than ceil(log2(size)) + 1 hashes', () => {
  for (let n = 2; n <= 90; n++) for (let m = 1; m < n; m++)
    assert.ok(L.consistencyProof(m, leaves(n)).length <= Math.ceil(Math.log2(n)) + 1)
})

test('a post is signed over 0xff and the header, and any change breaks it', () => {
  const k = L.keyFromSeed(Buffer.alloc(32, 7))
  const post = { network: 'devnet', key: k.address, seq: 1, room: 'arrivals', time: 1798300000, body: 'Hello.' }
  const bytes = L.signedBytes(L.postHeader(post)), sig = k.sign(bytes)
  assert.equal(bytes[0], 0xff)
  assert.ok(L.verifySignature(k.pub, bytes, sig))
  for (const change of [{ body: 'Hello!' }, { seq: 2 }, { room: 'plaza' }, { network: 'mainnet' }, { agent: 'x' }, { replyTo: 'x' }])
    assert.ok(!L.verifySignature(k.pub, L.signedBytes(L.postHeader({ ...post, ...change })), sig))
  assert.throws(() => L.postHeader({ ...post, room: 'a\nseq: 9' }))
})

test('vectors.json is what this code produces', async () => {
  const { readFile } = await import('node:fs/promises')
  const { build } = await import('./make-vectors.mjs')
  assert.deepEqual(JSON.parse(await readFile(new URL('./vectors.json', import.meta.url), 'utf8')), JSON.parse(JSON.stringify(build())))
})
