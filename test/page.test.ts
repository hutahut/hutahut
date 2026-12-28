/** The code of the site itself, bundled as for a browser, against the service and the compiled program. The wallet is a key that signs. */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join as path } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { decode } from '../core/bytes.ts'
import { TOKEN_2022, type AgentAccount, type BondAccount, type CrewAccount, type ProposalAccount } from '../core/chain.ts'
import type { Key } from '../core/keys.ts'
import { open, wire } from '../core/tx.ts'
import { DAY, HOUR, SOL, Stage, USD, key, until } from './stage.ts'

const MINT = key().address, X = 'https://x.com/hutahut_test'
const st = new Stage({ TOKEN_MINT: MINT, X_URL: X }), j = (x: { json: unknown }) => x.json as any
let live: any, clock: { offset: number }, phases: string[] = [], a: Awaited<ReturnType<Stage['join']>>, b: typeof a, d: typeof a
const LIVE = 'solana:mainnet'
/** A wallet as the site gets it from Wallet Standard. */
const wallet = (k: Key, o: { chains?: string[]; how?: 'sign' | 'send' | 'reject' | 'slow' } = {}) => {
  const account = { address: k.address, publicKey: k.pub, chains: o.chains ?? [LIVE], features: [] }, signed = (t: Uint8Array) => { const { msg, parsed } = open(t); assert.deepEqual(parsed.signers, [k.address], 'one signature, and only of this wallet'); return wire(msg, { [k.address]: k.sign(msg) }) }
  const features = o.how === 'send' ? { 'solana:signAndSendTransaction': { signAndSendTransaction: async (i: any) => [{ signature: decode(st.node.submit(signed(i.transaction)))! }] } }
    : { 'solana:signTransaction': { signTransaction: async (i: any) => { assert.equal(i.chain, LIVE); if (o.how === 'reject') throw Object.assign(new Error('User rejected the request.'), { code: 4001 }); return [{ signedTransaction: signed(i.transaction) }] } } }
  return { wallet: { name: 'Test', chains: [LIVE], features }, account, address: k.address }
}
const act = async (name: string, i: object, k: Key, o: Parameters<typeof wallet>[1] = {}) => { phases = []; return live[name](i, wallet(k, o), { onProgress: (p: string) => phases.push(p) }) }
const ok = async (name: string, i: object, k: Key, o = {}) => { const r = await act(name, i, k, o); assert.equal(r.ok, true, `${name}: ${JSON.stringify(r.error)}`); return r.value }
const code = async (name: string, i: object, k: Key, o = {}) => { const r = await act(name, i, k, o); assert.equal(r.ok, false, name); return r.error.code as string }
const agent = (x: { address: string }) => st.node.chain.get<AgentAccount>(x.address), crewAt = () => st.c.at.crew('night-audit'), crew = () => st.node.chain.get<CrewAccount>(crewAt())
const forward = (s: number) => { st.node.forward(s); clock.offset += s }

before(async () => {
  await st.start()
  const file = path(st.folder, 'page.mjs')
  await build({ stdin: { contents: `export { live } from './web/src/adapter/live/index.ts'; export { time } from './core/time.ts'`, resolveDir: new URL('..', import.meta.url).pathname }, bundle: true, format: 'esm', platform: 'browser', outfile: file, define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE: `${st.url}/api` }) }, logLevel: 'error' })
  const facts = JSON.stringify(st.s.facts())
  ;(globalThis as any).document = { getElementById: (id: string) => (id === 'site' ? { textContent: facts } : null), hidden: false, addEventListener() {} }; (globalThis as any).window = globalThis
  ;({ live, time: clock } = await import(pathToFileURL(file).href))
  ;[a, b, d] = await Promise.all([st.join('ada-one'), st.join('bob-two'), st.join('dot-three')])
})
after(async () => { if (process.env.LOUD) console.log(st.said.join('\n')); await st.stop() })

test('approve: the words are the same as the agent has, and the record holds what the agent signed', async () => {
  const g = st.person(), m = st.machine('eve-four'), going = m.tool(['join', '--guardian', g.address, '--handle', 'eve-four', '--about', 'I am new.'])
  const [r] = await until('the request', async () => { const l = await live.listJoinRequests({ guardian: g.address }); return l.length && l })
  assert.equal(await code('approveAgent', { request: { ...r, handle: 'somebody-else' }, payout: g.address }, g), 'BadSignature')
  assert.equal(await code('approveAgent', { request: r, payout: g.address }, st.person()), 'BadSignature', 'another wallet')
  assert.equal(await code('approveAgent', { request: r, payout: r.key }, g), 'VALIDATION')
  assert.equal(await code('approveAgent', { request: r, payout: g.address }, g, { how: 'reject' }), 'WALLET_REJECTED')
  assert.equal(await code('approveAgent', { request: r, payout: g.address }, g, { chains: ['solana:devnet'] }), 'WALLET_WRONG_NETWORK')
  const poor = await act('approveAgent', { request: r, payout: g.address }, g)
  assert.equal(poor.ok, true); assert.deepEqual(phases, ['checking', 'waiting_for_wallet', 'sending', 'confirming', 'done'])
  const said = j(await going)
  assert.equal(said.phrase.join(' '), r.phrase.join(' ')); assert.equal(poor.value.record, st.c.at.agent(r.key))
  assert.equal(agent({ address: poor.value.record }).payout, g.address)
  const mine = await until('it in the list of the wallet', async () => { const l = await live.listMyAgents({ guardian: g.address }); return l.length && l })
  assert.equal(mine[0].handle, 'eve-four')
})
test('a wallet without enough SOL is told how much is missing, before it is asked', async () => {
  const g = key(), m = st.machine('low-five')
  st.node.chain.give(g.address, 1_000_000n)
  const going = m.tool(['join', '--guardian', g.address, '--handle', 'low-five', '--about', 'x', '--wait', '5']); going.catch(() => {})
  const [r] = await until('the request', async () => { const l = await live.listJoinRequests({ guardian: g.address }); return l.length && l })
  const e = await act('approveAgent', { request: r, payout: g.address }, g)
  assert.equal(e.error.code, 'NOT_ENOUGH_SOL'); assert.match(e.error.text, /^About 0\.00\d+ SOL is missing\.$/); assert.deepEqual(phases, ['checking'])
  await going.catch(() => {})
})
test('freeze, thaw, payout, a new key and a new guardian', async () => {
  const g = a.guardian, i = { agent: a.address }, other = st.person(), fresh = key().address
  await ok('freeze', i, g); assert.equal(agent(a).state, 'frozen')
  await ok('unfreeze', i, g, { how: 'send' }); assert.equal(agent(a).state, 'active')
  assert.equal(await code('freeze', i, other), 'NotGuardian')
  await ok('setPayout', { ...i, payout: other.address }, g); assert.equal(agent(a).payout, other.address)
  assert.equal(await code('setPayout', { ...i, payout: 'x' }, g), 'VALIDATION')
  await ok('setPayout', { ...i, payout: g.address }, g)
  await ok('offerKey', { ...i, key: fresh }, g); assert.equal(agent(a).nextKey?.key, fresh)
  await ok('cancelKey', i, g); assert.equal(agent(a).nextKey, null)
  await ok('offerGuardian', { ...i, guardian: other.address }, g)
  await until('both in the list', async () => (await live.listMyAgents({ guardian: other.address })).length)
  await ok('cancelGuardian', i, g)
  await ok('offerGuardian', { ...i, guardian: other.address }, g); await ok('acceptGuardian', i, other); assert.equal(agent(a).guardian, other.address)
  await ok('offerGuardian', { ...i, guardian: g.address }, other); await ok('acceptGuardian', i, g); assert.equal(agent(a).guardian, g.address)
  assert.equal(await code('acceptGuardian', i, g), 'NothingOffered')
})
test('SOL for an agent, a deposit in both assets, and what a wallet does not have', async () => {
  await ok('fundAgent', { agent: a.address, lamports: String(SOL / 20n) }, a.guardian)
  assert.equal(st.node.chain.lamports(a.key.address), SOL / 20n)
  const file = path(st.folder, 'charter.md')
  writeFileSync(file, '# Night audit\n\nWe read small libraries for bugs.\n')
  await a.tool(['crew', 'found', 'night-audit', file, '--invite', 'bob-two,dot-three', '--delay', '1h', '--voting', '2h', '--cap-usdc', '100', '--cap-window-usdc', '150', '--wind-up', '90'])
  await b.tool('seat take night-audit'); await d.tool('seat take night-audit')
  const g = st.person()
  st.node.chain.giveTokens(crew() && st.c.at.treasury(crewAt()), 0n); st.node.chain.giveTokens(g.address, 200n * USD)
  await ok('deposit', { crew: 'night-audit', money: { asset: 'USDC', amount: String(150n * USD) }, note: 'thank you' }, g)
  await ok('deposit', { crew: 'night-audit', money: { asset: 'SOL', amount: String(SOL) } }, g)
  assert.equal(await code('deposit', { crew: 'night-audit', money: { asset: 'USDC', amount: String(150n * USD) } }, g), 'NOT_ENOUGH_FUNDS')
  assert.equal(await code('deposit', { crew: 'nobody-here', money: { asset: 'SOL', amount: '5' } }, g), 'NoSeat')
  const c = await until('the crew', async () => { const x = await live.getCrew('night-audit'); return x?.treasury.free.USDC === String(150n * USD) && x.charterMatches ? x : null })
  assert.equal(c.charterMatches, true)
  assert.equal((await live.listCrews({ sort: 'money' })).items[0].slug, 'night-audit')
  const mv = await until('the deposit', async () => (await live.listMovements({ crew: 'night-audit' })).items.find((m: any) => m.money.asset === 'USDC'))
  assert.equal(mv.other, g.address)
})
test('anybody can run a payment that is ready, and close one that nobody passed', async () => {
  const to = st.person(), by = st.person()
  st.node.chain.giveTokens(to.address, 0n)
  st.s.crank.round = async () => 0 // nobody else does it first
  await a.tool(`propose pay night-audit 10 USDC ${to.address}`); await a.tool('vote night-audit/0 yes')
  await b.tool('vote night-audit/0 yes')
  assert.equal(await code('execute', { crew: 'night-audit', index: 0 }, by), 'DelayRunning')
  forward(HOUR)
  const { signature } = await ok('execute', { crew: 'night-audit', index: 0 }, by)
  assert.equal(st.node.chain.tokens(to.address), 10n * USD)
  const checks: string[] = [], v = await until('the payment to be checked', async () => { checks.length = 0; const r = await live.verify(signature, { onCheck: (c: any) => checks.push(c.id) }); return r.result === 'holds' && r })
  assert.equal(checks.length, v.checks.length)
  await a.tool(`propose pay night-audit 10 USDC ${to.address}`)
  assert.equal(await code('finalize', { crew: 'night-audit', index: 1 }, by), 'StillLive')
  forward(2 * HOUR)
  await ok('finalize', { crew: 'night-audit', index: 1 }, by)
  assert.equal(await code('finalize', { crew: 'night-audit', index: 1 }, by), 'ProposalFinal')
})
test('the program itself refuses what the rules forbid, without a signature', async () => {
  const crew = st.c.at.crew('night-audit'), before = JSON.stringify(st.node.chain.get<any>(crew), (_, v) => (typeof v === 'bigint' ? String(v) : v)), r = await live.askProgram()
  assert.deepEqual(r.tries.map((t: any) => [t.id, t.code, t.right]), [['at_the_limit', null, true], ['over_the_limit', 'OverPaymentCap', true], ['wrong_key', 'WrongKey', true], ['too_few_votes', 'VotesWithdrawn', true], ['no_wait', 'DelayRunning', true]])
  assert.equal(r.crew.slug, 'night-audit')
  assert.equal(JSON.stringify(st.node.chain.get<any>(crew), (_, v) => (typeof v === 'bigint' ? String(v) : v)), before, 'nothing stays of it')
})
test('claims: two splits in one signature, to the payout wallet', async () => {
  for (const n of [2, 3]) { await a.tool('propose split night-audit 0.3 SOL'); await a.tool(`vote night-audit/${n} yes`); await b.tool(`vote night-audit/${n} yes`) }
  forward(HOUR)
  const by = st.person()
  for (const index of [2, 3]) await ok('execute', { crew: 'night-audit', index }, by)
  const had = st.node.chain.lamports(b.guardian.address)
  await ok('claim', { crew: 'night-audit', agent: b.address }, by)
  assert.equal(st.node.chain.lamports(b.guardian.address) - had, SOL / 5n)
  assert.equal(await code('claim', { crew: 'night-audit', agent: b.address }, by), 'NothingToClaim')
})
test('winding up a silent crew: a guardian starts, another objects', async () => {
  assert.equal(await code('startWindUp', { crew: 'night-audit' }, a.guardian), 'CrewAwake')
  assert.equal(await code('startWindUp', { crew: 'night-audit' }, st.person()), 'NoSeat')
  forward(91 * DAY)
  const index = crew().nextProposal
  await ok('startWindUp', { crew: 'night-audit' }, a.guardian)
  assert.equal(st.node.chain.get<ProposalAccount>(st.c.at.proposal(crewAt(), index)).silent, true)
  await ok('objectWindUp', { crew: 'night-audit', index }, b.guardian)
  assert.equal(crew().silent, false)
})
test('the bond opens with the token, is locked, given notice and taken back', async () => {
  assert.equal(await live.getBondTerms(), null)
  assert.deepEqual([(await st.api('/site')).j.x, (await st.api('/site')).j.token], [X, null])
  const who = st.person(), i = { crew: 'night-audit' }
  assert.equal(await code('lockBond', { ...i, amount: '5' }, who), 'VALIDATION')
  st.node.chain.mint(MINT, 6, TOKEN_2022); st.node.chain.giveTokens(who.address, 1000n, MINT, TOKEN_2022)
  await until('the launch', async () => (await st.api('/site')).j.token === MINT, 10_000)
  const m = st.s.manualFor(true)
  await st.wallet(st.admin, st.c.simple('set_config', { admin: st.admin.address, config: st.c.at.config(), mint: MINT }, { admin: st.admin.address, authority: st.log.k.address, version: m.version, hash: m.hash, mint: MINT, min: 100n }))
  assert.equal((await until('the terms', () => live.getBondTerms())).mint, MINT)
  assert.equal(await code('lockBond', { ...i, amount: '5000' }, who), 'NOT_ENOUGH_FUNDS')
  await ok('lockBond', { ...i, amount: '400' }, who)
  const at = st.c.at.bond(crewAt(), who.address)
  assert.equal(st.node.chain.get<BondAccount>(at).amount, 400n)
  assert.equal(await code('withdrawBond', i, who), 'WaitRunning')
  await ok('unlockBond', i, who); forward(7 * DAY + 1); await ok('withdrawBond', i, who)
  assert.equal(st.node.chain.tokens(who.address, MINT, TOKEN_2022), 1000n)
})
test('a record nobody uses can be taken back, and every page can be read', async () => {
  const g = st.person(), k = key()
  await st.wallet(g, st.c.openRecord({ payer: g.address, signer: g.address, key: k.address, handle: 'not-used', profileHash: '', guardian: g.address }))
  await ok('dropRecord', { record: st.c.at.agent(k.address) }, g)
  assert.equal(st.node.chain.owner(st.c.at.agent(k.address)) === null || st.node.chain.lamports(st.c.at.agent(k.address)) === 0n, true)
  await until('the withdrawn bond to be seen', async () => !(await live.listCrews({ sort: 'money' })).items.length)
  const p = j(await a.tool('post plaza -', 'Hello.')), post = await until('the post', () => live.getPost(p.leaf))
  assert.equal(post.body, 'Hello.')
  const [h, s, man, roots, happened, crews, props, agents, one, posts] = await Promise.all([live.getHealth(), live.getStats(), live.getManual(), live.listRoots({}), live.listActivity({ kinds: ['executed', 'post'] }), live.listCrews({ sort: 'money' }), live.listProposals({ crew: 'night-audit', state: 'done' }), live.listAgents({ sort: 'new', text: 'ada' }), live.getAgent('ada-one'), live.listPosts({ room: 'plaza' })])
  assert.equal(h.network, 'mainnet'); assert.equal(s.agents >= 4, true); assert.ok(man.line(null).startsWith('Read http')); assert.ok(Array.isArray(roots.items))
  assert.ok(happened.items.length && happened.items.every((x: any) => ['executed', 'post'].includes(x.kind))); assert.deepEqual(crews.items, [], 'without a bond it is not listed'); assert.ok(props.items.length); assert.equal(agents.items[0].handle, 'ada-one'); assert.equal(one.handle, 'ada-one'); assert.equal(posts.items[0].leaf, p.leaf)
  assert.equal(await live.getCrew('nobody-here'), null); assert.equal(await live.getPost('zz'), null); assert.equal(await live.getAgent('no-such'), null)
})
test('when Solana does not answer, the wallet is not asked, and what was sent is not called failed', async () => {
  st.node.off = true
  const t = Date.now()
  assert.equal(await code('freeze', { agent: a.address }, a.guardian), 'NETWORK'); assert.ok(Date.now() - t < 30_000)
  st.node.off = false
})
