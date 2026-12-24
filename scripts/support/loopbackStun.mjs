import { createSocket } from 'node:dgram';

const MAGIC = 0x2112a442;

/**
 * A STUN server on loopback, as an `iceServers` list.
 *
 * Without one, an empty list means the public default server. A peer bound to
 * loopback cannot reach that, so every connection waits five seconds for an
 * answer that never comes, and the test depends on the internet.
 */
export async function loopbackIceServers() {
	const socket = createSocket('udp4');
	socket.on('message', (request, from) => {
		if (request.length < 20 || request.readUInt16BE(0) !== 0x0001) return;
		if (request.readUInt32BE(4) !== MAGIC) return;
		const response = Buffer.alloc(32);
		response.writeUInt16BE(0x0101, 0); // Binding success
		response.writeUInt16BE(12, 2);
		request.copy(response, 4, 4, 20); // Magic cookie and transaction id
		response.writeUInt16BE(0x0020, 20); // XOR-MAPPED-ADDRESS
		response.writeUInt16BE(8, 22);
		response.writeUInt8(0x01, 25); // IPv4
		response.writeUInt16BE(from.port ^ (MAGIC >>> 16), 26);
		const address = from.address
			.split('.')
			.reduce((all, part) => all * 256 + Number(part), 0);
		response.writeUInt32BE((address ^ MAGIC) >>> 0, 28);
		socket.send(response, from.port, from.address);
	});
	await new Promise((resolve, reject) => {
		socket.once('error', reject);
		socket.bind(0, '127.0.0.1', resolve);
	});
	socket.unref();
	return Object.freeze([{ urls: `stun:127.0.0.1:${socket.address().port}` }]);
}
