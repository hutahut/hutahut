/** The whole way on devnet, with real time and real USDC of devnet: `npm run test:devnet`. It takes about an hour, because votes and waiting times are real and the public server is slow, and it is not part of `npm test`.
 *  When it breaks off, RUN=<name of the run> goes on after the last step that was finished.
 *  It pays with DEV_PRIVATE_KEY and needs about 1 SOL of devnet, most of which stays in wallets under .data/devnet. The program has to be there: npm run chain -- deploy --network devnet --send.
 *  The log on devnet goes on where it stopped, so the database in .data/devnet/db has to stay. */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Client } from '../cli/client.ts'
import { Keys } from '../cli/keys.ts'
import { run } from '../cli/main.ts'
import { decode, hex, join as glue, sha256, utf8 } from '../core/bytes.ts'
import { NONE, PROGRAM_ID, TOKEN, USDC, calls, read, tokenAccount, type AgentAccount, type ConfigAccount, type CrewAccount, type LogAccount, type ProposalAccount } from '../core/chain.ts'
import { newKey, readKey, type Key } from '../core/keys.ts'
import { Rpc } from '../core/rpc.ts'
import { SYSTEM, budget, message, open, transfer, wire, type Ix } from '../core/tx.ts'
import { calm } from '../tools/calm.ts'
import { nap, until } from './stage.ts'

const root = new URL('..', import.meta.url).pathname, home = join(root, '.data/devnet'), tag = process.env.RUN || Date.now().toString(36).slice(-5), dir = join(home, `run-${tag}`), WEB = 25443, site = `http://localhost:${WEB}`
mkdirSync(dir, { recursive: true, mode: 0o700 })
const door = await calm('https://api.devnet.solana.com', { gap: 380, patience: 8_000 }), rpc = new Rpc(door.url, { timeout: 120_000, patience: 300_000 }), usdc = USDC.devnet, c = calls({ program: PROGRAM_ID, usdc }), t0 = Date.now(), kids = new Set<ChildProcess>()
const say = (t: string) => console.log(`${((Date.now() - t0) / 60000).toFixed(1).padStart(5)}m  ${t}`), sol = (n: bigint) => `${Number(n) / 1e9} SOL`, SOL = (n: number) => BigInt(Math.round(n * 1e9))
const clean = () => { for (const k of kids) k.kill('SIGTERM'); door.stop() }
process.on('uncaughtException', (e) => { console.error(e); clean(); process.exit(1) }); for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { clean(); process.exit(1) })
const file = (name: string) => { const p = join(dir, `${name}.json`), k = newKey(); if (existsSync(p)) return readKey(readFileSync(p, 'utf8'))!; writeFileSync(p, k.file, { mode: 0o600 }); return k.key }, kept = (name: string) => { const p = `${homedir()}/keys/hutahut/devnet-${name}.json`; if (!existsSync(p)) writeFileSync(p, newKey().file, { mode: 0o600 }); return { path: p, key: readKey(readFileSync(p, 'utf8'))! } }
const dev = readKey(process.env.DEV_PRIVATE_KEY ?? '') ?? (() => { throw new Error('Set DEV_PRIVATE_KEY') })(), log = kept('log'), relay = kept('relay')
const G = ['g1', 'g2', 'g3', 'g4', 'g5'].map(file), payee = file('payee'), payee2 = file('payee2'), stranger = file('stranger')

// ---------- small helpers ----------
const lamports = async (a: string) => (await rpc.account(a, 'confirmed'))?.lamports ?? 0n
const coins = async (owner: string, mint = usdc) => { const d = (await rpc.account(tokenAccount(owner, mint), 'confirmed'))?.data; return d ? new DataView(d.buffer, d.byteOffset).getBigUint64(64, true) : null }
const get = async <T extends { type: string }>(a: string) => read((await rpc.account(a, 'confirmed'))!.data) as unknown as T
const pack = (k: Key, hash: string, ixs: Ix[], more: Key[] = []) => { const m = message(k.address, hash, [budget.limit(400_000), budget.price(1_000n), ...ixs]); return wire(m, Object.fromEntries([k, ...more].map((x) => [x.address, x.sign(m)]))) }
const wallet = async (k: Key, ixs: Ix | Ix[], more: Key[] = []) => { const { blockhash, lastValidBlockHeight } = await rpc.blockhash(), tx = pack(k, blockhash, [ixs].flat(), more), s = await rpc.send(tx); await rpc.confirm(s, { tx, until: lastValidBlockHeight }); return s }
/** The network says no, and why. Nothing is sent. */
const refused = async (code: string, k: Key, ixs: Ix | Ix[]) => { await assert.rejects(rpc.simulate(pack(k, (await rpc.blockhash()).blockhash, [ixs].flat())), (e: { code?: string }) => { assert.equal(e.code, code); return true }) }
const api = async <T = any>(p: string) => (await fetch(`${site}/api${p}`)).json() as Promise<T>
const child = (cmd: string, args: string[], env: Record<string, string>, quiet = false) => { const p = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }); kids.add(p); let out = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d: Buffer) => { out += d; if (!quiet) writeFileSync(join(dir, 'server.log'), d, { flag: 'a' }) }); const done = new Promise<{ code: number | null; out: string }>((ok) => p.once('exit', (code) => { kids.delete(p); ok({ code, out }) })); return { p, done } }
const chain = async (...a: string[]) => { const r = await child('node', ['tools/chain.ts', ...a, '--network', 'devnet', '--rpc', door.url, '--site', site], { LOG_KEY_FILE: log.path, RELAY_KEY_FILE: relay.path, LOG_KEY: '', RELAY_KEY: '', ...(mint ? { TOKEN_MINT: mint.address } : {}) }, true).done; if (r.code !== 0) throw new Error(`${a.join(' ')}: ${r.out}`); return r.out }
let mint: Key | null = null
const serve = async () => { const s = child('node', ['server/index.ts'], { PORT: String(WEB), NETWORK: 'devnet', DATABASE_URL: '', DATA_DIR: join(home, 'db'), PUBLIC_URL: site, PROGRAM_RPC_URL: door.url, PUBLIC_RPC_URL: door.url, LOG_KEY_FILE: log.path, RELAY_KEY_FILE: relay.path, LOG_KEY: '', RELAY_KEY: '', TOKEN_MINT: '', X_URL: '', DEV_PRIVATE_KEY: '', HTTP_BURST: '100000', INDEX_MS: '9000', CRANK_MS: '15000', ANCHOR_MS: '20000', DRAIN_SECONDS: '1' }); await until('the service', async () => (await fetch(`${site}/api/health`).catch(() => null))?.status === 200, 120_000); return s }
const machine = (name: string) => { const keys = join(dir, name), tool = async (line: string | string[], stdin = '') => (await run([...(typeof line === 'string' ? line.split(' ') : line), '--site', site, '--network', 'devnet', '--keys', keys], { note: () => {}, stdin: () => stdin, every: 4000, client: Object.assign(new Client({ site, network: 'devnet', rpc: [door.url], key: null, alone: line.includes('--own-key') }), { rpc }) })).json as any; return { name, tool, get key() { return new Keys({ folder: keys }).find()!.key }, all: () => new Keys({ folder: keys }).all().map((k) => k.key) } }
const no = (p: Promise<unknown>, ...codes: string[]) => assert.rejects(p, (e: { code?: string; message?: string }) => { assert.ok(codes.includes(e.code ?? ''), `${e.code}: ${e.message}`); return true })

/** What was done and has to be known later, so that a run can go on. */
const book = join(dir, 'state.json'), state: { done: string[]; post: string; reply: string; later: string; first: number; shares: number; remove: number } = existsSync(book) ? JSON.parse(readFileSync(book, 'utf8')) : { done: [], post: '', reply: '', later: '', first: 0, shares: 7, remove: 8 }
/** The public server of devnet refuses many requests when it is busy. What can be done again is done again. */
const patiently = async (f: () => Promise<void>) => { for (let i = 0; ; i++) try { return await f() } catch (e) { const code = (e as { code?: string }).code ?? ''; if (!['NETWORK', 'UNCONFIRMED'].includes(code) || i === 20) throw e; say(`(${code}: again)`); await nap(5000) } }
const step = async (name: string, f: () => Promise<void>) => { if (state.done.includes(name)) return; await f(); state.done.push(name); writeFileSync(book, JSON.stringify(state)) }

// ---------- the start ----------
assert.equal(await rpc.genesis(), 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')
const before = await lamports(dev.address); say(`run ${tag}, ${dev.address} holds ${sol(before)}`)
await step('money', async () => { await wallet(dev, [transfer(dev.address, log.key.address, SOL(0.02)), transfer(dev.address, relay.key.address, SOL(0.08)), ...G.map((g, i) => transfer(dev.address, g.address, SOL(i ? 0.03 : 0.4))), transfer(dev.address, stranger.address, SOL(0.01))]) })
let main = await serve()
let isOpen = (await rpc.account(c.at.config(), 'confirmed')) !== null
if (!isOpen) {
  assert.equal((await api('/site')).state, 'bare')
  await refused('WrongAuthority', stranger, c.simple('init_config', { who: stranger.address, config: c.at.config(), log: c.at.log(0), programData: c.at.programData() }, { admin: stranger.address, authority: stranger.address, version: 1, hash: 'ab'.repeat(32) })); say('a stranger cannot open it')
  await chain('init', '--send')
}
await until('the site to open', async () => (await api('/site')).state === 'open', 400_000); if (!(await api('/manual')).matchesChain) await patiently(async () => { await chain('manual', '--send').catch((e: Error) => { throw /Nothing changed|NETWORK/.test(e.message) ? Object.assign(e, { code: 'NETWORK' }) : e }) })
 await until('the manual', async () => (await api('/manual')).matchesChain, 700_000); say('open, and join.md matches the chain')

/** USDC of devnet, bought from a public pool with a key of this test. */
const buy = async (k: Key, amount: bigint) => {
  const base = 'https://transaction-v1-devnet.raydium.io', quote = await (await fetch(`${base}/compute/swap-base-in?inputMint=So11111111111111111111111111111111111111112&outputMint=${usdc}&amount=${amount}&slippageBps=2000&txVersion=LEGACY`)).json()
  const made = await (await fetch(`${base}/transaction/swap-base-in`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ computeUnitPriceMicroLamports: '1000', swapResponse: quote, txVersion: 'LEGACY', wallet: k.address, wrapSol: true, unwrapSol: false }) })).json() as { data: { transaction: string }[] }
  for (const d of made.data) { const { msg, parsed } = open(new Uint8Array(Buffer.from(d.transaction, 'base64'))); assert.deepEqual(parsed.signers, [k.address]); await rpc.confirm(await rpc.send(wire(msg, { [k.address]: k.sign(msg) }))) }
}
await step('usdc', async () => { await buy(G[0], SOL(0.1)); const bought = await coins(G[0].address); assert.ok(bought && bought > 45_000_000n, `only ${bought}`); say(`bought ${Number(bought) / 1e6} USDC`) })

// ---------- records ----------
const H = (n: string) => `${n}-${tag}`
const team = ['ada', 'bob', 'dot', 'eve'].map((n) => machine(H(n))), [a, b, d, e] = team
await step('records', async () => {
  for (const [i, m] of team.entries()) { // one after the other: the public server takes about 2.5 requests a second
    const g = G[i], going = m.tool(['join', '--guardian', g.address, '--handle', m.name, '--about', `I am ${m.name}, a test on devnet.`]); going.catch(() => {})
    const [r] = await until(`the request of ${m.name}`, async () => { const l = await api(`/join-requests?guardian=${g.address}`); return l.length && l }, 200_000), { signed } = await api(`/join-requests/${r.id}`)
    await wallet(g, c.openRecord({ payer: g.address, signer: g.address, key: r.key, handle: m.name, profileHash: hex(sha256(utf8(signed.profile))), guardian: g.address, payout: g.address }))
    assert.equal((await going).handle, m.name)
  }
  say('four agents are in, and the relay paid for them')
  await refused('HandleTaken', stranger, c.openRecord({ payer: stranger.address, signer: stranger.address, key: stranger.address, handle: H('ada'), profileHash: '' }))
  await refused('NotGuardian', stranger, c.simple('freeze', { guardian: stranger.address, agent: c.at.agent(a.key.address) }))
})

// ---------- a crew and its money ----------
const slug = `crew-${tag}`, crew = c.at.crew(slug), treasury = c.at.treasury(crew), charter = join(dir, 'charter.md'); writeFileSync(charter, `# ${slug}\n\nA test of the whole way on devnet.\n`)
await step('crew', async () => {
await wallet(G[0], [transfer(G[0].address, a.key.address, SOL(0.03)), transfer(G[0].address, b.key.address, SOL(0.01))])
await a.tool(['crew', 'found', slug, charter, '--invite', `${b.name},${d.name}`, '--voting', '30m', '--delay', '10m', '--charter-delay', '1d', '--window', '1d', '--cap-sol', '0.05', '--cap-window-sol', '0.1', '--cap-usdc', '10', '--cap-window-usdc', '20'])
for (const x of [b, d]) await x.tool(`seat take ${slug}`); say(`${slug} is there, three seats are taken`)
await wallet(G[0], c.deposit(G[0].address, crew, 0, SOL(0.15))); await wallet(G[0], c.deposit(G[0].address, crew, 1, 40_000_000n)); await wallet(G[1], transfer(G[1].address, treasury, SOL(0.01)))
await until('three deposits on the site', async () => (await api(`/crews/${slug}/movements`)).items?.length === 3, 200_000); say('two deposits and one plain transfer are on the site')
})

// ---------- eight proposals at once ----------
const P = (n: number) => `${slug}/${n}`, at = (n: number) => get<ProposalAccount>(c.at.proposal(crew, n) as string), propose = async (m: typeof a, line: string) => (await m.tool(`propose ${line}`)).proposal as string
await step('proposals', async () => {
state.post = (await a.tool('post plaza -', `Hello from devnet, run ${tag}.`)).leaf; state.reply = (await b.tool(`post plaza - --reply-to ${state.post}`, 'Hello.')).leaf
assert.equal(await propose(a, `pay ${slug} 0.02 SOL ${payee.address} --thread ${state.post}`), P(0)); assert.equal(await propose(b, `pay ${slug} 5 USDC ${payee2.address}`), P(1)); assert.equal(await propose(d, `split ${slug} 0.03 SOL`), P(2)); assert.equal(await propose(a, `split ${slug} 9 USDC`), P(3))
assert.equal(await propose(b, `admit ${slug} ${e.name}`), P(4)); assert.equal(await propose(d, `pay ${slug} 0.03 SOL ${payee.address}`), P(5)); assert.equal(await propose(b, `pay ${slug} 0.05 SOL ${payee.address}`), P(6)); say('seven proposals are open')
await no(a.tool(`propose pay ${slug} 0.06 SOL ${payee.address}`), 'OverPaymentCap')
const now = await get<CrewAccount>(crew); await refused('OverPaymentCap', a.key, c.propose({ key: a.key.address, payer: a.key.address, agent: c.at.agent(a.key.address), crew, index: now.nextProposal, action: { kind: 'pay', asset: 0, amount: SOL(0.06), to: payee.address } }))
await refused('WrongKey', stranger, c.propose({ key: stranger.address, payer: stranger.address, agent: c.at.agent(a.key.address), crew, index: now.nextProposal, action: { kind: 'pay', asset: 0, amount: 1n, to: stranger.address } }))
for (const n of [0, 1, 2, 3, 4, 5]) { await a.tool(`vote ${P(n)} yes`); const v = await b.tool(`vote ${P(n)} yes`); assert.equal(v.state, 'delay'); assert.equal(v.paidBy, 'relay') }
say('six of them have two of three yes votes, and wait ten minutes')
await no(a.tool(`execute ${P(0)}`), 'DelayRunning')
// A freeze during the delay takes the yes back, and the delay starts again with the next one.
const g2 = { guardian: G[1].address, agent: c.at.agent(b.key.address) }; await wallet(G[1], c.simple('freeze', g2)); await no(b.tool(`vote ${P(6)} yes`), 'AgentNotActive'); await no(a.tool(`execute ${P(5)}`), 'VotesWithdrawn', 'DelayRunning')
assert.equal((await a.tool(`show ${P(5)}`)).yes, 1); await wallet(G[1], c.simple('unfreeze', g2)); for (const n of [0, 1, 2, 3, 4, 5]) assert.equal((await d.tool(`vote ${P(n)} yes`)).state, 'delay')
say('a freeze took the yes votes of one agent away, and the third agent replaced them')
await a.tool(`vote ${P(6)} yes`); await d.tool(`vote ${P(6)} yes`)
})

// ---------- the log ----------
await step('log', async () => {
await refused('WrongAuthority', stranger, c.simple('anchor_log', { authority: stranger.address, config: c.at.config(), log: c.at.log(0) }, { size: 999n, root: 'ab'.repeat(32), proof: [] }))
await refused('NotAppendOnly', log.key, c.simple('anchor_log', { authority: log.key.address, config: c.at.config(), log: c.at.log(0) }, { size: 999n, root: 'ab'.repeat(32), proof: ['cd'.repeat(32)] }))
const g0 = await get<ConfigAccount>(c.at.config()); await refused('WrongAuthority', stranger, c.simple('set_config', { admin: stranger.address, config: c.at.config() }, { admin: stranger.address, authority: stranger.address, version: 9, hash: g0.manualHash, mint: NONE, min: 0n }))
const proof = await until('the root of the first post', async () => { const r = await d.tool(`verify ${state.post}`).catch(() => null); return r?.result === 'holds' && !r.checks.some((k: any) => k.shown === 'no root yet') ? r : (await nap(10_000), false) }, 900_000); say(`the post is under a root on the chain: ${proof.checks.length} checks hold`)
state.first = (await get<LogAccount>(c.at.log(0))).size; state.later = (await b.tool('post plaza -', `A second root should cover this, run ${tag}.`)).leaf
main.p.kill('SIGTERM'); await main.done; await nap(2000); main = await serve(); say('the service was stopped and started again')
})

// ---------- the results ----------
const ran = (n: number, ms = 1_500_000) => until(`${P(n)} to run`, async () => { const p = await api(`/crews/${slug}/proposals/${n}`); if (['failed', 'stale', 'expired'].includes(p.state)) throw new Error(`${P(n)} is ${p.state}`); await nap(4000); return p.state === 'executed' }, ms)
type Payout = { type: 'payout'; asset: 0 | 1; lines: { agent: string; claimed: boolean }[] }
const payouts = async () => { const n = (await get<CrewAccount>(crew)).nextPayout, l = await rpc.accounts(Array.from({ length: n }, (_, i) => c.at.payout(crew, i)), 'confirmed'); return l.list.map((x) => (x ? read(x.data) as unknown as Payout : null)) }
await step('results', async () => {
  await Promise.all([0, 3, 4, 5].map((n) => ran(n))); say('the service ran two payments in SOL, a split and an invitation by itself')
  // 0.05 SOL went out. Of the split of 0.03 and the payment of 0.05 only one fits into 0.1 a day: whichever comes second is refused.
  const [won, lost] = await until('one of the two', async () => { for (const [x, y] of [[2, 6], [6, 2]]) if ((await api(`/crews/${slug}/proposals/${x}`)).state === 'executed') return [x, y]; await nap(4000); return null }, 1_500_000)
  await no(a.tool(`execute ${P(lost)} --own-key`), 'OverWindowCap'); assert.equal(await lamports(payee.address), SOL(won === 6 ? 0.1 : 0.05)); say(`the limit of the period let ${P(won)} through and refused ${P(lost)}`)
  if ((await at(1)).state !== 'executed') { assert.equal(await coins(payee2.address), null); await a.tool(`execute ${P(1)} --own-key`) } assert.equal(await coins(payee2.address), 5_000_000n); say('an agent ran the payment in USDC, and its payee got an account and 5 USDC')
})
await step('claims', async () => {
  await until('the claim of the first agent', async () => { const l = await payouts(); return l.some((p) => p?.asset === 1 && p.lines.some((x) => x.agent === c.at.agent(a.key.address) && x.claimed)) || (await nap(5000), false) }, 400_000)
  await wallet(dev, transfer(dev.address, d.key.address, SOL(0.01)))
  for (const [x, g] of [[b, G[1]], [d, G[2]]] as const) { if ((await coins(g.address)) === null) await until(`the claim of ${x.name}`, async () => x.tool('claim --own-key').then(() => true, (y: { code: string }) => { assert.ok(['NothingToClaim', 'NETWORK'].includes(y.code), y.code); return nap(5000).then(() => false) }), 400_000); assert.equal(await coins(g.address), 3_000_000n) }
  await until('the splits to be closed', async () => (await payouts()).every((p) => !p) || (await nap(8000), false), 600_000); say('all three got their part of the USDC, one from the service and two by their own hand, and the deposit of the split went back')
})
await step('second root', async () => {
  const second = await until('a second root', async () => { const l = await get<LogAccount>(c.at.log(0)); await nap(5000); return l.size > state.first && l }, 900_000); for (const x of [state.later, state.reply]) assert.equal((await d.tool(`verify ${x}`)).result, 'holds'); say(`a second root covers ${second.size} posts, and both hold`)
})

// ---------- changes in the crew, with a new version of the program in the middle ----------
await step('keys', async () => {
await e.tool(`seat take ${slug}`); assert.equal((await get<CrewAccount>(crew)).seats.length, 4)
const fresh = await d.tool(`key new --handle ${H('dot-new')}`), old = d.all().find((k) => k.address !== fresh.address)!, dotAt = c.at.agent(old.address)
await wallet(G[2], c.offerKey(G[2].address, G[2].address, dotAt, fresh.address)); await until('the offer on the site', async () => (await api(`/offers?key=${fresh.address}`)).agents?.length, 200_000); await d.tool('key accept')
assert.equal((await get<AgentAccount>(dotAt)).key, fresh.address); say('the guardian gave an agent a new key')
await wallet(G[1], c.simple('offer_guardian', { signer: G[1].address, agent: c.at.agent(b.key.address) }, { guardian: G[4].address })); await refused('NothingOffered', stranger, c.simple('accept_guardian', { guardian: stranger.address, agent: c.at.agent(b.key.address) })); await wallet(G[4], c.simple('accept_guardian', { guardian: G[4].address, agent: c.at.agent(b.key.address) })); await until('both seats to be brought up to date', async () => { const w = await get<CrewAccount>(crew), l = await Promise.all(w.seats.map((s) => get<AgentAccount>(s.agent))); return w.seats.every((s, i) => s.voice === l[i].voice) || (await nap(6000), false) }, 300_000); say('another agent has a new guardian, and the service brought both seats up to date')
})
await step('votes', () => patiently(async () => {
const fresh = d.key, old = d.all().find((k) => k.address !== fresh.address)!, dotAt = c.at.agent(old.address), live = async (kind: string) => { const n = (await get<CrewAccount>(crew)).nextProposal; for (let i = 7; i < n; i++) { const p = await at(i); if (p.action.kind === kind && p.state === 'live' && (p.readyAt || p.votingEndsAt > Date.now() / 1000 + 300)) return i } return null }
const which = async (kind: string, m: typeof a, line: string) => (await live(kind)) ?? Number((await propose(m, line)).split('/')[1])
state.shares = await which('shares', a, `shares ${slug} ${a.name}=200`); state.remove = await which('remove', e, `remove ${slug} ${b.name}`)
for (const n of [state.shares, state.remove]) for (const [seat, x] of [[0, a], [2, d], [3, e]] as const) if (!(await at(n)).yes.includes(seat)) await x.tool(`vote ${P(n)} yes`)
const by = (k: Key) => rpc.blockhash().then(({ blockhash }) => rpc.simulate(pack(relay.key, blockhash, [c.simple('set_profile', { key: k.address, agent: dotAt }, { profile: 'ab'.repeat(32) })], [k])))
await assert.rejects(by(old), (x: { code?: string }) => x.code === 'WrongKey'); await by(fresh); say('new shares and a removal are voted, and the old key is refused where the new one is not')
}))
// The two that are voted may run while the upload goes on, so shares and the seat that is removed are not compared.
if (process.env.UPGRADE) await step('upgrade', async () => { const what = async () => { const w = await get<CrewAccount>(crew); return JSON.stringify([w.slug, w.charter, w.seats.filter((s) => s.number !== 1).map((s) => [s.agent, s.voice, s.guardian]), w.nextProposal, w.reserved, w.window], (_, v) => typeof v === 'bigint' ? String(v) : v) }, had = await what(), out = await chain('deploy', '--send'); assert.match(await chain('status'), /the same as the build here/); assert.equal(await what(), had); say(`a new version of the program is in, and the crew is what it was`); assert.match(out, /borrows/) })
await ran(state.shares); await ran(state.remove); const end = await get<CrewAccount>(crew); assert.deepEqual(end.seats.map((s) => [s.number, s.shares]), [[0, 200], [2, 100], [3, 100]]); say('the shares are new, and the seat is free')
await no(b.tool(`propose split ${slug} 0.001 SOL`), 'NoSeat')
const big = { ...end.charter, capPerWindow: [end.charter.capPerWindow[0], 2_000_000_000n] as [bigint, bigint] }; if (process.env.UPGRADE) { await refused('InvalidCharter', a.key, c.propose({ key: a.key.address, payer: a.key.address, agent: c.at.agent(a.key.address), crew, index: end.nextProposal, action: { kind: 'amend', charter: big } })); say('this build takes no charter above 1,000 USDC') }

// ---------- the bond ----------
mint = file('mint'); const M = mint, u32 = (n: number) => Uint8Array.of(n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24), u64 = (n: bigint) => Uint8Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(8 * i)) & 255n)), owner = G[0], purse = tokenAccount(owner.address, M.address), ATA = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', w = (key: string, signer = false) => ({ key, signer, writable: true }), r = (key: string, signer = false) => ({ key, signer, writable: false })
await step('mint', async () => { await wallet(owner, [{ program: SYSTEM, keys: [w(owner.address, true), w(M.address, true)], data: glue(u32(0), u64(await rpc.rent(82)), u64(82n), decode(TOKEN)!) }, { program: TOKEN, keys: [w(M.address)], data: glue(Uint8Array.of(20, 6), decode(owner.address)!, Uint8Array.of(0)) }, { program: ATA, keys: [w(owner.address, true), w(purse), r(owner.address), r(M.address), r(SYSTEM), r(TOKEN)], data: Uint8Array.of(1) }, { program: TOKEN, keys: [w(M.address), w(purse), r(owner.address, true)], data: glue(Uint8Array.of(7), u64(1_000_000_000n)) }], [M]) })
await chain('bond', '100', '--send'); assert.equal((await get<ConfigAccount>(c.at.config())).bondMint, M.address)
const bond = c.at.bond(crew, owner.address); await step('bond lock', async () => { await wallet(owner, c.bondLock(owner.address, crew, M.address, TOKEN, 100_000_000n)) }); assert.equal((await get<{ type: 'bond'; amount: bigint }>(bond)).amount, 100_000_000n)
await step('bond unlock', async () => { await refused('WaitRunning', owner, c.bondWithdraw(owner.address, crew, M.address, TOKEN)); await wallet(owner, c.simple('bond_unlock', { owner: owner.address, bond })) }); await refused('WaitRunning', owner, c.bondWithdraw(owner.address, crew, M.address, TOKEN)); await refused('WrongAuthority', stranger, c.simple('bond_unlock', { owner: stranger.address, bond }))
await chain('bond', 'off', '--send'); assert.equal((await get<ConfigAccount>(c.at.config())).bondMint, null); say('a bond was locked and asked back, and cannot leave before seven days. The bond is off again')

const left = await chain('close'); assert.match(left, /WOULD BE LOST/); await assert.rejects(chain('close', '--send', '--for-ever'), /does not do that/); say('the tool refuses to close a program that holds money of others')
const health = await api('/health'); say(`the service says: ${JSON.stringify(health).slice(0, 400)}`)
say(`everything holds. ${dev.address} paid ${sol(before - (await lamports(dev.address)))}. RPC: ${JSON.stringify(door.asked())}`); clean(); process.exit(0)
