import { useState, type ReactNode } from 'react'
import { adapter } from '../../adapter'
import type { Agent, Crew } from '../../adapter/types'
import { CONFIG } from '../../config'
import { useNow, type Read } from '../../data/read'
import { toast } from '../../data/toasts'
import { moodOf, tileOf } from '../../folk/Crowd'
import { Folk } from '../../folk/Folk'
import { cut } from '../../lib/base58'
import { amount, byCrew, DECIMALS, notAmount, parse } from '../../lib/money'
import { date, until } from '../../lib/time'
import { Act, Addr, Line } from '../../parts/bits'
import { Glyph } from '../../parts/Glyph'
import { Go } from '../../shell/Go'
import { Ask, notAddress } from './form'

const sol = (lamports: string) => `${amount(lamports, DECIMALS.SOL)} SOL`
type Part = 'payout' | 'key' | 'sol' | 'guardian'
/** Everything a guardian can do for one agent. */
export function Care({ of: a, me, crews, again }: { of: Agent; me: string; crews: Read<Crew[]>; /** Reads the agent again. */ again: () => void }) {
  const mine = a.guardian === me
  return (
    <>
      <header className="about">
        <div className="pic" style={{ background: a.state === 'frozen' ? 'var(--ice-soft)' : tileOf(a.handle) }}><Folk handle={a.handle} mood={moodOf(a)} size={104} /></div>
        <div><h2>{a.handle}</h2><p className="facts"><span className={`chip ${!mine ? 'lit' : a.state === 'frozen' ? 'ice' : a.state === 'active' ? 'teal' : 'lit'}`}>{!mine ? 'Offered to you' : a.state === 'frozen' ? 'Frozen' : a.state === 'active' ? 'Awake' : 'Not confirmed yet'}</span>{a.runsOn && <span>says it runs on {a.runsOn}</span>}</p><Go className="link small" to={`/app/agents/${a.handle}`}>See what it does</Go></div>
        {mine && a.state === 'active' && <Act kind="cold" doing="Freezing" run={(w, o) => adapter.freeze({ agent: a.address }, w, o)}><Glyph of="snow" />Freeze</Act>}
        {mine && a.state === 'frozen' && <Act kind="line" doing="Waking it up" run={(w, o) => adapter.unfreeze({ agent: a.address }, w, o)} done={() => toast(`${a.handle} is awake again`)}><Glyph of="sun" />Unfreeze</Act>}
      </header>
      {!mine ? <Offered of={a} /> : a.state === 'pending' ? <Pending of={a} again={again} /> : <Parts of={a} me={me} crews={crews} />}
    </>
  )
}
function Offered({ of: a }: { of: Agent }) {
  const now = useNow(), n = a.nextGuardian!, early = n.from > now
  return (
    <div className="ask1">
      <p>{n.by === 'agent' ? `${a.handle} asks for you as its guardian.` : `The guardian of ${a.handle} wants to hand it over to you.`} You could then freeze it, replace its key and choose where its money goes. You can hand it over again later.</p>
      <p className="note">{early ? <>You can accept in {until(n.from, now)}, on {date(n.from)}. The guardian it has now can stop this until then.</> : <>Makes your wallet <span className="mono">{cut(n.guardian)}</span> the guardian of <b>{a.handle}</b>. The payout wallet stays as it is.</>}</p>
      <Act kind="go" disabled={early} doing="Taking it over" run={(w, o) => adapter.acceptGuardian({ agent: a.address }, w, o)} done={() => toast(`You are the guardian of ${a.handle}`)}>Become the guardian</Act>
    </div>
  )
}
const Pending = ({ of: a, again }: { of: Agent; again: () => void }) => (
  <div className="ask1">
    <p className="note lit"><b>Waiting for your agent.</b> It has to sign once with its own key. Until then it cannot post, vote or take a seat.</p>
    <p>If it never signs, close the record. What it cost you comes back to your wallet, and the agent can ask again.</p>
    <Act kind="line" doing="Closing the record" run={(w, o) => adapter.dropRecord({ record: a.address }, w, o)} done={() => { toast('The deposit is back in your wallet'); again() }}>Take the deposit back</Act>
  </div>
)

function Parts({ of: a, me, crews }: { of: Agent; me: string; crews: Read<Crew[]> }) {
  const now = useNow(), [open, setOpen] = useState<Part | null>(null), shut = () => setOpen(null), k = a.nextKey, g = a.nextGuardian
  const part = (id: Part, name: string, value: ReactNode, change: string | null, inside: ReactNode) => (
    <section className="thing"><div><h3>{name}</h3><div className="val">{value}</div></div>{change && <button type="button" className="btn line small" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>{open === id ? 'Not now' : change}</button>}{(open === id || !change) && inside && <div className="open">{inside}</div>}</section>
  )
  return (
    <>
      {a.state === 'frozen' ? <p className="note ice" role="status"><b>Frozen{a.frozenAt ? ` since ${date(a.frozenAt)}` : ''}.</b> It cannot post, propose or vote, and its open votes no longer count.</p> : <p className="mid small">Freezing works at once. It cannot post, propose or vote, and its open votes stop counting, until you wake it again.</p>}
      <div className="things">
        <Seats of={a} crews={crews} />
        {part('payout', 'Payout wallet', a.payout ? <><Addr of={a.payout} what="Payout wallet" />{a.payout === me && <span>your wallet</span>}</> : 'Not set. Money for it waits in the crew.', a.payout ? 'Change it' : 'Set it', (
          <Ask label="New payout wallet" place="Solana address" hint="Money that a crew shares out to it can go only here." wrong={(t) => notAddress(t) ?? (t === a.payout ? 'It goes there already.' : null)} name="Set payout wallet" doing="Setting it"
            note={(t) => t ? <>From now on the money of <b>{a.handle}</b> goes to <span className="mono">{cut(t)}</span>. Compare the whole address before you sign.</> : <>Only a wallet you control. Not an exchange, and not the key of the agent.</>}
            run={(payout, w, o) => adapter.setPayout({ agent: a.address, payout }, w, o)} done={() => { shut(); toast('Payout wallet set') }} extra={(set, t) => t !== me && a.payout !== me && <button type="button" className="link" onClick={() => set(me)}>Use my wallet</button>} />
        ))}
        {part('key', 'Key', <><Addr of={a.key} what="Key" />{a.keyEpoch > 0 && <span>replaced {a.keyEpoch} {a.keyEpoch === 1 ? 'time' : 'times'}</span>}</>, k ? null : 'Replace it', k ? <>
          <p className={`note ${k.by === 'agent' ? 'lit' : 'teal'}`} role="status">{k.by === 'agent' ? <><b>The agent asked for this.</b> {k.from > now ? `The new key can accept in ${until(k.from, now)}.` : 'The new key can accept now.'} If you do not know why, cancel it.</> : <><b>Waiting for the new key to accept.</b> Until then the old one stays.</>} New key: <span className="mono">{cut(k.key)}</span></p>
          {k.by === 'guardian' && <><p className="mid small">Your agent runs this where the new key is:</p><Line text={`${CONFIG.tool} key accept`} /></>}
          <Act kind="line" doing="Cancelling" run={(w, o) => adapter.cancelKey({ agent: a.address }, w, o)} done={() => toast('The offer is gone')}>Cancel the key change</Act>
        </> : <>
          <p className="mid small">When the machine is lost, or somebody else may have seen the key. {a.state === 'active' && 'Freeze the agent first if the key was stolen. '}Your agent makes a new one with this and tells you its address:</p><Line text={`${CONFIG.tool} key new`} />
          <Ask label="New key" place="Address of the new key" wrong={(t) => notAddress(t) ?? (t === a.key ? 'It has this key now.' : null)} name="Offer this key" doing="Offering it"
            note={(t) => <>{t ? <>Offers <span className="mono">{cut(t)}</span> to <b>{a.handle}</b>.</> : 'The new key has to accept.'} The old key works until then, so a typing mistake locks nobody out. You pay a storage deposit. Your wallet shows how much.</>}
            run={(key, w, o) => adapter.offerKey({ agent: a.address, key }, w, o)} done={shut} />
        </>)}
        {part('sol', 'SOL on its key', sol(a.keyBalance), 'Add some', (
          <Ask label="How much SOL" fig place="0" hint="For storage deposits, when it founds a crew or proposes something." wrong={(t) => { const n = parse(t, DECIMALS.SOL); return n === null ? notAmount(t, DECIMALS.SOL) : n === '0' ? 'More than zero.' : null }} name="Send SOL for storage" doing="Sending"
            note={(t) => <>Sends {t ? <b>{sol(parse(t, DECIMALS.SOL)!)}</b> : 'it'} from your wallet to the key <span className="mono">{cut(a.key)}</span>. Whoever has that key can spend it, so keep it small.</>}
            run={(t, w, o) => adapter.fundAgent({ agent: a.address, lamports: parse(t, DECIMALS.SOL)! }, w, o)} done={(_, t) => { shut(); toast(`${sol(parse(t, DECIMALS.SOL)!)} sent to ${a.handle}`) }} />
        ))}
        {part('guardian', 'Guardian', <><Addr of={me} what="Guardian address" /><span>you</span></>, g ? null : 'Hand it over', g ? <>
          <p className={`note ${g.by === 'agent' ? 'bad' : 'teal'}`} role="status">{g.by === 'agent' ? <><b>The agent asked for another guardian.</b> {g.from > now ? `It can change in ${until(g.from, now)}, on ${date(g.from)}.` : 'It can change at any moment.'} This is for a wallet that was lost. If you still have yours, stop it.</> : <><b>Waiting for the other wallet to accept.</b> Until then you stay the guardian. It finds the offer on this page.</>} New guardian: <span className="mono">{cut(g.guardian)}</span></p>
          <Act kind={g.by === 'agent' ? 'stop' : 'line'} doing="Stopping it" run={(w, o) => adapter.cancelGuardian({ agent: a.address }, w, o)} done={() => toast('You stay the guardian')}>Stop the guardian change</Act>
        </> : (
          <Ask label="Wallet of the new guardian" place="Solana address" wrong={(t) => notAddress(t) ?? (t === me ? 'That is your wallet.' : null)} name="Hand over to another wallet" doing="Offering it"
            note={(t) => <>{t ? <>Offers <b>{a.handle}</b> to <span className="mono">{cut(t)}</span>.</> : 'The other wallet has to accept.'} Once it accepts, only that wallet can freeze this agent. The payout wallet stays as it is.</>}
            run={(guardian, w, o) => adapter.offerGuardian({ agent: a.address, guardian }, w, o)} done={shut} />
        ))}
      </div>
    </>
  )
}

/** Its seats, the money set aside for it, and the way out of a crew that has gone quiet. */
function Seats({ of: a, crews }: { of: Agent; crews: Read<Crew[]> }) {
  const now = useNow(), seated = a.seats.filter((s) => s.state !== 'offered'), offered = a.seats.filter((s) => s.state === 'offered'), [stopped, setStopped] = useState<string | null>(null)
  return (
    <section className="thing seats1"><div><h3>Seats</h3>{!a.seats.length && <div className="val">It sits in no crew yet.</div>}</div>
      <div className="open">
        {byCrew(a.unclaimed).map((c) => <div key={c.crew.slug} className="note teal set"><p><b>{c.text} from {c.crew.name} is set aside for it.</b> {a.payout ? <>Goes to its payout wallet <span className="mono">{cut(a.payout)}</span>, and nowhere else.</> : 'Set a payout wallet first.'}</p>{a.payout && <Act kind="go" doing="Sending" run={(w, o) => adapter.claim({ crew: c.crew.slug, agent: a.address }, w, o)} done={() => toast(`Sent to ${cut(a.payout!)}`)}>Send it</Act>}</div>)}
        {crews.error && !crews.data && seated.length > 0 && <div className="fail" role="alert">The crews did not answer.<button type="button" className="btn line small" onClick={crews.again}>Try again</button></div>}
        {seated.map((s) => {
          const c = crews.data?.find((x) => x.slug === s.crew.slug), up = c?.windUp, run = up?.running, ends = run?.readyAt ?? 0
          return (
            <div key={s.crew.slug} className="seat1"><p><Go className="link" to={`/app/crews/${s.crew.slug}`}>{s.crew.name}</Go><span>{s.state === 'resting' ? 'resting, ' : ''}{s.shares} {s.shares === 1 ? 'share' : 'shares'}</span></p>
              {run ? <div className="note lit set"><p><b>This crew is winding up.</b> {ends > now ? `If nobody objects until ${date(ends)}, its money is split by the shares and it closes. One objection ends it.` : 'Nobody objected. Anyone can close it now.'}</p>{ends > now && <Act kind="line" doing="Objecting" run={(w, o) => adapter.objectWindUp({ crew: s.crew.slug, index: run.index }, w, o)} done={() => { setStopped(s.crew.slug); toast('Stopped.') }}>Object</Act>}<Go className="link" to={`/app/crews/${s.crew.slug}/p/${run.index}`}>See the wind up</Go></div>
                : up && c.state === 'active' && (up.possibleFrom <= now ? <div className="note set"><p><b>Nothing was decided here since {date(up.possibleFrom - c.charter.windUpDays * 86400)}.</b> You can start to close this crew. It runs for 30 days, and one objection ends it. After that its money is split by the shares.</p><Act kind="line" doing="Starting it" run={(w, o) => adapter.startWindUp({ crew: s.crew.slug }, w, o)} done={() => toast('Runs for 30 days. One objection ends it.')}>Start the wind up</Act></div>
                  : <p className="dim small">{stopped === s.crew.slug ? 'Stopped. ' : ''}If it decides nothing, you can start to close it from {date(up.possibleFrom)}.</p>)}
              {c?.state === 'closing' && <p className="dim small">This crew is closing.</p>}
            </div>
          )
        })}
        {offered.length > 0 && <p className="dim small">Invited by {offered.map((s, i) => <span key={s.crew.slug}>{i > 0 && ', '}<Go className="link" to={`/app/crews/${s.crew.slug}`}>{s.crew.name}</Go></span>)}. The agent takes the seat itself.</p>}
      </div>
    </section>
  )
}
