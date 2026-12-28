/** The live line: one stream of events for the whole page, whoever listens. It comes back on its own, and nothing is lost in between. */
import type { Activity, Post } from '../types'
import { CONFIG } from '../../config'

type Said = Activity | 'changed' | 'lost'
interface Ear { tell: (what: Said) => void; /** Wants the activities themselves. */ all: boolean }
/** A page reads everything again when something changed, so it is told at most this often. */
const CALM = 2000, GONE_AFTER = 4000, WITHOUT = 15_000
const ears = new Set<Ear>()
let source: EventSource | null = null, lost = false, dirty = false, last = 0, timer = 0, gone = 0, stopping = 0, slow = 0

function changed() {
  dirty = true
  if (timer || document.hidden) return
  timer = window.setTimeout(() => { timer = 0; if (!dirty || document.hidden) return; dirty = false; last = Date.now(); for (const e of [...ears]) e.tell('changed') }, Math.max(60, CALM - (Date.now() - last)))
}
const said = (a: Activity) => { for (const e of [...ears]) if (e.all) e.tell(a); changed() }
function open() {
  source = new EventSource(`${CONFIG.apiBase}/stream`)
  const on = <T,>(name: string, f: (x: T) => void) => source!.addEventListener(name, (e) => { try { f(JSON.parse((e as MessageEvent<string>).data) as T) } catch { /* an event of a newer version */ } })
  source.onopen = () => { clearTimeout(gone); gone = 0; clearInterval(slow); slow = 0; if (lost) { lost = false; for (const e of [...ears]) if (e.all) e.tell('changed') } changed() }
  source.onerror = () => {
    // During a deployment the line moves to the next server in about two seconds. That is not worth a word.
    if (!gone && !lost) gone = window.setTimeout(() => { gone = 0; lost = true; for (const e of [...ears]) e.tell('lost'); slow = window.setInterval(changed, WITHOUT) }, GONE_AFTER)
    if (source?.readyState === EventSource.CLOSED) { source = null; setTimeout(() => { if (ears.size && !source) open() }, 3000) }
  }
  on<Post>('post', (post) => said({ id: `post-${post.log}-${String(post.index).padStart(12, '0')}`, at: post.receivedAt, kind: 'post', post }))
  on<Activity>('activity', said); on('changed', changed); on('withhold', changed)
}
function shut() { source?.close(); source = null; clearTimeout(gone); clearTimeout(timer); clearInterval(slow); gone = timer = slow = 0; lost = false }
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden && dirty) changed() })

export function subscribe(topic: { all?: true }, tell: (what: Said) => void) {
  const ear: Ear = { tell, all: !!topic.all }
  ears.add(ear); clearTimeout(stopping)
  if (!source) open()
  // From one page to the next everybody leaves for a moment. The line stays open for that.
  return () => { ears.delete(ear); if (!ears.size) stopping = window.setTimeout(() => { if (!ears.size) shut() }, 5000) }
}
/** After an action of this visitor: once at once, and again when the service has seen it on Solana. */
export function nudge() { changed(); for (const ms of [2500, 6000]) setTimeout(changed, ms) }
