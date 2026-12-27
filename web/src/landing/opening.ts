import type { Heard, Told } from './opening-run'

/** How long the first picture may take, in ms. After that the visitor gets the page without an opening. */
const PATIENCE = 2600

const base = import.meta.env.BASE_URL
/** The opening of the first visit. `built` is the moment when everybody stands in place, `go` lets the door open and answers when everything is light, `stop` ends it at once. */
export interface Opening { built: Promise<void>; go: () => Promise<void>; stop: () => void }

export function openIn(box: HTMLElement): Opening {
  const canvas = document.createElement('canvas'), size = (): [number, number, number] => [innerWidth, innerHeight, Math.min(devicePixelRatio || 1, innerWidth < 760 ? 2 : 1.5)]
  let say: ((m: Told) => void) | null = null, may = false, over = false, worker: Worker | null = null, through: () => void = () => {}, stands: () => void = () => {}
  const built = new Promise<void>((ok) => { stands = ok }), done = new Promise<void>((ok) => { through = ok }), all = () => { stands(); through() }, fit = () => say?.({ size: size() })
  const late = setTimeout(() => { over = true; worker?.terminate(); all() }, PATIENCE)
  const hear = (what: Heard) => { if (over) return; if (what === 'up') { clearTimeout(late); canvas.classList.add('up') } else if (what === 'built') stands(); else all() }
  canvas.setAttribute('aria-hidden', 'true'); box.replaceChildren(canvas); addEventListener('resize', fit)
  const start = async () => {
    const got = await fetch(`${base}opening.webp`); if (!got.ok) throw new Error('no picture')
    const sheet = await createImageBitmap(await got.blob()); if (over) return
    /* In a worker it stays smooth while the page builds the yard. Where that is not possible, it runs on the page. */
    try {
      if (!('transferControlToOffscreen' in canvas)) throw new Error('no worker canvas')
      worker = new Worker(new URL('./opening.worker.ts', import.meta.url), { type: 'module' })
      await new Promise<void>((ok, no) => { worker!.onerror = no; worker!.onmessage = (e) => { if (e.data === 'ready') ok() }; setTimeout(no, 1500) })
      if (over) { worker.terminate(); return }
      worker.onmessage = (e: MessageEvent<Heard>) => hear(e.data)
      const off = canvas.transferControlToOffscreen(); worker.postMessage({ canvas: off, sheet, size: size() }, [off, sheet]); say = (m) => worker?.postMessage(m)
    } catch { worker?.terminate(); worker = null; const { play } = await import('./opening-run'); if (over) return; say = play(canvas, sheet, size(), hear) }
    if (may) say({ go: true })
  }
  start().catch(() => { clearTimeout(late); all() })
  return { built, go: () => { may = true; say?.({ go: true }); return done }, stop: () => { over = true; clearTimeout(late); say?.({ end: true }); removeEventListener('resize', fit); all(); setTimeout(() => worker?.terminate(), 600) } }
}
