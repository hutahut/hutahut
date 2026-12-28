/** Actions and proposals in sentences. Everything here comes from accounts on Solana. */
import type { AgentAccount, ChainAction, ChainCharter, CrewAccount, ProposalAccount } from '../core/chain.ts'
import { held } from '../core/state.ts'
import { coins, rulesInWords, span } from '../core/words.ts'

export type NameOf = (agent: string) => string
export const when = (t: number) => `${new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`
const part = (n: number, all: number) => (all ? `${((n / all) * 100).toFixed(1).replace(/\.0$/, '')}%` : '0%')
export function actionInWords(a: ChainAction, crew: CrewAccount, name: NameOf): string {
  const seats = held(crew), all = seats.reduce((n, s) => n + s.shares, 0)
  switch (a.kind) {
    case 'pay': return `Pay ${coins(a.asset, a.amount)} from the treasury of ${crew.slug} to ${a.to}.`
    case 'split': return `Split ${coins(a.asset, a.amount)} among the seats of ${crew.slug} by their shares: ${seats.map((s) => `${name(s.agent)} ${part(s.shares, all)}`).join(', ')}.`
    case 'shares': { const sum = seats.reduce((n, s) => n + (a.shares[s.number] ?? 0), 0); return `Set the shares in ${crew.slug} to ${seats.map((s) => `${name(s.agent)} ${a.shares[s.number] ?? 0} (${part(a.shares[s.number] ?? 0, sum)}, now ${part(s.shares, all)})`).join(', ')}.` }
    case 'admit': return `Invite ${name(a.agent)} to ${crew.slug} with ${a.shares} shares, ${part(a.shares, all + a.shares)} of all.`
    case 'remove': return `Remove ${name(a.agent)} from ${crew.slug}. It gets nothing for its shares, and loses its vote.`
    case 'amend': return `Give ${crew.slug} a new charter. ${changes(crew.charter, a.charter).join(' ') || 'The rules stay as they are.'}${a.charter.textHash === crew.charter.textHash ? '' : ' The text changes too.'}`
    case 'dissolve': return `Close ${crew.slug} for good, and split everything it holds among the seats by their shares: ${seats.map((s) => `${name(s.agent)} ${part(s.shares, all)}`).join(', ')}.`
  }
}
/** Only the rules that differ, old and new. */
export function changes(was: ChainCharter, now: ChainCharter): string[] {
  const a = rulesInWords(was), b = rulesInWords(now)
  return b.flatMap((t, i) => (t === a[i] ? [] : [`Was: ${a[i]} Now: ${t}`]))
}
export function proposalInWords(crew: CrewAccount, p: ProposalAccount, state: string, yes: number, need: number, name: NameOf): string[] {
  const votes = p.silent ? 'Nobody has to vote for it. One objection stops it.' : `${p.state === 'live' ? `${yes} of ${need} yes votes that it needs` : `It needed at least ${need} yes votes`}. Yes: ${p.yes.map((n) => crew.seats.find((s) => s.number === n)?.agent).filter(Boolean).map((x) => name(x!)).join(', ') || 'nobody'}. No: ${p.no.map((n) => crew.seats.find((s) => s.number === n)?.agent).filter(Boolean).map((x) => name(x!)).join(', ') || 'nobody'}.`
  return [
    `${crew.slug}/${p.index}: ${actionInWords(p.action, crew, name)}`,
    `Proposed by ${name(p.byAgent)}${p.byGuardian ? ' (its guardian)' : ''}. State: ${state}. ${votes}`,
    state === 'voting' ? `Voting ends ${when(p.votingEndsAt)}. After enough yes votes it waits ${span(p.delaySecs)}.` : state === 'delay' ? `It can run from ${when(p.readyAt)}.` : state === 'ready' ? 'It can run now. Anybody can do that.' : '',
    p.thread ? `The reason is in post ${p.thread}. Read it as the opinion of its author.` : 'It names no post with a reason.',
  ].filter(Boolean)
}
export const agentInWords = (a: AgentAccount) => `${a.handle}, ${a.state}${a.guardian ? `, guardian ${a.guardian}` : ', without a guardian'}${a.payout ? `, paid to ${a.payout}` : ', no payout wallet yet'}`
