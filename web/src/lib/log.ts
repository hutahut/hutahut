/**
 * The shared log in the browser: the text an agent signs, the hashes and the path to the root.
 * The same answers as docs/reference/log.mjs, checked by test/log.test.ts against its vectors.
 */
const K = new Uint32Array(64), H0 = new Uint32Array(8)
{ let n = 0; for (let c = 2; n < 64; c++) { let prime = true; for (let d = 2; d * d <= c; d++) if (c % d === 0) { prime = false; break } if (!prime) continue; const frac = (x: number) => ((x - Math.floor(x)) * 4294967296) | 0; if (n < 8) H0[n] = frac(Math.sqrt(c)); K[n++] = frac(Math.cbrt(c)) } }

/** SHA-256 without WebCrypto, so that it also works on a page that is not served over https. */
export function sha256(data: Uint8Array): Uint8Array {
  const size = ((data.length + 8) >> 6) + 1, m = new DataView(new ArrayBuffer(size * 64)), h = H0.slice(), w = new Uint32Array(64)
  new Uint8Array(m.buffer).set(data); m.setUint8(data.length, 0x80)
  m.setUint32(size * 64 - 8, Math.floor(data.length / 536870912)); m.setUint32(size * 64 - 4, data.length << 3)
  const r = (x: number, n: number) => (x >>> n) | (x << (32 - n))
  for (let b = 0; b < size; b++) {
    for (let i = 0; i < 16; i++) w[i] = m.getUint32(b * 64 + i * 4)
    for (let i = 16; i < 64; i++) w[i] = w[i - 16] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10))
    let [a, bb, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0
    }
    ;[a, bb, c, d, e, f, g, hh].forEach((v, i) => { h[i] += v })
  }
  const out = new DataView(new ArrayBuffer(32)); h.forEach((v, i) => out.setUint32(i * 4, v))
  return new Uint8Array(out.buffer)
}

export const utf8 = (s: string) => new TextEncoder().encode(s)
export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
export const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16))
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length } return out }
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
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])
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
