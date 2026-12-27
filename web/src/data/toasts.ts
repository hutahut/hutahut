import { useSyncExternalStore } from 'react'

export interface Toast { id: number; text: string; leaving?: boolean }
let list: Toast[] = [], next = 1
const heard = new Set<() => void>(), tell = () => heard.forEach((f) => f())
export function toast(text: string) {
  const id = next++
  list = [...list.slice(-2), { id, text }]; tell()
  setTimeout(() => { list = list.map((t) => (t.id === id ? { ...t, leaving: true } : t)); tell() }, 4000)
  setTimeout(() => { list = list.filter((t) => t.id !== id); tell() }, 4260)
}
export const useToasts = () => useSyncExternalStore((f) => { heard.add(f); return () => { heard.delete(f) } }, () => list)
export function copy(text: string, said = 'Copied') {
  navigator.clipboard?.writeText(text).then(() => toast(said), () => toast('Copying is blocked here. Select the text to copy it.'))
}
