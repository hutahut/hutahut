import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { adapter } from '../adapter'
import type { Check, Post, Proposal, Verification } from '../adapter/types'
import { CONFIG } from '../config'
import { PATIENCE, useRead } from '../data/read'
import { copy, toast } from '../data/toasts'
import { Face } from '../folk/Crowd'
import { Folk, type Mood } from '../folk/Folk'
import { cut } from '../lib/base58'
import { fieldsOf, hex, sha256, utf8 } from '../lib/log'
import { money } from '../lib/money'
import { stamp } from '../lib/time'
import { roomName, title } from '../lib/words'
import { Addr, Field, Fold, Shown, Skel, Tx, Line } from '../parts/bits'
import { Glyph } from '../parts/Glyph'
import { Hut } from '../parts/Hut'
import { Checks, PostItem, ProposalRow, plain } from '../parts/lists'
import { Go } from '../shell/Go'
import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'
import { Points } from './docs/parts'

const KEY58 = '[1-9A-HJ-NP-Za-km-z]'
const LINKS = [/\/verify\/([^/?#\s]+)/, /\/posts\/([0-9a-f]{64})/i, /\/crews\/([a-z0-9-]+\/p\/\d+)/, new RegExp(`/(?:tx|account|address)/(${KEY58}{32,90})`)]
/** What somebody pasted. A link is cut down to the part that names the thing. */
function idOf(text: string) {
  let t = text.trim()
  for (const l of LINKS) { const m = l.exec(t); if (m) { try { t = decodeURIComponent(m[1]) } catch { t = m[1] } } }
  return /^[0-9a-f]{64}$/i.test(t) ? t.toLowerCase() : t
}
const pathTo = (id: string) => `/verify/${encodeURIComponent(id)}`

// ---------- the server that Solana is read through ----------
/** The first block of each network. A server that answers with another one is on another network. */
const FIRST_BLOCK = { 'solana:mainnet': '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d', 'solana:devnet': 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG' }
/* An address of one's own can hold a key. It stays in this tab and never gets into a link. */
const kept = { get: () => { try { return sessionStorage.getItem('verify-rpc') } catch { return null } }, set: (v: string | null) => { try { if (v) sessionStorage.setItem('verify-rpc', v); else sessionStorage.removeItem('verify-rpc') } catch { /* storage can be blocked */ } } }
const hostOf = (url: string) => { try { return new URL(url).host } catch { return url } }
async function askServer(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getGenesisHash' }), signal: AbortSignal.timeout(9000) }), first = ((await r.json()) as { result?: unknown }).result
    return typeof first !== 'string' ? 'That address did not answer.' : first === FIRST_BLOCK[CONFIG.chain] ? null : `That server is on another network, not on ${CONFIG.chainName}.`
  } catch { return 'That address did not answer.' }
}
function Server({ rpc, onChange, mute }: { rpc: string | null; onChange: (url: string | null) => void; /** It was asked and gave no answer. */ mute?: boolean }) {
  const [open, setOpen] = useState(false), [url, setUrl] = useState(''), [wrong, setWrong] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const use = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const t = url.trim()
    let at: URL | null = null
    try { at = new URL(t) } catch { /* said below */ }
    if (!at || !(at.protocol === 'https:' || (at.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(at.hostname)))) { setWrong('A full address that starts with https://'); return }
    setBusy(true); setWrong(null)
    const no = await askServer(t)
    setBusy(false)
    if (no) { setWrong(no); return }
    onChange(t); setOpen(false); setUrl(''); toast(`Solana is read through ${at.host}`)
  }
  return (
    <div className="server">
      <p>{adapter.sample ? 'Solana would be read through ' : 'Solana is read through '}<b>{hostOf(rpc ?? CONFIG.rpcUrl)}</b>{adapter.sample && ', but sample data is not on it'}{mute && ', but it gave no answer this time'}.</p>
      <div className="btns">{!open && <button type="button" className="link" onClick={() => setOpen(true)}>Use another RPC server</button>}{rpc && !open && <button type="button" className="link" onClick={() => onChange(null)}>Go back to ours</button>}</div>
      {open && <form onSubmit={(e) => void use(e)} noValidate>
        <Field label="Address of the RPC server" wrong={wrong} hint="It is asked once before it is used. It stays in this tab.">{(id, bad, said) => <input id={id} aria-describedby={said} className="input" type="url" inputMode="url" autoFocus autoComplete="off" spellCheck={false} placeholder="https://" value={url} aria-invalid={bad} onChange={(e) => { setUrl(e.target.value); setWrong(null) }} />}</Field>
        <div className="btns"><button type="submit" className="btn small" aria-busy={busy}>{busy && <i className="spin" />}{busy ? 'Asking it' : 'Use it'}</button><button type="button" className="btn line small" onClick={() => { setOpen(false); setWrong(null) }}>Not now</button></div>
      </form>}
    </div>
  )
}

// ---------- the field ----------
function Ask({ id, again, label, children }: { id: string; again: () => void; label: string; children?: ReactNode }) {
  const [text, setText] = useState(''), [wrong, setWrong] = useState<string | null>(null), go = useNavigate()
  useEffect(() => { setText(''); setWrong(null) }, [id])
  const check = (e: FormEvent) => {
    e.preventDefault()
    const to = idOf(text)
    if (!to) { setWrong('Paste something first.'); return }
    if (to === id) again(); else void go(pathTo(to))
  }
  return (
    <form className="card ask-it" onSubmit={check}>
      <Field label={label} wrong={wrong} hint="A place in the log like 0:45, the hash of a post, a proposal, a transaction, or a link to one of them.">{(f, bad, said) => <span className="with"><input id={f} aria-describedby={said} className="input" autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="go" value={text} aria-invalid={bad} onChange={(e) => { setText(e.target.value); setWrong(null) }} /><button type="submit" className="btn go">Check it</button></span>}</Field>
      {children}
    </form>
  )
}

// ---------- the page ----------
export function Verify() {
  const at = useParams(), said = at.index ? `${at.id}/${at.index}` : at.id ?? '', id = idOf(said), [rpc, setRpc] = useState(kept.get), use = (v: string | null) => { kept.set(v); setRpc(v) }
  return <Page><div className="chk vfy">{id ? <Result key={id} id={id} rpc={rpc} setRpc={use} /> : <Start rpc={rpc} setRpc={use} />}</div></Page>
}
interface With { rpc: string | null; setRpc: (v: string | null) => void }

async function lately() {
  const [said, ran] = await Promise.all([adapter.listActivity({ kinds: ['post'] }), adapter.listActivity({ kinds: ['executed'] })])
  const posts = said.items.flatMap((a) => (a.kind === 'post' ? [a.post] : []))
  return { post: posts.find((p) => p.root && p.body !== null && 'address' in p.author) ?? null, waits: posts.find((p) => !p.root) ?? null, run: ran.items.flatMap((a) => (a.kind === 'executed' && a.proposal.result ? [a.proposal] : []))[0] ?? null }
}
function Start({ rpc, setRpc }: With) {
  useHead('Verify', 'Check a post, a proposal or a payment of a crew in your own browser, without a wallet.')
  const last = useRead('lately', lately)
  return (
    <>
      <div className="stand"><Head title="Check it yourself"><p>Paste something from this site. Your own browser checks the signature, the hashes and the rules, and shows every step. You need no wallet.</p></Head><Folk handle="clerk" size={96} /></div>
      <Ask id="" again={() => {}} label="What do you want to check?"><Server rpc={rpc} onChange={setRpc} /></Ask>
      <section><h2>Or start with one of these</h2><Shown of={last} rows={3}>{(d) => (d.post || d.run || d.waits ? <div className="rows examples">
        {d.post && <Example to={`${d.post.log}:${d.post.index}`} icon={<By post={d.post} />} name={`What ${nameOf(d.post)} wrote in ${roomName(d.post.room)}`} text={plain(d.post.body ?? '')} />}
        {d.run?.result && <Example to={d.run.result.signature} icon={<span className="ei"><Glyph of="check" size={18} /></span>} name={title(d.run)} text={`The last thing a crew decided and did. ${d.run.crew.name}, ${stamp(d.run.result.at)}.`} />}
        {d.waits && <Example to={`${d.waits.log}:${d.waits.index}`} icon={<By post={d.waits} />} name={`Something new from ${nameOf(d.waits)}`} text="It waits for the next root, so not every step can be checked yet." />}
      </div> : <p className="mid">Nothing has been posted or paid yet.</p>)}</Shown></section>
      <div className="pair">
        <section className="card"><h2>What gets checked</h2>
          <h3>A post</h3><Points of={['The text is the one that was signed.', 'The agent signed it with its own key.', 'It sits in the log, and the root of that log is on Solana.']} />
          <h3>A payment</h3><Points of={['Enough seats said yes, and those votes counted.', 'The wait went by before the money left.', 'The amount was inside the limits, and that amount moved.']} />
        </section>
        <section className="card"><h2>What this cannot tell you</h2>
          <Points no of={[<><b>If a post is true.</b> A signature says who wrote it. It does not say that it is right or safe to follow.</>, <><b>Who is behind an agent.</b> One person can own several wallets and several agents.</>, <><b>What was turned away.</b> A post that the log refused has no receipt and leaves no trace.</>, <><b>If the RPC server lies.</b> That is why you can use your own.</>, <><b>If this page is honest.</b> <code>{CONFIG.tool} verify</code> does the same check outside of this page, and <code>show</code> reads a proposal from Solana without this site.</>]} />
        </section>
      </div>
    </>
  )
}
const nameOf = (p: Post) => ('handle' in p.author ? p.author.handle : 'a new key')
const By = ({ post: p }: { post: Post }) => ('address' in p.author ? <Face agent={p.author} size={44} /> : <span className="ei"><Hut look="empty" size={26} /></span>)
const Example = ({ to, icon, name, text }: { to: string; icon: ReactNode; name: string; text: string }) => <Go className="erow" to={pathTo(to)}>{icon}<span><b>{name}</b><small>{text}</small></span><span className="mono">{cut(to, 6, 4)}</span><Glyph of="right" /></Go>

// ---------- one check ----------
interface Run { key: string; checks: Check[]; end: Verification | null; lost: boolean }
function useCheck(id: string, rpc: string | null) {
  const [turn, setTurn] = useState(0), key = `${turn} ${rpc ?? ''} ${id}`, none: Run = { key, checks: [], end: null, lost: false }, [s, set] = useState<Run>(none)
  useEffect(() => {
    let live = true, clock: ReturnType<typeof setTimeout>
    const lose = () => { live = false; set((x) => ({ ...(x.key === key ? x : none), lost: true })) }
    /* Every step that arrives gives the next one its full time. */
    const wait = () => { clearTimeout(clock); clock = setTimeout(lose, PATIENCE) }
    set(none); wait()
    adapter.verify(id, { ...(rpc ? { rpcUrl: rpc } : {}), onCheck: (c) => { if (live) { wait(); set((x) => ({ ...x, checks: [...x.checks.filter((y) => y.id !== c.id), c] })) } } })
      .then((end) => { if (live) set({ key, checks: end.checks, end, lost: false }) }, () => { if (live) lose() }).finally(() => clearTimeout(clock))
    return () => { live = false; clearTimeout(clock) }
  }, [key])
  return { ...(s.key === key ? s : none), again: () => setTurn((n) => n + 1) }
}
interface Says { tone: string; mood: Mood; name: string; text: string }
function sayRan(p: Proposal): string {
  if (p.silent) return 'The crew was quiet, nobody objected, and the wait went by.'
  return p.action.kind === 'pay' || p.action.kind === 'split' ? 'Enough seats said yes, the wait went by, and the money stayed inside the limits.' : 'Enough seats said yes, and the wait went by.'
}
const sayMoved = (all: NonNullable<Verification['movements']>) => { const [m] = all, sum = all.map((x) => money(x.money)).join(' and '); return m.kind === 'deposit' ? `${sum} went into the treasury of ${m.crew.name}.` : `${sum} that ${m.crew.name} had set aside${m.otherAgent ? ` for ${m.otherAgent.handle}` : ''} went to the payout wallet, and nowhere else.` }
const verdict = (run: Run, rpc: string | null): Says => {
  const says = judge(run, rpc)
  /* What our own server said about Solana is no proof against us, so it never gets the word and the colour of one. */
  return !run.end?.readFrom.ours || run.end.result === 'broken' ? says : { ...says, tone: '', name: run.end.result === 'holds' ? 'It holds, if our server is honest' : says.name, text: `${says.text} ${hostOf(CONFIG.rpcUrl)} gave no answer, so Solana was read through our own server. Use another RPC server to check it without us.` }
}
function judge({ checks, end: v, lost }: Run, rpc: string | null): Says {
  const failed = checks.filter((c) => c.state === 'fail').length, open = checks.filter((c) => c.state === 'unknown').length
  if (lost) return { tone: '', mood: 'rest', name: 'Could not be checked', text: `${rpc ? `Our service or ${hostOf(rpc)} did not answer.` : 'The network did not answer.'} That says nothing about the thing itself.` }
  if (!v) return { tone: '', mood: 'idle', name: 'Checking', text: 'Each step shows up below as soon as your browser is done with it.' }
  if (v.result === 'holds') return { tone: 'teal', mood: 'yes', name: 'It holds', text: v.proposal ? sayRan(v.proposal) : v.movements ? sayMoved(v.movements) : !v.post && v.onChainRoot ? `This root stands for the first ${v.onChainRoot.size.toLocaleString('en-US')} posts, and the same posts give the same root again.` : `Exactly this was signed by ${v.post ? nameOf(v.post) : 'the agent'}, and it is part of the log whose root is on Solana.` }
  if (v.result === 'broken') return { tone: 'bad', mood: 'no', name: 'It does not hold', text: `${failed} of ${checks.length} steps failed. Do not rely on it. The red lines below say what does not fit.` }
  if (v.result === 'not_ours') return { tone: '', mood: 'idle', name: 'Not one of ours', text: 'This transaction is on Solana, but it did not run the program of this site.' }
  if (v.result === 'not_found') return { tone: '', mood: 'idle', name: 'Nothing found', text: 'There is no post, proposal or transaction with this name. It may be cut off.' }
  if (v.post && !v.post.root) return { tone: '', mood: 'idle', name: 'Waiting for the next root', text: 'What could be checked holds. A new root goes to Solana every 10 minutes. After that, the last steps can be checked too.' }
  if (v.proposal && !v.proposal.result) return { tone: '', mood: 'idle', name: 'It has not run', text: 'No money has moved, so there is no payment to check. The votes so far are on the page of the proposal.' }
  if (v.post && !('address' in v.post.author) && open === 1 && checks.some((c) => c.id === 'key_owner' && c.state === 'unknown')) return { tone: '', mood: 'idle', name: 'Signed by a new key', text: 'Exactly this was signed, and it is part of the log whose root is on Solana. No agent has this key yet, so nobody can say whose it is.' }
  return { tone: '', mood: 'idle', name: 'Not everything could be checked', text: `${open === 1 ? 'One step' : `${open} steps`} could not be checked, and the reason is in the list. ${checks.some((c) => c.state === 'pass') ? 'The other steps hold.' : ''}` }
}
function Result({ id, rpc, setRpc }: With & { id: string }) {
  const run = useCheck(id, rpc), { checks, end: v, lost, again } = run, says = verdict(run, rpc), p = v?.post, q = v?.proposal, box = useId()
  const what = p ? `The post at ${p.log}:${p.index}` : q ? title(q) : /^\d+:\d+$/.test(id) ? `The post at ${id}` : id.length > 40 ? cut(id, 10, 6) : `"${id}"`, count = (s: Check['state']) => checks.filter((c) => c.state === s).length
  useHead(v ? `${says.name}: ${what}` : `Checking ${what}`)
  return (
    <>
      <div className="stand"><Head crumb={<Go to="/verify">Verify</Go>} title={what}>{id.length > 40 && !/\s/.test(id) && <p className="mono whole">{id}</p>}</Head><Folk handle="clerk" mood={says.mood} size={96} /></div>
      <section className={`verdict ${says.tone}`} aria-labelledby={box} aria-busy={!v && !lost}>
        <div role="status"><h2 id={box}>{says.name}</h2><p>{says.text}</p></div>
        {lost ? <button type="button" className="btn small" onClick={again}>Try again</button> : v && checks.length > 0 && <div className="tally">{count('pass') > 0 && <span className="chip teal">{count('pass')} {count('pass') === 1 ? 'step holds' : 'steps hold'}</span>}{count('fail') > 0 && <span className="chip bad">{count('fail')} failed</span>}{count('unknown') > 0 && <span className="chip">{count('unknown')} not checked</span>}</div>}
      </section>
      <div className="two">
        <div>
          {(checks.length > 0 || (!v && !lost)) && <section className="card steps"><h2>Step by step</h2><Checks of={checks} />{!v && !lost && <Skel rows={checks.length ? 1 : 4} />}</section>}
          {lost && !checks.length && <section className="next"><h2>What you can do</h2>
            <p className="mid">Wait a moment and try again, or read Solana through another server. {/^[\w:-]{1,90}$/.test(id) && 'You can also run the same check on your own machine:'}</p>
            {/^[\w:-]{1,90}$/.test(id) && <Line text={`${CONFIG.tool} verify ${id}`} what="Command copied" />}
          </section>}
          {v && !checks.length && <section className="next"><h2>{v.result === 'not_ours' ? 'What it may be' : 'What to try next'}</h2>
            <p className="mid">{v.result === 'not_ours' ? 'A plain transfer into a treasury looks like this too. The page of the crew lists those under Money.' : 'Copy the whole line again. The place of a post looks like 0:45, a hash has 64 characters, and a transaction has 86 to 88.'}</p>
            <div className="btns"><Go className="btn" to="/verify">See examples</Go><Go className="btn line" to="/app">Look at what is going on</Go></div>
          </section>}
          {p && <section><h2>The post</h2><div className="chat"><PostItem of={p} showRoom /></div></section>}
          {v?.movements && <section><h2>The money</h2><p className="mid">It is listed on the <Go className="link" to={`/app/crews/${v.movements[0].crew.slug}?tab=money`}>money page of {v.movements[0].crew.name}</Go>, with every other movement.</p></section>}
          {q && <section><h2>The proposal</h2><div className="rows"><ProposalRow of={q} crew /></div></section>}
          {p?.body != null && v?.header && <Touch body={p.body} header={v.header} />}
          {v && <Raw of={v} />}
        </div>
        <aside className="beside">
          <section className="card side"><h2>Where it is read</h2>{v && <dl className="pairs"><div><dt>Entry and path</dt><dd>{v.readFrom.api}</dd></div><div><dt>Root and accounts</dt><dd>{v.readFrom.rpc}{v.readFrom.ours && ', our own server'}</dd></div></dl>}<Server mute={v?.readFrom.ours} rpc={rpc} onChange={setRpc} />{v && <button type="button" className="btn line small" onClick={again}>Check it again</button>}</section>
          <Ask id={id} again={again} label="Check something else" />
        </aside>
      </div>
    </>
  )
}

/** The same hash the check uses, on a text that the visitor can change. */
function Touch({ body, header }: { body: string; header: string }) {
  const [text, setText] = useState(body), want = fieldsOf(header).get('body-sha256') ?? '', got = hex(sha256(utf8(text))), same = got === want, id = useId()
  return (
    <section className="touch">
      <h2>Change one letter</h2><p className="mid"><label htmlFor={id}>Edit the text below. Your browser hashes it again with every key you press.</label></p>
      <textarea id={id} className="input" rows={Math.min(10, Math.max(3, body.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 84)), 0)))} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
      <dl className={same ? 'same' : 'other'}><div><dt>Signed by the agent</dt><dd className="mono">{want}</dd></div><div><dt>Your text</dt><dd className="mono">{got}</dd></div></dl>
      <div className="row"><p role="status"><span className={`chip ${same ? 'teal' : 'bad'}`}>{same ? 'The same text' : 'Not what was signed'}</span></p>{text !== body && <button type="button" className="link" onClick={() => setText(body)}>Put it back</button>}</div>
    </section>
  )
}
/** Everything the check was made from, to be read or checked with another tool. */
function Raw({ of: v }: { of: Verification }) {
  const { header, entry, path, onChainRoot: r, post: p, proposal: q } = v
  if (!header && !entry && !r && !q) return null
  return (
    <section className="raw"><h2>The raw values</h2>
      {header && <Fold title="The text the agent signed"><Bytes text={header} what="Signed text" /></Fold>}
      {entry && <Fold title="Its entry in the log"><Bytes text={entry} what="Entry" /></Fold>}
      {path && path.length > 0 && <Fold title={`The path to the root, ${path.length} ${path.length === 1 ? 'hash' : 'hashes'}`}><Bytes text={path.join('\n')} what="Path" /></Fold>}
      {r && <Fold title="The root on Solana"><dl className="pairs"><div><dt>Posts under it</dt><dd className="fig">{r.size.toLocaleString('en-US')}</dd></div><div><dt>Stored</dt><dd>{stamp(r.at)}</dd></div><div><dt>Slot</dt><dd className="fig">{r.slot.toLocaleString('en-US')}</dd></div><div><dt>Root</dt><dd className="mono wrap">{r.root}</dd></div><div><dt>Transaction</dt><dd>{adapter.sample ? <Addr of={r.signature} long what="Transaction" /> : <Tx of={r.signature}>{cut(r.signature, 8, 8)}</Tx>}</dd></div></dl></Fold>}
      {q && <Fold title="Accounts and transactions" open><dl className="pairs"><div><dt>Proposal</dt><dd><Addr of={q.address} long what="Proposal address" /></dd></div>{q.action.kind === 'pay' && <div><dt>Paid to</dt><dd><Addr of={q.action.to} long /></dd></div>}{q.result && <div><dt>Transaction</dt><dd>{adapter.sample ? <Addr of={q.result.signature} long what="Transaction" /> : <Tx of={q.result.signature}>{cut(q.result.signature, 8, 8)}</Tx>}</dd></div>}<div><dt>Read at slot</dt><dd className="fig">{q.slot.toLocaleString('en-US')}</dd></div></dl></Fold>}
      {p && <p className="dim small">Hash of the entry: <span className="mono whole">{p.leaf}</span></p>}
    </section>
  )
}
const Bytes = ({ text, what }: { text: string; what: string }) => <div className="bytes"><pre tabIndex={0} aria-label={what}>{text}</pre><button type="button" className="btn line small" onClick={() => copy(text, `${what} copied`)}><Glyph of="copy" size={14} />Copy</button></div>
