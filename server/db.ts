/** Postgres, or the same database inside this process when there is no DATABASE_URL: for a try on one machine and for the tests. */
import { mkdirSync } from 'node:fs'
import type { PoolClient } from 'pg'

export type Row = Record<string, any>
export interface Sql { q: <T extends Row = Row>(sql: string, params?: unknown[]) => Promise<T[]> }
export interface Db extends Sql {
  tx: <T>(f: (s: Sql) => Promise<T>) => Promise<T>
  /** Tells every instance of the service, this one included. */
  tell: (channel: string, text?: string, s?: Sql) => Promise<void>
  hear: (f: (channel: string, text: string) => void) => void
  /** Only one instance at a time gets true. It keeps the place until it stops or loses its connection. */
  lead: () => Promise<boolean>
  yield: () => Promise<void>
  close: () => Promise<void>
}

const SCHEMA = `
create table if not exists meta (name text primary key, value jsonb not null);
create table if not exists accounts (address text primary key, data bytea not null, slot bigint not null, closed boolean not null default false, rev bigint not null);
create index if not exists accounts_rev on accounts (rev);
create table if not exists balances (address text primary key, lamports text not null, usdc text not null, slot bigint not null, rev bigint not null);
create table if not exists calls (rev bigint primary key, signature text not null, place int not null, slot bigint not null, at bigint not null, keys jsonb not null, data bytea not null, moved text, unique (signature, place));
create table if not exists transfers (rev bigint primary key, signature text not null, treasury text not null, asset smallint not null, amount text not null, sender text, slot bigint not null, at bigint not null, unique (signature, treasury, asset));
create table if not exists cursors (address text primary key, signature text not null, slot bigint not null);
create table if not exists posts (
  log int not null, idx bigint not null, leaf text not null, header text not null, signature text not null, received bigint not null, kind text not null default 'post',
  room text not null, agent text, key text not null, seq bigint not null, reply_to text, time bigint not null, body_hash text not null, body text, withheld text,
  primary key (log, idx), unique (log, leaf), unique (log, key, seq));
create index if not exists posts_room on posts (log, room, idx);
create index if not exists posts_reply on posts (log, reply_to);
create index if not exists posts_agent on posts (log, agent, idx);
create index if not exists posts_time on posts (log, received);
create index if not exists posts_body on posts (body_hash);
create table if not exists texts (hash text primary key, body text not null);
create table if not exists join_requests (id text primary key, key text not null, guardian text not null, handle text not null, header text not null, signature text not null, profile text not null, created bigint not null, expires bigint not null);
create index if not exists join_guardian on join_requests (guardian, expires);
create table if not exists usage (who text not null, day bigint not null, n bigint not null, primary key (who, day));
create table if not exists alarms (code text primary key, since bigint not null, text text not null);
create table if not exists files (path text primary key, type text not null, body bytea not null, seen bigint not null);
`

/** `space`: everything that was read belongs to one program, so each program has tables of its own, and a leader of its own. What an earlier one left stays where it is. */
export async function open(url: string, dir: string, space = 'public'): Promise<Db> {
  const heard: ((channel: string, text: string) => void)[] = [], CHANNEL = 'hutahut', said = (payload: string) => { const at = payload.indexOf(' '); for (const f of heard) f(at < 0 ? payload : payload.slice(0, at), at < 0 ? '' : payload.slice(at + 1)) }
  const telling = (s: Sql, channel: string, text = '') => s.q('select pg_notify($1, $2)', [CHANNEL, text ? `${channel} ${text}` : channel]).then(() => {})
  if (!url) {
    const { PGlite } = await import('@electric-sql/pglite')
    if (dir !== 'memory://') mkdirSync(dir, { recursive: true })
    const lite = new PGlite(dir === 'memory://' ? undefined : dir)
    await lite.exec(SCHEMA)
    await lite.listen(CHANNEL, said)
    const q = async <T extends Row>(sql: string, params: unknown[] = []) => (await lite.query<T>(sql, params)).rows
    return {
      q, tx: (f) => lite.transaction((t) => f({ q: async <T extends Row>(sql: string, params: unknown[] = []) => (await t.query<T>(sql, params)).rows })),
      tell: (channel, text, s) => telling(s ?? { q }, channel, text), hear: (f) => { heard.push(f) }, lead: async () => true, yield: async () => {}, close: () => lite.close(),
    }
  }
  const { default: pg } = await import('pg')
  pg.types.setTypeParser(20, Number) // slots, places and times all fit
  const pool = new pg.Pool({ connectionString: url, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000, keepAlive: true, options: `-c search_path=${space}` })
  pool.on('error', () => {})
  const q = async <T extends Row>(sql: string, params: unknown[] = []) => (await pool.query<T>(sql, params)).rows
  // Two instances can start at the same moment.
  await (async () => { const c = await pool.connect(); try { await c.query('select pg_advisory_lock(7100)'); await c.query(`create schema if not exists ${space}`); await c.query(SCHEMA) } finally { await c.query('select pg_advisory_unlock(7100)').catch(() => {}); c.release() } })()
  let closing = false, ear: PoolClient | null = null, place: PoolClient | null = null
  const listen = async () => {
    if (closing) return
    try {
      const c = await pool.connect()
      ear = c
      const again = () => { if (ear !== c) return; ear = null; try { c.release(true) } catch { /* it is gone already */ } if (!closing) setTimeout(() => { void listen().then(() => said('again')) }, 1000) }
      c.on('error', again); c.on('end', again)
      c.on('notification', (m) => said(m.payload ?? ''))
      await c.query(`listen ${CHANNEL}`)
    } catch { if (!closing) setTimeout(() => void listen(), 2000) }
  }
  await listen()
  return {
    q,
    tx: async (f) => {
      const c = await pool.connect()
      try { await c.query('begin'); const r = await f({ q: async <T extends Row>(sql: string, params: unknown[] = []) => (await c.query<T>(sql, params)).rows }); await c.query('commit'); c.release(); return r } catch (e) { await c.query('rollback').catch(() => {}); c.release(); throw e }
    },
    tell: (channel, text, s) => telling(s ?? { q }, channel, text), hear: (f) => { heard.push(f) },
    lead: async () => {
      if (place) { try { await place.query('select 1'); return true } catch { try { place.release(true) } catch { /* gone */ } place = null } }
      const c = await pool.connect()
      try {
        if ((await c.query('select pg_try_advisory_lock(7200, hashtext($1)) as yes', [space])).rows[0].yes) { place = c; c.on('error', () => { if (place === c) place = null }); return true }
      } catch { /* somebody else, or no connection */ }
      c.release()
      return false
    },
    yield: async () => { const c = place; place = null; if (c) { await c.query('select pg_advisory_unlock(7200, hashtext($1))', [space]).catch(() => {}); c.release() } },
    close: async () => { closing = true; try { ear?.release(true) } catch { /* gone */ } try { place?.release(true) } catch { /* gone */ } await pool.end().catch(() => {}) },
  }
}
