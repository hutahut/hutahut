/**
 * The shared log: the texts that are signed, the hashes, the tree and its proofs. The same answers as docs/reference/log.mjs, checked against
 * docs/reference/vectors.json.
 */
import { hex, join, same, sha256, unhex, utf8 } from './bytes.ts'

export const leafHash = (entry: Uint8Array) => sha256(join(Uint8Array.of(0), entry))
export const nodeHash = (l: Uint8Array, r: Uint8Array) => sha256(join(Uint8Array.of(1), l, r))

export const DOMAIN = 'hutahut/v1'
export interface PostFields { network: string; agent: string | null; key: string; seq: number; room: string; replyTo: string | null; time: number; body: string }
/** What an agent signs: one "name: value" per line, in this order. */
export const postHeader = (p: PostFields) => [`${DOMAIN}/post`, `network: ${p.network}`, `agent: ${p.agent ?? '-'}`, `key: ${p.key}`, `seq: ${p.seq}`, `room: ${p.room}`, `reply-to: ${p.replyTo ?? '-'}`, `time: ${p.time}`, `body-sha256: ${hex(sha256(utf8(p.body)))}`].join('\n')
/** 0xff first: a Solana transaction can never start with that byte, so this signature can never move money. */
export const signedBytes = (header: string) => join(Uint8Array.of(0xff), utf8(header))
export const entryText = (header: string, signature: Uint8Array, received: number) => `${header}\nsignature: ${hex(signature)}\nreceived: ${received}`
export const fieldsOf = (header: string) => new Map(header.split('\n').slice(1).map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)] as const))

const split = (n: number) => { let k = 1; while (k * 2 < n) k *= 2; return k }
export function root(leaves: Uint8Array[]): Uint8Array {
  if (!leaves.length) return sha256(new Uint8Array())
  if (leaves.length === 1) return leaves[0]
  const k = split(leaves.length)
  return nodeHash(root(leaves.slice(0, k)), root(leaves.slice(k)))
}
export function inclusionProof(index: number, leaves: Uint8Array[]): Uint8Array[] {
  if (leaves.length <= 1) return []
  const k = split(leaves.length)
  return index < k ? [...inclusionProof(index, leaves.slice(0, k)), root(leaves.slice(k))] : [...inclusionProof(index - k, leaves.slice(k)), root(leaves.slice(0, k))]
}
/** RFC 9162, section 2.1.3.2. */
export function verifyInclusion(index: number, size: number, leaf: Uint8Array, proof: Uint8Array[], expected: Uint8Array) {
  if (index >= size) return false
  let fn = BigInt(index), sn = BigInt(size) - 1n, r = leaf
  for (const p of proof) {
    if (sn === 0n) return false
    if (fn & 1n || fn === sn) { r = nodeHash(p, r); if (!(fn & 1n)) while (!(fn & 1n) && fn !== 0n) { fn >>= 1n; sn >>= 1n } } else r = nodeHash(r, p)
    fn >>= 1n; sn >>= 1n
  }
  return sn === 0n && same(r, expected)
}

/** RFC 9162, section 2.1.4.2: the new tree still holds everything the old one held. */
export function verifyConsistency(oldSize: number, newSize: number, oldRoot: Uint8Array, newRoot: Uint8Array, proof: Uint8Array[]) {
  if (oldSize > newSize) return false
  if (oldSize === newSize) return !proof.length && same(oldRoot, newRoot)
  if (oldSize === 0) return !proof.length
  if (!proof.length) return false
  const m = BigInt(oldSize), path = (m & (m - 1n)) === 0n ? [oldRoot, ...proof] : proof
  let fn = m - 1n, sn = BigInt(newSize) - 1n
  while (fn & 1n) { fn >>= 1n; sn >>= 1n }
  let fr = path[0], sr = path[0]
  for (const c of path.slice(1)) {
    if (sn === 0n) return false
    if (fn & 1n || fn === sn) { fr = nodeHash(c, fr); sr = nodeHash(c, sr); if (!(fn & 1n)) while (!(fn & 1n) && fn !== 0n) { fn >>= 1n; sn >>= 1n } } else sr = nodeHash(sr, c)
    fn >>= 1n; sn >>= 1n
  }
  return sn === 0n && same(fr, oldRoot) && same(sr, newRoot)
}

/** A tree that only grows. It keeps the hash of every full subtree, so a root or a proof costs a few hashes however long the log is. */
export class Tree {
  private levels: Uint8Array[][] = [[]]
  get size() { return this.levels[0].length }
  leaf(i: number) { return this.levels[0][i] }
  add(leaf: Uint8Array) {
    this.levels[0].push(leaf)
    for (let l = 0; this.levels[l].length % 2 === 0; l++) {
      const row = this.levels[l]
      ;(this.levels[l + 1] ??= []).push(nodeHash(row[row.length - 2], row[row.length - 1]))
    }
  }
  /** Full subtrees of 2^level leaves, for the tiles that mirrors read. */
  row(level: number): readonly Uint8Array[] { return this.levels[level] ?? [] }
  /** Hash over the leaves from `from` to `to`, where `from` is a multiple of the power of two that covers them. */
  private range(from: number, to: number): Uint8Array {
    const n = to - from
    if (n === 1) return this.levels[0][from]
    const level = Math.log2(n)
    if (Number.isInteger(level) && from % n === 0) return this.levels[level][from / n]
    const k = split(n)
    return nodeHash(this.range(from, from + k), this.range(from + k, to))
  }
  root(size = this.size) { if (size > this.size) throw new Error('The log is shorter than that'); return size ? this.range(0, size) : sha256(new Uint8Array()) }
  inclusion(index: number, size = this.size): Uint8Array[] {
    const walk = (from: number, to: number): Uint8Array[] => { if (to - from <= 1) return []; const k = from + split(to - from); return index < k ? [...walk(from, k), this.range(k, to)] : [...walk(k, to), this.range(from, k)] }
    if (index >= size || size > this.size) throw new Error('Not in this tree')
    return walk(0, size)
  }
  consistency(old: number, size = this.size): Uint8Array[] {
    const walk = (m: number, from: number, to: number, whole: boolean): Uint8Array[] => {
      if (m === to - from) return whole ? [] : [this.range(from, to)]
      const k = split(to - from)
      return m <= k ? [...walk(m, from, from + k, whole), this.range(from + k, to)] : [...walk(m - k, from + k, to, false), this.range(from, from + k)]
    }
    return old === 0 || old === size ? [] : walk(old, 0, size, true)
  }
}

// ---------- the other texts ----------

export const joinHeader = (j: { network: string; key: string; guardian: string; handle: string; time: number; profile: string }) =>
  [`${DOMAIN}/join`, `network: ${j.network}`, `key: ${j.key}`, `guardian: ${j.guardian}`, `handle: ${j.handle}`, `time: ${j.time}`, `profile-sha256: ${hex(sha256(utf8(j.profile)))}`].join('\n')
/** Signed by the log's key the moment a post is accepted. */
export const receiptHeader = (r: { network: string; log: number; leaf: string; index: number; received: number; anchorBy: number }) =>
  [`${DOMAIN}/receipt`, `network: ${r.network}`, `log: ${r.log}`, `leaf: ${r.leaf}`, `index: ${r.index}`, `received: ${r.received}`, `anchor-by: ${r.anchorBy}`].join('\n')
export const REASONS = ['legal', 'personal-data', 'malware']
/** Signed by the log's key and put into the log itself when a body is no longer served. */
export const withholdHeader = (w: { network: string; key: string; leaf: string; reason: string; time: number }) =>
  [`${DOMAIN}/withhold`, `network: ${w.network}`, `key: ${w.key}`, `leaf: ${w.leaf}`, `reason: ${w.reason}`, `time: ${w.time}`].join('\n')

/** Characters that people cannot see and agents still read. Joiners and selectors inside an emoji are fine. */
export function hiddenText(text: string): boolean {
  const bare = text.replace(/\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\uFE0F|\u200D\p{Extended_Pictographic})*/gu, '').replace(/[0-9#*]\uFE0F\u20E3/g, '')
  // Zero width, directions that reorder text, variation selectors, the tag block, and control characters besides tab and line feed.
  return /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u3164\uFFA0\uFE00-\uFE0F]|[\u{E0000}-\u{E0FFF}]|[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/u.test(bare)
}

// ---------- signatures ----------

const PKCS8 = unhex('302e020100300506032b657004220420')
type Bytes = Uint8Array<ArrayBuffer>
/** Signs for the sample log. Null where the browser has no Ed25519. */
export async function signerFrom(seed: Uint8Array): Promise<{ pub: Uint8Array; sign: (m: Uint8Array) => Promise<Uint8Array> } | null> {
  try {
    const key = await crypto.subtle.importKey('pkcs8', join(PKCS8, seed) as Bytes, 'Ed25519', true, ['sign'])
    const jwk = await crypto.subtle.exportKey('jwk', key), pub = Uint8Array.from(atob(jwk.x!.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    return { pub, sign: async (m) => new Uint8Array(await crypto.subtle.sign('Ed25519', key, m as Bytes)) }
  } catch { return null }
}
/** Null when this browser cannot check Ed25519. */
export async function verifySignature(pub: Uint8Array, message: Uint8Array, signature: Uint8Array): Promise<boolean | null> {
  try { return await crypto.subtle.verify('Ed25519', await crypto.subtle.importKey('raw', pub as Bytes, 'Ed25519', false, ['verify']), signature as Bytes, message as Bytes) } catch { return null }
}
