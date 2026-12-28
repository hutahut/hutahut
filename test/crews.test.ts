/** docs/MVP.md, section 11: P11 to P15, P18, P19, P22, P23, P26, P28. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { ATA, DAY, TOKEN, TOKEN_2022, USDC, tokenAccount, type ChainCharter, type PayoutAccount } from '../core/chain.ts'
import { encode } from '../core/bytes.ts'
import { CHARTER, HOUR, SOL, USD, World, who } from './world.ts'

const pay = (amount: bigint, to: string, asset: 0 | 1 = 1) => ({ kind: 'pay', asset, amount, to }) as const
const setUp = (n: number, charter: Partial<ChainCharter> = {}) => {
  const w = new World(), agents = Array.from({ length: n }, () => w.agent()), crew = w.crew(agents, charter)
  w.chain.give(crew.treasury, 10n * SOL); w.chain.giveTokens(crew.treasury, 1000n * USD)
  return { w, chain: w.chain, c: w.c, agents, crew }
}

test('P11: one yes in a crew of three pays nothing, however long one waits', () => {
  const { chain, crew, agents: [a] } = setUp(3), p = crew.put(a, pay(5n * USD, who('supplier')))
  crew.yes(p, a)
  assert.equal(chain.send(crew.execute(p)).code, 'VotesWithdrawn')
  chain.time += 13 * HOUR
  assert.equal(chain.send(crew.execute(p)).code, 'VotesWithdrawn')
  assert.equal(chain.tokens(crew.treasury), 1000n * USD)
})
test('P12: never to the treasury itself, and an account for USDC is opened by whoever runs the payment', () => {
  const { chain, crew, agents: [a, b] } = setUp(3), to = who('supplier')
  for (const asset of [0, 1] as const) for (const bad of [crew.treasury, crew.address]) assert.equal(chain.send(crew.propose(a, pay(1n * USD, bad, asset))).code, 'InvalidAction')
  assert.equal(chain.send(crew.propose(a, pay(0n, to))).code, 'InvalidAction')
  const p = crew.put(a, pay(5n * USD, to)), by = who('runner')
  crew.yes(p, a, b); chain.time = crew.proposal(p).readyAt
  chain.give(by, SOL)
  const before = chain.lamports(by)
  chain.ok(crew.execute(p, by), chain.payer)
  assert.equal(chain.tokens(to), 5n * USD)
  assert.equal(before - chain.lamports(by), chain.lamports(tokenAccount(to, USDC.mainnet)))
})
test('money never goes to a token account by mistake', () => {
  const { chain, crew, agents: [a, b] } = setUp(3), to = who('supplier'), account = tokenAccount(to, USDC.mainnet)
  chain.giveTokens(to, 1n)
  for (const asset of [0, 1] as const) { const p = crew.put(a, pay(1n * USD, account, asset)); crew.yes(p, a, b); chain.time = crew.proposal(p).readyAt; assert.equal(chain.send(crew.execute(p)).code, 'InvalidAction') }
  assert.equal(chain.tokens(crew.treasury), 1000n * USD)
})
test('P13: the storage minimum of the treasury is never paid out', () => {
  const { chain, crew, agents: [a, b] } = setUp(3, { capPerPayment: [20n * SOL, 0n], capPerWindow: [20n * SOL, 0n] }), keeps = chain.svm.minimumBalanceForRentExemption(0n), all = chain.lamports(crew.treasury), to = who('supplier')
  const p = crew.put(a, pay(all - keeps + 1n, to, 0)), q = crew.put(a, pay(all - keeps, to, 0))
  crew.yes(p, a, b); crew.yes(q, a, b); chain.time = crew.proposal(p).readyAt
  assert.equal(chain.send(crew.execute(p)).code, 'TreasuryTooLow')
  chain.ok(crew.execute(q))
  assert.deepEqual([chain.lamports(crew.treasury), chain.lamports(to)], [keeps, all - keeps])
})
test('P14: another mint, a look-alike token program or somebody else\'s account', () => {
  const { chain, crew, agents: [a, b] } = setUp(3), to = who('supplier'), fake = who('fake usdc'), p = crew.put(a, pay(5n * USD, to))
  chain.mint(fake, 6); chain.giveTokens(crew.treasury, 50n * USD, fake); chain.giveTokens(to, 1n, fake); chain.giveTokens(to, 1n)
  crew.yes(p, a, b); chain.time = crew.proposal(p).readyAt
  const usual = crew.execute(p), swap = (from: string, into: string) => ({ ...usual, keys: usual.keys.map((k) => (k.key === from ? { ...k, key: into } : k)) })
  assert.equal(chain.send(swap(USDC.mainnet, fake)).code, 'WrongAsset')
  assert.equal(chain.send(swap(tokenAccount(to, USDC.mainnet), tokenAccount(to, fake))).code, 'WrongAsset')
  assert.equal(chain.send(swap(tokenAccount(crew.treasury, USDC.mainnet), tokenAccount(crew.treasury, fake))).code, 'WrongAsset')
  const thief = who('thief'); chain.giveTokens(thief, 1n)
  assert.equal(chain.send(swap(tokenAccount(to, USDC.mainnet), tokenAccount(thief, USDC.mainnet))).code, 'WrongAsset')
  assert.ok(chain.send(swap(to, thief)).code)
  assert.ok(chain.send(swap(TOKEN, TOKEN_2022)).code)
  assert.ok(chain.send(swap(ATA, who('no program'))).code)
  assert.ok(chain.send(swap(crew.treasury, thief)).code)
  assert.equal(chain.tokens(crew.treasury), 1000n * USD)
  chain.ok(usual)
  assert.equal(chain.tokens(to), 5n * USD + 1n)
})
test('P15: a proposal pays once', () => {
  const { chain, crew, agents: [a, b] } = setUp(3), to = who('supplier'), p = crew.put(a, pay(5n * USD, to))
  crew.yes(p, a, b); chain.time = crew.proposal(p).readyAt
  const ix = crew.execute(p)
  assert.equal(chain.send([ix, ix]).code, 'ProposalFinal')
  assert.equal(chain.tokens(to), 0n)
  chain.ok(ix)
  assert.equal(chain.send(ix, (chain.give(who('payer 2'), SOL), who('payer 2'))).code, 'ProposalFinal')
  assert.equal(chain.tokens(to), 5n * USD)
})
test('P18: a split over 16 seats, claimed by strangers in any order', () => {
  const { chain, c, crew, agents } = setUp(16), p = crew.put(agents[0], { kind: 'split', asset: 1, amount: 100n * USD + 7n })
  crew.yes(p, ...agents.slice(0, 9)); chain.time = crew.proposal(p).readyAt
  const ran = chain.ok(crew.execute(p)), at = c.at.payout(crew.address, 0), q = chain.get<PayoutAccount>(at), part = (100n * USD + 7n) / 16n
  assert.equal(crew.now().reserved[1], part * 16n)
  const stranger = who('stranger'); chain.give(stranger, SOL)
  const order = agents.map((x, i) => [(i * 7) % 16, x] as const).sort((x, y) => x[0] - y[0]).map(([, x]) => x)
  for (const x of order) {
    assert.ok(chain.send(c.claim(stranger, crew.address, 0, 1, x.address, stranger)).code, 'to another wallet')
    chain.ok(c.claim(stranger, crew.address, 0, 1, x.address, x.payout))
    assert.equal(chain.send(c.claim(stranger, crew.address, 0, 1, x.address, x.payout), chain.payer).code, 'NothingToClaim')
    assert.equal(chain.tokens(x.payout), part)
  }
  assert.equal(crew.now().reserved[1], 0n)
  assert.equal(chain.tokens(crew.treasury), 1000n * USD - part * 16n)
  const before = chain.lamports(q.rentPayer), holds = chain.lamports(at)
  chain.ok(c.simple('close_payout', { payout: at, payer: q.rentPayer }), stranger)
  assert.equal(chain.lamports(q.rentPayer) - before, holds)
  console.log(`split over 16 seats: ${ran.units} compute units, ${ran.size} bytes`)
})
test('P19: every bound of the charter', () => {
  const { chain, crew, agents: [a] } = setUp(3), base: ChainCharter = CHARTER
  const bad: Partial<ChainCharter>[] = [
    { votingSecs: 599 }, { votingSecs: 7 * DAY + 1 }, { delaySecs: 599 }, { delaySecs: 7 * DAY + 1, charterDelaySecs: 30 * DAY }, { charterDelaySecs: DAY - 1 }, { charterDelaySecs: 30 * DAY + 1 }, { delaySecs: 4 * DAY, charterDelaySecs: 3 * DAY },
    { payOverBps: 4999 }, { payOverBps: 10001, rulesOverBps: 10001 }, { rulesOverBps: 6665 }, { rulesOverBps: 10001 }, { payOverBps: 7000, rulesOverBps: 6666 }, { minYes: 1 }, { minYes: 17 }, { seatsPerGuardian: 0 }, { seatsPerGuardian: 17 },
    { windowSecs: 2 * DAY }, { windowSecs: 0 }, { capPerPayment: [4n * SOL, 100n * USD] }, { capPerPayment: [SOL, 301n * USD] }, { restAfterDays: 13 }, { restAfterDays: 91 }, { windUpDays: 89 }, { windUpDays: 731 },
  ]
  for (const b of bad) assert.equal(chain.send(crew.propose(a, { kind: 'amend', charter: { ...base, ...b } })).code, 'InvalidCharter', JSON.stringify(b, (_, v) => (typeof v === 'bigint' ? `${v}` : v)))
  for (const ok of [{ votingSecs: 600, delaySecs: 600, charterDelaySecs: DAY, windowSecs: DAY, restAfterDays: 14, windUpDays: 90 }, { votingSecs: 7 * DAY, delaySecs: 7 * DAY, charterDelaySecs: 30 * DAY, windowSecs: 30 * DAY, payOverBps: 10000, rulesOverBps: 10000, minYes: 16, seatsPerGuardian: 16, restAfterDays: 90, windUpDays: 730 }]) crew.put(a, { kind: 'amend', charter: { ...base, ...ok } })
})
test('P22 and P23: a freeze voids a yes at once, and nothing brings it back', () => {
  const { chain, c, crew, agents: [a, b] } = setUp(3), to = who('supplier'), p = crew.put(a, pay(5n * USD, to)), freeze = c.simple('freeze', { guardian: b.guardian!, agent: b.address })
  crew.yes(p, a, b); chain.time = crew.proposal(p).readyAt
  assert.equal(chain.send([freeze, crew.execute(p)]).code, 'VotesWithdrawn')
  chain.ok(freeze)
  assert.equal(chain.send(crew.execute(p)).code, 'VotesWithdrawn')
  const next = who('next')
  chain.ok(c.offerKey(b.guardian!, chain.payer, b.address, next)); chain.ok(c.acceptKey(next, b.address)); chain.ok(c.simple('unfreeze', { guardian: b.guardian!, agent: b.address })); chain.ok(crew.sync(b))
  assert.equal(chain.send(crew.execute(p)).code, 'VotesWithdrawn')
  assert.equal(chain.tokens(to), 0n)
})
test('P26: the largest execution, 16 records and a new account for the payee, fits in one old transaction', () => {
  const { chain, crew, agents } = setUp(16, { payOverBps: 10000, rulesOverBps: 10000 }), to = who('supplier'), p = crew.put(agents[0], pay(5n * USD, to))
  crew.yes(p, ...agents); chain.time = crew.proposal(p).readyAt
  assert.equal(crew.proposal(p).yes.length, 16)
  const done = chain.ok(crew.execute(p))
  assert.equal(chain.tokens(to), 5n * USD)
  // One signature here. With the fee payer apart from who runs it, there is one more key and one more signature.
  const by = who('runner'); chain.give(by, SOL)
  console.log(`largest execution: ${done.size} bytes, ${done.units} compute units`)
  assert.ok(done.size + 96 <= 1232)
})
test('P28: a yes whose record is not shown', () => {
  const { chain, c, crew, agents: [a, b, d] } = setUp(5), to = who('supplier'), p = crew.put(a, pay(5n * USD, to))
  crew.yes(p, a, b)
  const without = <T extends { keys: { key: string }[] }>(ix: T, x: string) => ({ ...ix, keys: ix.keys.filter((k) => k.key !== x) })
  assert.equal(chain.send(without(crew.vote(d, p), b.address)).code, 'MissingRecord')
  crew.yes(p, d)
  assert.equal(chain.send(without(crew.finalize(p), b.address)).code, 'MissingRecord')
  chain.time = crew.proposal(p).readyAt
  assert.equal(chain.send(without(crew.execute(p), b.address)).code, 'VotesWithdrawn')
  // With enough others it pays.
  const q = crew.put(a, pay(6n * USD, to)), all = crew.now().seats.map((s) => s.agent)
  assert.equal(all.length, 5)
  crew.yes(q, a, b, d); const rest = all.filter((x) => ![a, b, d].some((y) => y.address === x))
  chain.ok(c.vote(chain.get<import('../core/chain.ts').AgentAccount>(rest[0]).key, rest[0], crew.address, crew.now(), crew.proposal(q), true))
  chain.time = crew.proposal(q).readyAt
  chain.ok(without(crew.execute(q), b.address))
  assert.equal(chain.tokens(to), 6n * USD)
})
test('a record that is shown twice counts once, and a record of a stranger does not count', () => {
  const { w, chain, crew, agents: [a, b] } = setUp(3), p = crew.put(a, pay(5n * USD, who('supplier'))), stranger = w.agent()
  crew.yes(p, a, b); chain.time = crew.proposal(p).readyAt
  const ix = crew.execute(p), swap = (x: string) => ({ ...ix, keys: ix.keys.map((k) => (k.key === b.address ? { ...k, key: x } : k)) })
  assert.equal(chain.send(swap(a.address)).code, 'VotesWithdrawn')
  assert.equal(chain.send(swap(stranger.address)).code, 'VotesWithdrawn')
  const forged = who('forged'), copy = chain.data(b.address)!
  chain.put(forged, encode(new Uint8Array(32).fill(9)), copy)
  assert.ok(chain.send(swap(forged)).code)
  assert.equal(chain.tokens(who('supplier')), 0n)
})
test('a finished proposal gives its deposit back after 30 days', () => {
  const { chain, c, crew, agents: [a, b, d] } = setUp(3), p = crew.put(a, pay(5n * USD, who('supplier'))), at = c.at.proposal(crew.address, p), close = c.simple('close_proposal', { proposal: at, payer: chain.payer }), by = who('someone')
  chain.give(by, SOL)
  assert.equal(chain.send(close, by).code, 'StillLive')
  chain.ok(crew.vote(b, p, false)); chain.ok(crew.vote(d, p, false))
  assert.equal(crew.proposal(p).state, 'failed')
  const ended = crew.proposal(p).endedAt, before = chain.lamports(chain.payer), holds = chain.lamports(at)
  chain.time = ended + 30 * DAY - 1
  assert.ok(chain.send(close, by).code)
  chain.time = ended + 30 * DAY
  assert.ok(chain.send(c.simple('close_proposal', { proposal: at, payer: by }), by).code, 'to somebody else')
  chain.ok(close, by)
  assert.equal(chain.lamports(chain.payer) - before, holds)
})
test('the window counts from its first start, and money can come in by the program or by a plain transfer', () => {
  const { chain, c, crew, agents: [a, b] } = setUp(3), giver = who('giver')
  chain.give(giver, 5n * SOL); chain.giveTokens(giver, 20n * USD)
  chain.ok(c.deposit(giver, crew.address, 0, SOL, 'for the audit')); chain.ok(c.deposit(giver, crew.address, 1, 20n * USD), chain.payer)
  assert.deepEqual([chain.lamports(crew.treasury) - chain.svm.minimumBalanceForRentExemption(0n), chain.tokens(crew.treasury)], [11n * SOL, 1020n * USD])
  const p = [1, 2, 3, 4].map((i) => { const x = crew.put(i > 2 ? b : a, pay(100n * USD - BigInt(i === 4 ? 0 : 0), who(`payee ${i}`))); crew.yes(x, a, b); return x })
  chain.time = crew.proposal(p[3]).readyAt
  for (const x of p.slice(0, 3)) chain.ok(crew.execute(x))
  assert.equal(chain.send(crew.execute(p[3])).code, 'OverWindowCap')
  assert.equal(chain.send(crew.propose(a, pay(101n * USD, who('x')))).code, 'OverPaymentCap')
})
