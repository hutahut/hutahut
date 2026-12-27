import type { Told } from './opening-run'

const base = import.meta.env.BASE_URL
/** The opening of the first visit. `go` lets the door open and answers when everything is light; `stop` ends it at once. */
export interface Opening { go: () => Promise<void>; stop: () => void }

export function openIn(box: HTMLElement): Opening {
  const canvas = document.createElement('canvas'), size = (): [number, number, number] => [innerWidth, innerHeight, Math.min(devicePixelRatio || 1, innerWidth < 760 ? 2 : 1.5)]
  let say: ((m: Told) => void) | null = null, may = false, over = false, worker: Worker | null = null, through: () => void = () => {}
  const done = new Promise<void>((ok) => { through = ok }), fit = () => say?.({ size: size() })
  const hear = (what: 'up' | 'through') => { if (what === 'up') canvas.classList.add('up'); else through() }
  canvas.setAttribute('aria-hidden', 'true'); box.append(canvas); addEventListener('resize', fit)
  const start = async () => {
    const got = await fetch(`${base}opening.webp`); if (!got.ok) throw new Error('no picture')
    const sheet = await createImageBitmap(await got.blob()); if (over) return
    /* In a worker it stays smooth while the page builds the yard. Where that is not possible, it runs on the page. */
    try {
      if (!('transferControlToOffscreen' in canvas)) throw new Error('no worker canvas')
      worker = new Worker(new URL('./opening.worker.ts', import.meta.url), { type: 'module' })
      await new Promise<void>((ok, no) => { worker!.onerror = no; worker!.onmessage = (e) => { if (e.data === 'ready') ok() }; setTimeout(no, 1500) })
      if (over) { worker.terminate(); return }
      worker.onmessage = (e: MessageEvent<'up' | 'through'>) => hear(e.data)
      const off = canvas.transferControlToOffscreen(); worker.postMessage({ canvas: off, sheet, size: size() }, [off, sheet]); say = (m) => worker?.postMessage(m)
    } catch { worker?.terminate(); worker = null; const { play } = await import('./opening-run'); if (over) return; say = play(canvas, sheet, size(), hear) }
    if (may) say({ go: true })
  }
  start().catch(through)
  return { go: () => { may = true; say?.({ go: true }); return done }, stop: () => { over = true; say?.({ end: true }); removeEventListener('resize', fit); through(); setTimeout(() => worker?.terminate(), 600) } }
}
