import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { MessageChannel } from 'node:worker_threads';
import { build } from 'esbuild';

// The packaged workspace preload, run against a stand-in for Electron's
// renderer IPC so the test decides what Desktop main answers.
const directory = await mkdtemp(
	join(process.cwd(), '.remote-preload-unclaimed-test-'),
);
const electronStub = join(directory, 'electron-stub.mjs');
await writeFile(
	electronStub,
	`import { EventEmitter } from 'node:events';
export const exposed = {};
export const contextBridge = {
	exposeInMainWorld: (name, value) => {
		exposed[name] = value;
	},
};
export const ipcRenderer = new EventEmitter();
ipcRenderer.sent = [];
ipcRenderer.invocations = [];
ipcRenderer.answer = async () => undefined;
ipcRenderer.send = (channel, ...args) => ipcRenderer.sent.push([channel, ...args]);
ipcRenderer.invoke = (channel, ...args) => {
	ipcRenderer.invocations.push([channel, ...args]);
	return ipcRenderer.answer(channel, ...args);
};
export const webUtils = { getPathForFile: () => '' };
`,
);
const outfile = join(directory, 'preload.mjs');
await build({
	entryPoints: ['electron/serverUiPreload.ts'],
	outfile,
	bundle: true,
	format: 'esm',
	platform: 'node',
	alias: {
		'@terminay/protocol': resolve('packages/protocol/src/index.ts'),
	},
	plugins: [
		{
			name: 'electron-stub',
			setup(bundler) {
				bundler.onResolve({ filter: /^electron$/ }, () => ({
					path: pathToFileURL(electronStub).href,
					external: true,
				}));
			},
		},
	],
	logLevel: 'silent',
});
const { exposed, ipcRenderer } = await import(pathToFileURL(electronStub).href);
let instances = 0;
/** A freshly loaded preload, as a reloaded document gets. */
async function loadPreload() {
	instances += 1;
	ipcRenderer.removeAllListeners();
	await import(`${pathToFileURL(outfile).href}?document=${instances}`);
	return exposed.terminayBytes;
}

test.after(() => rm(directory, { force: true, recursive: true }));

const RECOVER = 'server-ui-host:recover-remote-endpoint';

/** Main hands the document its endpoint for `generation`. */
function handOver(generation) {
	const channel = new MessageChannel();
	ipcRenderer.emit(
		'server-ui-host:byte-endpoint',
		{ ports: [channel.port1] },
		{ generation },
	);
	return channel;
}

// @covers connections-and-client-hosts: Retry after a window-limit refusal tries again
// A reloaded window whose reconnect was refused has no endpoint. It shows the
// refusal straight away rather than waiting out the setup deadline, and its
// Retry asks main to try again.
test('a document with no endpoint shows a held refusal and its Retry asks main to try again', async () => {
	const bytes = await loadPreload();
	assert.ok(bytes, 'the preload exposes its byte bridge');
	ipcRenderer.answer = async () => ({ outcome: 'window-limit' });
	await assert.rejects(bytes.openRemoteEndpoint(false, false), {
		message:
			'Too many windows connected to this server. Close another window and retry.',
	});
	assert.deepEqual(ipcRenderer.invocations.at(-1), [RECOVER, 0, false]);

	let channel;
	ipcRenderer.answer = async () => {
		channel = handOver(2);
		return { outcome: 'ready', generation: 2 };
	};
	const endpoint = await bytes.openRemoteEndpoint(true, true);
	assert.deepEqual(ipcRenderer.invocations.at(-1), [RECOVER, 0, true]);
	assert.equal(typeof endpoint.send, 'function');
	channel.port1.close();
	channel.port2.close();
});

// Retry pressed while the document is still waiting for its first endpoint
// reaches main as a Retry, instead of being dropped.
test('Retry while a document waits for its first endpoint asks main to try now', async () => {
	const bytes = await loadPreload();
	ipcRenderer.answer = async () => ({ outcome: 'pending' });
	const opening = bytes.openRemoteEndpoint(false, false);
	await new Promise((resolveTurn) => setImmediate(resolveTurn));
	assert.deepEqual(ipcRenderer.invocations.at(-1), [RECOVER, 0, false]);

	let channel;
	ipcRenderer.answer = async () => {
		channel = handOver(3);
		return { outcome: 'ready', generation: 3 };
	};
	bytes.expediteRemoteRecovery();
	assert.deepEqual(ipcRenderer.invocations.at(-1), [RECOVER, 0, true]);
	const endpoint = await opening;
	assert.equal(typeof endpoint.send, 'function');
	channel.port1.close();
	channel.port2.close();
});

// A Retry joined while the document waits, which the server refuses again,
// ends the wait with that refusal rather than the setup deadline.
test('a joined Retry that is refused ends the wait with the refusal', async () => {
	const bytes = await loadPreload();
	ipcRenderer.answer = async () => ({ outcome: 'pending' });
	const opening = bytes.openRemoteEndpoint(false, false);
	await new Promise((resolveTurn) => setImmediate(resolveTurn));
	ipcRenderer.answer = async () => ({ outcome: 'window-limit' });
	bytes.expediteRemoteRecovery();
	await assert.rejects(opening, {
		message:
			'Too many windows connected to this server. Close another window and retry.',
	});
});
