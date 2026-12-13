import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { approvalSocketPath, sendApprovalSocketRequest } from '../dist/remote/approvalSocket.js';
import { deriveHostedPairingSecrets } from '../dist/remote/hostedPairingSecrets.js';
import {
	removeRootAfter,
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

/**
 * Issue #1010. The pairing token a server prints at startup is a one-time room
 * secret. Once that room is consumed (a device enrolled with it) or rotated (a
 * replacement link was minted), the token must stop authenticating the local
 * listener as admin, over HTTP and over the protocol stream, even though its
 * expiry has not passed. Runs the compiled CLI, so it covers the wiring the
 * server actually composes, not LocalUiServer alone.
 */

const RUNTIME_ROOT = process.env.TERMINAY_WEBRTC_RUNTIME_ROOT
	? resolve(process.env.TERMINAY_WEBRTC_RUNTIME_ROOT)
	: fileURLToPath(new URL('../../../build/webrtc-runtime', import.meta.url));
const runtimeStaged = existsSync(
	resolve(RUNTIME_ROOT, 'artifact', 'lib', 'index.mjs'),
);

/** An address of this machine that is not loopback. A direct origin must be
 * one a remote device could reach, so loopback is refused there. */
function nonLoopbackAddress() {
	for (const entries of Object.values(networkInterfaces()))
		for (const entry of entries ?? [])
			if (entry.family === 'IPv4' && !entry.internal) return entry.address;
	return undefined;
}

function freePort() {
	return new Promise((resolvePort, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '0.0.0.0', () => {
			const { port } = server.address();
			server.close(() => resolvePort(port));
		});
	});
}

/** One request to `origin`, over TLS without verification when it is https. */
function send(origin, path, { method = 'GET', headers = {}, body } = {}) {
	const url = new URL(path, origin);
	const payload =
		body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8');
	const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
	return new Promise((resolveResponse, reject) => {
		const req = request(
			url,
			{
				method,
				rejectUnauthorized: false,
				headers: {
					...headers,
					...(payload === undefined
						? {}
						: {
								'content-type': 'application/json',
								'content-length': String(payload.byteLength),
							}),
				},
			},
			(response) => {
				let text = '';
				response.setEncoding('utf8');
				response.on('data', (chunk) => {
					text += chunk;
				});
				response.on('end', () =>
					resolveResponse({ status: response.statusCode, text }),
				);
			},
		);
		req.once('error', reject);
		req.end(payload);
	});
}

/** Open the protocol stream at `origin` with `token`: `'open'`, or the HTTP
 * status the upgrade was refused with. */
function streamResult(origin, token) {
	const url = new URL('/protocol/stream', origin);
	url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
	return new Promise((resolveOpen) => {
		const socket = new WebSocket(
			url,
			[
				'terminay.v1',
				`terminay.auth.${Buffer.from(token, 'utf8').toString('base64url')}`,
			],
			{ rejectUnauthorized: false },
		);
		socket.once('open', () => {
			socket.close();
			resolveOpen('open');
		});
		socket.once('unexpected-response', (_request, response) => {
			response.resume();
			resolveOpen(response.statusCode);
		});
		socket.once('error', (error) => resolveOpen(`error: ${error.message}`));
	});
}

/** The HTTP status `token` earns as a bearer on an authenticated path. */
async function bearerStatus(origin, token) {
	return (
		await send(origin, '/api/devices/session', {
			headers: { authorization: `Bearer ${token}` },
		})
	).status;
}

function devicePublicKey() {
	return generateKeyPairSync('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { type: 'spki', format: 'pem' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
	}).publicKey;
}

// @covers remote-access: The startup pairing token is retired with its room
test('a consumed pairing token no longer authenticates the local listener', {
	timeout: 60_000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-pairing-consumed-'));
	removeRootAfter(t, root);
	await withoutServerDesktop(join(root, 'data'));
	const { ready } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({ serverId: 'pairing-consumed', root }),
	});
	assert.equal(ready.ready, true);
	const origin = ready.protocolEndpoint;
	const fragment = new URLSearchParams(
		new URL(ready.pairing.pairingUrl).hash.slice(1),
	);
	const pairingToken = fragment.get('pairingToken');
	assert.ok(pairingToken);

	// Before pairing, the token is the same-machine admin credential.
	assert.notEqual(await bearerStatus(origin, pairingToken), 401);
	assert.equal(await streamResult(origin, pairingToken), 'open');

	// A device pairs with it: the one-time room is consumed.
	const enrolled = await send(origin, '/api/devices/enroll', {
		method: 'POST',
		body: {
			pairingSessionId: fragment.get('pairingSessionId'),
			pairingToken,
			pairingExpiresAt: fragment.get('pairingExpiresAt'),
			deviceName: 'Paired device',
			publicKeyPem: devicePublicKey(),
		},
	});
	assert.equal(enrolled.status, 200, enrolled.text);
	const { ticket } = JSON.parse(enrolled.text);

	assert.equal(
		await bearerStatus(origin, pairingToken),
		401,
		'a consumed pairing token is not an HTTP bearer',
	);
	assert.equal(
		await streamResult(origin, pairingToken),
		401,
		'nor a protocol-stream bearer',
	);
	// The device the room admitted keeps its own credential.
	assert.equal(await streamResult(origin, ticket), 'open');
});

// @covers remote-access: The startup pairing token is retired with its room
test('a locked pairing token no longer authenticates the local listener', {
	timeout: 60_000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-pairing-locked-'));
	removeRootAfter(t, root);
	await withoutServerDesktop(join(root, 'data'));
	const { ready } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({ serverId: 'pairing-locked', root }),
	});
	assert.equal(ready.ready, true);
	const origin = ready.protocolEndpoint;
	const fragment = new URLSearchParams(
		new URL(ready.pairing.pairingUrl).hash.slice(1),
	);
	const pairingToken = fragment.get('pairingToken');
	assert.ok(pairingToken);
	assert.notEqual(await bearerStatus(origin, pairingToken), 401);

	// Wrong secrets against the startup room until the store locks it.
	const attempt = (secret) =>
		send(origin, '/api/devices/enroll', {
			method: 'POST',
			body: {
				pairingSessionId: fragment.get('pairingSessionId'),
				pairingToken: secret,
				pairingExpiresAt: fragment.get('pairingExpiresAt'),
				deviceName: 'Guessing device',
				publicKeyPem: devicePublicKey(),
			},
		});
	for (
		let tries = 0;
		tries < 20 && (await bearerStatus(origin, pairingToken)) !== 401;
		tries += 1
	) {
		const wrong = await attempt(`wrong-${tries}-${'x'.repeat(32)}`);
		assert.notEqual(wrong.status, 200, wrong.text);
	}

	assert.equal(
		await bearerStatus(origin, pairingToken),
		401,
		'a locked pairing token is not an HTTP bearer',
	);
	assert.equal(
		await streamResult(origin, pairingToken),
		401,
		'nor a protocol-stream bearer',
	);
	// The room really is locked: even its own secret no longer enrols.
	assert.notEqual((await attempt(pairingToken)).status, 200);
});

test('a rotated pairing token no longer authenticates the local listener', {
	skip: !runtimeStaged
		? `selected WebRTC runtime is not staged at ${RUNTIME_ROOT}`
		: nonLoopbackAddress() === undefined
			? 'this machine has no non-loopback IPv4 address for a direct origin'
			: false,
	timeout: 90_000,
}, async (t) => {
	// Rotation needs a running exposure mode. Direct exposure is the one that
	// needs no outside relay. Every request below still comes from loopback,
	// the only peer the pairing token is ever honoured from (#1009).
	const root = await mkdtemp(join(tmpdir(), 'terminay-pairing-rotated-'));
	removeRootAfter(t, root);
	const dataRoot = join(root, 'data');
	const rendererDirectory = join(root, 'ui');
	await mkdir(rendererDirectory);
	await writeFile(
		join(rendererDirectory, 'server.html'),
		'<!doctype html><title>test</title>',
	);
	await withoutServerDesktop(dataRoot);
	const port = await freePort();
	const origin = `https://127.0.0.1:${port}`;
	const directOrigin = `https://${nonLoopbackAddress()}:${port}`;
	const { ready } = await startStandaloneServer(t, {
		root,
		passphrase: null,
		args: [
			'--server-id',
			'pairing-rotated',
			'--data-root',
			dataRoot,
			'--project-root',
			root,
			'--expose',
			'direct',
			'--http-host',
			'0.0.0.0',
			'--http-port',
			String(port),
			'--direct-origin',
			directOrigin,
		],
		env: {
			TERMINAY_WEBRTC_RUNTIME_ROOT: RUNTIME_ROOT,
			TERMINAY_UI_RENDERER_DIRECTORY: rendererDirectory,
			TERMINAY_AGENT_INTEGRATION: 'disabled',
		},
	});
	assert.equal(ready.ready, true);
	const direct = ready.handoffs.find((handoff) => handoff.mode === 'direct');
	assert.ok(direct, 'readiness advertises the direct pairing link');
	const { pairingToken } = deriveHostedPairingSecrets(
		new URL(direct.pairingUrl).hash.slice(1),
	);

	assert.notEqual(await bearerStatus(origin, pairingToken), 401);
	assert.equal(await streamResult(origin, pairingToken), 'open');

	// The operator mints a replacement link: the original room is rotated.
	const rotated = await sendApprovalSocketRequest(approvalSocketPath(dataRoot), {
		op: 'pairing',
		rotate: true,
	});
	assert.notEqual(
		rotated.handoffs.find((handoff) => handoff.mode === 'direct')?.pairingUrl,
		direct.pairingUrl,
	);

	assert.equal(
		await bearerStatus(origin, pairingToken),
		401,
		'a rotated pairing token is not an HTTP bearer',
	);
	assert.equal(
		await streamResult(origin, pairingToken),
		401,
		'nor a protocol-stream bearer',
	);
});
