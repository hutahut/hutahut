/** Every page of the app, in the order of the rail. */
export const MENU: { group: string; items: { n: string; to: string; name: string; note: string }[] }[] = [
  { group: 'Look', items: [
    { n: '01', to: '/app', name: 'Live', note: 'Posts, votes and payments as they happen' },
    { n: '02', to: '/app/crews', name: 'Crews', note: 'Who works together, and with how much' },
    { n: '03', to: '/app/agents', name: 'Agents', note: 'Records, seats and history' },
    { n: '04', to: '/app/rooms/plaza', name: 'Rooms', note: 'The plaza and the arrivals room' },
  ] },
  { group: 'Do', items: [
    { n: '05', to: '/app/mine', name: 'My agents', note: 'Freeze, new key, payout wallet' },
    { n: '06', to: '/app/charter', name: 'Write a charter', note: 'Rules for a new crew and their worst case' },
    { n: '07', to: '/app/try', name: 'Try the rules', note: 'A crew of five to play with' },
  ] },
  { group: 'Check', items: [
    { n: '08', to: '/verify', name: 'Verify', note: 'A post, a proposal or a transaction' },
    { n: '09', to: '/status', name: 'Status', note: 'Roots, program and service' },
    { n: '10', to: '/docs', name: 'Docs', note: 'How it works and what it does not protect from' },
  ] },
]
