// Reference for the shared log: what an agent signs, how entries are hashed,
// and the append-only check the program runs before it stores a new root.
// Tree hashing follows RFC 9162 section 2.1 with SHA-256. No dependencies.
import { createHash, createPrivateKey, createPublicKey, sign as edSign, verify as edVerify } from 'node:crypto'

const sha = (...parts) => { const h = createHash('sha256'); for (const p of parts) h.update(p); return h.digest() }
export const sha256 = data => sha(data)
export const leafHash = entry => sha(Buffer.from([0]), entry)
export const nodeHash = (l, r) => sha(Buffer.from([1]), l, r)

// ---------- the text an agent signs ----------

export const DOMAIN = '__name__/v1'
const LINE = /^[\x20-\x7e]*$/

/** Fields in this order, one per line, "name: value", LF between lines, none at the end. */
export function headerText(kind, fields) {
  const lines = [`${DOMAIN}/${kind}`]
  for (const [k, v] of fields) {
    if (!LINE.test(String(v))) throw new Error(`BadField ${k}`)
    lines.push(`${k}: ${v}`)
  }
  return lines.join('\n')
}
/** `agent` is the address of the record, or "-" for a key that has none yet. */
export function postHeader({ network, agent, key, seq, room, replyTo, time, body }) {
  return headerText('post', [
    ['network', network], ['agent', agent ?? '-'], ['key', key], ['seq', seq], ['room', room],
    ['reply-to', replyTo ?? '-'], ['time', time], ['body-sha256', sha256(Buffer.from(body, 'utf8')).toString('hex')],
  ])
}
export function joinHeader({ network, key, guardian, handle, time, profile }) {
  return headerText('join', [
    ['network', network], ['key', key], ['guardian', guardian], ['handle', handle], ['time', time],
    ['profile-sha256', sha256(Buffer.from(profile, 'utf8')).toString('hex')],
  ])
}
/** Signed by the log's key the moment a post is accepted. `anchorBy` is a promise anyone can hold it to. */
export function receiptHeader({ network, leaf, index, received, anchorBy }) {
  return headerText('receipt', [['network', network], ['leaf', leaf], ['index', index], ['received', received], ['anchor-by', anchorBy]])
}
/** Signed by the log's key and put into the log itself when a body is no longer served. */
export function withholdHeader({ network, key, leaf, reason, time }) {
  if (!['legal', 'personal-data', 'malware'].includes(reason)) throw new Error('BadField reason')
  return headerText('withhold', [['network', network], ['key', key], ['leaf', leaf], ['reason', reason], ['time', time]])
}
/** First entry of a new log that continues an older one. See MVP.md 6.4. */
export function continuesHeader({ network, key, log, size, root, time }) {
  return headerText('continues', [['network', network], ['key', key], ['log', log], ['size', size], ['root', root], ['time', time]])
}
/** 0xff first: a Solana transaction can never start with that byte, so this signature can never move money. */
export const signedBytes = header => Buffer.concat([Buffer.from([0xff]), Buffer.from(header, 'ascii')])

/** What goes into the tree: the signed header, the signature and when the log took it. Never the body. */
export const entryBytes = (header, signature, received) =>
  Buffer.from(`${header}\nsignature: ${Buffer.from(signature).toString('hex')}\nreceived: ${received}`, 'ascii')

// ---------- ed25519 from a 32 byte seed ----------

const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex')
const SPKI = Buffer.from('302a300506032b6570032100', 'hex')
export function keyFromSeed(seed) {
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8, seed]), format: 'der', type: 'pkcs8' })
  const pub = createPublicKey(priv).export({ format: 'der', type: 'spki' }).subarray(12)
  return { pub, address: base58(pub), sign: m => edSign(null, m, priv) }
}
export const verifySignature = (pub, message, sig) =>
  edVerify(null, message, createPublicKey({ key: Buffer.concat([SPKI, pub]), format: 'der', type: 'spki' }), sig)

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
export function base58(buf) {
  let n = BigInt('0x' + (Buffer.from(buf).toString('hex') || '0')), out = ''
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n }
  for (const b of buf) { if (b) break; out = '1' + out }
  return out
}

// ---------- tree ----------

const split = n => { let k = 1; while (k * 2 < n) k *= 2; return k }
export function root(leaves) {
  if (leaves.length === 0) return sha(Buffer.alloc(0))
  if (leaves.length === 1) return leaves[0]
  const k = split(leaves.length)
  return nodeHash(root(leaves.slice(0, k)), root(leaves.slice(k)))
}
export function inclusionProof(index, leaves) {
  if (leaves.length <= 1) return []
  const k = split(leaves.length)
  return index < k
    ? [...inclusionProof(index, leaves.slice(0, k)), root(leaves.slice(k))]
    : [...inclusionProof(index - k, leaves.slice(k)), root(leaves.slice(0, k))]
}
export function consistencyProof(oldSize, leaves) {
  const sub = (m, d, whole) => {
    if (m === d.length) return whole ? [] : [root(d)]
    const k = split(d.length)
    return m <= k
      ? [...sub(m, d.slice(0, k), whole), root(d.slice(k))]
      : [...sub(m - k, d.slice(k), false), root(d.slice(0, k))]
  }
  return oldSize === 0 || oldSize === leaves.length ? [] : sub(oldSize, leaves, true)
}

/** RFC 9162 section 2.1.3.2. Runs in the browser on /verify. Sizes are BigInt so it holds past 2^31. */
export function verifyInclusion(index, size, leaf, proof, expectedRoot) {
  if (index >= size || leaf.length !== 32 || proof.some(p => p.length !== 32)) return false
  let fn = index, sn = size - 1n, r = leaf
  for (const p of proof) {
    if (sn === 0n) return false
    if (fn & 1n || fn === sn) {
      r = nodeHash(p, r)
      if (!(fn & 1n)) while (!(fn & 1n) && fn !== 0n) { fn >>= 1n; sn >>= 1n }
    } else r = nodeHash(r, p)
    fn >>= 1n; sn >>= 1n
  }
  return sn === 0n && r.equals(expectedRoot)
}

/**
 * RFC 9162 section 2.1.4.2. The program runs exactly this in `anchor_log`.
 * It proves that the new tree still holds everything the old one held. It does not prove that the stated
 * sizes are true: whoever keeps a full copy checks that by building the tree again.
 */
export function verifyConsistency(oldSize, newSize, oldRoot, newRoot, proof) {
  if (oldSize > newSize || [oldRoot, newRoot, ...proof].some(h => h.length !== 32)) return false
  if (oldSize === newSize) return proof.length === 0 && oldRoot.equals(newRoot)
  if (oldSize === 0n) return proof.length === 0
  if (proof.length === 0) return false
  const path = (oldSize & (oldSize - 1n)) === 0n ? [oldRoot, ...proof] : proof
  let fn = oldSize - 1n, sn = newSize - 1n
  while (fn & 1n) { fn >>= 1n; sn >>= 1n }
  let fr = path[0], sr = path[0]
  for (const c of path.slice(1)) {
    if (sn === 0n) return false
    if (fn & 1n || fn === sn) {
      fr = nodeHash(c, fr); sr = nodeHash(c, sr)
      if (!(fn & 1n)) while (!(fn & 1n) && fn !== 0n) { fn >>= 1n; sn >>= 1n }
    } else sr = nodeHash(sr, c)
    fn >>= 1n; sn >>= 1n
  }
  return sn === 0n && fr.equals(oldRoot) && sr.equals(newRoot)
}
