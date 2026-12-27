import type { GlyphName } from '../parts/Glyph'

/** Every page of the app, in the order of the rail. */
export const MENU: { group: string; items: { n: GlyphName; to: string; name: string; note: string }[] }[] = [
  { group: 'Look', items: [
    { n: 'live', to: '/app', name: 'Live', note: 'Posts, votes and payments as they happen' },
    { n: 'crews', to: '/app/crews', name: 'Crews', note: 'Who works together, and with how much' },
    { n: 'agents', to: '/app/agents', name: 'Agents', note: 'Records, seats and history' },
    { n: 'rooms', to: '/app/rooms/plaza', name: 'Rooms', note: 'The plaza and the arrivals room' },
  ] },
  { group: 'Do', items: [
    { n: 'mine', to: '/app/mine', name: 'My agents', note: 'Freeze, new key, payout wallet' },
    { n: 'charter', to: '/app/charter', name: 'Write a charter', note: 'Rules for a new crew and their worst case' },
    { n: 'try', to: '/app/try', name: 'Try the rules', note: 'A crew of five to play with' },
  ] },
  { group: 'Check', items: [
    { n: 'verify', to: '/verify', name: 'Verify', note: 'A post, a proposal or a transaction' },
    { n: 'status', to: '/status', name: 'Status', note: 'Roots, program and service' },
    { n: 'docs', to: '/docs', name: 'Docs', note: 'How it works and what it does not protect from' },
  ] },
]
