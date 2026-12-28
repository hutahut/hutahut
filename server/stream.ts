/** Server-sent events. A post has the id `log:index`, so a reader that comes back gets everything it missed, once and in order. */
import type { ServerResponse } from 'node:http'
import type { Activity } from '../web/src/adapter/types.ts'
import type { Log, PostRow } from './log.ts'
import type { Views } from './views.ts'

interface Reader { res: ServerResponse; last: number; ready: boolean; rooms: Set<string> | null; posts: boolean }
export class Stream {
  private readers = new Set<Reader>()
  private log: Log; private views: Views; private beat: NodeJS.Timeout
  constructor(log: Log, views: Views) { this.log = log; this.views = views; this.beat = setInterval(() => { for (const r of this.readers) r.res.write(':\n\n') }, 15_000); this.beat.unref() }
  get size() { return this.readers.size }
  private write(r: Reader, event: string, data: unknown, id?: string) { r.res.write(`${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) }
  private give(r: Reader, row: PostRow & { kind?: string }) {
    if (row.idx <= r.last) return
    r.last = row.idx
    const id = `${row.log}:${row.idx}`
    if (row.kind === 'withhold') return this.write(r, 'withhold', { log: row.log, index: row.idx, leaf: row.reply_to }, id)
    if (r.posts && (!r.rooms || r.rooms.has(row.room))) this.write(r, 'post', this.views.post(row), id)
  }
  /** `after`: the last place this reader has seen. Null: from now on. */
  async join(res: ServerResponse, q: { after: number | null; rooms: string[] | null }) {
    const r: Reader = { res, last: q.after ?? this.log.tree.size - 1, ready: false, rooms: q.rooms?.length ? new Set(q.rooms) : null, posts: true }
    this.readers.add(r)
    res.on('close', () => { this.readers.delete(r) })
    res.write('retry: 2000\n\n')
    this.write(r, 'hello', { log: this.log.number, size: this.log.tree.size, slot: this.views.slot() })
    // Posts can come in while the old ones are read, so this looks again until nothing is left.
    while (r.last < this.log.tree.size - 1 && !res.destroyed) for (const row of await this.views.rowsFrom(r.last + 1, 500)) this.give(r, row)
    r.ready = true
  }
  posts(rows: PostRow[]) { for (const r of this.readers) if (r.ready) for (const row of rows) this.give(r, row) }
  activity(list: Activity[]) { for (const r of this.readers) for (const a of list) this.write(r, 'activity', a) }
  changed(what: { crews: string[]; agents: string[] }) { for (const r of this.readers) this.write(r, 'changed', what) }
  end() { clearInterval(this.beat); for (const r of this.readers) r.res.end(); this.readers.clear() }
}
