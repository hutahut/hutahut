/** Runs the tests of docs/reference/rules.test.mjs with the compiled program beside the model (docs/MVP.md, P1 and P2). The text of the tests is not changed, except for the module they import. */
import { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chain, ours, seen, steps } from './beside.ts'

const WALK = "test('60,000 random steps", LOOP = 'for (let round = 0; round < 60; round++) {'
/** `part` null: every test except the random walk. A number: that part of the walk, out of `of`. */
export async function run(part: number | null, of = 1) {
  const [text, walk] = readFileSync(new URL('../docs/reference/rules.test.mjs', import.meta.url), 'utf8').replace("'./rules.mjs'", JSON.stringify(new URL('./beside.ts', import.meta.url).href)).split(WALK)
  assert.ok(text.includes('beside.ts') && walk.includes(LOOP))
  const head = text.slice(0, text.indexOf("test('"))
  Object.assign(globalThis, { ours: (round: number) => ours(round % of === part) })
  await import(`data:text/javascript;base64,${Buffer.from(part === null ? text : `${head}${WALK}${walk.replace(LOOP, `${LOOP} ours(round);`)}`).toString('base64')}`)
  after(() => {
    console.log(`${steps.taken} steps taken by both, ${[...steps.refused.values()].reduce((a, b) => a + b, 0)} refused by both for ${steps.refused.size} reasons. Most compute units by instruction: ${[...chain.units].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}: ${v}`).join(', ')}`)
    console.log(`states met: ${[...seen].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`)
    assert.ok(steps.taken > (part === null ? 300 : 1000))
  })
}
