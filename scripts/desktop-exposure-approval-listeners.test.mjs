import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

/**
 * Desktop raises a notification when a device is waiting for approval, and
 * re-projects its status when an approval is resolved. Those subscriptions
 * belong to the exposure the host is actually serving. When the host replaces
 * its exposure and the replacement fails to start (a rotate that cannot reach
 * hosted signaling), the live exposure is still the one serving pairing rooms,
 * so it must keep its approval subscriptions. Issue #762: `register()` moved
 * the subscriptions to the candidate before `startHostedPairingHost` could
 * throw, so a failed rotate left the live exposure unable to raise approval
 * notifications.
 */

// Inside the repository so the bundle's remaining require() calls resolve
// against its node_modules.
const cacheDir = join(process.cwd(), 'node_modules', '.cache');
await mkdir(cacheDir, { recursive: true });
const outDir = await mkdtemp(join(cacheDir, 'terminay-exposure-approvals-'));
test.after(() => rm(outDir, { recursive: true, force: true }));

// Replace the hosted signaling host with a stub whose behaviour the test
// controls through a global, so the real `register()` runs (including the
// approval subscription ordering) without a network round trip.
const stubPath = join(outDir, 'hostedPairingHost.stub.mjs');
await writeFile(
	stubPath,
	`export async function startHostedPairingHost() {
	const behavior = globalThis.__terminayHostedPairingHost;
	if (behavior === undefined)
		throw new Error('test did not install a hosted pairing host');
	return behavior();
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
 * `startHostedPairingHost` reject, as a rotate that cannot reach the relay. */
function installHostedPairingHost() {
	let failNext = false;
	globalThis.__terminayHostedPairingHost = async () => {
		if (failNext) {
			failNext = false;
			throw new Error('Hosted signaling could not connect.');
		}
		return {
			close: async () => {},
			closeDevice: async () => 0,
			mintPairing: async () => {},
			waitForPairingRefresh: async () => {},
		};
	};
	test.after(() => {
		delete globalThis.__terminayHostedPairingHost;
	});
	return { failNext: () => (failNext = true) };
}

const ORIGIN = 'https://server762.terminay.com';
const MATCH_CODE = 'K7Q2M';

function createDesktop(notifications) {
	return new DesktopServerOwnedExposure({
		serverId: 'server-762',
		hostKeyStore: hostKeyStore(),
		resolveSessionOrigin: () => ORIGIN,
		webrtcRuntimeRoot: outDir,
		onApprovalRequested: (approval) => notifications.push(approval),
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

test('a failed rotate keeps raising approval notifications on the live exposure', async () => {
	const hosted = installHostedPairingHost();
	const notifications = [];
	const desktop = createDesktop(notifications);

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

	await desktop.shutdown();
});
