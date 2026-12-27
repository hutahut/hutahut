import { useEffect, useLayoutEffect } from 'react'
import { Outlet, useLocation, useNavigationType } from 'react-router'
import { partOf } from '../lib/part'
import { calm } from '../motion/calm'
import { Toasts } from './Toasts'
import { Mark } from '../parts/Mark'
import { WalletList } from './WalletList'
import { Seek } from './Seek'

const places = new Map<string, number>()
/** How long a page may still be unfolding after Back, in ms. */
const SETTLES = 500

/** Holds the page at `y` while it unfolds, unless somebody moves it. */
function hold(y: number) {
  const until = performance.now() + SETTLES, hands = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
  let frame = 0
  const stop = () => { cancelAnimationFrame(frame); hands.forEach((h) => removeEventListener(h, stop)) }
  const step = () => {
    if (Math.abs(scrollY - y) >= 1) scrollTo({ top: y, behavior: 'instant' })
    if (performance.now() < until) frame = requestAnimationFrame(step); else stop()
  }
  hands.forEach((h) => addEventListener(h, stop, { passive: true }))
  frame = requestAnimationFrame(step)
  return stop
}

/** Back and forward return to where the page was. A link goes to the top, or to the part it names. */
function useScroll() {
  const { key, hash, pathname } = useLocation(), how = useNavigationType()
  useEffect(() => { history.scrollRestoration = 'manual' }, [])
  useEffect(() => {
    if (hash) {
      partOf(hash)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' })
    } else if (how === 'POP') {
      const y = places.get(key)
      if (y !== undefined) return hold(y)
      scrollTo(0, 0)
    }
  }, [key, hash, how])
  /* Only for another page. A filter or a sort order changes the address too, and the page stays where it is. */
  useEffect(() => { if (how !== 'POP' && !location.hash.slice(1)) scrollTo(0, 0) }, [pathname])
  /* Before the browser draws the next page: a shorter one is cut to its own height, and that is not where the last one was left. */
  useLayoutEffect(() => {
    const note = () => { places.set(key, scrollY) }
    if (how === 'REPLACE') note()
    addEventListener('scroll', note, { passive: true })
    return () => { removeEventListener('scroll', note) }
  }, [key])
}

/** A browser scrolls a text field only until its caret can be seen. With Tab the whole field comes out from under the bar. */
function useWholeField() {
  useEffect(() => {
    const show = (e: KeyboardEvent) => { if (e.key === 'Tab' && e.target instanceof HTMLTextAreaElement) e.target.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }) }
    addEventListener('keyup', show)
    return () => { removeEventListener('keyup', show) }
  }, [])
}

export function Root() {
  useScroll()
  useWholeField()
  /* The paper of the opening belongs to the landing. On any other page it goes at once. */
  const { pathname } = useLocation()
  useLayoutEffect(() => { if (pathname !== '/') document.getElementById('first')?.remove() }, [pathname])
  return <><Outlet /><Seek /><WalletList /><Toasts /><div className="door" aria-hidden="true"><div><Mark dark /><i /></div></div></>
}
