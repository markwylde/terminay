import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Desktop's host-opened terminals (MCP open_terminal, split_terminal,
// create_project, native folder launch) all go through
// createServerOwnedTerminalSession. main.ts cannot load outside Electron, so
// this pins its wiring; the policy itself is driven in
// packages/server-core/test/recording-host-terminal-policy.test.mjs.
async function hostCreate() {
	const main = await readFile(
		new URL('../electron/main.ts', import.meta.url),
		'utf8',
	);
	const start = main.indexOf(
		'async function createServerOwnedTerminalSession(',
	);
	assert.notEqual(start, -1, 'createServerOwnedTerminalSession is defined');
	const end = main.indexOf('\n}\n', start);
	return { main, body: main.slice(start, end) };
}

// @covers recording: Host-created terminals follow the server recording setting
test('host-opened terminals take Record new terminals from the server settings, not terminal-settings.json', async () => {
	const { main, body } = await hostCreate();
	assert.doesNotMatch(
		body,
		/readTerminalSettings\(\)/u,
		'MCP open_terminal and folder launch must not read the device settings file for recording policy',
	);
	assert.match(
		main,
		/new RecordingService\(\{[\s\S]*?defaultRecordNewTerminals: \(\) =>\s*recordNewTerminalsFrom\(embeddedServerSettings\.settings\)/u,
		'the embedded server recording service reads Record new terminals from the server settings',
	);
});

// @covers recording: Host-created terminals follow the server recording setting
test('host-opened terminals record through the server recording service before the PTY spawns', async () => {
	const { main, body } = await hostCreate();
	assert.match(
		body,
		/beforeSpawn: \(launch\) => \{[\s\S]*?startHostTerminalRecording\(\s*serverRecordingService,\s*launch,/u,
		'the recording starts through the server recording service the Recordings timeline lists, before spawn',
	);
	assert.match(
		body,
		/catch \(error\) \{[\s\S]*?if \(recording\) \{[\s\S]*?serverRecordingService\.finalize\(id, null, null, 'failed'\)/u,
	);
	assert.doesNotMatch(
		main,
		/TerminalRecordingService|recording-roots\.json/u,
		'no desktop recording writer whose library no screen lists',
	);
});
