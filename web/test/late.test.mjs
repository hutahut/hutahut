// A yes that is lost after voting has ended cannot come back. The proposal has failed, and somebody can close it.
import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'

test('a yes lost after voting has ended ends the proposal', async () => {
  const go = { onProgress() {} }, [{ sample }] = await load('/src/adapter/sample/index.ts'), at = () => sample.getProposal('night-audit', 11), first = await at()
  assert.equal(first.state, 'delay')
  mock.timers.enable({ apis: ['Date'], now: (first.votingEndsAt + 60) * 1000 })
  try {
    const before = await at(), live = (await sample.getCrew('night-audit')).live
    assert.ok(['delay', 'ready'].includes(before.state)); assert.equal(before.canClose, false)
    assert.ok((await sample.freeze({ agent: (await sample.getAgent('ferro')).address }, null, go)).ok)
    const lost = await at()
    assert.equal(lost.state, 'failed'); assert.equal(lost.canClose, true); assert.equal(lost.blockedBy, null); assert.ok(lost.yes < lost.need)
    assert.ok((await sample.getCrew('night-audit')).live < live, 'it is not open any more')
    assert.equal((await sample.execute({ crew: 'night-audit', index: 11 }, null, go)).error.code, 'VotesWithdrawn')
    assert.ok((await sample.finalize({ crew: 'night-audit', index: 11 }, null, go)).ok)
    const shut = await at(); assert.equal(shut.state, 'failed'); assert.equal(shut.canClose, false)
  } finally { mock.timers.reset() }
})
