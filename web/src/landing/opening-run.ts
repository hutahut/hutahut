import { BUILT, THROUGH, draw, type Sheet } from './opening-draw'

/** The first picture is there, everybody stands in place, everything is light. */
export type Heard = 'up' | 'built' | 'through'
export type Told = { size: [w: number, h: number, dpr: number] } | { go: true } | { end: true }
/** Runs the opening on a canvas, in a worker or on the page. It waits in front of the closed door until it is told to go. */
export function play(canvas: OffscreenCanvas | HTMLCanvasElement, sheet: Sheet, size: [number, number, number], tell: (what: Heard) => void) {
  const pen = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D
  let [w, h, d] = size, t0 = -1, last = 0, t = 0, may = false, opened: number | null = null, over = false, up = false, built = false
  const fit = () => { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d) }
  fit()
  const step = (ms: number) => {
    if (over) return
    if (t0 < 0) { t0 = ms; last = ms }
    /* A page that was busy goes on where it was, instead of leaping ahead. */
    t += Math.min(.09, (ms - last) / 1000) * 1.12; last = ms
    if (may && opened === null && t >= BUILT) opened = t
    pen.setTransform(d, 0, 0, d, 0, 0); draw(pen, w, h, t, sheet, opened)
    if (!up) { up = true; tell('up') }
    if (!built && t >= BUILT - .35) { built = true; tell('built') }
    if (opened !== null && t - opened >= THROUGH) { over = true; tell('through'); return }
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
  return (m: Told) => { if ('size' in m) { [w, h, d] = m.size; fit() } else if ('go' in m) may = true; else over = true }
}
