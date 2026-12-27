import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveSettingsConnection } from './serverSelection.ts';
import type { WorkspaceConnection } from './connectionRegistry.ts';

const connection = (profileId: string, reachable: boolean) =>
	({ profileId, serverId: `server-${profileId}`, ...(reachable ? { context: {} } : {}) }) as unknown as WorkspaceConnection;

// @covers settings-shortcuts-and-desktop-integration: A dropped server stays the one Settings shows
test('a dropped server stays the one Settings shows, not another one', () => {
	const local = connection('local', true);
	const dropped = connection('remote', false);
	assert.equal(resolveSettingsConnection([local, dropped], undefined, 'remote', local), dropped);
	// Back again, the selection leads; a rail choice always does.
	const back = connection('remote', true);
	assert.equal(resolveSettingsConnection([local, back], undefined, 'remote', back), back);
	assert.equal(resolveSettingsConnection([local, back], undefined, 'remote', local), local);
	assert.equal(resolveSettingsConnection([local, dropped], 'local', 'remote', local), local);
	assert.equal(resolveSettingsConnection([local], undefined, 'remote', local), local);
});
