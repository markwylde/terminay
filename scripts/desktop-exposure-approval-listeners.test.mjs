import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

/**
 * Desktop raises a notification when a device is waiting for approval, and
 * re-projects its status when an approval is resolved. Those listeners belong
 * to the exposure the host is actually serving. When the host replaces its
 * exposure — a rotate or an identity reset, via `replaceExposure` — and the
 * replacement cannot start, the exposure still serving pairing rooms must keep
 * its listeners. Issue #762: `register()` bound them to the replacement before
 * `startHostedPairingHost` could throw, so a failed rotate left the serving
 * exposure unable to raise approval notifications.
 */

// Inside the repository so the bundle's remaining require() calls resolve
// against its node_modules.
const cacheDir = join(process.cwd(), 'node_modules', '.cache');
await mkdir(cacheDir, { recursive: true });
const outDir = await mkdtemp(join(cacheDir, 'terminay-exposure-approvals-'));
test.after(() => rm(outDir, { recursive: true, force: true }));

// Replace the hosted signaling host with a stub whose behaviour the test
// controls through a global, so the real `register()` runs (including the
// approval listener binding) without a network round trip.
const stubPath = join(outDir, 'hostedPairingHost.stub.mjs');
await writeFile(
	stubPath,
	`export async function startHostedPairingHost(options) {
	const behavior = globalThis.__terminayHostedPairingHost;
	if (behavior === undefined)
		throw new Error('test did not install a hosted pairing host');
	return behavior(options);
}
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
				build.onResolve(
					{ filter: /remote\/hostedPairingHost$/ },
					() => ({ path: stubPath }),
				);
			},
		},
	],
});
const { DesktopServerOwnedExposure } = await import(
	pathToFileURL(outfile).href
);

function publicKeyPem() {
	return generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({
		format: 'pem',
		type: 'spki',
	});
}

function hostKeyStore() {
	let generation = 0;
	return {
		loadOrCreate: () => ({ generation }),
		rotate: () => ({ generation: ++generation }),
	};
}

/** Controls the stubbed hosted signaling host: `failNext()` makes the next
 * `startHostedPairingHost` reject, as a replacement that cannot reach the
 * relay. */
function installHostedPairingHost() {
	let failNext = false;
	const started = [];
	const closed = [];
	globalThis.__terminayHostedPairingHost = async (options) => {
		if (failNext) {
			failNext = false;
			throw new Error('Hosted signaling could not connect.');
		}
		started.push(options);
		return {
			close: async () => {
				closed.push(options);
			},
			closeDevice: async () => 0,
			mintPairing: async () => {},
			waitForPairingRefresh: async () => {},
		};
	};
	test.after(() => {
		delete globalThis.__terminayHostedPairingHost;
	});
	return { closed, failNext: () => (failNext = true), started };
}

const ORIGIN = 'https://server762.terminay.com';
const MATCH_CODE = 'K7Q2M';

function createDesktop(notifications, statusChanges, change = {}) {
	return new DesktopServerOwnedExposure({
		serverId: 'server-762',
		hostKeyStore: hostKeyStore(),
		resolveSessionOrigin: () => ORIGIN,
		webrtcRuntimeRoot: outDir,
		onApprovalRequested: (approval) => notifications.push(approval),
		onStatusChanged: () => statusChanges.push(true),
		...change,
	});
}

/** Raise an enrollment request on the live exposure, exactly as a device that
 * has joined its pairing room would. */
function requestApproval(exposure) {
	const handoff = exposure.pairingHandoff;
	assert.ok(handoff !== undefined, 'the live exposure has a pairing room');
	return exposure.requestEnrollment({
		pairingSessionId: handoff.pairingSessionId,
		pairingToken: handoff.pairingToken,
		deviceName: 'Phone',
		publicKeyPem: publicKeyPem(),
		matchCode: MATCH_CODE,
		peerId: 'peer-repro',
	});
}

// @covers remote-access: Host notifications survive an exposure replacement that cannot start
test('a failed rotate keeps raising approval notifications on the live exposure', async () => {
	const hosted = installHostedPairingHost();
	const notifications = [];
	const statusChanges = [];
	const desktop = createDesktop(notifications, statusChanges);

	await desktop.toggle();
	assert.equal(desktop.getStatus().isRunning, true, 'exposed before rotating');

	hosted.failNext();
	await assert.rejects(
		desktop.rotate(),
		/Hosted signaling could not connect/u,
		'the rotate reports the signaling failure',
	);

	// The replacement never started, so the exposure serving pairing rooms is
	// still the one from `toggle()`; it must still notify the host.
	assert.equal(desktop.getStatus().isRunning, true, 'live exposure still serving');
	notifications.length = 0;
	const pending = requestApproval(desktop.exposure);
	assert.deepEqual(
		notifications.map((approval) => approval.approvalId),
		[pending.approvalId],
		'the live exposure still raises approval notifications',
	);

	// Resolving that approval must still re-project the host's status.
	const beforeResolution = statusChanges.length;
	desktop.exposure.approveEnrollment(pending.approvalId);
	assert.equal(
		statusChanges.length,
		beforeResolution + 1,
		'the live exposure still re-projects status on resolution',
	);

	await desktop.shutdown();
});

test('a successful rotate moves approval notifications to the replacement', async () => {
	installHostedPairingHost();
	const notifications = [];
	const statusChanges = [];
	const desktop = createDesktop(notifications, statusChanges);

	await desktop.toggle();
	const replaced = desktop.exposure;
	await desktop.rotate();
	assert.equal(desktop.getStatus().isRunning, true, 'replacement serving');
	assert.notEqual(desktop.exposure, replaced, 'the replacement took over');

	notifications.length = 0;
	const pending = requestApproval(desktop.exposure);
	assert.deepEqual(
		notifications.map((approval) => approval.approvalId),
		[pending.approvalId],
		'the replacement raises approval notifications',
	);

	await desktop.shutdown();
});

// @covers remote-access: Host notifications survive an exposure replacement that cannot start
test('a failed identity reset keeps raising approval notifications on the live exposure', async () => {
	const hosted = installHostedPairingHost();
	const notifications = [];
	const statusChanges = [];
	const desktop = createDesktop(notifications, statusChanges);

	await desktop.toggle();
	hosted.failNext();
	await assert.rejects(
		desktop.resetIdentity(),
		/Hosted signaling could not connect/u,
		'the reset reports the signaling failure',
	);

	assert.equal(desktop.getStatus().isRunning, true, 'live exposure still serving');
	notifications.length = 0;
	const pending = requestApproval(desktop.exposure);
	assert.deepEqual(
		notifications.map((approval) => approval.approvalId),
		[pending.approvalId],
		'the live exposure still raises approval notifications',
	);

	await desktop.shutdown();
});

// @covers server-summaries: A paired device can ask for a summary
test('every exposure of the embedded server answers summaries until it stops', async () => {
	const hosted = installHostedPairingHost();
	const summary = { v: 1 };
	const desktop = createDesktop([], [], { readSummary: async () => summary });
	await desktop.toggle();
	await desktop.rotate();
	await desktop.resetIdentity();
	assert.equal(hosted.started.length, 3);
	for (const options of hosted.started)
		assert.equal(await options.readSummary(), summary);
	assert.deepEqual(hosted.closed, hosted.started.slice(0, 2), 'a replaced host is closed, and its summary peers with it');
	await desktop.shutdown();
	assert.deepEqual(hosted.closed, hosted.started);
});
