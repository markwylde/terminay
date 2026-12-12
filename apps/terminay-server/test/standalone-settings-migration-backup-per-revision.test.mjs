import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { removeRootAfter, startStandaloneServer } from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// Issue #1044: an install that was migrated once already holds a
// pre-migration backup. A later schema step must still leave its own source
// recoverable, not report success with no rollback point.
test('a later settings migration keeps its own backup beside an earlier one', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-settings-backup-rev-'));
	removeRootAfter(t, root);
	const dataRoot = join(root, 'data');
	const settingsPath = join(dataRoot, 'settings.v1.json');
	// The backup the first (v1 to v2) migration left behind.
	const firstMigrationSource = {
		shell: { program: '/bin/sh', startupMode: 'non-login', extraArgs: '-i' },
	};
	// The v2 snapshot the next build migrates to v3 (convertEol default reset).
	const secondMigrationSource = {
		schemaVersion: 2,
		revision: 7,
		cursor: '7',
		settings: { convertEol: true, fontSize: 15 },
		secretReferences: {},
	};
	await mkdir(dataRoot, { recursive: true });
	await writeFile(
		`${settingsPath}.pre-migration.json`,
		JSON.stringify(firstMigrationSource),
	);
	await writeFile(settingsPath, JSON.stringify(secondMigrationSource));
	await withoutServerDesktop(dataRoot);
	const { ready } = await startStandaloneServer(t, {
		root,
		args: [
			'--server-id', 'settings-backup-per-revision',
			'--data-root', dataRoot,
			'--project-root', root,
			'--endpoint', 'disabled',
			'--agent-integration', 'disabled',
			'--vault-unlock-fd', '3',
		],
	});
	assert.equal(ready.ready, true);
	const migrated = JSON.parse(await readFile(settingsPath, 'utf8'));
	assert.equal(migrated.schemaVersion, 3);
	assert.equal(migrated.settings.convertEol, false);

	const backups = {};
	for (const name of await readdir(dataRoot))
		if (name.startsWith('settings.v1.json.pre-migration'))
			backups[name] = JSON.parse(await readFile(join(dataRoot, name), 'utf8'));
	const contents = Object.values(backups);
	assert.ok(
		contents.some((value) => JSON.stringify(value) === JSON.stringify(firstMigrationSource)),
		`the first migration's backup is kept; backups: ${JSON.stringify(backups)}`,
	);
	assert.ok(
		contents.some((value) => JSON.stringify(value) === JSON.stringify(secondMigrationSource)),
		`the v2 source of the second migration is backed up; backups: ${JSON.stringify(backups)}`,
	);
	assert.deepEqual(Object.keys(backups).sort(), [
		'settings.v1.json.pre-migration.json',
		'settings.v1.json.pre-migration.schema-2.revision-7.json',
	]);
	assert.deepEqual(
		backups['settings.v1.json.pre-migration.schema-2.revision-7.json'],
		secondMigrationSource,
	);
});
