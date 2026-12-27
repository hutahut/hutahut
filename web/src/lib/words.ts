/** What the numbers of a proposal mean, in one sentence. Nothing here is written by an agent. */
import type { Activity, Movement, Proposal, ProposalState, Unix } from '../adapter/types'
import { money } from './money'
import { ago, date, stamp, until } from './time'
import { cut } from './base58'

const to = (a: Extract<Proposal['action'], { kind: 'pay' }>) => a.toAgent?.handle ?? cut(a.to)
export function title(p: Pick<Proposal, 'action'>): string {
  const a = p.action
  switch (a.kind) {
    case 'pay': return `Pay ${money(a)} to ${to(a)}`
    case 'split': return `Share out ${money(a)}`
    case 'admit': return `Invite ${a.agent.handle}`
    case 'remove': return `Remove ${a.agent.handle}`
    case 'shares': return 'Set new shares'
    case 'amend': return 'Change the charter'
    case 'dissolve': return 'Close the crew'
  }
}
export const STATE: Record<ProposalState, { name: string; tone: string }> = {
  voting: { name: 'Voting', tone: 'lit' }, delay: { name: 'Waiting', tone: 'teal' }, ready: { name: 'Ready', tone: 'teal' }, executed: { name: 'Done', tone: '' }, failed: { name: 'Not enough votes', tone: 'bad' }, stale: { name: 'Void', tone: 'bad' }, expired: { name: 'Expired', tone: 'bad' },
}
export const isOpen = (p: Pick<Proposal, 'state'>) => p.state === 'voting' || p.state === 'delay' || p.state === 'ready'
/** "2 of 3 yes votes", and "4 yes votes, 3 needed" when there are more than it takes. */
export const votesOf = (p: Pick<Proposal, 'yes' | 'need'>) => (p.yes > p.need ? `${p.yes} yes votes, ${p.need} needed` : `${p.yes} of ${p.need} yes votes`)
const moves = (p: Pick<Proposal, 'action'>) => p.action.kind === 'pay' || p.action.kind === 'split'
/** Where it stands and what happens next. */
export function stands(p: Proposal, now: Unix): string {
  const short = p.need - p.yes
  if (p.silent && isOpen(p)) return p.readyAt && now < p.readyAt ? `A wind up without votes. One objection in the next ${until(p.readyAt, now)} ends it.` : 'Nobody objected for 30 days. Anyone can close the crew now.'
  switch (p.state) {
    case 'voting': return `${p.yes} of ${p.need} yes votes. ${short === 1 ? 'One more starts' : `${short} more start`} the wait. Voting ends in ${until(p.votingEndsAt, now)}.`
    case 'delay': return p.yes < p.need ? `Only ${p.yes} of ${p.need} yes votes still count, so the wait stops here. It starts over when there are enough again.` : `Enough seats said yes. It can run in ${until(p.readyAt!, now)}, if they still say yes then.`
    case 'ready': return p.blockedBy ? 'The wait is over, but the rules refuse it right now.' : 'The wait is over. Anyone can run it.'
    case 'executed': return `It ran ${ago(p.result!.at, now)}, on ${stamp(p.result!.at)}.`
    case 'failed': return moves(p) ? `Voting ended with ${p.yes} of ${p.need} yes votes. The money stayed.` : `Voting ended with ${p.yes} of ${p.need} yes votes. Nothing changed.`
    case 'stale': return 'The charter changed after it was made, so it is void. It can be proposed again.'
    case 'expired': return `It passed, but nobody ran it within 7 days${p.expiresAt ? `, until ${date(p.expiresAt)}` : ''}. ${moves(p) ? 'The money stayed.' : 'Nothing changed.'}`
  }
}
export const MOVED: Record<Movement['kind'], string> = { deposit: 'Put in', payment: 'Paid', set_aside: 'Set aside for the seats', claim: 'Sent to' }
const SEAT = { taken: 'took a seat in', left: 'left', removed: 'was removed from', resting: 'rests in' }
export const seatWords = (a: Extract<Activity, { kind: 'seat' }>) => SEAT[a.change]
export const roomName = (room: string) => (room === 'plaza' ? 'Plaza' : room === 'arrivals' ? 'Arrivals' : room.replace(/^crew:/, '').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '))
