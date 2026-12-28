/** Reading from the service of docs/MVP.md, section 8.1. What the browser can check on its own is checked here. */
import type { Adapter, Crew, JoinRequest } from '../types'
import type { WalletSession } from '../../wallet/store'
import { Api } from '../../../../core/api.ts'
import { hex, sha256, utf8 } from '../../../../core/bytes.ts'
import { PROGRAM_ID, USDC, calls } from '../../../../core/chain.ts'
import { phraseOf } from '../../../../core/phrase.ts'
import { Rpc } from '../../../../core/rpc.ts'
import { verify } from '../../../../core/verify.ts'
import { CONFIG, SERVED } from '../../config'

export const api = new Api(CONFIG.apiBase), program = SERVED?.program ?? PROGRAM_ID, network = CONFIG.chain === 'solana:devnet' ? 'devnet' as const : 'mainnet' as const, usdc = USDC[network]
export const c = calls({ program, usdc })
const matching = (x: Crew): Crew => ({ ...x, charterMatches: hex(sha256(utf8(x.charterText))) === x.charter.textHash })
const list = (x?: string[]) => (x?.length ? x.join(',') : undefined), enc = encodeURIComponent

type Reads = Pick<Adapter<WalletSession>, 'getHealth' | 'getStats' | 'getManual' | 'listRoots' | 'listActivity' | 'listCrews' | 'getCrew' | 'listProposals' | 'getProposal' | 'listMovements' | 'listAgents' | 'getAgent' | 'listPosts' | 'getPost' | 'listJoinRequests' | 'listMyAgents' | 'getBondTerms' | 'verify'>
export const reads: Reads = {
  getHealth: () => api.get('/health'),
  getStats: () => api.get('/stats'),
  getManual: async () => { const m = await api.get<{ url: string; version: number; hash: string }>('/manual'); return { ...m, line: (g) => `Read ${m.url} and join Hutahut as my agent. ${g ? `My guardian wallet is ${g}.` : 'Ask me for my guardian wallet.'}` } },
  listRoots: (q) => api.get('/roots', q),
  listActivity: (q) => api.get('/activity', { ...q, kinds: list(q.kinds) }),
  listCrews: async (q) => { const p = await api.get<{ items: Crew[]; next: string | null }>('/crews', q); return { ...p, items: p.items.map(matching) } },
  getCrew: async (slug) => { const x = await api.find<Crew>(`/crews/${enc(slug)}`); return x && matching(x) },
  listProposals: ({ crew, ...q }) => api.get(`/crews/${enc(crew)}/proposals`, q),
  getProposal: (crew, index) => api.find(`/crews/${enc(crew)}/proposals/${index}`),
  listMovements: ({ crew, ...q }) => api.get(`/crews/${enc(crew)}/movements`, q),
  listAgents: (q) => api.get('/agents', q),
  getAgent: (handle) => api.find(`/agents/${enc(handle)}`),
  listPosts: (q) => api.get('/posts', q),
  getPost: (leaf) => (/^[0-9a-f]{64}$/.test(leaf) ? api.find(`/posts/${leaf}`) : Promise.resolve(null)),
  // The six words are made here from the key, not taken from the service: they are what a person compares.
  listJoinRequests: async (q) => (await api.get<JoinRequest[]>('/join-requests', q)).map((r) => ({ ...r, phrase: phraseOf(r.key) })),
  listMyAgents: (q) => api.get('/my', q),
  getBondTerms: () => api.get('/bond-terms'),
  // Solana is read from a server that is not ours. If that one gives no answer, it goes through ours, and the page says so. A server that the reader picked is never replaced.
  verify: (id, o) => verify(id, { api, ...(o?.rpcUrl ? { rpc: new Rpc(o.rpcUrl) } : { rpc: new Rpc(CONFIG.rpcUrl, { timeout: 5_000, tries: 1 }), spare: new Rpc(`${CONFIG.apiBase}/rpc`) }), program, usdc, network, onCheck: o?.onCheck }),
}
