import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';

const directory = await mkdtemp(join(tmpdir(), 'terminay-diagnostics-source-'));
test.after(() => rm(directory, { force: true, recursive: true }));
const load = async (name) => {
	const outfile = join(directory, `${name}.mjs`);
	await build({
		bundle: true,
		entryPoints: [new URL(`../electron/diagnostics/${name}.ts`, import.meta.url).pathname],
		external: ['electron'],
		format: 'esm',
		outfile,
		platform: 'node',
	});
	return import(outfile);
};
const { removeDiagnosticsPreferences } = await load('preferences');
const { createLocalServerDiagnosticsSink } = await load('localServerSink');
const { DIAGNOSTIC_EVENT_NAMES } = await load('core');

// @covers local-desktop-diagnostics: Opt-in performance logging control
test('Desktop keeps no preference of its own', async () => {
	const userData = await mkdtemp(join(tmpdir(), 'terminay-diagnostics-preferences-'));
	try {
		await writeFile(join(userData, 'diagnostics-preferences.v1.json'), '{"performanceLogging":true}');
		await writeFile(join(userData, 'kept.json'), '{}');
		removeDiagnosticsPreferences(userData);
		removeDiagnosticsPreferences(userData);
		assert.deepEqual(await readdir(userData), ['kept.json']);
	} finally {
		await rm(userData, { force: true, recursive: true });
	}
});

// @covers server-diagnostics: Server diagnostics log
test("Local's records go into Desktop's own history under its stable names", () => {
	const records = [];
	const sink = createLocalServerDiagnosticsSink({
		directory: '/logs',
		record: async (input) => void records.push(input),
	});
	sink.write('client.layout', { client: 'client-1', reason: 'start' });
	sink.write('not.a.record', { text: 'dropped' });
	assert.equal(sink.directory, '/logs');
	assert.equal(records.length, 1);
	assert.equal(records[0].event, 'local-server.diagnostics.client-layout');
	assert.ok(DIAGNOSTIC_EVENT_NAMES.includes(records[0].event));
});
