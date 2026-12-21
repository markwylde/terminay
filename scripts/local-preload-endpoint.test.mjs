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
	join(process.cwd(), '.local-preload-endpoint-test-'),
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

const ENDPOINT = 'server-ui-host:byte-endpoint';
const HOST_CONTEXT = {
	applicationProtocolVersion: '1',
	bootstrapVersion: 1,
	bundleId: 'bundle_local_1234',
	byteEndpointVersion: 1,
	capabilities: {},
	hostBridgeVersion: 1,
	hostKind: 'desktop',
	profileId: 'local',
	schemaVersion: 1,
	serverId: 'server-a',
	sourceId: 'source-a',
	windowId: 'window-a',
};

function handOver(t, generation) {
	const channel = new MessageChannel();
	t.after(() => {
		channel.port1.close();
		channel.port2.close();
	});
	ipcRenderer.emit(
		ENDPOINT,
		{ ports: [channel.port1] },
		{ handle: 'handle', ...(generation === undefined ? {} : { generation }) },
	);
	return channel.port2;
}

// @covers server-runtime-and-protocol: A document keeps its Desktop byte endpoint
test('a client is told when its Local endpoint is replaced under it', async (t) => {
	const bytes = await loadPreload();
	const heard = [];
	bytes.subscribe((frame) => heard.push(frame));
	handOver(t);
	assert.deepEqual(heard, [], 'a first endpoint ends nothing');
	handOver(t);
	assert.deepEqual(heard, [null]);
});

test('a listener that throws, or asks for another endpoint, leaves the new one working', async (t) => {
	const bytes = await loadPreload();
	ipcRenderer.answer = async () => HOST_CONTEXT;
	let replaced;
	const stopFailing = bytes.subscribe(() => {
		throw new Error('a listener that fails');
	});
	bytes.subscribe((frame) => {
		if (frame === null) replaced ??= bytes.replaceEndpoint();
	});
	handOver(t);
	handOver(t);
	stopFailing();
	let settled = false;
	void replaced.then(() => {
		settled = true;
	});
	await new Promise((resolveTurn) => setImmediate(resolveTurn));
	assert.equal(settled, false, 'the port just delivered is not the one asked for');
	const server = handOver(t);
	await replaced;
	const first = new Promise((resolveFrame) => server.once('message', resolveFrame));
	await bytes.send(new Uint8Array([3]));
	assert.deepEqual([...(await first).frame], [3]);
});

test('a client that left before its replacement hears nothing', async (t) => {
	const bytes = await loadPreload();
	const heard = [];
	const leave = bytes.subscribe((frame) => heard.push(frame));
	handOver(t);
	leave();
	const replaced = bytes.replaceEndpoint();
	handOver(t);
	await replaced;
	assert.deepEqual(heard, []);
});

test('a remote lane is not ended by the preload when its next port arrives', async (t) => {
	const bytes = await loadPreload();
	const heard = [];
	bytes.subscribe((frame) => heard.push(frame));
	handOver(t, 1);
	handOver(t, 2);
	assert.deepEqual(heard, []);
});

test("an abandoned attempt's hello never reaches the replacement endpoint", async (t) => {
	const bytes = await loadPreload();
	ipcRenderer.answer = async () => HOST_CONTEXT;
	// No endpoint has arrived, so the first attempt's hello waits for one.
	const abandoned = assert.rejects(
		bytes.send(new Uint8Array([1])),
		/connection was replaced/u,
	);
	await new Promise((resolveTurn) => setImmediate(resolveTurn));
	const replaced = bytes.replaceEndpoint();
	assert.equal(ipcRenderer.sent.at(-1)[0], 'server-ui-host:replace-byte-endpoint');
	await abandoned;
	const server = handOver(t);
	await replaced;
	const first = new Promise((resolveFrame) =>
		server.once('message', resolveFrame),
	);
	await bytes.send(new Uint8Array([2]));
	assert.deepEqual([...(await first).frame], [2]);
});

// @covers connections-and-client-hosts: Bounded host bridge surface
test('the preload passes on only the closed milestone set, and nothing with it', async () => {
	await loadPreload();
	ipcRenderer.sent.length = 0;
	const host = exposed.terminayHost;
	assert.equal(host.reportConnectionMilestone('handshake-done', 'extra'), undefined);
	host.reportConnectionMilestone('made-up');
	host.reportConnectionMilestone({ toString: () => 'handshake-done' });
	assert.deepEqual(ipcRenderer.sent, [
		['server-ui-host:report-connection-milestone', 'handshake-done'],
	]);
});
