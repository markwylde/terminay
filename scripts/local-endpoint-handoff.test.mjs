import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const directory = await mkdtemp(
	join(process.cwd(), '.local-endpoint-handoff-test-'),
);
test.after(() => rm(directory, { force: true, recursive: true }));
const electronStub = join(directory, 'electron-stub.mjs');
await writeFile(
	electronStub,
	`import { EventEmitter } from 'node:events';
import { MessageChannel } from 'node:worker_threads';
export const ipcMain = new EventEmitter();
ipcMain.handle = () => undefined;
export class MessageChannelMain {
	constructor() {
		const { port1, port2 } = new MessageChannel();
		this.port1 = port1;
		this.port2 = port2;
	}
}
`,
);
const outfile = join(directory, 'endpoint.mjs');
await build({
	entryPoints: ['electron/serverUiDocumentEndpoint.ts'],
	outfile,
	bundle: true,
	format: 'esm',
	platform: 'node',
	alias: { '@terminay/protocol': resolve('packages/protocol/src/index.ts') },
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
const { bindLocalServerUiDocumentEndpoint } = await import(
	pathToFileURL(outfile).href
);
const { ipcMain } = await import(pathToFileURL(electronStub).href);

function boundWindow(t) {
	const accepted = [];
	const delivered = [];
	const refusals = { next: false };
	const sender = Object.assign(new EventEmitter(), {
		id: 7,
		mainFrame: {},
		postMessage: (_channel, _payload, [port]) => {
			if (refusals.next) {
				refusals.next = false;
				throw new Error('the frame is gone');
			}
			delivered.push(port);
		},
	});
	const unbind = bindLocalServerUiDocumentEndpoint({
		sender,
		handle: 'handle',
		acceptPort: (port) => accepted.push(port),
	});
	t.after(() => {
		unbind();
		for (const port of [...accepted, ...delivered]) port.close();
	});
	return {
		accepted,
		delivered,
		refuseNextHandoff: () => {
			refusals.next = true;
		},
		navigateInPage: () =>
			sender.emit('did-start-navigation', {}, 'file:///index.html#a', true, true),
		navigate: () =>
			sender.emit('did-start-navigation', {}, 'file:///index.html', false, true),
		documentReady: () =>
			ipcMain.emit('server-ui-host:document-ready', { sender }),
		// Electron calls every listener with its event object first.
		finishLoad: () => sender.emit('did-finish-load', { preventDefault() {} }),
		replace: (senderFrame = sender.mainFrame) =>
			ipcMain.emit('server-ui-host:replace-byte-endpoint', { sender, senderFrame }),
	};
}

// @covers server-runtime-and-protocol: A document keeps its Desktop byte endpoint
// #1413: the page said hello on the port it was handed as its preload ran, and
// the end of the same load then swapped that port for another. The hello went
// to a closed port, so the window waited on "Connecting" for an answer.
test('a document keeps the port it was handed when its load finishes', async (t) => {
	const window = boundWindow(t);
	window.navigate();
	window.documentReady();
	assert.equal(window.delivered.length, 1);
	const hello = new Promise((resolveHello) =>
		window.accepted[0].once('message', resolveHello),
	);
	const closed = new Promise((resolveClosed) =>
		window.accepted[0].once('close', () => resolveClosed('port closed')),
	);
	window.finishLoad();
	window.delivered[0].postMessage('client_hello');
	assert.equal(await Promise.race([hello, closed]), 'client_hello');
	assert.equal(window.accepted.length, 1, 'the load handed out one port');
});

test('a load whose preload signal was missed gets its port when it finishes', (t) => {
	const window = boundWindow(t);
	window.navigate();
	window.finishLoad();
	assert.equal(window.delivered.length, 1);
});

test('a reload and an asked-for replacement each hand out a fresh port', (t) => {
	const window = boundWindow(t);
	window.documentReady();
	window.navigate();
	window.documentReady();
	window.finishLoad();
	assert.equal(window.delivered.length, 2);
	window.replace();
	assert.equal(window.delivered.length, 3);
});

test('a handoff that failed is made again when the load finishes', (t) => {
	const window = boundWindow(t);
	window.navigate();
	window.refuseNextHandoff();
	window.documentReady();
	assert.equal(window.delivered.length, 0);
	window.finishLoad();
	assert.equal(window.delivered.length, 1);
});

test('an in-page navigation leaves the endpoint in use', async (t) => {
	const window = boundWindow(t);
	window.documentReady();
	window.navigateInPage();
	const outcome = Promise.race([
		new Promise((settle) => window.accepted[0].once('message', settle)),
		new Promise((settle) =>
			window.accepted[0].once('close', () => settle('port closed')),
		),
	]);
	window.delivered[0].postMessage('query');
	assert.equal(await outcome, 'query');
	window.finishLoad();
	assert.equal(window.delivered.length, 1);
});

// The outgoing page hears its port close as the reload starts, and asks for
// another before the new page's preload runs. That port goes to the old page.
test('a page reloading while the old one recovers is handed its own port', (t) => {
	const window = boundWindow(t);
	window.navigate();
	window.documentReady();
	window.finishLoad();
	window.navigate();
	window.replace();
	const beforeNewPage = window.delivered.length;
	window.documentReady();
	assert.equal(window.delivered.length, beforeNewPage + 1);
	window.finishLoad();
	assert.equal(window.delivered.length, beforeNewPage + 1);
});

test('a preload signal that follows the fallback does not swap the port', (t) => {
	const window = boundWindow(t);
	window.finishLoad();
	window.documentReady();
	assert.equal(window.delivered.length, 1);
});

test('a request from a page already swapped out leaves its successor alone', (t) => {
	const window = boundWindow(t);
	window.documentReady();
	window.replace({});
	assert.equal(window.delivered.length, 1);
	window.replace();
	assert.equal(window.delivered.length, 2);
});
