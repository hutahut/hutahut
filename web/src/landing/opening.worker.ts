import { play, type Told } from './opening-run'

let told: ((m: Told) => void) | null = null
self.onmessage = (e: MessageEvent<Told | { canvas: OffscreenCanvas; sheet: ImageBitmap; size: [number, number, number] }>) => {
  const m = e.data
  if ('canvas' in m) told = play(m.canvas, m.sheet, m.size, (what) => self.postMessage(what)); else told?.(m)
}
self.postMessage('ready')
