import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

/**
 * A signaling host takes a network round trip to register. Whatever Desktop is
 * asked to do in that gap must not leave a host that nothing can close, and a
 * start that fails late must not stop a newer one (issue #1484).
 */

// Inside the repository so the bundle's remaining require() calls resolve
// against its node_modules.
const cacheDir = join(process.cwd(), 'node_modules', '.cache');
await mkdir(cacheDir, { recursive: true });
const outDir = await mkdtemp(join(cacheDir, 'terminay-exposure-queue-'));
test.after(() => rm(outDir, { recursive: true, force: true }));

const stubPath = join(outDir, 'hostedPairingHost.stub.mjs');
await writeFile(
	stubPath,
	`export const startHostedPairingHost = (options) =>
	globalThis.__terminayHostedPairingHost(options);
`,
);
const outfile = join(outDir, 'serverOwnedExposure.mjs');
await build({
	banner: {
		js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
	},
	bundle: true,
	entryPoints: ['electron/remote/serverOwnedExposure.ts'],
	format: 'esm',
	logLevel: 'silent',
	outfile,
	platform: 'node',
	target: 'node20',
	plugins: [
		{
			name: 'stub-hosted-pairing-host',
			setup(build) {
				build.onResolve({ filter: /remote\/hostedPairingHost$/ }, () => ({
					path: stubPath,
				}));
			},
		},
	],
});
const { DesktopServerOwnedExposure } = await import(pathToFileURL(outfile).href);

test.after(() => {
	delete globalThis.__terminayHostedPairingHost;
});

/** Every registration waits until the test finishes it. */
function createDesktop() {
	const hosts = [];
	globalThis.__terminayHostedPairingHost = () =>
		new Promise((resolve, reject) => {
			const host = { state: 'registering', minted: 0, stall: false };
			let release = () => {};
			host.succeed = () => {
				host.state = 'open';
				resolve({
					close: async () => {
						host.state = 'closed';
						release();
					},
					closeDevice: async () => 0,
					mintPairing: async () => {
						host.minted += 1;
						// Unanswered until the host is closed.
						if (host.stall)
							await new Promise((_, rejectMint) => {
								release = () => rejectMint(new Error('Hosted signaling closed.'));
							});
					},
				});
			};
			host.fail = () => {
				host.state = 'failed';
				reject(new Error('Hosted signaling could not connect.'));
			};
			hosts.push(host);
		});
	let generation = 0;
	const desktop = new DesktopServerOwnedExposure({
		serverId: 'server-1484',
		hostKeyStore: {
			loadOrCreate: () => ({ generation }),
			rotate: () => ({ generation: ++generation }),
		},
		resolveSessionOrigin: () => 'https://server1484.terminay.com',
		webrtcRuntimeRoot: outDir,
	});
	return { desktop, hosts };
}

async function registering(hosts, count) {
	for (let turn = 0; hosts.length < count; turn += 1) {
		assert.ok(turn < 100, `registration ${count} never began`);
		await tick();
	}
}

/** Finishes registrations, oldest or newest first, until every call settles.
 * The registrations numbered in `failing` (from 0) fail. */
async function finish(hosts, calls, { newestFirst = false, failing = [] } = {}) {
	let settled = false;
	const results = Promise.allSettled(calls).then((value) => {
		settled = true;
		return value;
	});
	for (let turn = 0; !settled; turn += 1) {
		assert.ok(turn < 100, 'the operations never settled');
		for (let i = 0; i < 5; i += 1) await tick();
		const waiting = hosts.filter((host) => host.state === 'registering');
		const next = newestFirst ? waiting.at(-1) : waiting[0];
		if (next === undefined) continue;
		if (failing.includes(hosts.indexOf(next))) next.fail();
		else next.succeed();
	}
	return results;
}

/** Two more clicks, the second once the first has been taken. */
async function stopThenStart(desktop) {
	const stop = desktop.toggle();
	await tick();
	return [stop, desktop.toggle()];
}

const states = (hosts) => hosts.map((host) => host.state);

// @covers remote-access: Desktop exposure operations run one at a time
test('a stop requested while exposure is starting closes that host', async () => {
	const { desktop, hosts } = createDesktop();
	const start = desktop.toggle();
	await registering(hosts, 1);
	await finish(hosts, [start, desktop.toggle()]);
	assert.deepEqual(states(hosts), ['closed']);
	assert.equal(desktop.getStatus().isRunning, false);
	await desktop.shutdown();
});

test('start, stop, start leaves one host, and shutdown closes it', async () => {
	const { desktop, hosts } = createDesktop();
	const start = desktop.toggle();
	await registering(hosts, 1);
	await finish(hosts, [start, ...(await stopThenStart(desktop))]);
	assert.deepEqual(states(hosts), ['closed', 'open']);
	assert.equal(desktop.getStatus().isRunning, true);
	await desktop.shutdown();
	assert.deepEqual(states(hosts), ['closed', 'closed']);
});

test('a first start that fails late leaves the later exposure running', async () => {
	const { desktop, hosts } = createDesktop();
	const start = desktop.toggle();
	await registering(hosts, 1);
	await finish(hosts, [start, ...(await stopThenStart(desktop))], {
		newestFirst: true,
		failing: [0],
	});
	assert.deepEqual(states(hosts), ['failed', 'open']);
	assert.equal(desktop.getStatus().isRunning, true);
	assert.equal(desktop.getStatus().errorMessage, null);
	await desktop.shutdown();
});

test('stopping a start that fails starts nothing and shows no error', async () => {
	const { desktop, hosts } = createDesktop();
	const start = desktop.toggle();
	await registering(hosts, 1);
	await finish(hosts, [start, desktop.toggle()], { failing: [0] });
	assert.deepEqual(states(hosts), ['failed']);
	assert.equal(desktop.getStatus().isRunning, false);
	assert.equal(desktop.getStatus().errorMessage, null);
	await desktop.shutdown();
});

for (const [name, request, expected] of [
	['a pairing link', (desktop) => desktop.createPairingLink(), ['open']],
	['a rotate', (desktop) => desktop.rotate(), ['closed', 'open']],
	['an identity reset', (desktop) => desktop.resetIdentity(), ['closed', 'open']],
]) {
	test(`${name} requested while exposure is starting runs after it`, async () => {
		const { desktop, hosts } = createDesktop();
		const start = desktop.toggle();
		await registering(hosts, 1);
		const results = await finish(hosts, [start, request(desktop)]);
		assert.deepEqual(results.map((result) => result.status), ['fulfilled', 'fulfilled']);
		assert.deepEqual(states(hosts), expected);
		await desktop.shutdown();
		assert.ok(hosts.every((host) => host.state === 'closed'));
	});
}

test('a failed operation does not hold back the ones after it', async () => {
	const { desktop, hosts } = createDesktop();
	const start = desktop.toggle();
	await registering(hosts, 1);
	const results = await finish(
		hosts,
		[start, desktop.rotate(), desktop.createPairingLink()],
		{ failing: [1] },
	);
	assert.deepEqual(
		results.map((result) => result.status),
		['fulfilled', 'rejected', 'fulfilled'],
	);
	assert.equal(hosts[0].minted, 1);
	await desktop.shutdown();
});

test('shutdown while exposure is starting closes the host and starts no other', async () => {
	const { desktop, hosts } = createDesktop();
	const start = desktop.toggle();
	await registering(hosts, 1);
	let shutDown = false;
	const calls = [start, desktop.toggle(), desktop.toggle()];
	calls.push(desktop.shutdown().then(() => {
		shutDown = true;
	}));
	for (let i = 0; i < 5; i += 1) await tick();
	assert.equal(shutDown, false, 'shutdown waits for the host it has to close');
	await finish(hosts, calls);
	assert.deepEqual(states(hosts), ['closed']);
	await finish(hosts, [desktop.toggle()]);
	assert.deepEqual(states(hosts), ['closed']);
	assert.equal(desktop.getStatus().isRunning, false);
});

for (const [name, end] of [
	['a stop', (desktop) => desktop.toggle()],
	['shutdown', (desktop) => desktop.shutdown()],
]) {
	test(`${name} does not wait for a stalled pairing link`, async () => {
		const { desktop, hosts } = createDesktop();
		await finish(hosts, [desktop.toggle()]);
		hosts[0].stall = true;
		const link = desktop.createPairingLink();
		await tick();
		const ended = end(desktop);
		if (name === 'a stop')
			assert.equal(desktop.getStatus().isRunning, false, 'stopped at once');
		assert.deepEqual(states(hosts), ['closed']);
		await finish(hosts, [link, ended]);
		assert.equal(desktop.getStatus().isRunning, false);
		await desktop.shutdown();
	});
}

test('an identity reset revokes devices without waiting its turn', async () => {
	const { desktop, hosts } = createDesktop();
	await finish(hosts, [desktop.toggle()]);
	desktop.exposure.devices.enroll({
		deviceId: 'lost-phone',
		deviceName: 'Lost phone',
		publicKeyPem: generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({
			format: 'pem',
			type: 'spki',
		}),
	});
	hosts[0].stall = true;
	const link = desktop.createPairingLink();
	await tick();
	const reset = desktop.resetIdentity();
	await tick();
	assert.notEqual(desktop.exposure.devices.get('lost-phone').revokedAt, null);
	const stop = desktop.toggle();
	await finish(hosts, [link, reset, stop]);
	await desktop.shutdown();
});
