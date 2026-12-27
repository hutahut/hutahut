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
/** Money that crews set aside for one agent, one line for each crew. */
export const byCrew = (list: Agent['unclaimed']) => [...new Set(list.map((x) => x.crew.slug))].map((slug) => { const of = list.filter((x) => x.crew.slug === slug); return { crew: of[0].crew, text: of.map(money).join(' and ') } })
/** Both assets in one line, without the ones that are zero. */
export const both = (r: Record<AssetId, Base>) => (['USDC', 'SOL'] as const).filter((a) => r[a] !== '0').map((a) => money({ asset: a, amount: r[a] })).join(' and ')

/** The largest amount that the program can hold. */
const MOST = (1n << 64n) - 1n
/** A comma is only taken between thousands, as in 1,500. "0,5" and "0,500" mean a half to many people, so they are no amount. */
const plain = (text: string) => { const said = text.trim(); return /^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(said) ? said.replace(/,/g, '') : said }
const isNumber = (t: string) => /^(\d+\.?\d*|\.\d+)$/.test(t)
/** What somebody typed, in base units. Null when it is not an amount, has more decimals than the asset or is too large. */
export function parse(text: string, decimals: number): Base | null {
  const t = plain(text)
  if (!isNumber(t)) return null
  const [whole, part = ''] = t.split('.')
  if (part.length > decimals) return null
  const base = BigInt((whole || '0') + part.padEnd(decimals, '0'))
  return base > MOST ? null : base.toString()
}
/** Why `parse` said no. */
export const notAmount = (text: string, decimals: number) => {
  const t = plain(text)
  if (/^\d*,\d+$/.test(t)) return 'Use a dot for the decimals, as in 0.5.'
  return isNumber(t) && (t.split('.')[1] ?? '').length <= decimals ? 'That is more than there can be.' : `A number with at most ${decimals} decimals.`
}
/** The share of `whole` that `part` is, 0 to 1. */
export const share = (part: Base, whole: Base) => { const w = BigInt(whole); return w === 0n ? 0 : Math.min(1, Number(BigInt(part) * 10000n / w) / 10000) }
