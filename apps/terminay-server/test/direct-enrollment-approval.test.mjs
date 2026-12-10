import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { request as httpsRequest } from 'node:https';
import { createServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { deriveHostedPairingSecrets } from '../dist/remote/hostedPairingSecrets.js';
import { spawnStandaloneServer } from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

/**
 * Issue #1009. `--expose direct` binds the authenticated HTTP listener off
 * loopback. A peer that reaches it from the network and holds only the pairing
 * secret (a captured QR) must not enrol a device, receive a connection ticket,
 * or open a protocol stream: off-loopback enrolment goes through the approved
 * transport path, where the match code is compared on the host.
 */

// A direct-exposed server starts its WebRTC pairing host before readiness, so
// it needs the selected runtime, which is staged for the real-WebRTC lane but
// not tracked. Without it these tests cannot run; say so instead of failing.
const RUNTIME_ROOT = process.env.TERMINAY_WEBRTC_RUNTIME_ROOT
	? resolve(process.env.TERMINAY_WEBRTC_RUNTIME_ROOT)
	: fileURLToPath(new URL('../../../build/webrtc-runtime', import.meta.url));
const runtimeStaged = existsSync(
	resolve(RUNTIME_ROOT, 'artifact', 'lib', 'index.mjs'),
);

/** An address of this machine that is not loopback, so a connection to it
 * arrives from a non-loopback peer address. */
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

function readFirstJsonLine(child) {
	return new Promise((resolveLine, reject) => {
		let output = '';
		let errors = '';
		const onExit = (code) =>
			reject(
				new Error(
					`server exited before readiness (${code}): ${output}${errors}`,
				),
			);
		// Say what the server printed instead of waiting out the test timeout.
		const timer = setTimeout(
			() =>
				reject(
					new Error(`server did not report readiness: ${output}${errors}`),
				),
			60_000,
		);
		timer.unref();
		child.stderr.setEncoding('utf8');
		child.stderr.on('data', (chunk) => {
			errors += chunk;
		});
		child.once('exit', onExit);
		child.stdout.setEncoding('utf8');
		child.stdout.on('data', (chunk) => {
			output += chunk;
			const lineEnd = output.indexOf('\n');
			if (lineEnd === -1) return;
			child.off('exit', onExit);
			clearTimeout(timer);
			try {
				resolveLine(JSON.parse(output.slice(0, lineEnd)));
			} catch (error) {
				reject(error);
			}
		});
	});
}

/** POST JSON over the direct listener's self-signed TLS, with no Origin. */
function postJson(host, port, path, body) {
	const payload = Buffer.from(JSON.stringify(body), 'utf8');
	return send(host, port, path, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'content-length': String(payload.byteLength),
		},
		payload,
	});
}

function send(
	host,
	port,
	path,
	{ method = 'GET', headers = {}, payload } = {},
) {
	return new Promise((resolveResponse, reject) => {
		const req = httpsRequest(
			{
				host,
				port,
				path,
				method,
				rejectUnauthorized: false,
				headers,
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

/** Try to open the protocol stream with `credential` as its bearer. */
function openStream(host, port, credential) {
	return new Promise((resolveOpen) => {
		const socket = new WebSocket(
			`wss://${host.includes(':') ? `[${host}]` : host}:${port}/protocol/stream`,
			[
				'terminay.v1',
				`terminay.auth.${Buffer.from(credential, 'utf8').toString('base64url')}`,
			],
			{ rejectUnauthorized: false },
		);
		socket.once('open', () => {
			socket.close();
			resolveOpen({ opened: true });
		});
		socket.once('unexpected-response', (_request, response) => {
			response.resume();
			resolveOpen({ opened: false, status: response.statusCode });
		});
		socket.once('error', () => resolveOpen({ opened: false }));
	});
}

function deviceKey() {
	return generateKeyPairSync('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { type: 'spki', format: 'pem' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
	}).publicKey;
}

async function startDirectServer(t) {
	const address = nonLoopbackAddress();
	if (address === undefined) return undefined;
	const port = await freePort();
	const dataRoot = await mkdtemp(join(tmpdir(), 'terminay-direct-enroll-'));
	const rendererDirectory = join(dataRoot, 'ui');
	await mkdir(rendererDirectory);
	await writeFile(
		join(rendererDirectory, 'server.html'),
		'<!doctype html><title>test</title>',
	);
	await withoutServerDesktop(dataRoot);
	const { child } = spawnStandaloneServer(t, {
		root: dataRoot,
		passphrase: null,
		args: [
			'--data-root',
			dataRoot,
			'--project-root',
			dataRoot,
			'--server-id',
			'direct-server',
			'--expose',
			'direct',
			'--http-host',
			'0.0.0.0',
			'--http-port',
			String(port),
			'--direct-origin',
			`https://${address}:${port}`,
		],
		env: {
			TERMINAY_WEBRTC_RUNTIME_ROOT: RUNTIME_ROOT,
			TERMINAY_UI_RENDERER_DIRECTORY: rendererDirectory,
			TERMINAY_AGENT_INTEGRATION: 'disabled',
		},
	});
	const readiness = await readFirstJsonLine(child);
	assert.equal(readiness.ready, true);
	const direct = readiness.handoffs.find(
		(handoff) => handoff.mode === 'direct',
	);
	assert.ok(direct, 'readiness advertises the direct pairing link');
	// What a captured QR yields: the fragment, and the room and token derived
	// from it exactly as a client derives them.
	const fragment = new URL(direct.pairingUrl).hash.slice(1);
	const secrets = deriveHostedPairingSecrets(fragment);
	return {
		address,
		port,
		enrollment: {
			pairingSessionId: secrets.pairingRoomId,
			pairingToken: secrets.pairingToken,
			pairingExpiresAt: direct.pairingExpiresAt,
		},
	};
}

const skipWithoutNetwork = !runtimeStaged
	? `selected WebRTC runtime is not staged at ${RUNTIME_ROOT}`
	: nonLoopbackAddress() === undefined
		? 'this machine has no non-loopback IPv4 address to connect from'
		: false;

test('a network peer holding only the direct pairing secret cannot enrol a device', {
	skip: skipWithoutNetwork,
	timeout: 90_000,
}, async (t) => {
	const server = await startDirectServer(t);
	const response = await postJson(
		server.address,
		server.port,
		'/api/devices/enroll',
		{
			...server.enrollment,
			deviceName: 'Captured QR',
			publicKeyPem: deviceKey(),
		},
	);
	assert.notEqual(
		response.status,
		200,
		`off-loopback enrolment must not succeed without approval: ${response.status} ${response.text}`,
	);
	assert.doesNotMatch(response.text, /"ticket"/u);
	assert.equal(response.status, 403);

	// Nothing was consumed: the same secret still enrols from this machine.
	const local = await postJson(
		'127.0.0.1',
		server.port,
		'/api/devices/enroll',
		{
			...server.enrollment,
			deviceName: 'Same machine',
			publicKeyPem: deviceKey(),
		},
	);
	assert.equal(local.status, 200, local.text);
});

test('a network peer cannot open the protocol stream with the pairing token', {
	skip: skipWithoutNetwork,
	timeout: 90_000,
}, async (t) => {
	const server = await startDirectServer(t);
	const result = await openStream(
		server.address,
		server.port,
		server.enrollment.pairingToken,
	);
	assert.equal(
		result.opened,
		false,
		'the pairing token is not a network bearer',
	);
	assert.equal(result.status, 401);

	const http = await send(server.address, server.port, '/api/devices/session', {
		headers: { authorization: `Bearer ${server.enrollment.pairingToken}` },
	});
	assert.equal(http.status, 401, 'nor an HTTP bearer');

	// The same token is still accepted from this machine.
	const local = await openStream(
		'127.0.0.1',
		server.port,
		server.enrollment.pairingToken,
	);
	assert.equal(local.opened, true, 'the pairing token opens a loopback stream');
});

test('a loopback peer still enrols with the pairing secret on a direct listener', {
	skip: skipWithoutNetwork,
	timeout: 90_000,
}, async (t) => {
	const server = await startDirectServer(t);
	const response = await postJson(
		'127.0.0.1',
		server.port,
		'/api/devices/enroll',
		{
			...server.enrollment,
			deviceName: 'Same machine',
			publicKeyPem: deviceKey(),
		},
	);
	assert.equal(response.status, 200, response.text);
	const body = JSON.parse(response.text);
	assert.equal(body.deviceName, 'Same machine');
	assert.equal(typeof body.ticket, 'string');
	const stream = await openStream('127.0.0.1', server.port, body.ticket);
	assert.equal(stream.opened, true, 'the enrolment ticket opens a stream');
});
