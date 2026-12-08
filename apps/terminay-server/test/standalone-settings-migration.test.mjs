import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { removeRootAfter, startStandaloneServer } from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

test('standalone settings migration preserves the raw source and safely retries after an existing backup', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-settings-migration-'));
	removeRootAfter(t, root);
	const dataRoot = join(root, 'data');
	const settingsPath = join(dataRoot, 'settings.v1.json');
	const backupPath = `${settingsPath}.pre-migration.json`;
	const legacy = {
		shell: { program: '/bin/sh', startupMode: 'non-login', extraArgs: '-i' },
	};
	const priorBackup = { retained: 'earlier exact source' };
	await mkdir(dataRoot, { recursive: true });
	await writeFile(settingsPath, JSON.stringify(legacy));
	// Models a crash after the recoverable backup was written but before the
	// canonical replacement committed. Retry must not overwrite that backup.
	await writeFile(backupPath, JSON.stringify(priorBackup));
	await withoutServerDesktop(dataRoot);
	const { ready } = await startStandaloneServer(t, {
		root,
		args: [
			'--server-id',
			'settings-migration',
			'--data-root',
			dataRoot,
			'--project-root',
			root,
			'--endpoint',
			'disabled',
			'--agent-integration',
			'disabled',
			'--vault-unlock-fd',
			'3',
		],
	});
	assert.equal(ready.ready, true);
	assert.deepEqual(
		JSON.parse(await readFile(backupPath, 'utf8')),
		priorBackup,
	);
	const migrated = JSON.parse(await readFile(settingsPath, 'utf8'));
	assert.equal(migrated.schemaVersion, 3);
	assert.equal(
		migrated.settings.shellProfiles.defaultProfileId,
		'migrated-shell',
	);
	assert.deepEqual(migrated.settings.shellProfiles.profiles[0].args, ['-i']);
});
