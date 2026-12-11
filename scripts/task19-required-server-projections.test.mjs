import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('Task 19 shared connected contexts do not retain a partial compatibility projection', async () => {
  const source = await readFile('src/shared/rendererServerClient.ts', 'utf8')

  assert.match(source, /trackedPhase\(\s*options,\s*'activity subscription',\s*withTimeout\(\s*candidateActivityClient\.subscribe\(\)/u)
  assert.match(source, /trackedPhase\(\s*options,\s*'agent-status subscription',\s*withTimeout\(\s*candidateAgentStatusClient\.subscribe\(\)/u)
  // A failed subscription fails the whole connection setup.
  assert.match(source, /if \(failedSetup !== undefined\) throw failedSetup\.reason/u)
  // Both projections are always on the returned context, never optional spreads.
  const context = source.slice(source.indexOf('applicationClient: client,'))
  assert.match(context, /^\t{3}activityClient,$/mu)
  assert.match(context, /^\t{3}agentStatusClient,$/mu)
  assert.doesNotMatch(source, /\.\.\.\((?:activityClient|agentStatusClient) === undefined/u)
  assert.doesNotMatch(source, /activityClient = undefined/u)
  assert.doesNotMatch(source, /agentStatusClient = undefined/u)
  assert.doesNotMatch(source, /older Desktop build may not expose activity/u)
})
