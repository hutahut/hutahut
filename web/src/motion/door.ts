import { calm } from './calm'

const SHUT = 430, HOLD = 90
let box: HTMLElement | null = null, busy = false
/** A page that needs a moment before it can be seen says so here, and the door waits for it. */
let ready: Promise<unknown> | null = null
export const holdDoor = (p: Promise<unknown>) => { ready = p }
const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms) })

/** The door of a hut falls shut, the page changes behind it, and it opens again. */
export async function pass(change: () => void) {
  box ??= document.querySelector<HTMLElement>('.door')
  if (!box || busy || calm()) { change(); return }
  busy = true; ready = null
  box.classList.add('on')
  void box.offsetWidth
  box.classList.add('shut')
  await wait(SHUT)
  change()
  await wait(HOLD)
  await Promise.race([ready ?? null, wait(1600)])
  box.classList.remove('shut')
  await wait(SHUT)
  box.classList.remove('on')
  busy = false
}
