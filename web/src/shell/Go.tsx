import type { MouseEvent, Ref } from 'react'
import { Link, useLocation, useNavigate, type LinkProps, type To } from 'react-router'
import { pass } from '../motion/door'

const inside = (path: string) => path !== '/' && path !== ''
const pathOf = (to: To, here: string) => (typeof to === 'string' ? to.split(/[?#]/)[0] : to.pathname) || here

/** Goes to another page. Between the landing and everything else the door shuts and opens. */
export function useGo() {
  const navigate = useNavigate(), { pathname } = useLocation()
  return (to: To) => { if (inside(pathOf(to, pathname)) === inside(pathname)) void navigate(to); else void pass(() => { void navigate(to) }) }
}
/** Every link inside the site. */
export function Go({ to, onClick, ref, ...rest }: LinkProps & { ref?: Ref<HTMLAnchorElement> }) {
  const { pathname } = useLocation(), go = useGo()
  const press = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || rest.target === '_blank') return
    if (inside(pathOf(to, pathname)) === inside(pathname)) return
    e.preventDefault()
    go(to)
  }
  return <Link to={to} onClick={press} ref={ref} {...rest} />
}
