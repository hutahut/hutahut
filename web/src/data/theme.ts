import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
const KEY = 'theme', heard = new Set<() => void>()
const now = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
/** The first paint is set by the small script in index.html. */
export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t
  try { localStorage.setItem(KEY, t) } catch { /* storage can be blocked */ }
  heard.forEach((f) => f())
}
export const useTheme = () => useSyncExternalStore((f) => { heard.add(f); return () => { heard.delete(f) } }, now)
