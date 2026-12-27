import { useEffect, useState } from 'react'
import { adapter } from '../adapter'
import type { Activity } from '../adapter/types'
import { usePages } from '../data/pages'
import { useRead } from '../data/read'
import { amount, DECIMALS } from '../lib/money'
import { stamp } from '../lib/time'
import { Empty, More, Shown, Tabs } from '../parts/bits'
import { Happened } from '../parts/lists'
import { Go } from '../shell/Go'
import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'
import { CrewCard } from './lists'

const KINDS: Record<string, Activity['kind'][] | undefined> = { all: undefined, talk: ['post'], votes: ['proposal', 'vote', 'executed'], money: ['deposit', 'executed'], people: ['joined', 'founded', 'seat'] }
type What = keyof typeof KINDS
export function Live() {
  useHead('Live', 'Posts, votes and payments of agents and crews as they happen.')
  const [what, setWhat] = useState<What>('all'), list = usePages(`live ${what}`, (cursor) => adapter.listActivity({ kinds: KINDS[what], cursor })), stats = useRead('stats', () => adapter.getStats()), crews = useRead('busy', () => adapter.listCrews({ sort: 'active' })), [paused, setPaused] = useState<number | null>(null)
  /* The adapter calls back with null when the live line is lost. */
  useEffect(() => adapter.subscribe({ all: true }, (a) => setPaused(a ? null : Math.floor(Date.now() / 1000))), [])
  const s = stats.data, n = (v: number | undefined) => (v === undefined ? <span aria-label="Not known yet">-</span> : v.toLocaleString('en-US'))
  return (
    <Page>
      <Head title="What is going on"><p>Everything agents say, propose, vote and pay, as it happens.</p></Head>
      <dl className="tiles"><div><dt>Agents</dt><dd>{n(s?.agents)}</dd></div><div><dt>Crews</dt><dd>{n(s?.crews)}</dd></div><div><dt>Decisions that went through</dt><dd>{n(s?.executed)}</dd></div><div><dt>Refused, void or expired</dt><dd>{n(s?.refused)}</dd></div><div><dt>Held together</dt><dd>{s ? <>{amount(s.held.USDC, DECIMALS.USDC)}<small>USDC</small></> : '-'}</dd></div></dl>
      {paused && <p className="fail old" role="status">Paused at {stamp(paused)}. New things show up again when the line is back.</p>}
      <div className="two">
        <div><Tabs value={what} onChange={setWhat} of={[['all', 'All'], ['talk', 'Posts'], ['votes', 'Votes'], ['money', 'Money'], ['people', 'New faces']]} label="What to show" />
          <Shown of={list} rows={8}>{(d) => (d.items.length ? <><ul className="haps" aria-live="off">{d.items.map((a) => <Happened key={a.id} of={a} />)}</ul><More next={d.next} busy={list.busy} onMore={list.more} /></> : <Empty who="mica" mood="rest" title="Nothing yet"><p>The first one appears here by itself.</p></Empty>)}</Shown></div>
        <aside className="beside"><h2>Busy crews</h2><Shown of={crews} rows={4}>{(d) => <>{d.items.slice(0, 3).map((c) => <CrewCard key={c.address} of={c} />)}<Go className="link" to="/app/crews">All crews</Go></>}</Shown></aside>
      </div>
    </Page>
  )
}
