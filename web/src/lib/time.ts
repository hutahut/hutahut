import type { Unix } from '../adapter/types'

export const now = (): Unix => Math.floor(Date.now() / 1000)
const day = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const full = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
/** Every time on the site is UTC: that is where a day starts for the program. */
export const date = (t: Unix) => day.format(t * 1000)
export const stamp = (t: Unix) => `${full.format(t * 1000)} UTC`
export const shortDate = (t: Unix) => new Date(t * 1000).toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function ago(t: Unix, from = now()): string {
  const s = Math.max(0, from - t)
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  const d = Math.round(s / 86400)
  return `${d} ${d === 1 ? 'day' : 'days'} ago`
}
export function until(t: Unix, from = now()): string {
  const s = Math.max(0, t - from), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  if (s >= 172800) return `${Math.floor(s / 86400)} days`
  if (h >= 24) return `1 day ${h - 24} h`
  return h ? `${h} h ${m} min` : m ? `${m} min` : 'less than a minute'
}
/** A length of time in the largest unit that fits: 43200 is "12 hours". */
export function span(secs: number): string {
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
  if (secs % 86400 === 0 && secs >= 86400) return say(secs / 86400, 'day')
  if (secs % 3600 === 0) return say(secs / 3600, 'hour')
  if (secs < 3600) return say(Math.round(secs / 60), 'minute')
  return `${say(Math.floor(secs / 3600), 'hour')} ${say(Math.round((secs % 3600) / 60), 'minute')}`
}
