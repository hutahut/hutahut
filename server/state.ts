/** The few facts that every instance shares besides the world: how far the index is, what is wrong right now. The leader writes them. */
import type { Db } from './db.ts'
import { time } from '../core/time.ts'

export interface Facts {
  /** `absent`: no program at the address. `bare`: it is there and not set up yet. */ program: 'unknown' | 'absent' | 'bare' | 'open'
  upgradeAuthority: string | null; programHash: string | null; indexedSlot: number; chainSlot: number; seenAt: number; keeps: string
  relayLamports: string | null; logLamports: string | null; launchedAt: number | null
}
export interface Alarm { code: string; since: number; text: string }
export class State {
  now: Facts = { program: 'unknown', upgradeAuthority: null, programHash: null, indexedSlot: 0, chainSlot: 0, seenAt: 0, keeps: '890880', relayLamports: null, logLamports: null, launchedAt: null }
  alarms: Alarm[] = []
  private db: Db
  constructor(db: Db) { this.db = db }
  async pull() {
    const [facts, alarms] = await Promise.all([this.db.q('select value from meta where name = $1', ['facts']), this.db.q<{ code: string; since: number; text: string }>('select code, since, text from alarms order by since')])
    if (facts[0]) this.now = { ...this.now, ...(facts[0].value as Partial<Facts>) }
    this.alarms = alarms.map((a) => ({ code: a.code, since: Number(a.since), text: a.text }))
  }
  async set(some: Partial<Facts>) {
    const moved = (Object.keys(some) as (keyof Facts)[]).some((k) => this.now[k] !== some[k] && k !== 'seenAt' && k !== 'chainSlot' && k !== 'indexedSlot')
    this.now = { ...this.now, ...some }
    await this.db.q(`insert into meta (name, value) values ('facts', $1) on conflict (name) do update set value = meta.value || excluded.value`, [JSON.stringify(some)])
    if (moved) await this.db.tell('facts')
  }
  /** Null as the text: it is over. */
  async alarm(code: string, text: string | null) {
    const had = this.alarms.find((a) => a.code === code)
    if (text === null ? !had : had?.text === text) return
    if (text === null) await this.db.q('delete from alarms where code = $1', [code])
    else await this.db.q('insert into alarms (code, since, text) values ($1,$2,$3) on conflict (code) do update set text = excluded.text', [code, time.now(), text])
    await this.pull(); await this.db.tell('facts')
  }
  has(code: string) { return this.alarms.some((a) => a.code === code) }
}
