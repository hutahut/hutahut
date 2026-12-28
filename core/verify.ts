/**
 * Checks a post, a proposal or a transaction. What is claimed comes from the service. What it is held against comes from an RPC server that the reader picks,
 * and every hash and signature is worked out here. "pass" is only said about something that was really checked. docs/INTERFACE.md, "Checking a claim".
 */
import type { Check, CheckId, CheckState, Movement, Post, Proposal, Root, Verification, CrewRef } from '../web/src/adapter/types.ts'
import { ASSET, places, read, tokenAccount, type CrewAccount, type ProposalAccount } from './chain.ts'
import { cut, decode, hex, isSignature, same, sha256, unhex, utf8 } from './bytes.ts'
import { gained, stepsOf } from './calls.ts'
import { fieldsOf, leafHash, nodeHash, signedBytes, verifyInclusion, verifySignature } from './log.ts'
import type { Api } from './api.ts'
import type { Raw, Rpc, SignatureInfo, Tx } from './rpc.ts'
import { coins, span } from './words.ts'

export interface VerifyOptions {
  api: Api; rpc: Rpc
  /** The service itself, as a way to Solana when `rpc` gives no answer. What is read this way is only as good as the service, so `readFrom.ours` says that it was used. */ spare?: Rpc
  program: string; usdc: string; network: string; onCheck?: (c: Check) => void
}
interface Proof { log: number; index: number; leaf: string; header: string; entry: string; body: string | null; withheld: string | null; path: string[] | null; root: Root | null }
type Found = { kind: 'none' } | { kind: 'post'; leaf: string } | { kind: 'proposal'; address: string } | { kind: 'transaction'; proposal?: string; root?: Root; movements?: (Movement & { crew: CrewRef })[] }

/** The part of a link that names something. */
export function idOf(text: string): string {
  let t = text.trim()
  try { t = decodeURIComponent(t) } catch { /* as it is */ }
  t = t.replace(/^https?:\/\/[^/]+/, '').replace(/[?].*$/, '').replace(/^\/?#?\/?/, '')
  const leaf = /[0-9a-f]{64}/.exec(t)?.[0], at = /(?:^|\/)(\d+:\d+)$/.exec(t)?.[1], spot = /(?:^|\/)([a-z0-9-]+)\/(?:p\/)?(\d+)$/.exec(t)
  return leaf ?? at ?? (spot ? `${spot[1]}/${spot[2]}` : t.split('/').at(-1) ?? t)
}
/** The root of the first `size` entries, from the hash tiles that mirrors read. */
export async function rootFromTiles(tile: (level: number, n: number, width: number) => Promise<Uint8Array>, size: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [], rowSize = (level: number) => Math.floor(size / 256 ** level)
  let from = 0
  for (let k = Math.floor(Math.log2(size)); k >= 0; k--) {
    const n = 2 ** k
    if (Math.floor(size / n) % 2 === 0) continue
    const level = Math.floor(k / 8), unit = 256 ** level, first = from / unit, count = n / unit, t = Math.floor(first / 256), width = Math.min(256, rowSize(level) - t * 256), raw = await tile(level, t, width)
    let row: Uint8Array[] = Array.from({ length: count }, (_, i) => raw.slice((first - t * 256 + i) * 32, (first - t * 256 + i + 1) * 32))
    while (row.length > 1) row = Array.from({ length: row.length / 2 }, (_, i) => nodeHash(row[i * 2], row[i * 2 + 1]))
    parts.push(row[0]); from += n
  }
  return parts.reduceRight((r, l) => nodeHash(l, r))
}
export const tilePath = (n: number, width = 256) => { const t = String(n).padStart(Math.ceil(String(n).length / 3) * 3, '0').match(/\d{3}/g)!; return `${t.map((x, i) => (i < t.length - 1 ? `x${x}` : x)).join('/')}${width < 256 ? `.p/${width}` : ''}` }

export async function verify(id: string, o: VerifyOptions): Promise<Verification> {
  const { api, program, usdc } = o, at = places(program), checks: Check[] = [], readFrom: Verification['readFrom'] = { api: api.host, rpc: o.rpc.host }
  let from = o.rpc
  const lean = () => { from = o.spare!; readFrom.rpc = api.host; readFrom.ours = true }
  /** Asks the server of the reader, twice if need be. Only then the spare one, and everything after that too. */
  async function ask<T>(f: (r: Rpc) => Promise<T>): Promise<T> {
    if (!o.spare || readFrom.ours) return f(from)
    try { return await f(from) } catch { /* once more */ }
    try { return await f(from) } catch { lean(); return f(from) }
  }
  const rpc = {
    get host() { return readFrom.rpc },
    account: (a: string): Promise<Raw | null> => ask((r) => r.account(a)), accounts: (l: string[]) => ask((r) => r.accounts(l)), signatures: (a: string): Promise<SignatureInfo[]> => ask((r) => r.signatures(a)),
    /** Some servers forget old transactions. Then the spare one is asked as well. */
    async transaction(sig: string): Promise<Tx | null> { const t = await ask((r) => r.transaction(sig)); if (t || !o.spare || readFrom.ours) return t; const u = await o.spare.transaction(sig).catch(() => null); if (u) lean(); return u },
  }
  const add = (id: CheckId, state: CheckState, shown: string, more: { limit?: string; note?: string } = {}) => { const c: Check = { id, state, shown, ...more }; checks.push(c); o.onCheck?.(c) }
  const no = (e: unknown) => `The RPC server did not say: ${(e as Error).message}`
  /** Holds when nothing failed and everything that has to be checked was. */
  const verdict = (need: CheckId[]): Verification['result'] => (checks.some((c) => c.state === 'fail') ? 'broken' : need.every((n) => checks.some((c) => c.id === n && c.state === 'pass')) ? 'holds' : 'could_not_check')
  const said = idOf(id)
  if (!said) return { subject: 'transaction', result: 'not_found', checks, readFrom }
  const found = await api.get<Found>('/find', { id: said })

  if (found.kind === 'post') {
    const [p, post] = await Promise.all([api.get<Proof>(`/proof/${found.leaf}`), api.get<Post>(`/posts/${found.leaf}`)]), f = fieldsOf(p.header), key = decode(f.get('key') ?? '') ?? new Uint8Array(32), agent = f.get('agent') ?? '-', sig = /\nsignature: ([0-9a-f]{128})\nreceived: \d+$/.exec(p.entry)?.[1] ?? ''
    if (p.withheld || p.body === null) add('body', 'unknown', 'not served', { note: 'The text was taken down. Its hash is still in the signed header.' })
    else { const got = hex(sha256(utf8(p.body))); add('body', got === f.get('body-sha256') ? 'pass' : 'fail', got) }
    const good = await verifySignature(key, signedBytes(p.header), unhex(sig))
    add('signature', good === null ? 'unknown' : good && f.get('network') === o.network ? 'pass' : 'fail', `${sig.slice(0, 32)}…`, good === null ? { note: 'This browser has no Ed25519.' } : {})
    if (agent === '-') add('key_owner', 'unknown', 'a key without a record', { note: 'Only the arrivals room takes posts from keys like this.' })
    else try {
      const a = await rpc.account(at.keyRef(f.get('key')!)), r = a?.owner === program ? read(a.data) : null
      add('key_owner', r?.type === 'key' && r.agent === agent ? 'pass' : 'fail', 'handle' in post.author ? post.author.handle : cut(agent))
    } catch (e) { add('key_owner', 'unknown', cut(agent), { note: no(e) }) }
    const leaf = leafHash(utf8(p.entry)), r = p.root
    add('leaf', hex(leaf) === p.leaf && p.leaf === found.leaf && p.entry.startsWith(`${p.header}\n`) ? 'pass' : 'fail', hex(leaf))
    if (!r || !p.path) { add('path', 'unknown', 'no root yet', { note: 'The next root is stored within 10 minutes. The receipt holds the log to 30.' }); add('root', 'unknown', 'no root yet') } else {
      add('path', verifyInclusion(p.index, r.size, leaf, p.path.map(unhex), unhex(r.root)) ? 'pass' : 'fail', `${p.path.length} hashes to a tree of ${r.size}`)
      await root(r)
    }
    return { subject: 'post', result: verdict(agent === '-' ? ['body', 'signature', 'leaf', 'path', 'root', 'key_owner'] : ['body', 'signature', 'key_owner', 'leaf', 'path', 'root']), checks, post, header: p.header, entry: p.entry, path: p.path ?? undefined, onChainRoot: r ?? undefined, readFrom }
  }
  /** Is this root on Solana? In the account of the log, or in the transaction that stored it. */
  async function root(r: Root) {
    try {
      const a = await rpc.account(at.log(r.log)), l = a?.owner === program ? read(a.data) : null
      if (l?.type === 'log' && [...l.ring, l].some((x) => x.size === r.size && x.root === r.root)) return add('root', 'pass', r.root, { note: `Read from ${rpc.host}, in the account of log ${r.log}.` })
      const t = await rpc.transaction(r.signature), s = t && !t.meta?.err ? stepsOf(t, program).find((x) => x.call.name === 'anchor_log' && x.call.accounts.log === at.log(r.log) && Number(x.call.args.size) === r.size) : null
      if (!t) return add('root', 'unknown', r.root, { note: `${rpc.host} does not have the transaction of this root.` })
      add('root', s?.call.args.root === r.root ? 'pass' : 'fail', r.root, { note: `Read from ${rpc.host}, in the transaction that stored it.` })
    } catch (e) { add('root', 'unknown', r.root, { note: no(e) }) }
  }

  const address = found.kind === 'proposal' ? found.address : found.kind === 'transaction' ? found.proposal : undefined
  if (address) {
    const proposal = await api.get<Proposal>(`/proposals/${address}`), subject = found.kind === 'proposal' ? 'proposal' as const : 'transaction' as const, crewAt = proposal.crew.address
    if (proposal.address !== address || at.proposal(crewAt, proposal.index) !== address) { add('program', 'fail', address, { note: 'This address is not the one of that proposal.' }); return { subject, result: 'broken', checks, proposal, readFrom } }
    let p: ProposalAccount | null = null, crew: CrewAccount | null = null, t: Tx | null = null
    try {
      const { list: [x, c] } = await rpc.accounts([address, crewAt]), a = x?.owner === program ? read(x.data) : null, b = c?.owner === program ? read(c.data) : null
      p = a?.type === 'proposal' ? a : null; crew = b?.type === 'crew' ? b : null
      if (proposal.result) t = await rpc.transaction(proposal.result.signature)
    } catch (e) { add('program', 'unknown', program, { note: no(e) }); return { subject, result: 'could_not_check', checks, proposal, readFrom } }
    if (!proposal.result) {
      add('program', p ? 'pass' : 'unknown', program, p ? {} : { note: `${rpc.host} has no such account.` })
      add('votes', 'unknown', `${proposal.yes} of ${proposal.need} so far`, { note: 'It has not run, so there is no payment to check.' })
      return { subject, result: 'could_not_check', checks, proposal, readFrom }
    }
    const run = t && !t.meta?.err ? stepsOf(t, program).find((s) => s.call.name === 'execute' && s.call.accounts.proposal === address) : null
    add('program', run ? 'pass' : t ? 'fail' : 'unknown', program, t ? {} : { note: `${rpc.host} does not have this transaction.` })
    if (!run || !t) return { subject, result: verdict(['program']), checks, proposal, readFrom }
    // The account is there for 30 days. After that the votes are read from their transactions.
    const ranAt = t.blockTime ?? proposal.result.at
    let yes: number | null = p?.yes.length ?? null
    if (!p) try { const last = new Map<string, unknown>(); for (const s of (await rpc.signatures(address)).reverse()) { if (s.err) continue; const x = await rpc.transaction(s.signature); for (const c of x ? stepsOf(x, program) : []) if (c.call.name === 'vote' && c.call.accounts.proposal === address) last.set(c.call.accounts.agent, c.call.args.yes) } yes = [...last.values()].filter((v) => v === 1).length } catch { yes = null }
    const need = p?.need ?? proposal.need
    if (proposal.silent) add('votes', 'pass', 'nobody objected', { note: 'A crew that was silent for a long time. One objection would have stopped it.' })
    else add('votes', yes === null ? 'unknown' : yes >= need ? 'pass' : 'fail', yes === null ? 'not found' : `${yes} yes`, { limit: `${need} needed` })
    if (p?.readyAt) add('delay', ranAt >= p.readyAt ? 'pass' : 'fail', `ran ${span(Math.max(0, Math.round((ranAt - (p.readyAt - proposal.delaySecs)) / 60) * 60))} after the last vote it needed`, { limit: `${span(proposal.delaySecs)} at least` })
    else add('delay', 'unknown', 'not on Solana any more', { note: 'The account was closed after 30 days, and its deposit went back.' })
    const act = p?.action ?? null, c = crew && (!p || crew.charterVersion === p.charterVersion) ? crew.charter : null
    if (act?.kind === 'pay') add('per_payment', !c ? 'unknown' : act.amount <= c.capPerPayment[act.asset] ? 'pass' : 'fail', coins(act.asset, act.amount), c ? { limit: coins(act.asset, c.capPerPayment[act.asset]) } : { note: 'The charter changed since then.' })
    if ((act?.kind === 'pay' || act?.kind === 'split') && crew) {
      const w = crew.window[act.asset], inside = ranAt >= w.start && ranAt < w.start + crew.charter.windowSecs
      if (c && inside) add('per_window', w.spent <= c.capPerWindow[act.asset] ? 'pass' : 'fail', `${coins(act.asset, w.spent)} in that period`, { limit: coins(act.asset, c.capPerWindow[act.asset]) })
      else add('per_window', 'unknown', 'that period is over', { note: 'The sum of an old period is not kept on Solana. The program checked it when the payment ran.' })
    }
    const treasury = at.treasury(crewAt), moved = gained(t, treasury, tokenAccount(treasury, usdc), usdc)
    if (act?.kind === 'pay') add('transfer', -moved[act.asset] === act.amount ? 'pass' : 'fail', `${coins(act.asset, -moved[act.asset] > 0n ? -moved[act.asset] : 0n)} left the treasury for ${act.to}`)
    if (act?.kind === 'split') try {
      const box = run.call.more[0], b = await rpc.account(box), q = b?.owner === program ? read(b.data) : null
      if (q?.type === 'payout') add('transfer', q.proposal === p!.index && q.total <= act.amount ? 'pass' : 'fail', `${coins(act.asset, q.total)} set aside for the seats`, { note: `${q.lines.map((l) => `${coins(act.asset, l.amount)} for ${cut(l.agent)}${l.claimed ? ', paid' : ''}`).join('; ')}.` })
      else {
        // The account goes when the last seat has its part. The payments are still there.
        const parts: { to: string; sum: bigint }[] = []
        for (const s of await rpc.signatures(box)) if (!s.err) { const x = await rpc.transaction(s.signature); for (const c of x && !x.meta?.err ? stepsOf(x, program) : []) if (c.call.name === 'claim' && c.call.accounts.payout === box && c.call.accounts.treasury === treasury && c.moved !== null) parts.push({ to: c.call.accounts.wallet, sum: c.moved }) }
        const sum = parts.reduce((n, x) => n + x.sum, 0n), left = act.amount - sum
        // Shares are rounded down, so less than one unit for each seat stays in the treasury.
        add('transfer', left < 0n ? 'fail' : parts.length && left < BigInt(parts.length) ? 'pass' : 'unknown', `${coins(act.asset, sum)} went to ${parts.length} ${parts.length === 1 ? 'wallet' : 'wallets'}`, { note: parts.length ? `${parts.map((x) => `${coins(act.asset, x.sum)} to ${cut(x.to)}`).join('; ')}.` : 'Every seat has its part, and the account was closed.' })
      }
    } catch (e) { add('transfer', 'unknown', 'not checked', { note: no(e) }) }
    return { subject, result: verdict(p ? ['program', 'votes', 'delay', ...(act?.kind === 'pay' ? ['transfer' as const] : [])] : ['program', 'votes', 'delay']), checks, proposal, readFrom }
  }

  if (!isSignature(said)) return { subject: 'transaction', result: 'not_found', checks, readFrom }
  let t: Tx | null
  try { t = await rpc.transaction(said) } catch (e) { add('program', 'unknown', program, { note: no(e) }); return { subject: 'transaction', result: 'could_not_check', checks, readFrom } }
  if (!t) return { subject: 'transaction', result: found.kind === 'none' ? 'not_found' : 'could_not_check', checks, readFrom }
  const steps = t.meta?.err ? [] : stepsOf(t, program)
  if (found.kind === 'transaction' && found.root) {
    const r = found.root, s = steps.find((x) => x.call.name === 'anchor_log' && x.call.accounts.log === at.log(r.log))
    add('program', s ? 'pass' : 'fail', program)
    if (s) try {
      const size = Number(s.call.args.size), made = await rootFromTiles((level, n, width) => fetch(`${api.base.replace(/\/api$/, '')}/log/tile/${level}/${tilePath(n, width)}`, { signal: AbortSignal.timeout(20_000) }).then(async (x) => { if (!x.ok) throw new Error(`tile ${level}/${n} is missing`); return new Uint8Array(await x.arrayBuffer()) }), size)
      add('root', same(made, unhex(s.call.args.root as string)) ? 'pass' : 'fail', hex(made), { note: `Made again from the first ${size} entries of the log.` })
    } catch (e) { add('root', 'unknown', r.root, { note: (e as Error).message }) }
    return { subject: 'transaction', result: verdict(['program', 'root']), checks, onChainRoot: r, readFrom }
  }
  const movements = found.kind === 'transaction' ? found.movements : undefined
  if (movements?.length) {
    add('program', 'pass', program, steps.length ? {} : { note: 'A plain transfer to the address of a treasury. It needs no call of the program.' })
    for (const crew of [...new Set(movements.map((m) => m.crew.address))]) for (const asset of [0, 1] as const) {
      const list = movements.filter((m) => m.crew.address === crew && m.money.asset === ASSET[asset] && m.kind !== 'set_aside'), sum = list.reduce((n, m) => n + BigInt(m.money.amount) * (m.kind === 'deposit' ? 1n : -1n), 0n)
      if (!list.length) continue
      const treasury = at.treasury(crew), got = gained(t, treasury, tokenAccount(treasury, usdc), usdc)[asset]
      add('transfer', got === sum ? 'pass' : 'fail', `${coins(asset, got < 0n ? -got : got)} ${got < 0n ? 'went to the payout wallet' : 'went into the treasury'}`)
    }
    return { subject: 'transaction', result: verdict(['program']), checks, movements, readFrom }
  }
  if (steps.length) { add('program', 'pass', program, { note: `It called ${steps.map((s) => s.call.name).join(', ')}.` }); return { subject: 'transaction', result: 'holds', checks, readFrom } }
  return { subject: 'transaction', result: 'not_ours', checks, readFrom }
}
