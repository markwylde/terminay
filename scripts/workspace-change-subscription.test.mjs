import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const source = await readFile('src/shared/WorkspaceSnapshotStore.ts', 'utf8')

test('connection-owned workspace store subscribes before refresh and resnapshots retained gaps', () => {
  assert.match(source, /await this\.subscribeToChanges\(\)[\s\S]*await this\.loadInitialSnapshot\(\)/u)
  assert.match(source, /client\.subscribe\('workspace\.changed'\)/u)
  // A change past the known revision refreshes to at least that revision; a
  // background failure is reported rather than swallowed.
  assert.match(source, /void this\.refreshTo\(payload\.revision\)\.catch\(\(error\) => this\.reportBackgroundFailure\(error\)\)/u)
  assert.match(source, /payload\.revision <= this\.known\.revision/u)
  // A retained gap forces a full snapshot instead of applying deltas.
  assert.match(source, /subscription\.onResync\(\(\) => \{[\s\S]*?this\.forceSnapshot = true[\s\S]*?void this\.refresh\(\)/u)
  assert.match(source, /if \(previous === null \|\| this\.forceSnapshot\) \{/u)
  assert.match(source, /private refreshPromise: Promise<ServerWorkspaceSnapshot> \| null = null/u)
  assert.match(source, /private refreshAgain = false/u)
  assert.match(source, /if \(this\.refreshPromise !== null\) \{[\s\S]*this\.refreshAgain = true[\s\S]*return this\.refreshPromise/u)
  assert.match(source, /do \{\s*this\.refreshAgain = false[\s\S]*?\} while \(\(this\.refreshAgain \|\| this\.awaitedRevision > snapshot\.revision\) && !this\.closed\)/u)
  assert.match(source, /payload.*serverId|isWorkspaceChange\(payload, this\.options\.serverId\)/u)
  assert.doesNotMatch(source, /if \(!this\.synchronizing\) await this\.refresh\(\)/u)
  assert.doesNotMatch(source, /setInterval|clearInterval|pollIntervalMs|startPolling/u)
})
