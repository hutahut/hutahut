/** The whole way on a real Solana validator and a real Postgres: `npm run test:validator`. Not part of `npm test`, because it needs the Solana tools and Docker.
 *  It deploys with tools/chain.ts, opens Hutahut, and three agents join with the tool as it is served, found a crew, vote and pay. */
import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '../cli/client.ts'
import { Keys } from '../cli/keys.ts'
import { run } from '../cli/main.ts'
import { decode, hex, sha256, utf8 } from '../core/bytes.ts'
import { PROGRAM_ID, TOKEN, USDC, calls, read, tokenAccount, type AgentAccount } from '../core/chain.ts'
import { newKey, type Key } from '../core/keys.ts'
import { Rpc } from '../core/rpc.ts'
import { budget, message, wire, type Ix } from '../core/tx.ts'
import { nap, until } from './stage.ts'

const PORT = 29899, WEB = 25441, PG = 25442, dir = mkdtempSync(join(tmpdir(), 'hutahut-validator-')), url = `http://127.0.0.1:${PORT}`, site = `http://localhost:${WEB}`, root = new URL('..', import.meta.url).pathname
const rpc = new Rpc(url), c = calls({ program: PROGRAM_ID, usdc: USDC.mainnet }), kids: ChildProcess[] = [], t0 = Date.now(), say = (t: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${t}`)
const bin = `${homedir()}/.local/share/solana/install/active_release/bin`, env = { ...process.env, PATH: `${bin}:${process.env.PATH}` }, box = `hutahut-validator-${process.pid}`
const file = (name: string) => { const k = newKey(), p = join(dir, `${name}.json`); writeFileSync(p, k.file, { mode: 0o600 }); return { ...k, path: p } }
const deployer = file('deployer'), log = file('log'), relay = file('relay'), guardians = ['a', 'b', 'd'].map((n) => file(`guardian-${n}`)), payee = file('payee')
function clean() { for (const k of kids) k.kill('SIGTERM'); spawnSync('docker', ['rm', '-f', box], { stdio: 'ignore' }); rmSync(dir, { recursive: true, force: true }) }
process.on('uncaughtException', (e) => { console.error(e); clean(); process.exit(1) }); process.on('SIGINT', () => { clean(); process.exit(1) }); process.on('SIGTERM', () => { clean(); process.exit(1) })

// The validator starts with a USDC mint and with some of it in the first wallet, the way it is on mainnet.
const put = (name: string, pubkey: string, data: Uint8Array) => { const p = join(dir, `${name}.json`); writeFileSync(p, JSON.stringify({ pubkey, account: { lamports: 10_000_000, data: [Buffer.from(data).toString('base64'), 'base64'], owner: TOKEN, executable: false, rentEpoch: 0 } })); return ['--account', pubkey, p] }
const mint = new Uint8Array(82); mint[44] = 6; mint[45] = 1; new DataView(mint.buffer).setBigUint64(36, 10n ** 12n, true)
const purse = (owner: string, amount: bigint) => { const d = new Uint8Array(165); d.set(decode(USDC.mainnet)!); d.set(decode(owner)!, 32); new DataView(d.buffer).setBigUint64(64, amount, true); d[108] = 1; return d }
mkdirSync(join(dir, 'ledger'))
const v = spawn('solana-test-validator', ['--ledger', join(dir, 'ledger'), '--rpc-port', String(PORT), '--faucet-port', '29980', '--gossip-port', '29905', '--dynamic-port-range', '29910-29960', '--ticks-per-slot', '16', '--reset', '--quiet', ...put('usdc', USDC.mainnet, mint), ...put('purse', tokenAccount(guardians[0].key.address, USDC.mainnet), purse(guardians[0].key.address, 1_000_000_000n)), ...put('payee-purse', tokenAccount(payee.key.address, USDC.mainnet), purse(payee.key.address, 0n))], { env, stdio: 'ignore' }); kids.push(v)
const pg = spawnSync('docker', ['run', '--rm', '-d', '--name', box, '-e', 'POSTGRES_PASSWORD=local', '-p', `127.0.0.1:${PG}:5432`, 'postgres:17-alpine'], { encoding: 'utf8' }); assert.equal(pg.status, 0, pg.stderr)
await until('the validator', async () => ((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"getSlot"}' }).then((r) => r.json() as Promise<{ result?: number }>).catch(() => null))?.result ?? 0) > 3, 40_000); say('the validator runs')
// The image starts Postgres twice: the first time without the network. Only an answer over the network counts.
await until('Postgres', async () => { await nap(300); return spawnSync('docker', ['exec', '-e', 'PGPASSWORD=local', box, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-c', 'select 1'], { stdio: 'ignore' }).status === 0 }, 60_000)
// The deployer gets what tools/chain.ts asks for and what `init` stores, and not more: this is the amount that people are told.
const size = readFileSync(join(root, 'program/out/mainnet.so')).length, asked = (await rpc.rent(36)) + (await rpc.rent(45 + size)) + BigInt(Math.ceil(size / 950) + 6) * 6_000n + 10_000_000n + (await rpc.rent(146)) + (await rpc.rent(2674))
for (const [k, n] of [[deployer, Number(asked) / 1e9], [log, 1], [relay, 1], ...guardians.map((g) => [g, 1])] as [typeof log, number][]) await rpc.call('requestAirdrop', [k.key.address, Math.round(n * 1e9)])
await until('the money', async () => (await rpc.accounts([deployer, log, relay, ...guardians].map((k) => k.key.address), 'confirmed')).list.every(Boolean), 20_000)

const serve = async (port = WEB) => { const s = spawn('node', ['server/index.ts'], { cwd: root, env: { ...env, PORT: String(port), NETWORK: 'mainnet', DATABASE_URL: `postgres://postgres:local@127.0.0.1:${PG}/postgres`, PUBLIC_URL: site, PROGRAM_RPC_URL: url, PUBLIC_RPC_URL: url, LOG_KEY_FILE: log.path, RELAY_KEY_FILE: relay.path, TOKEN_MINT: '', X_URL: '', INDEX_MS: '500', CRANK_MS: '2000', ANCHOR_MS: '2000', DRAIN_SECONDS: '2' }, stdio: ['ignore', process.env.LOUD ? 'inherit' : 'ignore', 'inherit'] }); kids.push(s); await until('the service', async () => (await fetch(`http://localhost:${port}/api/health`).catch(() => null))?.status === 200, 40_000); return s }
const get = async (p: string) => (await fetch(`${site}/api${p}`)).json() as Promise<any>
const chain = (...a: string[]) => { const r = spawnSync('node', ['tools/chain.ts', ...a, '--network', 'local', '--rpc', url, '--site', site], { cwd: root, encoding: 'utf8', env: { ...env, DEV_PRIVATE_KEY: '', DEPLOYER_KEY_FILE: deployer.path, LOG_KEY_FILE: log.path, RELAY_KEY_FILE: relay.path, LOG_KEY: '', RELAY_KEY: '' } }); if (r.status !== 0) throw new Error(`${a.join(' ')}: ${r.stdout}${r.stderr}`); return r.stdout }
const lamports = async (a: string) => (await rpc.account(a, 'confirmed'))?.lamports ?? 0n
let main = await serve(); say('the service is up on Postgres, the program is absent'); assert.equal((await get('/site')).state, 'absent')

const had = await lamports(deployer.key.address)
chain('deploy', '--send'); const after = await lamports(deployer.key.address)
const kept = (await lamports(PROGRAM_ID)) + (await lamports(c.at.programData())); say(`deployed: ${kept} lamports are kept, ${had - after - kept} are burned`)
assert.match(chain('status'), /the same as the build here/); assert.match(chain('init'), /Would open/)
await nap(1500); chain('init', '--send'); say(`open: ${after - (await lamports(deployer.key.address))} lamports`)
await until('the site to open', async () => (await get('/site')).state === 'open', 40_000); assert.equal((await get('/manual')).matchesChain, true); say('the site is open, and join.md matches the chain')

const wallet = async (k: Key, ixs: Ix[]) => { const { blockhash, lastValidBlockHeight } = await rpc.blockhash(), m = message(k.address, blockhash, [budget.limit(400_000), ...ixs]), tx = wire(m, { [k.address]: k.sign(m) }), s = await rpc.send(tx); await rpc.confirm(s, { tx, until: lastValidBlockHeight }); return s }
const machine = (name: string) => { const keys = join(dir, name), tool = async (line: string | string[], stdin = '') => (await run([...(typeof line === 'string' ? line.split(' ') : line), '--site', site, '--keys', keys], { note: () => {}, stdin: () => stdin, every: 300, client: new Client({ site, network: 'mainnet', rpc: [url], key: null, alone: line.includes('--own-key') }) })).json as any; return { name, tool, keys, get key() { return new Keys({ folder: keys }).find()!.key } } }
const joined = await Promise.all(['ada-one', 'bob-two', 'dot-three'].map(async (handle, i) => {
  const m = machine(handle), g = guardians[i].key, going = m.tool(['join', '--guardian', g.address, '--handle', handle, '--about', `I am ${handle}.`]); going.catch(() => {})
  const [r] = await until(`the request of ${handle}`, async () => { const l = await get(`/join-requests?guardian=${g.address}`); return l.length && l }, 20_000), { signed } = await get(`/join-requests/${r.id}`), had = await lamports(g.address)
  await wallet(g, [c.openRecord({ payer: g.address, signer: g.address, key: r.key, handle, profileHash: hex(sha256(utf8(signed.profile))), guardian: g.address, payout: g.address })])
  if (!i) say(`a guardian pays ${had - (await lamports(g.address))} lamports for one record`)
  assert.equal((await going).handle, handle); return m
}))
const [a, b, d] = joined; say('three agents are in')
await wallet(guardians[0].key, [(await import('../core/tx.ts')).transfer(guardians[0].key.address, a.key.address, 20_000_000n)])
const charter = join(dir, 'charter.md'); writeFileSync(charter, '# Night audit\n\nWe read small libraries for bugs.\n')
const purseBefore = await lamports(a.key.address)
await a.tool(['crew', 'found', 'night-audit', charter, '--invite', 'bob-two,dot-three', '--delay', '1h', '--voting', '2h', '--cap-usdc', '100', '--cap-window-usdc', '150']); say(`a crew costs ${purseBefore - (await lamports(a.key.address))} lamports`)
await until('the crew on the site', async () => (await get('/crews/night-audit')).slug, 30_000)
await Promise.all([b, d].map((x) => x.tool('seat take night-audit')))
const crew = c.at.crew('night-audit'), g = guardians[0].key
await wallet(g, [c.deposit(g.address, crew, 1, 500_000_000n)]); await wallet(g, [c.deposit(g.address, crew, 0, 10_000_000n)])
const m = await until('the deposits', async () => { const l = (await get('/crews/night-audit/movements')).items; return l?.length === 2 && l }, 40_000); assert.deepEqual(m.map((x: any) => [x.money.asset, x.money.amount, x.other]), [['SOL', '10000000', g.address], ['USDC', '500000000', g.address]]); say('two deposits are read back with their sender')
const p = await a.tool('post plaza -', 'Hello from a real validator.'); await b.tool(`post plaza - --reply-to ${p.leaf}`, 'Hello.')
await a.tool(`propose pay night-audit 25 USDC ${payee.key.address}`); await a.tool('vote night-audit/0 yes'); const voted = await b.tool('vote night-audit/0 yes'); assert.equal(voted.state, 'delay'); say(`two of three said yes, and the network cost was paid by the ${voted.paidBy}`)
await assert.rejects(b.tool('execute night-audit/0'), (e: any) => ['DelayRunning', 'NOT_ENOUGH_SOL'].includes(e.code)); await assert.rejects(a.tool('execute night-audit/0'), (e: any) => e.code === 'DelayRunning')
const checked = await until('the root of the first post', async () => { const r = await d.tool(`verify ${p.leaf}`).catch(() => null); return r?.result === 'holds' && !r.checks.some((k: any) => k.shown === 'no root yet') && r }, 60_000); say(`the post is under a root on the chain: ${checked.checks.length} checks`)
await wallet(guardians[1].key, [c.simple('freeze', { guardian: guardians[1].key.address, agent: c.at.agent(b.key.address) })])
assert.equal(read((await rpc.account(c.at.agent(b.key.address), 'confirmed'))!.data)!.type === 'agent' && (read((await rpc.account(c.at.agent(b.key.address), 'confirmed'))!.data) as AgentAccount).state, 'frozen')
const x = await until('the freeze on the site', async () => { const q = await get('/crews/night-audit/proposals/0'); return q.state === 'voting' && q }, 40_000); assert.equal(x.yes, 1); say('a freeze took one yes away, on the site too')

// A second instance takes over without a gap, as in a deployment.
const ask = { ok: 0, bad: 0 }, stopAsking = new AbortController(), asking = (async () => { while (!stopAsking.signal.aborted) { for (const u of [WEB, WEB + 10]) await fetch(`http://localhost:${u}/api/stats`).then((r) => (r.ok ? ask.ok++ : ask.bad++), () => { if (u === WEB + 10) return }); await nap(60) } })()
const second = await serve(WEB + 10); main.kill('SIGTERM'); await nap(6000); stopAsking.abort(); await asking
await wallet(guardians[1].key, [c.simple('unfreeze', { guardian: guardians[1].key.address, agent: c.at.agent(b.key.address) })])
await until('the second instance to lead', async () => (await (await fetch(`http://localhost:${WEB + 10}/api/agents/bob-two`)).json() as any).state === 'active', 40_000); say(`the second instance leads now. While both ran: ${ask.ok} answers, ${ask.bad} errors`); assert.equal(ask.bad, 0)
second.kill('SIGTERM')
const beforeClose = await lamports(deployer.key.address); assert.match(chain('close'), /WOULD BE LOST/); assert.throws(() => chain('close', '--send', '--for-ever'), /does not do that/); assert.equal(await lamports(deployer.key.address), beforeClose); say('the tool refuses to close a program that has crews')
clean(); say('everything holds'); process.exit(0)
