import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	createServerRemoteExposure,
} from '../dist/index.js';
import { readiness, spawnStandaloneServer } from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

test('standalone pairing handoff uses the remote client bootstrap contract', () => {
	const exposure = createServerRemoteExposure({
		serverId: 'docker-server',
		sessionOrigin: 'https://docker.example.test',
		cleanupIntervalMs: 0,
	});

	const handoff = exposure.start(Date.now() + 60_000);
	const url = new URL(handoff.pairingUrl);
	const bootstrap = new URLSearchParams(url.hash.slice(1));

	assert.equal(url.protocol, 'https:');
	assert.equal(url.search, '');
	assert.equal(bootstrap.get('pairingSessionId'), handoff.roomId);
	assert.equal(bootstrap.get('pairingSessionId'), handoff.pairingSessionId);
	assert.equal(bootstrap.get('pairingToken'), handoff.secret);
	assert.equal(bootstrap.get('pairingToken'), handoff.pairingToken);
	assert.equal(bootstrap.get('pairingExpiresAt'), handoff.pairingExpiresAt);
	assert.equal(new Date(handoff.pairingExpiresAt).getTime(), handoff.expiresAt);
	assert.notEqual(url.hash, `#${handoff.secret}`);

	return exposure.shutdown();
});

// @covers remote-access: Pairing credential security invariants
test('hosted compact pairing URL keeps the QR secret in the fragment', async () => {
	const { deriveHostedPairingSecrets } = await import('../dist/remote/hostedPairingSecrets.js');
	const exposure = createServerRemoteExposure({
		serverId: 'hosted-server',
		sessionOrigin: 'https://abc12345.terminay.com',
		pairingUrlFormat: 'hosted-compact',
		hostName: 'Studio-Mac.local',
		cleanupIntervalMs: 0,
	});

	const handoff = exposure.start(Date.now() + 60_000);
	const url = new URL(handoff.pairingUrl);
	const qrSecret = url.hash.slice(1);
	const derived = deriveHostedPairingSecrets(qrSecret);

	assert.equal(url.protocol, 'https:');
	assert.equal(url.hostname, 'app.terminay.com');
	assert.equal(url.pathname, '/');
	assert.equal(url.searchParams.get('s'), 'abc12345');
	assert.equal(url.searchParams.get('hostName'), 'Studio-Mac');
	assert.deepEqual([...url.searchParams.keys()].sort(), ['hostName', 'pairingExpiresAt', 's']);
	assert.equal(handoff.pairingSessionId, derived.pairingRoomId);
	assert.equal(handoff.pairingToken, derived.pairingToken);
	assert.notEqual(qrSecret, handoff.pairingToken);
	assert.equal(exposure.pairing.metadata(derived.pairingRoomId)?.state, 'active');

	return exposure.shutdown();
});

// @covers remote-access: Pairing room lifecycle and QR rotation
test('hosted pairing rotation keeps exposure and reconnect availability longer than the QR', async () => {
	const { deriveHostedPairingSecrets } = await import('../dist/remote/hostedPairingSecrets.js');
	const now = Date.now();
	const exposure = createServerRemoteExposure({
		serverId: 'hosted-server',
		sessionOrigin: 'https://abc12345.terminay.com',
		pairingUrlFormat: 'hosted-compact',
		cleanupIntervalMs: 0,
	});

	const first = exposure.start(now + 60_000);
	const rotated = exposure.rotateHostedPairing(now + 120_000);
	assert.notEqual(rotated.pairingUrl, first.pairingUrl);
	assert.notEqual(rotated.pairingSessionId, first.pairingSessionId);
	assert.equal(new URL(rotated.pairingUrl).hostname, 'app.terminay.com');
	assert.equal(new URL(rotated.pairingUrl).searchParams.get('s'), 'abc12345');
	assert.equal(
		exposure.pairing.metadata(deriveHostedPairingSecrets(new URL(first.pairingUrl).hash.slice(1)).pairingRoomId),
		undefined,
	);
	assert.equal(
		exposure.pairing.metadata(deriveHostedPairingSecrets(new URL(rotated.pairingUrl).hash.slice(1)).pairingRoomId)?.state,
		'active',
	);
	assert.equal(exposure.status.exposure.state, 'exposed');
	assert.ok((exposure.status.exposure.expiresAt ?? 0) >= now + 120_000);

	return exposure.shutdown();
});

test('hosted session ids come from the stable session hostname', async () => {
	const { hostedSessionId } = await import('../dist/remote/hostedPairingSecrets.js');
	assert.equal(hostedSessionId('https://abc12345.terminay.com'), 'abc12345');
	assert.equal(hostedSessionId('https://abc12345.terminay.com:8443'), 'abc12345');
	assert.throws(() => hostedSessionId('https://app.terminay.com'), /invalid/);
});

// @covers server-runtime-and-protocol: Standalone server operation
test('the compiled pairing CLI mints nothing of its own and fails when no server owns the data root', async (t) => {
	// A room only exists once the running server has registered it with a
	// relay, so a command that minted one in its own process printed a URL
	// nothing would answer. It now asks the server, or fails.
	const dataRoot = await mkdtemp(join(tmpdir(), 'terminay-pairing-cli-'));
	// Through the helper, so a CLI that wrongly keeps running is still ended
	// however this test ends.
	const { child, stderr } = spawnStandaloneServer(t, {
		root: dataRoot,
		passphrase: null,
		args: [
			'--pairing',
			'--server-id', 'compiled-pairing-server',
			'--remote-origin', 'https://pairing.example.test',
			'--data-root', join(dataRoot, 'state'),
		],
		env: { TERMINAY_SERVER_VERSION: '0.0.0' },
	});
	let stdout = '';
	child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
	const [code] = await once(child, 'close');
	assert.equal(code, 1, stdout);
	assert.equal(stdout, '');
	assert.match(stderr(), /no running server accepts approvals at this data root/u);
	assert.equal(stderr().includes('pairingToken'), false);
	// Looking up a handoff must not create server state either.
	await assert.rejects(stat(join(dataRoot, 'state')), { code: 'ENOENT' });
});

test('compiled standalone CLI refuses a leftover pairing PIN variable without revealing it', async (t) => {
	// The PIN is gone: pairing is approved on the host with a match code. A
	// stale operator environment must fail visibly rather than be ignored.
	const root = await mkdtemp(join(tmpdir(), 'terminay-pairing-pin-'));
	const { child, stderr } = spawnStandaloneServer(t, {
		root,
		passphrase: null,
		args: ['--pairing'],
		env: { TERMINAY_REMOTE_PAIRING_PIN: '736941', TERMINAY_SERVER_VERSION: '0.0.0' },
	});
	let stdout = '';
	child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
	const [code] = await once(child, 'close');
	assert.equal(code, 1);
	assert.equal(stdout, '');
	assert.match(stderr(), /TERMINAY_REMOTE_PAIRING_PIN is no longer used/u);
	assert.doesNotMatch(stderr(), /736941/u);
});

// @covers server-runtime-and-protocol: Standalone server operation
test('standalone CLI emits a pairing handoff and remains foreground until terminated', async (t) => {
	// A data root is leased exclusively and is deliberately never auto-stolen,
	// so a shared fixed path leaves a lock behind whenever a run is killed and
	// every later run then fails to start. Isolate and clean up this one.
	const dataRoot = await mkdtemp(join(tmpdir(), 'terminay-foreground-pairing-'));
	await withoutServerDesktop(dataRoot);
	const server = spawnStandaloneServer(t, {
		root: dataRoot,
		args: [
			'--server-id', 'foreground-server',
			'--data-root', dataRoot,
			'--health-host', '127.0.0.1',
			'--health-port', '0',
			'--vault-unlock-fd', '3',
		],
	});
	const { child } = server;
	// Readiness is the first line on stdout. The CLI either prints it or exits;
	// both are events, so nothing here waits on a clock. A failure names the
	// CLI's stderr. The helper stops the server and removes the root after the
	// test, however it ends.
	const ready = await readiness(server);
	assert.equal(ready.ready, true);
	assert.equal(ready.pairing.pairingSessionId.startsWith('pair-'), true);
	assert.equal(typeof ready.pairing.pairingExpiresAt, 'string');
	const pairingUrl = new URL(ready.pairing.pairingUrl);
	const bootstrap = new URLSearchParams(pairingUrl.hash.slice(1));
	assert.equal(bootstrap.get('pairingSessionId'), ready.pairing.pairingSessionId);
	assert.equal(typeof bootstrap.get('pairingToken'), 'string');
	assert.equal(child.exitCode, null);
});
