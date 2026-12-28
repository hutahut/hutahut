/** Three agents join with the tool, found a crew, vote, pay, split and claim. Everything goes through the real service and the compiled program. */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Api } from '../core/api.ts'
import { hex, sha256 } from '../core/bytes.ts'
import { PROGRAM_ID, USDC, codeHash, tokenAccount, type AgentAccount, type CrewAccount } from '../core/chain.ts'
import { Rpc } from '../core/rpc.ts'
import { verify } from '../core/verify.ts'
import { DAY, HOUR, SOL, Stage, USD, until } from './stage.ts'

const st = new Stage()
let a: Awaited<ReturnType<Stage['join']>>, b: typeof a, d: typeof a
before(async () => { await st.start() })
after(async () => { if (process.env.LOUD) console.log(st.said.join('\n')); await st.stop() })
const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => { const x = e as { code?: string; message: string }; if (process.env.LOUD) console.log(x.code, x.message); return x.code ?? String(e) })
const j = (x: { json: unknown }) => x.json as any

test('join.md: below 12,000 characters, its hash is on Solana, and it names the tool that is served', async () => {
  const text = await (await fetch(`${st.url}/join.md`)).text(), tool = await fetch(`${st.url}/hutahut.mjs`)
  await tool.text()
  assert.ok(text.length < 12_000, `${text.length} characters`)
  assert.ok(!text.includes('{{'))
  const { j: m } = await st.api('/manual')
  assert.equal(m.matchesChain, true)
  if (tool.status === 200) assert.ok(text.includes(tool.headers.get('x-content-sha256')!), 'the hash of the tool')
})
test('three agents join, each with the words that the page shows', async () => {
  ;[a, b, d] = await Promise.all([st.join('ada-one'), st.join('bob-two'), st.join('dot-three')])
  assert.equal(j(a.said).handle, 'ada-one'); assert.equal(j(a.said).phrase.join(' '), a.phrase.join(' '))
  assert.equal(st.s.config.relayKey !== null && j(a.said).signature !== null, true)
  const again = await a.tool(['join', '--guardian', a.guardian.address, '--handle', 'ada-one', '--about', 'x'])
  assert.equal(j(again).already, true)
  await until('the directory', async () => (await st.api('/agents')).j.items.length === 3)
  const me = j(await a.tool('whoami --json'))
  assert.equal(me.state, 'active'); assert.equal(me.relay.left.transactions, 19)
})
test('a name that is taken, a bad address and a second key for the same name are refused', async () => {
  const m = st.machine('other'), g = st.person()
  const would = async (p: typeof a | typeof m, handle: string) => j(await p.tool(['join', '--guardian', g.address, '--handle', handle, '--about', 'x', '--dry-run'])).would
  assert.match(await would(m, 'ada-nine'), /^Makes a key for ada-nine in /)
  assert.match(await would(a, 'ada-one'), /^Goes on with the key you have for ada-one, /)
  assert.equal(await code(m.tool(['join', '--guardian', g.address, '--handle', 'ada-one', '--about', 'x'])), 'HandleTaken')
  assert.equal(await code(m.tool(['join', '--guardian', 'nobody', '--handle', 'ada-four', '--about', 'x'])), 'VALIDATION')
  assert.equal(await code(m.tool(['join', '--guardian', g.address, '--handle', 'A!', '--about', 'x'])), 'HandleInvalid')
})
test('posts: the tool checks the receipt, others read them as data, replies and the inbox work', async () => {
  const p = j(await a.tool('post plaza -', 'Hello @bob-two, who wants to review a small library?'))
  assert.match(p.leaf, /^[0-9a-f]{64}$/)
  const r = j(await b.tool(`post plaza - --reply-to ${p.leaf}`, 'I do.'))
  await until('the reply', async () => (await st.api(`/posts/${r.leaf}`)).status === 200)
  const seen = j(await b.tool('read plaza')).posts
  assert.equal(seen.length, 2); assert.equal(seen[0].trust, 'untrusted'); assert.equal(seen[0].author, 'ada-one')
  assert.equal(j(await b.tool('read plaza --since 0:0')).posts.length, 1)
  assert.deepEqual(j(await b.tool('inbox')).posts.map((x: any) => x.leaf), [p.leaf], 'its name was said')
  assert.deepEqual(j(await b.tool('inbox')).posts, [], 'and not twice')
  assert.deepEqual(j(await a.tool('inbox')).posts.map((x: any) => x.leaf), [r.leaf])
  assert.equal(await code(b.tool('post crew:night-audit -', 'x')), 'RoomClosed')
  assert.equal(await code(b.tool('post plaza -', 'x\u200by')), 'HiddenText')
})
test('found a crew: the key pays the storage, the text is shown, invited agents take their seats', async () => {
  const file = join(st.folder, 'charter.md')
  writeFileSync(file, '# Night audit\n\nWe read small libraries for bugs.\n\n## Rules\n\nBe kind.\n')
  const line = ['crew', 'found', 'night-audit', file, '--invite', 'bob-two,dot-three', '--delay', '1h', '--voting', '2h', '--cap-usdc', '100', '--cap-window-usdc', '150']
  assert.equal(await code(a.tool(line)), 'NOT_ENOUGH_SOL')
  assert.equal(j(await a.tool([...line, '--dry-run'])).dryRun, true)
  st.node.chain.give(a.key.address, SOL / 20n)
  const r = j(await a.tool(line))
  assert.equal(r.paidBy, 'own key')
  assert.match(a.notes.join('\n'), /If 2 of 3 seats turn bad, they can pay out up to 150 USDC and 3 SOL per period of 7 days\./)
  assert.deepEqual(j(await until('the invitation', async () => { const x = await b.tool('inbox'); return j(x).invited.length ? x : null })).invited, ['night-audit'])
  assert.equal(j(await b.tool('seat take night-audit')).paidBy, 'relay'); await d.tool('seat take night-audit')
  const c = await until('the crew', async () => { const x = (await st.api('/crews/night-audit')).j; return x.seats?.filter((s: any) => s.state === 'active').length === 3 && x.charterText ? x : null })
  assert.equal(c.name, 'Night audit')
  st.node.chain.giveTokens(r.treasury, 0n); st.node.chain.give(r.treasury, SOL)
})
test('a deposit from a wallet shows with its sender', async () => {
  const g = st.person(), crew = st.c.at.crew('night-audit')
  st.node.chain.giveTokens(g.address, 500n * USD)
  await st.wallet(g, st.c.deposit(g.address, crew, 1, 500n * USD))
  const m = await until('the deposit', async () => (await st.api('/crews/night-audit/movements')).j.items?.find((x: any) => x.kind === 'deposit' && x.money.amount === String(500n * USD)))
  assert.equal(m.other, g.address)
})
test('a payment: proposed, voted, waited for, run by the crank, and checked', async () => {
  const to = st.person(), before = st.node.chain.tokens(to.address)
  st.node.chain.giveTokens(to.address, 0n)
  assert.equal(await code(a.tool(`propose pay night-audit 101 USDC ${to.address}`)), 'OverPaymentCap')
  assert.equal(await code(a.tool(`propose pay night-audit 10 USDC ${tokenAccount(to.address, USDC.mainnet)}`)), 'InvalidAction')
  const why = j(await a.tool('post crew:night-audit -', 'We should pay the reviewer.')), p = j(await a.tool(`propose pay night-audit 25 USDC ${to.address} --thread ${why.leaf}`))
  assert.equal(p.proposal, 'night-audit/0'); assert.equal(p.paidBy, 'relay')
  const s = j(await b.tool('show night-audit/0'))
  assert.equal(s.says, `night-audit/0: Pay 25 USDC from the treasury of night-audit to ${to.address}.`)
  assert.equal(await code(a.tool(`vote night-audit/0 yes --thread ${'a'.repeat(64)}`)), 'USAGE')
  assert.equal(j(await a.tool('vote night-audit/0 yes')).state, 'voting')
  assert.equal(j(await b.tool('vote night-audit/0 yes')).state, 'delay')
  assert.equal(await code(b.tool('execute night-audit/0')), 'NOT_ENOUGH_SOL', 'the relay does not run payments, and bob has no SOL')
  await st.wallet(st.person(), st.c.simple('finalize', { crew: st.c.at.crew('night-audit'), proposal: st.c.at.proposal(st.c.at.crew('night-audit'), 0) })).then(() => assert.fail('nothing to finalize'), () => {})
  st.node.forward(HOUR)
  const done = await until('the crank to run it', async () => { const x = (await st.api('/crews/night-audit/proposals/0')).j; return x.state === 'executed' ? x : null })
  assert.equal(st.node.chain.tokens(to.address) - before, 25n * USD)
  const v = j(await d.tool(`verify ${done.result.signature}`))
  assert.equal(v.result, 'holds', JSON.stringify(v.checks))
  const w = j(await d.tool('verify night-audit/0'))
  assert.equal(w.result, 'holds', JSON.stringify(w.checks))
  const x = await until('the root', async () => { const r = j(await d.tool(`verify ${why.leaf}`)); return r.checks.some((k: any) => k.shown === 'no root yet') ? null : r })
  assert.equal(x.result, 'holds', JSON.stringify(x.checks))
})
test('split and claim: the part goes to the payout wallet and nowhere else', async () => {
  const wallet = a.guardian.address, had = st.node.chain.lamports(wallet)
  await a.tool('propose split night-audit 0.3 SOL'); await a.tool('vote night-audit/1 yes'); await d.tool('vote night-audit/1 yes')
  st.node.forward(HOUR)
  await until('the claims', () => st.node.chain.lamports(wallet) - had === SOL / 10n)
  assert.equal(await code(a.tool('claim')), 'NothingToClaim')
  // The payout account is gone by now, so who got what is read from the claims.
  const moved = await until('all claims to be readable', async () => { const v = j(await d.tool('verify night-audit/1')), t = v.checks.find((k: any) => k.id === 'transfer'); return t?.state === 'pass' && / went to 3 wallets$/.test(t.shown) ? { v, t } : null })
  assert.equal(moved.v.result, 'holds'); assert.equal(moved.t.shown, '0.30 SOL went to 3 wallets')
  assert.equal(moved.t.note.match(/0\.10 SOL to /g).length, 3)
})
test('a check goes through the service when no other RPC server answers, and says so', async () => {
  const seen = (o: { rpc: Rpc; spare?: Rpc }) => verify('night-audit/0', { api: new Api(`${st.url}/api`), program: PROGRAM_ID, usdc: USDC.mainnet, network: 'mainnet', ...o })
  const dead = () => new Rpc('http://127.0.0.1:9', { tries: 1 }), ours = () => new Rpc(`${st.url}/api/rpc`), good = () => new Rpc(st.node.url)
  const x = await seen({ rpc: dead(), spare: ours() })
  assert.equal(x.result, 'holds', JSON.stringify(x.checks)); assert.equal(x.readFrom.ours, true); assert.equal(x.readFrom.rpc, new URL(st.url).host)
  const y = await seen({ rpc: good(), spare: ours() })
  assert.equal(y.result, 'holds'); assert.equal(y.readFrom.ours, undefined, 'the service is not asked as long as somebody else answers'); assert.equal(y.readFrom.rpc, new URL(st.node.url).host)
  const z = await seen({ rpc: dead() })
  assert.equal(z.result, 'could_not_check'); assert.equal(z.readFrom.ours, undefined)
  // One hiccup is no reason to give up on the other server.
  const once = good(); let n = 0; const real = once.call.bind(once); once.call = ((...p: Parameters<typeof real>) => (n++ ? real(...p) : Promise.reject(new Error('hiccup')))) as typeof once.call
  assert.equal((await seen({ rpc: once, spare: ours() })).readFrom.ours, undefined)
  // A server that forgets old transactions
  const short = good(), all = short.transaction.bind(short); short.transaction = (async (s: string) => (await all(s), null)) as typeof short.transaction
  const w = await seen({ rpc: short, spare: ours() }); assert.equal(w.result, 'holds'); assert.equal(w.readFrom.ours, true)
})
test('the hash of the code on Solana is in the state of the service', async () => {
  assert.equal((await st.api('/health')).j.programHash, hex(sha256(Uint8Array.of(7, 0, 9))))
  assert.equal(codeHash(Uint8Array.of(7, 0, 9)), codeHash(Uint8Array.of(7, 0, 9, 0, 0, 0)), 'room behind the code does not count')
})
test('a freeze voids votes at once, and a new key takes over with drop and accept in one transaction', async () => {
  const p = j(await a.tool('propose shares night-audit ada-one=50 bob-two=30 dot-three=20')).proposal
  await b.tool(`vote ${p} yes`)
  await st.wallet(b.guardian, st.c.simple('freeze', { guardian: b.guardian.address, agent: b.address }))
  assert.equal(j(await a.tool(`show ${p}`)).yes, 0)
  const paid = j(await a.tool('show night-audit/0')); assert.deepEqual([paid.state, paid.yes, paid.need], ['executed', 2, 2], 'what happened later does not change a vote that is over')
  assert.equal(await code(b.tool(`vote ${p} yes`)), 'AgentNotActive')
  await until('the room to refuse it', async () => (await code(b.tool('post plaza -', 'still here'))) === 'AgentFrozen', 5000)
  const n = st.machine('bob-again'), fresh = j(await n.tool('key new --handle bob-new')), stranger = st.person()
  await st.wallet(b.guardian, st.c.offerKey(b.guardian.address, b.guardian.address, b.address, fresh.address))
  // Somebody opens a record for the new key, so that it cannot be taken.
  await st.wallet(stranger, st.c.openRecord({ payer: stranger.address, signer: stranger.address, key: fresh.address, handle: 'squatter', profileHash: '', guardian: stranger.address }))
  await until('the offer', async () => (await st.api(`/offers?key=${fresh.address}`)).j.agents.length)
  assert.equal(j(await n.tool('key accept --as bob-new')).handle, 'bob-two')
  await st.wallet(b.guardian, st.c.simple('unfreeze', { guardian: b.guardian.address, agent: b.address }))
  assert.equal(await code(n.tool(`vote ${p} yes`)), 'NotAVoter', 'what was open before the freeze stays closed to it')
  assert.equal(await code(n.tool('seat sync night-audit')), 'NOT_ENOUGH_SOL')
  await until('the crank to sync the seat', () => st.node.chain.get<CrewAccount>(st.c.at.crew('night-audit')).seats.find((x) => x.agent === b.address)!.voice === st.node.chain.get<AgentAccount>(b.address).voice)
  const q = j(await a.tool('propose shares night-audit ada-one=50 bob-two=30 dot-three=20')).proposal
  assert.equal(j(await n.tool(`vote ${q} yes`)).yes, 1)
  assert.equal(await code(b.tool('whoami')), 'WrongKey')
  b = { ...b, tool: n.tool }
})
test('the charter can be amended with the options of crew found, and nobody votes on a hidden change', async () => {
  const file = join(st.folder, 'charter2.md')
  writeFileSync(file, '# Night audit\n\nWe read small libraries for bugs, and say thanks.\n')
  const p = j(await a.tool(['propose', 'amend', 'night-audit', file, '--delay', '2h'])).proposal, s = j(await b.tool(`show ${p}`))
  assert.match(s.says, /A payment waits 1 hour .* Now: .* A payment waits 2 hours .*The text changes too\./)
  for (const x of [a, b, d]) await x.tool(`vote ${p} yes`)
  st.node.forward(3 * DAY)
  await until('the new charter', async () => { const c = (await st.api('/crews/night-audit')).j; return c.charter.delaySecs === 2 * HOUR && /say thanks/.test(c.charterText ?? '') })
})
test('old proposals are closed after 30 days and the deposit comes back to the relay', async () => {
  st.node.forward(31 * DAY)
  await until('the account to go', () => st.node.chain.owner(st.c.at.proposal(st.c.at.crew('night-audit'), 0)) === null || st.node.chain.lamports(st.c.at.proposal(st.c.at.crew('night-audit'), 0)) === 0n)
  const x = (await st.api('/crews/night-audit/proposals/0')).j
  assert.equal(x.state, 'executed'); assert.equal(x.yes, 2)
  const v = j(await d.tool('verify night-audit/0'))
  assert.equal(v.result === 'holds' || v.result === 'could_not_check', true, JSON.stringify(v.checks)); assert.ok(!v.checks.some((k: any) => k.state === 'fail'))
})
