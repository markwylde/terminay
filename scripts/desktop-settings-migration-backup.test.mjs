import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

// Desktop backs up a settings migration exactly as the standalone server does
// (issue #1044): one backup per migrated source, named by its schema version
// and revision, and an earlier backup is never replaced.

const directory = await mkdtemp(join(tmpdir(), 'terminay-desktop-settings-backup-'));
const output = join(directory, 'desktopSettingsBackup.mjs');
await build({
	bundle: true,
	stdin: {
		contents: `
			export { backupDesktopServerSettings } from './electron/desktopStateFiles.ts';
			export { writeSettingsMigrationBackup } from './packages/server-core/src/settings/migrationBackup.ts';
		`,
		loader: 'ts',
		resolveDir: resolve('.'),
		sourcefile: 'desktop-settings-backup-entry.ts',
	},
	format: 'esm',
	logLevel: 'silent',
	outfile: output,
	platform: 'node',
	target: 'node20',
});
const { backupDesktopServerSettings, writeSettingsMigrationBackup } = await import(
	pathToFileURL(output).href
);
test.after(() => rm(directory, { force: true, recursive: true }));

async function filesIn(root) {
	const files = {};
	for (const name of (await readdir(root)).sort())
		files[name] = await readFile(join(root, name), 'utf8');
	return files;
}

const deviceSettings = { shell: { program: '/bin/zsh' }, convertEol: true };
const schemaTwo = {
	schemaVersion: 2,
	revision: 11,
	cursor: '11',
	settings: { convertEol: true },
	secretReferences: {},
};

// @covers server-owned-workspace-state: Every settings migration keeps its own backup
test('Desktop writes the same backups as the shared writer the standalone server uses', async () => {
	const desktop = join(directory, 'desktop');
	const standalone = join(directory, 'standalone');
	await mkdir(desktop);
	await mkdir(standalone);
	for (const source of [deviceSettings, schemaTwo]) {
		await backupDesktopServerSettings(join(desktop, 'settings.json'), source);
		await writeSettingsMigrationBackup(join(standalone, 'settings.json'), source);
	}
	const written = await filesIn(desktop);
	assert.deepEqual(written, await filesIn(standalone));
	assert.deepEqual(written, {
		'settings.json.pre-migration.schema-2.revision-11.json': JSON.stringify(schemaTwo),
		'settings.json.pre-migration.schema-none.revision-none.json': JSON.stringify(deviceSettings),
	});
});

test('a later Desktop migration keeps the earlier backup and adds its own', async () => {
	const root = join(directory, 'upgraded');
	await mkdir(root);
	const file = join(root, 'server-settings.v1.json');
	const earlier = JSON.stringify({ earlier: 'first migration source' });
	await writeFile(`${file}.pre-migration.json`, earlier);
	await backupDesktopServerSettings(file, schemaTwo);
	assert.deepEqual(await filesIn(root), {
		'server-settings.v1.json.pre-migration.json': earlier,
		'server-settings.v1.json.pre-migration.schema-2.revision-11.json': JSON.stringify(schemaTwo),
	});
});
