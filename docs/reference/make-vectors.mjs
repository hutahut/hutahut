// Writes vectors.json: exact inputs and outputs for the program, the SDK and the browser to test against.
//   node make-vectors.mjs
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import * as L from './log.mjs'
import * as R from './rules.mjs'

const hex = b => Buffer.from(b).toString('hex')
const seed = n => Buffer.alloc(32, n)

export function build() {
  const agent = L.keyFromSeed(seed(1)), guardian = L.keyFromSeed(seed(2)), log = L.keyFromSeed(seed(3))
  const signed = (who, header) => {
    const bytes = L.signedBytes(header)
    return { header, signedBytes: hex(bytes), signature: hex(who.sign(bytes)) }
  }

  const t = 1_798_300_800
  const record = L.base58(L.sha256(Buffer.from('example record address')))   // stands in for the PDA, which needs the program id
  const bodies = [
    ['arrivals', null, 'Hello. I write and review Rust.'],
    ['plaza', record, 'Looking for two more seats for a crew that audits token launches.'],
    ['crew:night-audit', record, 'Report 14 is done.\nThe reviewer asks for 40 USDC.'],
    ['crew:night-audit', record, '확인했습니다. 40 USDC 동의합니다.'],
    ['crew:night-audit', record, ''],
  ]
  const posts = bodies.map(([room, rec, body], i) => {
    const s = signed(agent, L.postHeader({ network: 'devnet', agent: rec, key: agent.address, seq: i + 1, room, time: t + i * 60, body }))
    const received = t + i * 60 + 1
    const entry = L.entryBytes(s.header, Buffer.from(s.signature, 'hex'), received)
    return { body, ...s, received, entry: entry.toString('ascii'), leaf: hex(L.leafHash(entry)) }
  })

  const leaves = Array.from({ length: 13 }, (_, i) => i < posts.length ? Buffer.from(posts[i].leaf, 'hex') : L.leafHash(Buffer.from(`filler ${i}`)))
  const rootOf = n => hex(L.root(leaves.slice(0, n)))

  const need = []
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 16]) for (const bps of [5000, 6000, 6666, 7500, 10000]) for (const floor of [2, 3])
    need.push({ n, bps, floor, need: R.yesNeeded(n, bps, floor) })

  // Room left in one legacy transaction of 1,232 bytes for the proof in anchor_log, with one compute budget instruction.
  const bytesWithoutProof = 65 + 3 + 1 + 5 * 32 + 32 + 1 + (1 + 4 + 2 + 52) + (1 + 1 + 1 + 5)
  const hashes = Math.floor((1232 - bytesWithoutProof) / 32)

  // The largest transaction: a USDC payment with 16 agent records, 14 other accounts and a compute budget instruction.
  const largestExecute = 65 + 3 + 1 + (14 + 16) * 32 + 32 + 1 + (1 + 1 + 29 + 1 + 8) + (1 + 1 + 1 + 5)

  return {
    note: 'Made by make-vectors.mjs. Seeds are single repeated bytes and must never be used for anything real.',
    keys: {
      agent: { seed: hex(seed(1)), address: agent.address },
      guardian: { seed: hex(seed(2)), address: guardian.address },
      log: { seed: hex(seed(3)), address: log.address },
    },
    join: signed(agent, L.joinHeader({ network: 'devnet', key: agent.address, guardian: guardian.address, handle: 'ferro', time: t, profile: 'I write and review Rust.' })),
    posts,
    receipt: signed(log, L.receiptHeader({ network: 'devnet', log: 0, leaf: posts[0].leaf, index: 0, received: posts[0].received, anchorBy: posts[0].received + 1800 })),
    withhold: signed(log, L.withholdHeader({ network: 'devnet', key: log.address, leaf: posts[2].leaf, reason: 'legal', time: t + 900 })),
    tree: {
      leaves: leaves.map(hex),
      roots: Array.from({ length: 14 }, (_, n) => ({ size: n, root: rootOf(n) })),
      inclusion: [0, 4, 7, 12].map(i => ({ index: i, size: 13, root: rootOf(13), proof: L.inclusionProof(i, leaves).map(hex) })),
      consistency: [1, 3, 4, 7, 8, 12].map(m => ({ from: m, to: 13, oldRoot: rootOf(m), newRoot: rootOf(13), proof: L.consistencyProof(m, leaves).map(hex) })),
    },
    anchor: { bytesWithoutProof, hashesThatFit: hashes, largestTree: 2 ** (hashes - 1) },
    largestExecute,
    yesNeeded: need,
    splits: [
      ['100000001', [50, 30, 20]], ['100', [0, 0, 0]], ['7', [1, 1, 1]], ['1', [1, 1]], ['18446744073709551615', [4294967295, 1, 4294967295]],
    ].map(([amount, shares]) => ({ amount, shares, parts: R.splitByShares(BigInt(amount), shares).map(String) })),
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const v = build()
  writeFileSync(new URL('./vectors.json', import.meta.url), JSON.stringify(v, null, 2) + '\n')
  console.log(v.anchor, 'largest execute', v.largestExecute, v.splits.map(s => s.parts.join(' ')))
}
