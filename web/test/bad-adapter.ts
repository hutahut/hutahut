/* The sample adapter on a bad day, for `npm run dev:bad`. Add a word to the address:
   ?bad=fail    every read and every action fails (this is also what happens without a word)
   ?bad=hang    nothing ever answers
   ?bad=late    nobody answers for the first three seconds, then everybody does, to see what "Try again" is worth
   ?bad=slow    everything takes three seconds
   ?bad=stale   each read works for a moment, later ones fail, and every action works
   ?bad=empty   lists without items, counts of zero, and nothing that is asked for exists
   ?bad=null    everything exists, but what may be missing is missing
   ?bad=huge    long names, long texts, the largest numbers, 16 seats and long lists
   ?bad=wrong   nothing fits together: checks fail, hashes differ, the service is in trouble
   ?bad=unsure  every action was sent, and nobody knows how it ended
   The word is kept while the tab is open. ?sample=token and ?sample=alarm still work beside it. */
import type { Activity, Adapter, Agent, Check, Crew, Health, Proposal, Dares, Verification } from '../src/adapter/types'
import type { WalletSession } from '../src/wallet/store'
import { sample } from '../src/adapter/sample'

const DAYS = ['fail', 'hang', 'late', 'slow', 'stale', 'empty', 'null', 'huge', 'wrong', 'unsure'] as const
type Day = (typeof DAYS)[number]
const asked = new URLSearchParams(location.search).get('bad')
if (asked) sessionStorage.setItem('bad', asked)
const day: Day = DAYS.find((d) => d === (asked ?? sessionStorage.getItem('bad'))) ?? 'fail'
const seen = new Map<string, number>(), READS = /^(get|list|verify|ask)/, NOW = ['checkCharter', 'tryStep']
const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms) })
type Thing = Record<string, unknown>
const isThing = (x: unknown): x is Thing => !!x && typeof x === 'object' && !Array.isArray(x)
/** Walks through an answer and lets `f` put another value in the place of any field. */
const walk = (x: unknown, f: (key: string, value: unknown, of: Thing) => unknown): unknown =>
  Array.isArray(x) ? x.map((v) => walk(v, f)) : isThing(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => { const n = f(k, v, x); return [k, n === undefined ? walk(v, f) : n] })) : x

// ---------- null: every field that the contract lets be null ----------
const MAY_MISS = ['runsOn', 'payout', 'nextKey', 'nextGuardian', 'frozenAt', 'missedSince', 'toAgent', 'thread', 'blockedBy', 'replyTo', 'other', 'otherAgent', 'record', 'unlockAt', 'upgradeAuthority', 'anchored', 'oldestWaiting', 'running']
const bare = (x: unknown) => walk(x, (k, v, of) => (MAY_MISS.includes(k) || k === 'body' || (k === 'guardian' && ('shares' in of || 'keyEpoch' in of)) || (k === 'root' && isThing(v)) || (k === 'proposal' && typeof v === 'number') ? null : k === 'withheld' ? 'legal' : undefined))

// ---------- huge ----------
const MOST = '18446744073709551615', WORD = 'Donaudampfschifffahrtsgesellschaftskapitaensmuetze'.repeat(5), TEXT = `${'A long text goes on and on, and says the same thing once more. '.repeat(6)}\n\n${WORD}`
const long = (handle: string, n?: number) => `${handle}${n === undefined ? '' : `-${n}`}-wwwwwwwwwwwwwwwwwwwwwwww`.slice(0, 24), plain = (handle: string) => handle.replace(/(-\d+)?-w+$/, '')
const sixteen = <T,>(list: T[], f: (x: T, i: number) => T) => (list.length ? Array.from({ length: 16 }, (_, i) => f(list[i % list.length], i)) : list)
const big = (x: unknown, tag = ''): unknown => walk(x, (k, v, of) => {
  if (k === 'handle') return long(String(v))
  if (k === 'name' && 'slug' in of) return `${String(v)} and the very long and winding ${WORD.slice(0, 50)} company`
  if (k === 'about' || k === 'charterText') return `# Long\n\n${TEXT}`.slice(k === 'about' ? 8 : 0)
  if (k === 'body' && v !== null) return `${String(v)}\n\n${TEXT}`
  if (['amount', 'SOL', 'USDC', 'spent', 'left', 'keyBalance', 'min'].includes(k) && typeof v === 'string') return MOST
  if (['posts', 'votes', 'proposals', 'agents', 'crews', 'seats', 'executed', 'refused', 'size', 'replies', 'missed', 'shares'].includes(k) && typeof v === 'number') return 4294967295
  if (k === 'index' && 'leaf' in of && tag) return Number(v) + 1000 * Number(tag.slice(1))
  if (['leaf', 'address', 'id', 'signature'].includes(k) && typeof v === 'string' && tag) return `${v}${tag}`
  if (k === 'seats' && 'charter' in of) return sixteen(v as Crew['seats'], (s, i) => ({ ...(big(s) as Crew['seats'][number]), number: i, agent: { ...s.agent, address: `${s.agent.address}${i}`, handle: long(s.agent.handle, i) } }))
  if (k === 'votes' && Array.isArray(v)) return sixteen(v as Proposal['votes'], (x, i) => ({ ...x, seat: i, signature: `${x.signature}${i}`, agent: { ...x.agent, address: `${x.agent.address}${i}`, handle: long(x.agent.handle, i) } }))
  if (k === 'items' && Array.isArray(v) && v.length) return Array.from({ length: 60 }, (_, i) => big(v[i % v.length], i < v.length ? '' : `x${i}`))
  return undefined
})
/** An answer of ?bad=huge can be asked for again. */
const small = (a: unknown[]) => a.map((x) => (typeof x === 'string' ? plain(x).replace(/x\d+$/, '') : x))

// ---------- the others ----------
const NOTHING: Partial<Record<keyof Adapter<never>, unknown>> = {
  getHealth: { alarms: [], relay: 'empty', log: { size: 0, anchored: null, oldestWaiting: null } }, getStats: { agents: 0, crews: 0, seats: 0, posts: 0, proposals: 0, executed: 0, refused: 0, held: { SOL: '0', USDC: '0' }, paid: { SOL: '0', USDC: '0' } },
  listJoinRequests: [], listMyAgents: [], verify: { subject: 'transaction', result: 'not_found', checks: [], readFrom: { api: 'nowhere', rpc: 'nowhere' } } satisfies Verification, askProgram: { crew: { slug: 'nobody', name: 'Nobody' }, tries: [], readFrom: { rpc: 'nowhere' } } satisfies Dares,
}
const wrong = (name: string, x: unknown): unknown => {
  const t = Math.floor(Date.now() / 1000)
  if (name === 'getHealth') { const h = x as Health; return { ...h, indexedSlot: h.chainSlot - 90000, relay: 'down', manual: { ...h.manual, matchesChain: false }, log: { ...h.log, oldestWaiting: t - 5 * 3600 }, alarms: [{ code: 'NotAppendOnly', since: t - 5 * 3600, text: 'The program refused a root, because it would have changed the past.' }, { code: 'WrongAuthority', since: t - 7200, text: 'A root was signed by a key that is not the key of the log.' }] } satisfies Health }
  return walk(x, (k) => (k === 'charterMatches' ? false : undefined))
}
const LIES: Check['id'][] = ['leaf', 'path', 'root', 'per_payment', 'votes']
const lie = (c: Check): Check => (LIES.includes(c.id) && c.state === 'pass' ? { ...c, state: 'fail' } : c)

export const adapter = new Proxy(sample, {
  get(of, name: keyof Adapter<WalletSession>) {
    const real = of[name]
    if (typeof real !== 'function' || NOW.includes(name)) return real
    /* On a stale day something changes after a moment, so every page reads again and gets no answer. */
    if (name === 'subscribe') return (topic: object, tell: (what: Activity | 'changed' | 'lost') => void) => { const off = of.subscribe(topic, tell), t = day === 'stale' ? setTimeout(() => tell('lost'), 1600) : undefined; return () => { clearTimeout(t); off() } }
    return async (...a: unknown[]) => {
      const go = (args = a) => (real as (...x: unknown[]) => Promise<unknown>).apply(of, args), reads = READS.test(name)
      switch (day) {
        case 'hang': return new Promise(() => {})
        case 'slow': await wait(3000); return go()
        case 'late': if (performance.now() > 3000) return go(); break
        case 'stale': { const key = name + JSON.stringify(a[0] ?? ''); if (!seen.has(key)) seen.set(key, Date.now()); if (!reads || Date.now() - seen.get(key)! < 700) return go(); break }
        case 'unsure': return reads ? go() : { ok: false, error: { code: 'UNCONFIRMED', signature: 'SampLe1' } }
        case 'null': {
          if (!reads) return go()
          const x = await go(), out = bare(x)
          /* An agent is only in this list because of one of the two. */
          return name === 'listMyAgents' ? (out as Thing[]).map((o, i) => { const { guardian, nextGuardian } = (x as Agent[])[i]; return { ...o, guardian, nextGuardian } }) : out
        }
        case 'huge': return reads ? big(await go(small(a))) : go()
        case 'empty': { if (!reads) return go(); const x = NOTHING[name]; return x === undefined ? (name.startsWith('list') ? { items: [], next: null } : name === 'getManual' ? go() : null) : isThing(x) && name !== 'verify' ? { ...((await go()) as Thing), ...x } : x }
        case 'wrong': {
          if (name !== 'verify') return reads ? wrong(name, await go()) : go()
          const o = a[1] as { onCheck?: (c: Check) => void } | undefined, v = (await go([a[0], { ...o, onCheck: (c: Check) => o?.onCheck?.(lie(c)) }])) as Verification
          return { ...v, checks: v.checks.map(lie), ...(v.checks.length ? { result: 'broken' } : {}) }
        }
      }
      if (reads) throw new Error('The network did not answer')
      return { ok: false, error: { code: 'NETWORK' } }
    }
  },
}) as Adapter<WalletSession>
