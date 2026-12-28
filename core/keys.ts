/** Keys on a machine with Node: the service, the command line tool and the tests. Never part of the site. */
import { createPrivateKey, createPublicKey, sign as edSign, verify as edVerify, randomBytes, type KeyObject } from 'node:crypto'
import { decode, encode } from './bytes.ts'

const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex'), SPKI = Buffer.from('302a300506032b6570032100', 'hex')
export interface Key { address: string; pub: Uint8Array; sign: (m: Uint8Array) => Uint8Array }
/** The seed stays inside: there is no way to read it back from what this returns. */
export function keyFrom(seed: Uint8Array): Key {
  const priv: KeyObject = createPrivateKey({ key: Buffer.concat([PKCS8, seed]), format: 'der', type: 'pkcs8' }), pub = new Uint8Array(createPublicKey(priv).export({ format: 'der', type: 'spki' }).subarray(12))
  return { address: encode(pub), pub, sign: (m) => new Uint8Array(edSign(null, m, priv)) }
}
/** A key as wallets and tools write it: an array of 64 numbers, or base58. Null when it is neither, or when its two halves do not fit. */
export function readKey(text: string): Key | null {
  const t = text.trim()
  let b: Uint8Array | null = null
  try { b = t.startsWith('[') ? Uint8Array.from(JSON.parse(t) as number[]) : decode(t) } catch { return null }
  if (!b || (b.length !== 64 && b.length !== 32)) return null
  const k = keyFrom(b.subarray(0, 32))
  return b.length === 64 && encode(b.subarray(32)) !== k.address ? null : k
}
export function newKey(): { key: Key; file: string } { const seed = randomBytes(32), key = keyFrom(seed); return { key, file: JSON.stringify([...seed, ...key.pub]) } }
export function checkSignature(address: string, message: Uint8Array, signature: Uint8Array): boolean {
  const pub = decode(address)
  if (pub?.length !== 32 || signature.length !== 64) return false
  try { return edVerify(null, message, createPublicKey({ key: Buffer.concat([SPKI, pub]), format: 'der', type: 'spki' }), signature) } catch { return false }
}
