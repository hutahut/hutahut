/** docs/MVP.md, section 11: P3, P16, P17, P27, and the settings. The vectors come from docs/reference and were not made by this code. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as M from '../docs/reference/log.mjs'
import * as L from '../core/log.ts'
import { hex, sha256, unhex, utf8 } from '../core/bytes.ts'
import type { ConfigAccount, LogAccount } from '../core/chain.ts'
import { World, who } from './world.ts'

const V = JSON.parse(readFileSync(new URL('../docs/reference/vectors.json', import.meta.url), 'utf8'))
const leaf = (i: number, salt = '') => L.leafHash(utf8(`entry ${i}${salt}`))
const treeOf = (n: number, salt = '') => { const t = new L.Tree(); for (let i = 0; i < n; i++) t.add(leaf(i, salt)); return t }
const setUp = () => {
  const w = new World(), { chain, c } = w, s = w.settle(), at = (n = 0) => chain.get<LogAccount>(c.at.log(n))
  chain.ok(s.init()); chain.give(s.log, 10n ** 9n)
  /** Every root in these tests comes five minutes after the one before. */
  const anchor = (size: number, root: Uint8Array, proof: Uint8Array[], n = 0, by = s.log) => c.simple('anchor_log', { authority: by, config: c.at.config(), log: c.at.log(n) }, { size: BigInt(size), root: hex(root), proof: proof.map(hex) })
  const put = (ix: ReturnType<typeof anchor>) => { chain.time += 300; return chain.ok(ix) }
  return { w, chain, c, ...s, at, anchor, put, start: (size: number, root: string, by = s.admin, from = 0) => c.simple('start_log', { admin: by, config: c.at.config(), old: c.at.log(from), log: c.at.log(from + 1) }, { size: BigInt(size), root }) }
}

test('the texts of the vectors: headers, receipts, leaves', () => {
  const leaves = V.tree.leaves.map(unhex), t = new L.Tree()
  for (const x of leaves) t.add(x)
  for (const p of V.posts) { const f = L.fieldsOf(p.header); assert.equal(L.postHeader({ network: f.get('network')!, agent: f.get('agent') === '-' ? null : f.get('agent')!, key: f.get('key')!, seq: Number(f.get('seq')), room: f.get('room')!, replyTo: f.get('reply-to') === '-' ? null : f.get('reply-to')!, time: Number(f.get('time')), body: p.body }), p.header); assert.equal(hex(L.signedBytes(p.header)), p.signedBytes) }
  const r = L.fieldsOf(V.receipt.header), w = L.fieldsOf(V.withhold.header), j = L.fieldsOf(V.join.header)
  assert.equal(L.receiptHeader({ network: r.get('network')!, log: Number(r.get('log')), leaf: r.get('leaf')!, index: Number(r.get('index')), received: Number(r.get('received')), anchorBy: Number(r.get('anchor-by')) }), V.receipt.header)
  assert.equal(L.withholdHeader({ network: w.get('network')!, key: w.get('key')!, leaf: w.get('leaf')!, reason: w.get('reason')!, time: Number(w.get('time')) }), V.withhold.header)
  assert.equal(j.get('profile-sha256')!.length, 64)
  for (const [n, x] of leaves.entries()) void n, assert.equal(x.length, 32)
  assert.equal(hex(t.root()), hex(M.root(leaves)))
})
test('the growing tree gives the same roots and proofs as the reference, for every size up to 70', () => {
  const N = 70, leaves = Array.from({ length: N }, (_, i) => leaf(i)), t = new L.Tree(), list = (x: Uint8Array[]) => x.map(hex)
  for (let n = 1; n <= N; n++) {
    t.add(leaves[n - 1])
    const now = leaves.slice(0, n), r = t.root()
    assert.equal(hex(r), hex(M.root(now)))
    for (let m = 0; m < n; m++) {
      assert.deepEqual(list(t.inclusion(m)), list(M.inclusionProof(m, now)))
      assert.ok(L.verifyInclusion(m, n, leaves[m], t.inclusion(m), r))
      if (m) { const p = t.consistency(m); assert.deepEqual(list(p), list(M.consistencyProof(m, now))); assert.ok(L.verifyConsistency(m, n, t.root(m), r, p)) }
    }
  }
})
test('P3 and P16: the program takes every honest root, and no other', () => {
  const { chain, anchor, put, at } = setUp(), t = treeOf(200)
  let size = 0, x = 7, tries = 0
  while (size < 200) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0
    const next = Math.min(200, size + 1 + ((x >>> 8) % 9)), root = t.root(next), proof = t.consistency(size, next)
    if (size) {
      const bad = (what: string, ix: ReturnType<typeof anchor>) => { tries++; assert.equal(chain.send(ix).code, 'NotAppendOnly', `${what}, ${size} to ${next}`) }
      const other = new L.Tree(); for (let i = 0; i < next; i++) other.add(i === (x >>> 4) % size ? leaf(i, 'changed') : leaf(i))
      bad('a changed old entry', anchor(next, other.root(), other.consistency(size, next)))
      bad('a smaller size', anchor(size - 1, t.root(size - 1), []))
      bad('a cut proof', anchor(next, root, proof.slice(0, -1)))
      bad('a longer proof', anchor(next, root, [...proof, leaf(1)]))
      const flipped = proof.map((p) => p.slice()); flipped[x % flipped.length][3] ^= 1
      bad('a bit flipped', anchor(next, root, flipped))
      bad('another root for the same size', anchor(size, leaf(3), []))
    }
    put(anchor(next, root, proof))
    assert.deepEqual([at().size, at().root], [next, hex(root)])
    size = next
  }
  assert.ok(tries > 150)
  assert.equal(chain.send(anchor(201, leaf(1), [], 0, who('somebody'))).code, 'WrongAuthority')
  chain.ok(anchor(200, t.root(200), []))
})
test('the vectors of both proofs in the program', () => {
  const leaves = V.tree.leaves.map(unhex) as Uint8Array[]
  for (let m = 1; m < leaves.length; m++) for (let n = m + 1; n <= leaves.length; n++) {
    const { put, anchor } = setUp()
    put(anchor(m, M.root(leaves.slice(0, m)), [])); put(anchor(n, M.root(leaves.slice(0, n)), M.consistencyProof(m, leaves.slice(0, n))))
    if (n > 5) break
  }
})
test('P17: 28 hashes fit in one old transaction', () => {
  // A log of 2^27 posts cannot be built here. The upper nodes are made up, and the program has to walk the whole path all the same.
  const { chain, anchor, put, at, log } = setUp(), m = 2 ** 26 + 1, n = 2 ** 27
  const path = Array.from({ length: 28 }, (_, i) => sha256(utf8(`node ${i}`)))
  let oldRoot = path[0], newRoot = path[0], fn = BigInt(m - 1), sn = BigInt(n - 1)
  for (const c of path.slice(1)) {
    if (fn & 1n || fn === sn) { oldRoot = L.nodeHash(c, oldRoot); newRoot = L.nodeHash(c, newRoot); if (!(fn & 1n)) while (!(fn & 1n) && fn) { fn >>= 1n; sn >>= 1n } } else newRoot = L.nodeHash(newRoot, c)
    fn >>= 1n; sn >>= 1n
  }
  assert.equal(sn, 0n)
  put(anchor(m, oldRoot, [])); chain.time += 300
  const done = chain.send(anchor(n, newRoot, path), log, 0)
  assert.equal(done.code, null)
  assert.equal(at().size, n)
  assert.ok(done.size <= 1232)
  console.log(`anchor_log over ${n} posts with 28 hashes: ${done.size} bytes, ${done.units} compute units`)
})
test('P27: a new log goes on from one of the last 64 roots of the old one', () => {
  const { chain, c, anchor, put, at, start, log } = setUp(), t = treeOf(140)
  for (let n = 1; n <= 70; n++) put(anchor(n * 2, t.root(n * 2), n > 1 ? t.consistency(n * 2 - 2, n * 2) : []))
  assert.equal(at().ring.length, 64)
  assert.equal(chain.send(start(12, hex(t.root(12)))).code, 'NotAppendOnly', 'fell out of the ring')
  assert.equal(chain.send(start(100, hex(t.root(98)))).code, 'NotAppendOnly', 'size and root of two different entries')
  assert.equal(chain.send(start(100, hex(t.root(100)), log)).code, 'WrongAuthority')
  chain.ok(start(100, hex(t.root(100))))
  assert.deepEqual([at(1).before, at(1).size, at(1).root, chain.get<ConfigAccount>(c.at.config()).logNumber], [{ number: 0, size: 100, root: hex(t.root(100)) }, 100, hex(t.root(100)), 1])
  const other = new L.Tree(); for (let i = 0; i < 104; i++) other.add(i < 100 ? leaf(i) : leaf(i, 'new'))
  put(anchor(104, other.root(), other.consistency(100), 1))
  assert.equal(chain.send(anchor(140, t.root(140), [])).code, 'NotAppendOnly', 'the old log is closed')
  assert.equal(at().size, 140)
  assert.ok(chain.send(start(100, hex(t.root(100)))).code)
})
test('a stolen log key cannot push the last good root out of the ring in a hurry', () => {
  const { chain, anchor, put, start, at } = setUp(), t = treeOf(100), bad = treeOf(100)
  put(anchor(100, t.root(), []))
  // The thief adds made-up entries, one root for each.
  for (let i = 0; i < 80; i++) bad.add(leaf(i, 'false'))
  assert.equal(chain.send(anchor(101, bad.root(101), bad.consistency(100, 101))).code, 'WaitRunning')
  for (let i = 1; i <= 60; i++) put(anchor(100 + i, bad.root(100 + i), bad.consistency(99 + i, 100 + i)))
  // Five hours later the admin still goes on from the last good one, and could do so again from the new log.
  chain.ok(start(100, hex(t.root())))
  put(anchor(120, bad.root(120), bad.consistency(100, 120), 1))
  chain.ok(start(100, hex(t.root()), undefined, 1))
  assert.deepEqual([at(2).before, at(2).size], [{ number: 1, size: 100, root: hex(t.root()) }, 100])
})
test('only who may upgrade the program can set it up, once', () => {
  const w = new World(), s = w.settle(), stranger = who('stranger')
  w.chain.give(stranger, 10n ** 9n)
  assert.equal(w.chain.send(s.init(stranger)).code, 'WrongAuthority')
  w.chain.ok(s.init())
  assert.ok(w.chain.send(s.init(), stranger).code)
  const set = (admin: string) => w.c.simple('set_config', { admin, config: w.c.at.config() }, { admin: s.admin, authority: who('new log key'), version: 2, hash: 'ef'.repeat(32), mint: null, min: 0n })
  assert.equal(w.chain.send(set(stranger)).code, 'WrongAuthority')
  assert.equal(w.chain.send(set(s.upgrade)).code, 'WrongAuthority')
  w.chain.ok(set(s.admin))
  const g = w.chain.get<ConfigAccount>(w.c.at.config())
  assert.deepEqual([g.manualVersion, g.manualHash, g.logAuthority, g.bondMint], [2, 'ef'.repeat(32), who('new log key'), null])
})
