import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	advertisedPairingUrlClass,
	pairingUrlForEndpoint,
} from '../dist/remote/publicPairingUrl.js';
import { spawnStandaloneServer } from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

test('wildcard listener addresses never replace a valid hosted pairing URL', () => {
	const handoff = {
		pairingUrl:
			'https://app.terminay.com/?s=server123&hostName=container#secret',
	};
	assert.equal(
		pairingUrlForEndpoint(handoff, 'https://0.0.0.0:9443'),
		handoff.pairingUrl,
	);
	assert.equal(
		pairingUrlForEndpoint(handoff, 'https://[::]:9443'),
		handoff.pairingUrl,
	);
});

test('advertised URL diagnostics distinguish direct loopback links from hosted links', () => {
	assert.equal(
		advertisedPairingUrlClass('https://localhost:9443/v1/#secret'),
		'direct',
	);
	assert.equal(
		advertisedPairingUrlClass('https://app.terminay.com/?s=server123#secret'),
		'manager',
	);
	assert.equal(
		advertisedPairingUrlClass('https://server123.terminay.com/v1/#secret'),
		'session',
	);
});

test('a server advertised at a custom hosted port starts and names its own App Server', {
	timeout: 60_000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-public-pairing-'));
	await withoutServerDesktop(root);
	const session = 'https://server123abc.example.com:8443';
	const { child } = spawnStandaloneServer(t, {
		root,
		passphrase: null,
		args: [
			'--data-root', root,
			'--project-root', root,
			'--server-id', 'custom-port',
			'--http-host', '127.0.0.1',
			'--http-port', '0',
			'--app-server', 'https://app.example.com:8443',
			'--session-server', 'https://<session>.example.com:8443',
			'--remote-origin', session,
			'--public-origin', session,
		],
		env: { TERMINAY_AGENT_INTEGRATION: 'disabled' },
	});
	let stderr = '';
	child.stderr.on('data', (text) => {
		stderr += text;
	});
	const line = await new Promise((resolve, reject) => {
		let output = '';
		child.stdout.on('data', (text) => {
			output += text;
			const ready = output.split('\n').find((entry) => entry.includes('"ready":true'));
			if (ready !== undefined) resolve(ready);
		});
		// A start that fails says why, and may take a while to exit.
		child.stderr.on('data', () => {
			if (/invalid|failed/iu.test(stderr)) reject(new Error(stderr));
		});
		child.once('exit', (code) => reject(new Error(`exited ${code}: ${stderr}`)));
	});
	const url = new URL(JSON.parse(line).pairing.pairingUrl);
	assert.equal(url.origin, 'https://app.example.com:8443');
	assert.equal(url.searchParams.get('s'), 'server123abc');
});
