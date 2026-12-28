/** One action, one signature of the wallet. The transaction is made here, tried out before the wallet opens, and followed until Solana has it. */
import type { WalletAccount } from '@wallet-standard/base'
import type { ActionOptions, ErrorCode, Result, Sent, UiError } from '../types'
import type { WalletSession } from '../../wallet/store'
import { encode } from '../../../../core/bytes.ts'
import { Refusal } from '../../../../core/errors.ts'
import { Rpc, RpcError, Unreachable } from '../../../../core/rpc.ts'
import { budget, message, open, wire, type Ix } from '../../../../core/tx.ts'
import { CONFIG } from '../../config'
import { factsNow } from '../../data/site'
import { money } from '../../lib/money'
import { nudge } from './line'

/** Through the service first, which has an RPC server that takes transactions, and through a public one when it does not answer. */
export const rpc = new Rpc([`${CONFIG.apiBase}/rpc`, CONFIG.rpcUrl])
interface SignFeature { 'solana:signTransaction'?: { signTransaction: (...i: { account: WalletAccount; chain: string; transaction: Uint8Array }[]) => Promise<readonly { signedTransaction: Uint8Array }[]> }; 'solana:signAndSendTransaction'?: { signAndSendTransaction: (...i: { account: WalletAccount; chain: string; transaction: Uint8Array }[]) => Promise<readonly { signature: Uint8Array }[]> } }

/** Something is wrong with what was typed. */
export class Wrong extends Error { field: string; constructor(field: string, text: string) { super(text); this.field = field } }
export interface Made<T> { ixs: Ix[]; more?: T; /** Lamports that leave the wallet besides the network cost. */ costs?: bigint }
const sol = (n: bigint) => money({ asset: 'SOL', amount: String(n) })

const saidNo = (e: unknown) => { const x = e as { code?: number; message?: string } | null; return x?.code === 4001 || /reject|denied|cancel|declin|closed/i.test(String(x?.message ?? e)) }
function errorOf(e: unknown, signature?: string): UiError {
  const more = signature ? { signature } : {}
  if (e instanceof Wrong) return { code: 'VALIDATION', field: e.field, text: e.message }
  if (e instanceof Refusal && e.code === 'UNCONFIRMED' && e.message.endsWith('Nothing changed.')) return { code: 'VALIDATION', text: 'It took too long, so nothing changed. Try again.' }
  if (e instanceof Refusal) return e.code === 'FAILED' ? { code: 'VALIDATION', text: `Solana refused it: ${e.message}.`, ...more } : { code: e.code as ErrorCode, ...(e.message && e.message !== e.code ? { text: e.message } : {}), ...more }
  if (e instanceof RpcError && /blockhash/i.test(e.message)) return { code: 'VALIDATION', text: 'It took too long to sign, so nothing was sent. Try again.' }
  if (e instanceof RpcError) return { code: 'VALIDATION', text: `Solana refused it: ${e.message}` }
  if (e instanceof Unreachable) return { code: 'NETWORK' }
  throw e
}

export async function act<T extends object>(o: ActionOptions, w: WalletSession, make: () => Promise<Made<T>>): Promise<Result<Sent & T>> {
  const stopped = () => { if (o.signal?.aborted) throw new Refusal('WALLET_REJECTED') }, features = w.wallet.features as SignFeature
  let signature: string | undefined
  try {
    o.onProgress('checking')
    if (factsNow() && factsNow()!.state !== 'open') throw new Wrong('', 'The program is not on Solana yet, so there is nothing to sign today.')
    if (!w.account.chains.includes(CONFIG.chain)) throw new Refusal('WALLET_WRONG_NETWORK')
    let made!: Made<T>, units = 0
    const price = await rpc.price()
    for (let i = 0; ; i++) try {
      made = await make()
      const [{ blockhash }, purse, least] = await Promise.all([rpc.blockhash(), rpc.account(w.address, 'confirmed'), rpc.rent(0)]), has = purse?.lamports ?? 0n, missing = (made.costs ?? 0n) + 5_000n + least - has
      // An account may be emptied, but not be left with less than its storage. Below that the wallet has too little in any case.
      if (missing > 0n && has < (made.costs ?? 0n) + 105_000n) throw new Refusal('NOT_ENOUGH_SOL', `About ${sol(missing)} is missing.`)
      units = (await rpc.simulate(wire(message(w.address, blockhash, [budget.limit(600_000), budget.price(1n), ...made.ixs])))).units
      break
    } catch (e) { if (i < 2 && e instanceof Refusal && e.code === 'MissingRecord') continue; throw e } // a vote came in between
    stopped()
    const { blockhash, lastValidBlockHeight } = await rpc.blockhash(), tx = wire(message(w.address, blockhash, [budget.limit(Math.ceil(units * 1.2) + 3_000), budget.price(price), ...made.ixs]))
    o.onProgress('waiting_for_wallet')
    const ask = { account: w.account, chain: CONFIG.chain, transaction: tx }
    let signed: Uint8Array | undefined
    try {
      if (features['solana:signTransaction']) { signed = new Uint8Array((await features['solana:signTransaction'].signTransaction(ask))[0].signedTransaction); signature = encode(open(signed).signatures[0]) } else if (features['solana:signAndSendTransaction']) signature = encode(new Uint8Array((await features['solana:signAndSendTransaction'].signAndSendTransaction(ask))[0].signature)); else throw new Wrong('', 'This wallet cannot sign a transaction here. Try another one.')
    } catch (e) { if (e instanceof Wrong) throw e; if (saidNo(e)) throw new Refusal('WALLET_REJECTED'); throw new Wrong('', `The wallet did not sign: ${(e as Error)?.message ?? 'no reason given'}.`) }
    if (signed) { o.onProgress('sending'); try { await rpc.send(signed) } catch (e) { if (!(e instanceof Unreachable)) throw e } } // it may have arrived all the same, so it is looked for below
    o.onProgress('confirming')
    await rpc.confirm(signature, { ...(signed ? { tx: signed } : {}), until: lastValidBlockHeight, ms: 60_000 })
    o.onProgress('done'); nudge()
    return { ok: true, value: { signature, ...(made.more ?? {} as T) } }
  } catch (e) { return { ok: false, error: errorOf(e, signature) } }
}
