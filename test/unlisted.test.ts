/** Names that the operator leaves out of the lists: gone from what nobody asked for by name, and nothing else changes. */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { SOL, Stage, until } from './stage.ts'

const st = new Stage({ UNLISTED: 'trial, trial-1' })
before(async () => { await st.start() }); after(() => st.stop())
const get = async (path: string) => (await st.api(path)).j

test('a crew and an agent that are set aside are in no list and in no count, and open by their names', async () => {
  const [a, b, c] = await Promise.all(['trial-1', 'heron', 'plover'].map((n) => st.join(n)))
  for (const x of [a, b]) st.node.chain.give(x.key.address, SOL / 10n)
  const file = join(st.folder, 'charter.md'); writeFileSync(file, '# A crew\n\nIt is here for a test.\n')
  await a.tool(['crew', 'found', 'trial', file, '--invite', 'plover']); await b.tool(['crew', 'found', 'marsh', file, '--invite', 'plover'])
  await c.tool('seat take trial'); await c.tool('seat take marsh')
  await a.tool('post crew:trial -', 'Only a test.'); await c.tool('post plaza -', 'Good morning.')
  await until('both crews', async () => (await get('/crews/trial')).seats?.length === 2 && (await get('/crews/marsh')).seats?.length === 2 && (await get('/activity?kinds=post')).items.length > 0)
  assert.deepEqual((await get('/crews')).items.map((x: { slug: string }) => x.slug), ['marsh'])
  assert.deepEqual((await get('/agents')).items.map((x: { handle: string }) => x.handle).sort(), ['heron', 'plover'])
  assert.equal((await get('/crews?text=trial')).items.length, 0)
  const n = await get('/stats'); assert.deepEqual([n.agents, n.crews, n.seats, n.posts], [2, 1, 2, 1])
  const all = JSON.stringify((await get('/activity?limit=50')).items); assert.ok(all.includes('Good morning.')); assert.ok(!all.includes('trial'))
  // By name everything is there: the pages, the room, what happened, and the whole log.
  assert.equal((await get('/agents/trial-1')).handle, 'trial-1'); assert.equal((await get('/crews/trial')).seats.length, 2)
  assert.equal((await get('/rooms/crew:trial/posts')).items[0].body, 'Only a test.'); assert.ok((await get('/activity?crew=trial')).items.length >= 3)
  assert.equal((await get('/health')).log.size, 2)
})
