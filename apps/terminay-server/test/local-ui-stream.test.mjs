import assert from 'node:assert/strict';
import { connect } from 'node:net';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createLocalUiServer } from '../dist/index.js';

// @covers server-runtime-and-protocol: Application traffic uses the framed connection protocol
test('local UI stream authenticates upgrade and delegates to protocol core', async () => {
	const token = 'local-stream-token-123456';
	let accepted = 0;
	let opened = 0;
	let started;
	const connectionStarted = new Promise((resolve) => {
		started = resolve;
	});
	const server = createLocalUiServer({
		serverId: 'stream-server',
		serverVersion: '1.0.0',
		authToken: token,
		protocolCore: {
			accept: (transport) => {
				accepted += 1;
				return {
					state: 'new',
					connectionId: 'stream-connection',
					client: undefined,
					start: async () => {
						await transport.open();
						opened += 1;
						started();
					},
					process: async () => {},
					subscribe: async () => ({
						kind: 'events',
						fromRevision: 0,
						events: [],
						currentRevision: 0,
					}),
					close: async () => transport.close(),
				};
			},
		},
	});
	const address = await server.start();
	try {
		const bootstrapResponse = await fetch(
			`${address.origin}/host-bootstrap.json`,
		);
		assert.equal(bootstrapResponse.status, 200);
		assert.deepEqual(await bootstrapResponse.json(), {
			schemaVersion: 1,
			serverId: 'stream-server',
			manifestPath: '/manifest.json',
			streamPath: '/protocol/stream',
		});
		const notAppQuery = await fetch(`${address.origin}/protocol/query`, {
			method: 'POST',
		});
		assert.equal(notAppQuery.status, 405);

		const socket = new WebSocket(
			`${address.origin.replace(/^http:/, 'ws:')}/protocol/stream`,
			['terminay.v1', `terminay.auth.${base64url(token)}`],
		);
		await once(socket, 'open');
		assert.equal(socket.protocol, 'terminay.v1');
		await connectionStarted;
		assert.equal(opened, 1);
		assert.equal(accepted, 1);
		socket.close();
	} finally {
		await server.stop();
	}
});

// @covers server-runtime-and-protocol: Direct pairing URLs explain their Desktop destination
test('direct pairing browser navigation gets a Desktop instruction page', async () => {
	const server = createLocalUiServer({
		serverId: 'direct-server',
		serverVersion: '1.0.0',
		authToken: 'direct-listener-token-123',
		signalingUpgrade: { path: '/signal', handle: () => undefined },
	});
	const address = await server.start();
	try {
		const response = await fetch(
			`${address.origin}/v1/?hostName=Studio&pairingExpiresAt=soon`,
		);
		const page = await response.text();
		assert.equal(response.status, 200);
		assert.match(response.headers.get('content-type'), /text\/html/u);
		assert.match(page, /Open this link in Terminay Desktop/u);
		assert.match(page, /Remote control → Add connection/u);
		assert.doesNotMatch(
			page,
			/pairingExpiresAt|Studio/u,
			'query values are not reflected',
		);
		const head = await fetch(`${address.origin}/v1/`, { method: 'HEAD' });
		assert.equal(head.status, 200);
		assert.equal(await head.text(), '');
		const credentialQuery = await fetch(
			`${address.origin}/v1/?token=should-not-be-reflected`,
		);
		assert.equal(credentialQuery.status, 400);
		assert.match(
			await credentialQuery.text(),
			/credentials must not be placed in a URL/u,
		);
		const credentialHeader = await fetch(`${address.origin}/v1/`, {
			headers: { authorization: 'Basic dXNlcjpwYXNzd29yZA==' },
		});
		assert.equal(credentialHeader.status, 400);
		assert.match(
			await credentialHeader.text(),
			/credentials must not be placed in a URL/u,
		);
	} finally {
		await server.stop();
	}
});

// @covers server-runtime-and-protocol: Local credential transmission restrictions
test('local UI rejects credentials in query parameters and sends no referrer', async () => {
	const token = 'local-query-token-1234567';
	let accepted = 0;
	const server = createLocalUiServer({
		serverId: 'query-server',
		serverVersion: '1.0.0',
		authToken: token,
		protocolCore: {
			accept: () => {
				accepted += 1;
				throw new Error('a query credential must not reach the protocol');
			},
		},
	});
	const address = await server.start();
	try {
		const plain = await fetch(`${address.origin}/host-bootstrap.json`);
		assert.equal(plain.status, 200);
		assert.equal(plain.headers.get('referrer-policy'), 'no-referrer');
		await plain.arrayBuffer();
		for (const key of [
			'token',
			'access_token',
			'bootstrap_credential',
			'credential',
			'Access_Token',
		]) {
			const response = await fetch(
				`${address.origin}/host-bootstrap.json?${key}=${token}`,
			);
			assert.equal(response.status, 400, `${key} is rejected`);
			assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
			assert.doesNotMatch(await response.text(), new RegExp(token, 'u'));
		}
		// A query credential on the stream upgrade is refused even alongside a
		// valid authorization subprotocol.
		const socket = new WebSocket(
			`${address.origin.replace(/^http:/, 'ws:')}/protocol/stream?access_token=${token}`,
			['terminay.v1', `terminay.auth.${base64url(token)}`],
		);
		const status = await new Promise((resolve, reject) => {
			socket.once('unexpected-response', (_request, response) => {
				resolve(response.statusCode);
				socket.terminate();
			});
			socket.once('open', () => reject(new Error('upgrade was accepted')));
			socket.once('error', () => {});
		});
		assert.equal(status, 400);
		assert.equal(accepted, 0);
	} finally {
		await server.stop();
	}
});

test('local UI stream reports a contained protocol connection failure', async () => {
	const token = 'local-stream-token-123456';
	const failures = [];
	let reported;
	const failureReported = new Promise((resolve) => {
		reported = resolve;
	});
	const server = createLocalUiServer({
		serverId: 'stream-server',
		serverVersion: '1.0.0',
		authToken: token,
		onConnectionError: (error) => {
			failures.push(error);
			reported();
		},
		protocolCore: {
			accept: () => ({
				state: 'new',
				connectionId: 'stream-connection',
				client: undefined,
				start: async () => {
					throw new Error('contained stream failure');
				},
				process: async () => {},
				subscribe: async () => ({
					kind: 'events',
					fromRevision: 0,
					events: [],
					currentRevision: 0,
				}),
				close: async () => {},
			}),
		},
	});
	const address = await server.start();
	try {
		const socket = new WebSocket(
			`${address.origin.replace(/^http:/, 'ws:')}/protocol/stream`,
			['terminay.v1', `terminay.auth.${base64url(token)}`],
		);
		await once(socket, 'open');
		await failureReported;
		assert.equal(failures.length, 1);
		assert.match(failures[0].message, /contained stream failure/u);
		socket.close();
	} finally {
		await server.stop();
	}
});

function base64url(value) {
	return Buffer.from(value, 'utf8').toString('base64url');
}

function once(emitter, event) {
	return new Promise((resolve, reject) => {
		emitter.once(event, resolve);
		emitter.once('error', reject);
	});
}

test('the local UI listener contains a request path it cannot read', async () => {
	const server = createLocalUiServer({
		serverId: 'unreadable-path-server',
		serverVersion: '1.0.0',
		authToken: 'unreadable-path-token-123',
	});
	const address = await server.start();
	const send = (lines) =>
		new Promise((resolve, reject) => {
			let received = '';
			const socket = connect(address.port, address.host, () =>
				socket.end(`${lines.join('\r\n')}\r\n\r\n`),
			);
			socket.setEncoding('utf8');
			socket.on('data', (chunk) => {
				received += chunk;
			});
			// The listener destroys a refused upgrade, which may reset the socket.
			socket.on('error', (error) => {
				if (error.code !== 'ECONNRESET') reject(error);
			});
			socket.on('close', () => resolve(received));
		});
	try {
		const request = await send([
			'GET // HTTP/1.1',
			'Host: probe',
			'Connection: close',
		]);
		assert.match(request, /^HTTP\/1\.1 500 /);
		const upgrade = await send([
			'GET // HTTP/1.1',
			'Host: probe',
			'Connection: Upgrade',
			'Upgrade: websocket',
		]);
		assert.match(upgrade, /^HTTP\/1\.1 500 /);
		const after = await fetch(`${address.origin}/host-bootstrap.json`);
		assert.equal(after.status, 200);
	} finally {
		await server.stop();
	}
});

// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('a refused device connection is closed without being started', async (t) => {
	const token = 'local-stream-token-123456';
	let started = 0;
	let admitted;
	let reportClosed;
	const closed = new Promise((resolve) => {
		reportClosed = resolve;
	});
	const server = createLocalUiServer({
		serverId: 'stream-server',
		serverVersion: '1.0.0',
		authToken: token,
		deviceConnections: {
			deviceIdForCredential: () => 'revoked-device',
			admit: (connection) => {
				admitted = connection;
				return undefined;
			},
		},
		protocolCore: {
			accept: (transport) => ({
				start: async () => {
					started += 1;
				},
				close: async (reason) => {
					reportClosed(reason);
					await transport.close({ code: 'unauthorized' });
				},
			}),
		},
	});
	const address = await server.start();
	t.after(() => server.stop());
	const socket = new WebSocket(
		`${address.origin.replace(/^http:/, 'ws:')}/protocol/stream`,
		['terminay.v1', `terminay.auth.${base64url(token)}`],
	);
	const socketClosed = new Promise((resolve) => socket.once('close', resolve));
	assert.equal((await closed).code, 'unauthorized');
	await socketClosed;
	assert.equal(admitted.deviceId, 'revoked-device');
	assert.equal(started, 0);
});

// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('a connection the server ends is released before its socket closes', async (t) => {
	const token = 'local-stream-token-123456';
	let released = 0;
	let end;
	const started = new Promise((resolve) => {
		end = resolve;
	});
	const server = createLocalUiServer({
		serverId: 'stream-server',
		serverVersion: '1.0.0',
		authToken: token,
		deviceConnections: {
			deviceIdForCredential: () => 'device-a',
			admit: () => () => {
				released += 1;
			},
		},
		protocolCore: {
			accept: (_transport, options) => ({
				start: async () => end(options.onClosed),
				close: async () => undefined,
			}),
		},
	});
	const address = await server.start();
	t.after(() => server.stop());
	const socket = new WebSocket(
		`${address.origin.replace(/^http:/, 'ws:')}/protocol/stream`,
		['terminay.v1', `terminay.auth.${base64url(token)}`],
	);
	const opened = new Promise((resolve) => socket.once('open', resolve));
	const onClosed = await started;
	await opened;
	assert.equal(released, 0);
	onClosed();
	assert.equal(released, 1);
	socket.close();
});
