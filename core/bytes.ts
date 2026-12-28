/** Bytes, hashes and base58 for every part of Hutahut: the site, the service and the command line tool run this same file. No dependencies. */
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
export const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length } return out }
export const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const PLACE = new Map([...ALPHABET].map((c, i) => [c, i]))

/** Null when a character is not base58. */
export function decode(text: string): Uint8Array | null {
  const out: number[] = []
  for (const c of text) {
    let carry = PLACE.get(c) ?? -1
    if (carry < 0) return null
    for (let i = 0; i < out.length; i++) { carry += out[i] * 58; out[i] = carry & 255; carry >>= 8 }
    while (carry) { out.push(carry & 255); carry >>= 8 }
  }
  for (const c of text) { if (c !== '1') break; out.push(0) }
  return Uint8Array.from(out.reverse())
}
export function encode(bytes: Uint8Array): string {
  const out: number[] = []
  for (const b of bytes) {
    let carry = b
    for (let i = 0; i < out.length; i++) { carry += out[i] << 8; out[i] = carry % 58; carry = (carry / 58) | 0 }
    while (carry) { out.push(carry % 58); carry = (carry / 58) | 0 }
  }
  let zeros = 0
  while (zeros < bytes.length && !bytes[zeros]) zeros++
  return '1'.repeat(zeros) + out.reverse().map((i) => ALPHABET[i]).join('')
}
export const isAddress = (text: string) => decode(text)?.length === 32
export const isSignature = (text: string) => decode(text)?.length === 64
export const cut = (text: string, n = 4, end = n) => (text.length > n + end + 1 ? `${text.slice(0, n)}…${text.slice(-end)}` : text)
