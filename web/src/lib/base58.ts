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
