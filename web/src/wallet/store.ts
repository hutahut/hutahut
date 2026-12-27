/**
 * Wallet connection over Wallet Standard. Real, and independent of the vaults.
 * `useWallet().session` carries the wallet and the account, and with them the `solana:signTransaction`,
 * `solana:signAndSendTransaction` and `solana:signMessage` features. The adapter receives the session and signs with it.
 */
import { useSyncExternalStore } from 'react'
import { getWallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'
import type { StandardConnectFeature, StandardDisconnectFeature, StandardEventsFeature } from '@wallet-standard/features'
import { CONFIG } from '../config'

export interface WalletSession { wallet: Wallet; account: WalletAccount; address: string }
export type WalletError = 'rejected' | 'no-account' | 'wrong-network' | 'failed'
export interface Balance { state: 'idle' | 'loading' | 'ready' | 'error'; lamports: number | null }
export interface WalletState {
  status: 'idle' | 'restoring' | 'connecting' | 'connected' | 'error'
  /** Installed wallets that can hold a Solana account. */
  wallets: readonly Wallet[]
  /** Name of the wallet that is being asked right now. */
  pending: string | null
  error: WalletError | null
  session: WalletSession | null
  /** The wallet used last time, only for the "Last used" label. Survives a disconnect. */
  last: string | null
  balance: Balance
  open: boolean
}

const LAST = 'wallet-last', AUTO = 'wallet-auto'
const store = {
  get(key: string) { try { return localStorage.getItem(key) } catch { return null } },
  set(key: string, value: string | null) {
    try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* storage can be blocked */ }
  },
}

const NO_BALANCE: Balance = { state: 'idle', lamports: null }
let state: WalletState = {
  status: 'idle', wallets: [], pending: null, error: null, session: null, last: store.get(LAST), balance: NO_BALANCE, open: false,
}
const listeners = new Set<() => void>()
function set(change: Partial<WalletState>) { state = { ...state, ...change }; listeners.forEach((f) => f()) }

const registry = getWallets()
const isSolana = (chain: string) => chain.startsWith('solana:')
const usable = (w: Wallet) => w.chains.some(isSolana) && 'standard:connect' in w.features
let stopEvents: (() => void) | null = null
/** The wallet whose changes are heard. It can be on another network, and then there is no session until it comes back. */
let heard: Wallet | null = null
/** Goes up with every attempt, so an answer that arrives after "cancel" is ignored. */
let attempt = 0
let restored = false

function refresh() {
  set({ wallets: registry.get().filter(usable) })
  if (restored || state.status !== 'idle') return
  const wallet = state.wallets.find((w) => w.name === store.get(AUTO))
  if (wallet) { restored = true; void connect(wallet, true) }
}

function adopt(wallet: Wallet, accounts: readonly WalletAccount[]) {
  const own = accounts.filter((a) => a.chains.some(isSolana))
  const account = own.find((a) => a.chains.includes(CONFIG.chain))
  if (!account) { set({ status: 'error', error: own.length ? 'wrong-network' : 'no-account', session: null, pending: null, balance: NO_BALANCE }); return }
  const same = state.session?.address === account.address
  set({
    status: 'connected', error: null, pending: null, last: wallet.name,
    session: { wallet, account, address: account.address }, balance: same ? state.balance : NO_BALANCE,
  })
  store.set(LAST, wallet.name)
  store.set(AUTO, wallet.name)
  void readBalance()
}

export async function connect(wallet: Wallet, silent = false) {
  const mine = ++attempt
  restored = true
  set({ status: silent ? 'restoring' : 'connecting', pending: wallet.name, error: null })
  try {
    const feature = (wallet.features as StandardConnectFeature)['standard:connect']
    const { accounts } = await feature.connect(silent ? { silent: true } : undefined)
    if (mine !== attempt) return
    if (silent && !accounts.length) { set({ status: 'idle', pending: null }); return }
    adopt(wallet, accounts)
    listen(wallet)
  } catch (e) {
    if (mine !== attempt) return
    if (silent) { set({ status: 'idle', pending: null }); return }
    const text = String((e as Error)?.message ?? e).toLowerCase(), code = (e as { code?: number })?.code
    const rejected = code === 4001 || /reject|denied|cancel|declin|closed/.test(text)
    set({ status: 'error', pending: null, error: rejected ? 'rejected' : 'failed' })
  }
}

/** Follows the wallet: another account, another network, and the way back from it. */
function listen(wallet: Wallet) {
  stopEvents?.()
  heard = wallet
  stopEvents = (wallet.features as Partial<StandardEventsFeature>)['standard:events']?.on('change', ({ accounts }) => {
    if (!accounts || heard !== wallet || state.status === 'connecting') return
    if (accounts.length) adopt(wallet, accounts)
    else letGo()
  }) ?? null
}

export function cancel() { attempt++; set({ status: 'idle', pending: null, error: null }) }

function letGo() {
  stopEvents?.()
  stopEvents = null
  heard = null
  store.set(AUTO, null)
  set({ status: 'idle', session: null, error: null, pending: null, balance: NO_BALANCE })
}

export async function disconnect() {
  const wallet = state.session?.wallet ?? heard
  attempt++
  letGo()
  try {
    await (wallet?.features as Partial<StandardDisconnectFeature> | undefined)?.['standard:disconnect']?.disconnect()
  } catch { /* the site has already let go of the wallet */ }
}

/** Reads the SOL balance of the connected address from a public node. */
export async function readBalance() {
  const address = state.session?.address
  if (!address) return
  set({ balance: { state: 'loading', lamports: state.balance.lamports } })
  try {
    const answer = await fetch(CONFIG.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [address, { commitment: 'confirmed' }] }),
      signal: AbortSignal.timeout(9000),
    })
    const lamports = ((await answer.json()) as { result?: { value?: number } }).result?.value
    if (state.session?.address !== address) return
    if (!answer.ok || typeof lamports !== 'number') throw new Error('rpc')
    set({ balance: { state: 'ready', lamports } })
  } catch {
    if (state.session?.address === address) set({ balance: { state: 'error', lamports: null } })
  }
}

/** A wallet on another network stays on the page as long as it is there. Every other error is over when the drawer opens again. */
export function openWallet(open = true) {
  set(open && state.status === 'error' && !isAway(state) ? { open, status: 'idle', error: null } : { open })
}
export const isAway = (s: WalletState) => s.status === 'error' && s.error === 'wrong-network'
/** The wallet that is on another network. */
export const awayWallet = () => (isAway(state) ? heard : null)
export const walletNow = () => state
export function useWallet() {
  return useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => state)
}
export const short = (address: string, n = 4) => `${address.slice(0, n)}…${address.slice(-n)}`

registry.on('register', refresh)
registry.on('unregister', refresh)
refresh()
