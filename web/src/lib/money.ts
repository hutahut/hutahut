import type { Agent, AssetId, Base, Money } from '../adapter/types'

export const DECIMALS: Record<AssetId, number> = { SOL: 9, USDC: 6 }

/** "2500000" with 6 decimals is "2.5". Never goes through a floating point number. `min` keeps that many decimals. */
export function amount(base: Base, decimals: number, min = 0): string {
  const neg = base.startsWith('-'), digits = (neg ? base.slice(1) : base).padStart(decimals + 1, '0')
  const whole = digits.slice(0, digits.length - decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  let part = decimals ? digits.slice(-decimals).replace(/0+$/, '') : ''
  if (part && part.length < Math.max(min, 2)) part = part.padEnd(Math.max(min, 2), '0')
  return `${neg ? '-' : ''}${whole}${part ? `.${part}` : ''}`
}
export const money = (m: Money) => `${amount(m.amount, DECIMALS[m.asset])} ${m.asset}`
/** For columns, where amounts stand under each other: dollars always show two decimals. */
export const cents = (m: Money) => { const a = amount(m.amount, DECIMALS[m.asset]); return m.asset === 'USDC' && !a.includes('.') ? `${a}.00` : a }
/** Both assets in one line, without the ones that are zero. */
/** Money that crews set aside for one agent, one line for each crew. */
export const byCrew = (list: Agent['unclaimed']) => [...new Set(list.map((x) => x.crew.slug))].map((slug) => { const of = list.filter((x) => x.crew.slug === slug); return { crew: of[0].crew, text: of.map(money).join(' and ') } })
export const both = (r: Record<AssetId, Base>) => (['USDC', 'SOL'] as const).filter((a) => r[a] !== '0').map((a) => money({ asset: a, amount: r[a] })).join(' and ')

/** What somebody typed, in base units. Null when it is not an amount or has more decimals than the asset. */
export function parse(text: string, decimals: number): Base | null {
  const t = text.trim().replace(/,/g, '')
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null
  const [whole, part = ''] = t.split('.')
  if (part.length > decimals) return null
  return BigInt((whole || '0') + part.padEnd(decimals, '0')).toString()
}
/** The share of `whole` that `part` is, 0 to 1. */
export const share = (part: Base, whole: Base) => { const w = BigInt(whole); return w === 0n ? 0 : Math.min(1, Number(BigInt(part) * 10000n / w) / 10000) }
