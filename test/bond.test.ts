/** docs/MVP.md, section 11: P20 and P21, with classic mints and with Token-2022. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { DAY, TOKEN, TOKEN_2022, tokenAccount, type BondAccount } from '../core/chain.ts'
import { join } from '../core/bytes.ts'
import { T0, World, who } from './world.ts'

const le16 = (n: number) => Uint8Array.of(n & 255, n >> 8), extension = (kind: number, size: number) => join(le16(kind), le16(size), new Uint8Array(size))
// The two that pump.fun uses. The body of TokenMetadata is made up: nobody but the token program's metadata calls read it.
const POINTER = extension(18, 64), METADATA = extension(19, 120), FEE = extension(1, 108)
const setUp = (mint: string, token: string, more = new Uint8Array(), freeze: string | null = null) => {
  const w = new World(), s = w.settle(), { chain, c } = w, owner = who('sponsor'), crew = w.crew([w.agent(), w.agent()])
  chain.ok(s.init()); chain.mint(mint, 6, token, more, freeze); chain.give(owner, 10n ** 9n); chain.giveTokens(owner, 1000n, mint, token)
  const set = (min = 100n) => chain.send(c.simple('set_config', { admin: s.admin, config: c.at.config(), mint }, { admin: s.admin, authority: s.log, version: 1, hash: '', mint, min }))
  const at = c.at.bond(crew.address, owner), bond = () => chain.get<BondAccount>(at)
  return { w, chain, c, owner, crew, set, at, bond, lock: (n: bigint, t = token) => c.bondLock(owner, crew.address, mint, t, n), unlock: c.simple('bond_unlock', { owner, bond: at }), withdraw: (o = owner) => c.simple('bond_withdraw', { owner: o, bond: at, account: tokenAccount(at, mint, token), to: tokenAccount(o, mint, token), mint, token }) }
}
test('P20: a mint with a transfer fee, or with a freeze authority, is refused', () => {
  const mint = who('mint')
  assert.equal(setUp(mint, TOKEN_2022, join(POINTER, METADATA, FEE)).set().code, 'MintNotAllowed')
  assert.equal(setUp(mint, TOKEN_2022, FEE).set().code, 'MintNotAllowed')
  assert.equal(setUp(mint, TOKEN_2022, join(POINTER, METADATA), who('freezer')).set().code, 'MintNotAllowed')
  assert.equal(setUp(mint, TOKEN, new Uint8Array(), who('freezer')).set().code, 'MintNotAllowed')
  assert.equal(setUp(mint, TOKEN).lock(500n).program.length > 0, true)
  const off = setUp(mint, TOKEN)
  assert.equal(off.chain.send(off.lock(500n)).code, 'MintNotAllowed', 'bonds are off')
})
for (const [name, token, more] of [['a classic mint', TOKEN, new Uint8Array()], ['a Token-2022 mint with metadata', TOKEN_2022, join(POINTER, METADATA)]] as const) test(`P21: a bond with ${name} comes back in full after 7 days`, () => {
  const mint = who('mint'), { chain, owner, set, lock, unlock, withdraw, bond, at } = setUp(mint, token, more)
  assert.equal(set().code, null)
  chain.ok(lock(300n)); chain.ok(lock(200n), who('second payer') && chain.payer)
  assert.deepEqual([bond().amount, bond().unlockAt, chain.tokens(owner, mint, token)], [500n, null, 500n])
  assert.equal(chain.send(withdraw()).code, 'WaitRunning')
  const thief = who('thief'); chain.give(thief, 10n ** 9n); chain.giveTokens(thief, 1n, mint, token)
  assert.ok(chain.send({ ...unlock, keys: [{ ...unlock.keys[0], key: thief }, unlock.keys[1]] }).code)
  chain.ok(unlock)
  assert.equal(bond().unlockAt, T0 + 7 * DAY)
  chain.time = T0 + 6 * DAY
  assert.equal(chain.send(withdraw()).code, 'WaitRunning')
  chain.time = T0 + 7 * DAY
  assert.equal(chain.send(withdraw(thief)).code, 'WrongAuthority')
  chain.ok(withdraw())
  assert.deepEqual([chain.tokens(owner, mint, token), chain.data(at)], [1000n, null])
  // And it can be locked again.
  chain.ok(lock(100n), chain.payer)
  assert.equal(bond().amount, 100n)
})
