/** The rules of docs/reference/rules.mjs for the site. The only place where BigInt, asset numbers and the contract's strings meet. */
import type { AssetId, Base, Charter, ProgramErrorCode } from './adapter/types'
import { Refused, type AssetIndex, type ModelCharter } from '../../docs/reference/rules.mjs'

export * from '../../docs/reference/rules.mjs'
export const ASSETS: AssetId[] = ['SOL', 'USDC']
export const assetIndex = (a: AssetId): AssetIndex => (a === 'SOL' ? 0 : 1)
const pair = (r: Record<AssetId, Base>): [bigint, bigint] => [BigInt(r.SOL), BigInt(r.USDC)]
export const record = (p: readonly bigint[]): Record<AssetId, Base> => ({ SOL: String(p[0]), USDC: String(p[1]) })

export const toCharter = (c: ModelCharter, textHash: string): Charter => ({
  ...c, windowSecs: c.windowSecs as Charter['windowSecs'], capPerPayment: record(c.capPerPayment), capPerWindow: record(c.capPerWindow), textHash,
})
export const toModel = ({ textHash: _, ...c }: Charter): ModelCharter => ({ ...c, capPerPayment: pair(c.capPerPayment), capPerWindow: pair(c.capPerWindow) })

/** Runs one step of the model. Null when it went through, else the reason of the refusal. */
export function refusal(step: () => void): ProgramErrorCode | null {
  try { step(); return null } catch (e) { if (e instanceof Refused) return e.code as ProgramErrorCode; throw e }
}
