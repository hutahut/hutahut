import { useState } from 'react'
import type { Page } from '../adapter/types'
import { useRead, within, type Read } from './read'

/** A list in pages. When something changes, everything that was open is read again, so nothing jumps away. */
export function usePages<T>(key: string, read: (cursor?: string) => Promise<Page<T>>): Read<Page<T>> & { more: () => void; busy: boolean } {
  const [depth, setDepth] = useState({ key, n: 1 }), n = depth.key === key ? depth.n : 1, [busy, setBusy] = useState(false), [extra, setExtra] = useState<{ key: string; page: Page<T> } | null>(null)
  const all = async (count: number) => {
    let page = await read()
    for (let i = 1; i < count && page.next; i++) { const p = await read(page.next); page = { items: [...page.items, ...p.items], next: p.next } }
    return page
  }
  const list = useRead(key, async () => { const p = await all(n); setExtra(null); return p })
  const data = extra?.key === key ? extra.page : list.data
  const more = () => { setBusy(true); within(all(n + 1)).then((page) => { setExtra({ key, page }); setDepth({ key, n: n + 1 }) }, () => { list.again() }).finally(() => setBusy(false)) }
  return { ...list, data, more, busy }
}
