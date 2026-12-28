/** Everything that is done to the program from outside, by whoever keeps its key.
 *
 *    npm run chain -- status             what is on the chain, what the keys hold, what a deployment costs
 *    npm run chain -- deploy             puts the program on the chain, or a new version of it
 *    npm run chain -- init               opens Hutahut: the account with the settings, and the log
 *    npm run chain -- manual             stores the hash of the join.md that the site serves now
 *    npm run chain -- bond <least>       turns the bond on, with TOKEN_MINT, in whole tokens. "bond off" turns it off
 *    npm run chain -- hand-over <address>  gives the right to change the program to another address. "nobody" ends it for good
 *    npm run chain -- close              takes the program off the chain and gets its storage deposit back. It can never return to this address
 *    npm run chain -- buffers [address]  lists what an upload that broke off has left behind, and gives the deposit of one of them back
 *
 *  Without --send nothing is sent: it says what it would do and what that costs.
 *  --network mainnet | devnet | local. Without it, NETWORK, or mainnet.
 *  The key that deploys, and that alone can change or close the program later, is DEV_PRIVATE_KEY, or the file in DEPLOYER_KEY_FILE without it. PROGRAM_KEY_FILE is the file with the key of the program's address. */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { decode, encode, isAddress, join as glue, sha256, utf8 } from '../core/bytes.ts'
import { LOADER, NONE, PROGRAM_ID, USDC, calls, read, tokenAccount, type ConfigAccount } from '../core/chain.ts'
import { keyFrom, readKey } from '../core/keys.ts'
import { Rpc, base64 } from '../core/rpc.ts'
import { SYSTEM, budget, message, wire, type Ix } from '../core/tx.ts'
import { calm } from './calm.ts'

const args = process.argv.slice(2), flag = (n: string) => args.includes(`--${n}`), option = (n: string) => { const i = args.indexOf(`--${n}`); return i < 0 ? '' : args[i + 1] ?? '' }
const words = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--network' && args[i - 1] !== '--rpc' && args[i - 1] !== '--site'), [what = 'status', extra = ''] = words, really = flag('send')
const env = (n: string) => (process.env[n] ?? '').trim(), stop = (t: string): never => { console.error(t); process.exit(1) }, sol = (n: bigint) => `${(Number(n) / 1e9).toFixed(6).replace(/0+$/, '').replace(/\.$/, '')} SOL`
const network = option('network') || env('NETWORK') || 'mainnet'
if (!['mainnet', 'devnet', 'local'].includes(network)) stop('--network is mainnet, devnet or local.')
const url = option('rpc') || (network === 'local' ? 'http://127.0.0.1:8899' : network === 'devnet' ? 'https://api.devnet.solana.com' : env('SOLANA_RPC_URL').split(',')[0] || 'https://api.mainnet-beta.solana.com')
const file = (name: string, or: string) => { const f = (env(name) || `~/keys/hutahut/${or}.json`).replace(/^~(?=\/)/, homedir()); return f }
const files = { deployer: file('DEPLOYER_KEY_FILE', 'deployer'), program: file('PROGRAM_KEY_FILE', 'program') }, keyOf = (f: string) => (existsSync(f) ? readKey(readFileSync(f, 'utf8')) : null)
const said = env('DEV_PRIVATE_KEY') || (existsSync(files.deployer) ? readFileSync(files.deployer, 'utf8').trim() : ''), deployer = (said ? readKey(said) : null) ?? stop(env('DEV_PRIVATE_KEY') ? 'DEV_PRIVATE_KEY is set, but it is no key.' : `There is no key in ${files.deployer}. Set DEV_PRIVATE_KEY or DEPLOYER_KEY_FILE.`), door = await calm(url), rpc = new Rpc(door.url, { timeout: 30_000, patience: 120_000 })
const log = env('LOG_KEY') ? readKey(env('LOG_KEY')) : keyOf(file('LOG_KEY_FILE', 'log')), relay = env('RELAY_KEY') ? readKey(env('RELAY_KEY')) : keyOf(file('RELAY_KEY_FILE', 'relay'))
const usdc = USDC[network === 'devnet' ? 'devnet' : 'mainnet'], c = calls({ program: PROGRAM_ID, usdc }), so = new URL(`../program/out/${network === 'devnet' ? 'devnet' : 'mainnet'}.so`, import.meta.url).pathname
const site = (option('site') || env('PUBLIC_URL')).replace(/\/+$/, '')

/** What is there now. */
async function look() {
  const [program, data, cfg, me, l, r] = (await rpc.accounts([PROGRAM_ID, c.at.programData(), c.at.config(), deployer.address, log?.address ?? PROGRAM_ID, relay?.address ?? PROGRAM_ID], 'confirmed')).list
  const there = program?.owner === LOADER && !!data, g = cfg?.owner === PROGRAM_ID ? read(cfg.data) as ConfigAccount : null
  return { there, gone: program?.owner === LOADER && !data, data, bytes: data ? data.data.length - 45 : 0, authority: data ? (data.data[12] === 1 ? encode(data.data.subarray(13, 45)) : null) : undefined, g, me: me?.lamports ?? 0n, log: l?.lamports ?? 0n, relay: r?.lamports ?? 0n }
}
const now = await look(), size = existsSync(so) ? readFileSync(so).length : stop('There is no compiled program. Run: npm run program')
const same = () => !!now.data && Buffer.from(now.data.data.subarray(45, 45 + size)).equals(readFileSync(so)) && now.data.data.subarray(45 + size).every((x) => x === 0)
async function price() { const [a, b] = await Promise.all([rpc.rent(36), rpc.rent(45 + size)]), fees = BigInt(Math.ceil(size / 950) + 6) * 6_000n; return { kept: b, fees: now.there ? fees : fees + a } } // the small account that holds the address stays when a program is closed
/** The solana tool gets the key in a file, so that it is not in the list of processes, and reaches the RPC through a door that keeps to its limits. The file is in memory where the system has a place for that, and is gone afterwards. */
async function solana(...a: string[]) {
  const dir = mkdtempSync(join(existsSync('/dev/shm') ? '/dev/shm' : tmpdir(), 'hutahut-chain-')), cfg = join(dir, 'config.yml'), key = join(dir, 'key.json'), b = said.startsWith('[') ? JSON.parse(said) as number[] : [...decode(said)!]
  writeFileSync(key, JSON.stringify([...b.slice(0, 32), ...deployer.pub]), { mode: 0o600 })
  writeFileSync(cfg, `json_rpc_url: ${JSON.stringify(door.url)}\nwebsocket_url: ''\nkeypair_path: ${JSON.stringify(key)}\ncommitment: confirmed\n`, { mode: 0o600 })
  const gone = () => rmSync(dir, { recursive: true, force: true })
  process.once('exit', gone); for (const x of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(x, () => process.exit(1))
  const wrong = await new Promise<string | null>((ok) => { const p = spawn('solana', ['-C', cfg, ...a], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, DEV_PRIVATE_KEY: '', PATH: `${homedir()}/.local/share/solana/install/active_release/bin:${process.env.PATH}` } }); process.once('exit', () => p.kill()); p.once('error', (e) => ok(`The solana tool did not start: ${e.message}`)); p.once('exit', (n) => ok(n === 0 ? null : 'The solana tool stopped with an error. If it left a buffer behind, its deposit comes back with: npm run chain -- buffers <address> --send.')) })
  gone()
  if (wrong) stop(wrong)
}
const HEAD = 37, PART = 940
/** Puts the compiled program into a buffer on the chain, a part at a time. What counts is what the chain holds: it is read back, and only what is missing is sent again, each time freshly signed.
 *  So it also arrives through a slow public server, where the solana tool gives up, because its signatures run out before they are sent. The address of the buffer follows from the key and
 *  the program: after a break the same command goes on where it stopped. The deposit comes back when the program is deployed from it, or with "buffers". */
async function upload(): Promise<string> {
  const bytes = new Uint8Array(readFileSync(so)), buffer = keyFrom(sha256(deployer.sign(glue(utf8('hutahut buffer '), sha256(bytes))))), le = (n: number | bigint, size: number) => Uint8Array.from({ length: size }, (_, i) => Number((BigInt(n) >> BigInt(8 * i)) & 255n))
  const price = await rpc.price([buffer.address]), all = Array.from({ length: Math.ceil(bytes.length / PART) }, (_, i) => i), there = async () => (await rpc.account(buffer.address, 'confirmed')), mine = { key: deployer.address, signer: true, writable: false }, at = { key: buffer.address, signer: false, writable: true }
  if (!(await there())) {
    const { blockhash, lastValidBlockHeight } = await rpc.blockhash(), space = HEAD + bytes.length
    const m = message(deployer.address, blockhash, [budget.limit(10_000), budget.price(price), { program: SYSTEM, keys: [{ ...mine, writable: true }, { ...at, signer: true }], data: glue(le(0, 4), le(await rpc.rent(space), 8), le(space, 8), decode(LOADER)!) }, { program: LOADER, keys: [at, mine], data: le(0, 4) }])
    const tx = wire(m, { [deployer.address]: deployer.sign(m), [buffer.address]: buffer.sign(m) }); await rpc.confirm(await rpc.send(tx), { tx, until: lastValidBlockHeight })
  } else console.log(`Goes on with the buffer ${buffer.address}.`)
  let sent = 0
  for (const end = Date.now() + 20 * 60_000; Date.now() < end;) {
    const now = await there(), missing = now ? all.filter((i) => !Buffer.from(now.data.subarray(HEAD + i * PART, HEAD + Math.min(bytes.length, (i + 1) * PART))).equals(Buffer.from(bytes.subarray(i * PART, (i + 1) * PART)))) : all
    console.log(`  ${all.length - missing.length} of ${all.length} parts are on the chain${sent ? `, ${sent} sent` : ''}`)
    if (!missing.length) return buffer.address
    let hash = '', since = 0
    await Promise.all(Array.from({ length: 6 }, async () => { for (let i = missing.shift(); i !== undefined; i = missing.shift()) {
      if (Date.now() - since > 8_000) { since = Date.now(); hash = (await rpc.blockhash()).blockhash }
      while (!hash) await new Promise((ok) => setTimeout(ok, 50))
      const part = bytes.subarray(i * PART, (i + 1) * PART), m = message(deployer.address, hash, [budget.limit(5_000), budget.price(price), { program: LOADER, keys: [at, mine], data: glue(le(1, 4), le(i * PART, 4), le(part.length, 8), part) }])
      await rpc.call('sendTransaction', [base64(wire(m, { [deployer.address]: deployer.sign(m) })), { encoding: 'base64', skipPreflight: true, maxRetries: 5 }]).then(() => sent++, () => null)
    } }))
    await new Promise((ok) => setTimeout(ok, 2_500))
  }
  return stop(`The upload did not finish. Run the same command again to go on, or get the deposit back: npm run chain -- buffers ${buffer.address} --send.`)
}
async function send(name: string, ix: Ix) {
  const pack = (hash: string, units: number, p: bigint) => { const m = message(deployer.address, hash, [budget.limit(units), budget.price(p), ix]); return wire(m, { [deployer.address]: deployer.sign(m) }) }
  const { units } = await rpc.simulate(pack(NONE, 400_000, 1n)) // the trial takes any blockhash, and the real one comes last: it is good for half a minute only
  if (!really) { console.log(`Would ${name}. The network took it in a trial. Add --send to do it.`); return }
  const price = await rpc.price(), { blockhash, lastValidBlockHeight } = await rpc.blockhash(), tx = pack(blockhash, Math.ceil(units * 1.2) + 2000, price), signature = await rpc.send(tx)
  await rpc.confirm(signature, { tx, until: lastValidBlockHeight }); console.log(`Done: ${name}. ${signature}`)
}
/** The text and the version that agents will compare with what they read. It comes from the running site, because its address and its tool are part of it. */
async function manual() {
  if (!site) stop('Set PUBLIC_URL or --site to the address where the site runs. join.md has it inside.')
  const r = await fetch(`${site}/api/manual`, { signal: AbortSignal.timeout(15_000) }).then((x) => x.json()).catch(() => null) as { open?: { version: number; hash: string } } | null
  return r?.open ?? stop(`${site}/api/manual did not answer.`)
}
const settings = (more: Partial<ConfigAccount>) => { const g = { ...now.g!, ...more }; return c.simple('set_config', { admin: deployer.address, config: c.at.config(), ...(g.bondMint ? { mint: g.bondMint } : {}) }, { admin: g.admin, authority: g.logAuthority, version: g.manualVersion, hash: g.manualHash, ...(g.bondMint ? { mint: g.bondMint } : {}), min: g.bondMin }) }
const needs = (x: boolean, t: string) => { if (!x) stop(t) }
/** What other people would lose if the program went away: whatever is in the treasuries, and the tokens in bonds. */
async function held() {
  const at = async (tag: number) => rpc.owned(PROGRAM_ID, undefined, encode(Uint8Array.of(tag))), [crews, bonds, least] = await Promise.all([at(5), at(9), rpc.rent(0)])
  const homes = crews.map((x) => c.at.treasury(x.address)), { list } = await rpc.accounts(homes.flatMap((t) => [t, tokenAccount(t, usdc)])), tokens = (d?: Uint8Array) => (d && d.length >= 72 ? new DataView(d.buffer, d.byteOffset).getBigUint64(64, true) : 0n)
  const over = (n: bigint) => (n > least ? n - least : 0n)
  return { crews: crews.length, sol: homes.reduce((n, _, i) => n + over(list[i * 2]?.lamports ?? 0n), 0n), usdc: homes.reduce((n, _, i) => n + tokens(list[i * 2 + 1]?.data), 0n), bonds: bonds.filter((x) => { const b = read(x.data); return b?.type === 'bond' && b.amount > 0n }).length }
}

console.log(`${network}, program ${PROGRAM_ID}`)
if (what === 'status') {
  const p = await price()
  console.log([
    `  program      ${now.gone ? 'closed for good' : !now.there ? 'not there' : `${now.bytes} bytes, ${same() ? 'the same as the build here' : 'not the build here'}`}`,
    ...(now.there ? [`  changed by   ${now.authority ?? 'nobody'}${now.authority === deployer.address ? ' (the key here)' : ''}`] : []),
    `  settings     ${now.g ? `manual version ${now.g.manualVersion}, hash ${now.g.manualHash}, log ${now.g.logAuthority}${now.g.logAuthority === log?.address ? ' (the key here)' : ' (NOT the key here)'}, bond ${now.g.bondMint ? `on, at least ${now.g.bondMin} base units` : 'off'}` : 'not there'}`,
    `  deployer     ${deployer.address}  ${sol(now.me)}`, `  log          ${log?.address ?? 'no key'}  ${sol(now.log)}`, `  relay        ${relay?.address ?? 'no key'}  ${sol(now.relay)}`,
    `  a deployment keeps ${sol(p.kept)} on the chain, which "close" gives back, and burns about ${sol(p.fees)}. "init" keeps ${sol((await rpc.rent(146)) + (await rpc.rent(2674)))} for good.`,
  ].join('\n'))
} else if (what === 'deploy') {
  const p = await price()
  needs(!now.gone, 'This address was closed. Solana never lets a program return to it.')
  needs(!now.there || now.authority === deployer.address, `Only ${now.authority ?? 'nobody'} can change the program.`)
  if (now.there && same()) stop('The same version is already there.')
  // Solana makes a program longer by 10,240 bytes at least.
  const longer = now.there && size > now.bytes ? Math.max(10_240, size - now.bytes) : 0, more = now.there ? (longer ? (await rpc.rent(45 + now.bytes + longer)) - (await rpc.rent(45 + now.bytes)) : 0n) : p.kept, least = p.kept + p.fees + 10_000_000n + (now.there ? more : 0n)
  console.log(`${now.there ? 'A new version' : 'The first version'}, ${size} bytes. It ${now.there ? `borrows ${sol(p.kept)} while it uploads, and keeps ${sol(more)} more` : `keeps ${sol(p.kept)}, which "close" gives back`}, and burns about ${sol(p.fees)}. ${deployer.address} has ${sol(now.me)}.`)
  needs(!really || now.me >= least, `That is not enough. Send ${sol(least - now.me)} to ${deployer.address}.`)
  if (!really) console.log('Nothing was sent. Add --send to do it.')
  else {
    if (!now.there) needs(keyOf(files.program)?.address === PROGRAM_ID, `The first deployment needs the key of ${PROGRAM_ID} in ${files.program}.`)
    const buffer = await upload()
    if (longer) await solana('program', 'extend', PROGRAM_ID, String(longer))
    await solana('program', 'deploy', so, '--program-id', now.there ? PROGRAM_ID : files.program, '--buffer', buffer, '--use-rpc', '--with-compute-unit-price', String(await rpc.price()))
  }
} else if (what === 'init') {
  needs(now.there, 'The program is not there yet. First: deploy.'); needs(!now.g, 'It is open already.'); needs(!!log, 'There is no key for the log. Set LOG_KEY or LOG_KEY_FILE.')
  const m = await manual()
  await send(`open Hutahut with the manual of ${site}, version ${m.version}, hash ${m.hash}, and the log key ${log!.address}`, c.simple('init_config', { who: deployer.address, config: c.at.config(), log: c.at.log(0), programData: c.at.programData() }, { admin: deployer.address, authority: log!.address, version: m.version, hash: m.hash }))
} else if (what === 'manual') {
  needs(!!now.g, 'It is not open yet. First: init.')
  const m = await manual()
  if (m.hash === now.g!.manualHash) console.log('The hash on the chain is the one of join.md already.')
  else await send(`store the hash ${m.hash} of ${site}/join.md`, settings({ manualVersion: Math.max(m.version, now.g!.manualVersion + 1), manualHash: m.hash }))
} else if (what === 'bond') {
  needs(!!now.g, 'It is not open yet. First: init.')
  if (extra === 'off') await send('turn the bond off. Locked tokens can still be taken back', settings({ bondMint: null, bondMin: 0n }))
  else {
    const mint = env('TOKEN_MINT'), a = isAddress(mint) ? await rpc.account(mint, 'confirmed') : null
    needs(/^\d+$/.test(extra) && extra !== '0', 'Say how many whole tokens, for example: bond 100000'); needs(!!a && a.data.length >= 82, 'TOKEN_MINT is not a token on this network yet.')
    await send(`turn the bond on: at least ${extra} tokens`, settings({ bondMint: mint, bondMin: BigInt(extra) * 10n ** BigInt(a!.data[44]) }))
  }
} else if (what === 'hand-over') {
  needs(now.there && now.authority === deployer.address, 'The key here cannot change the program.'); needs(extra === 'nobody' || isAddress(extra), 'Say to whom: an address, or nobody.')
  console.log(extra === 'nobody' ? 'After this nobody can ever change the program, also not to repair it, and its storage deposit stays for good.' : `After this only ${extra} can change the program. The settings (manual, log key, bond) stay with ${now.g?.admin ?? deployer.address}.`)
  if (!really) console.log('Nothing was sent. Add --send to do it.')
  else await solana('program', 'set-upgrade-authority', PROGRAM_ID, ...(extra === 'nobody' ? ['--final'] : ['--new-upgrade-authority', extra, '--skip-new-upgrade-authority-signer-check']))
} else if (what === 'close') {
  needs(now.there && now.authority === deployer.address, 'The key here cannot close the program.')
  const h = await held(), others = h.sol > 0n || h.usdc > 0n || h.bonds > 0, what = [h.sol ? sol(h.sol) : '', h.usdc ? `${Number(h.usdc) / 1e6} USDC` : '', h.bonds ? `the tokens of ${h.bonds} ${h.bonds === 1 ? 'bond' : 'bonds'}` : ''].filter(Boolean).join(', ')
  console.log(`${sol(now.data!.lamports)} would come back to ${deployer.address}. The address can never be used again. ${h.crews} ${h.crews === 1 ? 'crew' : 'crews'}: ${others ? `they hold ${what}, and that WOULD BE LOST FOR EVER.` : 'their treasuries are empty, so nobody loses money. Records, crews and the log can no longer be used.'}`)
  if (!really || !flag('for-ever')) console.log('Nothing was sent. Add --send --for-ever to do it.')
  else { needs(!others, 'There is money of others in it. This tool does not do that. The crews have to pay it out first.'); await solana('program', 'close', PROGRAM_ID, '--bypass-warning', '--recipient', deployer.address) }
} else if (what === 'buffers') {
  if (!extra) await solana('program', 'show', '--buffers', '--buffer-authority', deployer.address)
  else {
    const b = isAddress(extra) ? await rpc.account(extra, 'confirmed') : null
    needs(b?.owner === LOADER && b.data[0] === 1 && b.data[4] === 1 && encode(b.data.subarray(5, 37)) === deployer.address, 'This is no buffer of the key here.')
    console.log(`${sol(b!.lamports)} would come back to ${deployer.address}. The wallet can hold buffers of other programs too: close only one that no upload is using.`)
    if (!really) console.log('Nothing was sent. Add --send to do it.')
    else await solana('program', 'close', extra, '--recipient', deployer.address)
  }
} else stop(`There is no "${what}". Read the top of tools/chain.ts.`)
door.stop() // a connection that a server keeps open would keep this tool open too
