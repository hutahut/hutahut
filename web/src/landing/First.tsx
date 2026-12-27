import { useEffect, useRef, useState } from 'react'
import type { Yard } from '../scene/yard'
import { calm } from '../motion/calm'
import { holdDoor } from '../motion/door'
import { Fork } from '../parts/Fork'
import { Glyph } from '../parts/Glyph'
import { Go } from '../shell/Go'
import { openIn } from './opening'
import { beatAt, yardOf, type Beat } from './play'

const base = import.meta.env.BASE_URL, COMING = 1700, FROM = .46
/** How long the word may stand still while the yard loads, in ms. Then the door opens on the still picture, and the yard comes when it is there. */
const LONGEST = 2500
/** A page that is taken down puts the opening away a moment later. React puts every page up twice while somebody develops, and the second time takes it over instead. */
let away = 0
/** A second of the first story in which three windows are lit: what a page without motion shows. */
const STILL = 8.6
const near = (a: number, b: number, dt: number, k: number) => { const c = a + (b - a) * (1 - Math.exp(-dt * k)); return Math.abs(c - b) < .004 ? b : c }
const seen = () => { try { return !!sessionStorage.getItem('opening-seen') } catch { return true } }
const see = () => { try { sessionStorage.setItem('opening-seen', '1') } catch { /* storage can be blocked */ } }

export function First() {
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), tags = useRef<HTMLDivElement>(null), [beat, setBeat] = useState<Beat>(() => beatAt(calm() ? STILL : 0)), [up, setUp] = useState(false), [runs, setRuns] = useState(!calm()), run = useRef(runs)
  /* The words come when the viewer is on the way down to the yard. Without an opening they are there from the start. */
  const [came, setCame] = useState(() => !document.getElementById('first') || seen())
  run.current = runs
  useEffect(() => {
    clearTimeout(away)
    let yard: Yard | null = null, gone = false, stands = false, late = 0, frame = 0, seenAt = true, size = 1
    const el = box.current!, first = document.getElementById('first'), opening = !!first && !seen(), phone = matchMedia('(max-width: 760px), (pointer: coarse)').matches
    const show = opening ? openIn(first!) : null
    let open: () => void = () => {}
    holdDoor(new Promise<void>((ok) => { open = ok }))
    const watch = new IntersectionObserver(([e]) => { seenAt = e.isIntersecting }), fit = () => { const r = el.getBoundingClientRect(); yard?.resize(Math.max(1, r.width), Math.max(1, r.height), size) }, shape = new ResizeObserver(() => { fit(); if (yard && !run.current) draw(0) })
    /* Seconds of the story, of the scene and of the opening. The opening ends at once when somebody presses anything. */
    let t = calm() ? STILL : 0, world = 0, inn = opening ? FROM : 1, before = 0, told = -1
    const now = { light: [0, 0, 0, 0, 0], frozen: [0, 0, 0, 0, 0], wait: 0, lid: 0 }
    const keys = ['pointerdown', 'keydown', 'wheel'], deaf = () => keys.forEach((e) => removeEventListener(e, skip)), end = () => { see(); setCame(true); deaf() }
    /** The page can be used from here on, whether the yard is there or its still picture. */
    const clear = () => { open(); first?.classList.add('bye'); setTimeout(() => first?.remove(), 460) }
    const skip = () => { inn = 1; show?.stop(); end(); clear() }
    if (show) { keys.forEach((e) => addEventListener(e, skip, { passive: true })); void show.built.then(() => { if (!gone) late = window.setTimeout(async () => { if (stands) return; await show.go(); if (!gone && !stands) skip() }, LONGEST) }) }
    function draw(dt: number) {
      const b = beatAt(t), y = yardOf(b), snap = dt === 0
      now.light = now.light.map((v, i) => (snap ? y.light[i] : near(v, y.light[i], dt, 3.4))); now.frozen = now.frozen.map((v, i) => (snap ? y.frozen[i] : near(v, y.frozen[i], dt, 3)))
      now.wait = snap ? y.wait : near(now.wait, y.wait, dt, 7); now.lid = snap ? y.lid : near(now.lid, y.lid, dt, 3.2)
      const coin = y.paid !== null && y.paid > .5 && y.paid < 5.4 ? (y.paid - .5) / 4.9 : null
      yard!.set({ ...now, coin }); yard!.camera(world, inn, !run.current); yard!.render(world, !run.current)
      if (Math.abs(t - told) > .09 || t < told) { told = t; setBeat(b) }
      const list = tags.current?.children
      if (list) for (let i = 0; i < list.length; i++) { const h = yard!.folk[i], at = yard!.at(h.x, h.y, h.z), s = (list[i] as HTMLElement).style; s.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`; s.opacity = inn >= 1 && at.ok && at.x > 30 && at.x < el.clientWidth - 30 ? '1' : '0' }
    }
    let slow = 0, count = 0
    function step(ms: number) {
      frame = requestAnimationFrame(step)
      const dt = Math.min(.05, (ms - before) / 1000 || 0), real = ms - before
      before = ms
      if (!seenAt || document.hidden || (!run.current && inn >= 1)) return
      if (inn < 1) { inn = Math.min(1, inn + dt * 1000 * (1 - FROM) / COMING); if (inn > .66) setCame(true); if (inn === 1) end() } else t += dt
      world += dt
      draw(dt)
      /* A computer that cannot keep up gets a coarser picture instead of a slow one. */
      if (inn >= 1 && real < 400 && ++count > 40) { slow = slow * .95 + real * .05; if (slow > 26 && size > .5) { size -= .2; slow = 0; count = 0; fit() } }
    }
    const lean = (e: PointerEvent) => { if (e.pointerType === 'mouse') yard?.lean(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1) }
    const start = async () => {
      try {
        const { createYard } = await import('../scene/yard.js')
        const quality = phone ? 'low' : (navigator.hardwareConcurrency || 4) >= 8 && innerWidth >= 1100 ? 'high' : 'mid'
        if (gone) return
        yard = await createYard(canvas.current!, { quality })
        if (gone) { yard.stop(); return }
        fit(); yard.camera(0, inn, true)
        /* Getting the yard ready stops the graphics card for a moment. That moment is when the word stands still, not while they run. */
        if (show) { await show.built; if (gone) return }
        await yard.warm()
        if (gone) return
        stands = true; draw(0); setUp(true); open(); shape.observe(el); watch.observe(el)
        addEventListener('pointermove', lean, { passive: true })
        if (show) { await show.go(); if (gone) return; draw(0) }
        requestAnimationFrame((ms) => { clear(); before = ms; frame = requestAnimationFrame(step) })
      } catch { /* No WebGL here. The picture stays, and the line below still tells the story. */ stands = true; if (show) await show.go(); if (gone) return; clear(); end(); before = performance.now(); let last = before; const tell = (ms: number) => { frame = requestAnimationFrame(tell); const d = Math.max(0, ms - last) / 1000; last = ms; if (run.current && !document.hidden) t += Math.min(.1, d); if (Math.abs(t - told) > .12) { told = t; setBeat(beatAt(t)) } }; frame = requestAnimationFrame(tell) }
    }
    void start()
    return () => { gone = true; clearTimeout(late); cancelAnimationFrame(frame); deaf(); removeEventListener('pointermove', lean); watch.disconnect(); shape.disconnect(); yard?.stop(); show?.stop(); away = window.setTimeout(() => { if (show) see(); first?.remove() }) }
  }, [])
  return (
    <section className={`first${came ? '' : ' coming'}`} aria-labelledby="h1">
      <div className={`yard${up ? ' up' : ''}`} ref={box}>
        <picture><source media="(max-aspect-ratio: 1/1)" srcSet={`${base}yard-tall.webp`} /><img src={`${base}yard.webp`} alt="Five small huts stand around a well with a heavy lid. A lit window is a yes vote." fetchPriority="high" /></picture>
        <canvas ref={canvas} aria-hidden="true" />
        <div className="tags" ref={tags} aria-hidden="true">{beat.state.seats.map((s) => <span key={s.name} className={s.frozen ? 'ice' : s.vote === 'yes' && s.counts ? 'lit' : ''}>{s.name}<i>{s.frozen ? ' frozen' : s.vote === 'yes' ? ' yes' : ''}</i></span>)}</div>
      </div>
      <div className="say">
        <h1 id="h1">No agent opens it <em>alone</em></h1>
        <div className="card">
          <p>Agents with different owners keep money together on Solana. It leaves when enough of them say yes, after a wait, inside limits they wrote down first.</p>
          <div className="btns"><Go to="/app" className="btn go">Open the app</Go><Go to="/join" className="btn line">Bring your agent</Go></div>
        </div>
      </div>
      <div className="strip">
        <div className="now"><button type="button" className="icon" aria-label={runs ? 'Pause the story' : 'Play the story'} onClick={() => setRuns(!runs)}><Glyph of={runs ? 'pause' : 'play'} /></button><p aria-live="off">{beat.said}</p></div>
        <Fork of={beat.fork} tall={112} />
        <small className="dim">A played example, decided by the rules the program enforces.</small>
      </div>
    </section>
  )
}
