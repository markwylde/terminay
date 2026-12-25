/**
 * Runs a LocalUiServer in its own process, so that a test sees the exit if a
 * reset upgrade socket ends it. A client begins a WebSocket upgrade, resets the
 * TCP connection while the credential check is pending, and only then does the
 * check settle as argv[2] says: `accept`, `refuse` or `fail`.
 *
 * With `bad-frame` there is no reset: the listener has no protocol core, and the
 * client follows its upgrade request with an unmasked, so invalid, frame.
 */
import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { connect } from 'node:net';
import { createLocalUiServer } from '../../dist/index.js';

const outcome = process.argv[2];
let upgradeSocket;
const originalEmit = Server.prototype.emit;
Server.prototype.emit = function emit(event, ...args) {
	if (event === 'upgrade') upgradeSocket = args[1];
	return originalEmit.call(this, event, ...args);
};

let checking;
const checkStarted = new Promise((resolve) => {
	checking = resolve;
});
let settle;
const settled = new Promise((resolve, reject) => {
	settle = () => {
		if (outcome === 'fail') reject(new Error('credential store failed'));
		else resolve(outcome !== 'refuse');
	};
});
let opened = 0;
const server = createLocalUiServer({
	serverId: 'upgrade-reset-server',
	serverVersion: '1.0.0',
	host: '127.0.0.1',
	port: 0,
	authToken: 'launch-token-0123456789abcdef',
	...(outcome === 'bad-frame'
		? {}
		: {
				protocolCore: {
					accept: () => {
						opened += 1;
						throw new Error('a reset upgrade must not open a connection');
					},
				},
			}),
	acceptCredential: () => {
		checking();
		return settled;
	},
});
const address = await server.start();

const client = connect(address.port, address.host);
const auth = Buffer.from('device-ticket-0123456789').toString('base64url');
client.write(
	[
		'GET /protocol/stream HTTP/1.1',
		`Host: ${address.host}:${address.port}`,
		'Connection: Upgrade',
		'Upgrade: websocket',
		'Sec-WebSocket-Version: 13',
		'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
		`Sec-WebSocket-Protocol: terminay.v1, terminay.auth.${auth}`,
		'',
		'',
	].join('\r\n'),
);
if (outcome === 'bad-frame') client.write(Buffer.from([0x81, 0x01, 0x61]));
await checkStarted;
// Not events.once(): that would add the `error` listener under test.
const closed = new Promise((resolve) => upgradeSocket.once('close', resolve));
if (outcome === 'bad-frame') {
	client.resume();
	settle();
	await closed;
} else {
	client.resetAndDestroy();
	await closed;
	settle();
}
await new Promise((resolve) => setImmediate(resolve));

const response = await fetch(`${address.origin}/host-bootstrap.json`);
assert.equal(response.status, 200);
assert.equal(opened, 0);
await server.stop();
