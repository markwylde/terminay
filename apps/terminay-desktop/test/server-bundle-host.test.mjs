import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import {
	DEFAULT_UI_BUNDLE_CONTENT_SECURITY_POLICY,
	deriveUiBundleId,
} from '@terminay/server-core/ui-bundle';
import {
	DesktopServerBundleHost,
	LocalServerUiSession,
	migrateDesktopHostState,
} from '../dist/index.js';
import { createBrowserSessionBundleHost } from '@terminay/web';

class MemoryCache {
	constructor() {
		this.records = new Map();
	}
	async match(request) {
		return this.records.get(request.url)?.clone();
	}
	async put(request, response) {
		this.records.set(request.url, response.clone());
	}
}
class MemoryCacheStorage {
	constructor() {
		this.caches = new Map();
	}
	async open(name) {
		if (!this.caches.has(name)) this.caches.set(name, new MemoryCache());
		return this.caches.get(name);
	}
	async delete(name) {
		return this.caches.delete(name);
	}
	async has(name) {
		return this.caches.has(name);
	}
	async keys() {
		return [...this.caches.keys()];
	}
}
const endpoint = {
	async send() {},
	subscribe() {
		return () => {};
	},
};

const compatibility = {
	bootstrap: { minimum: 1, maximum: 1 },
	bundleFormat: { minimum: 1, maximum: 1 },
	hostBridge: { minimum: 1, maximum: 1 },
	byteEndpoint: { minimum: 1, maximum: 1 },
	requiredCapabilities: {},
	optionalCapabilities: { notifications: { minimum: 1, maximum: 1 } },
};
function fixture(text = '<!doctype html><title>server bundle</title>') {
	const bytes = Buffer.from(text);
	const provisional = [
		{
			path: '/remote-app/provisional/index.html',
			contentType: 'text/html; charset=utf-8',
			hash: createHash('sha256').update(bytes).digest('base64url'),
			size: bytes.length,
		},
	];
	const bundleId = deriveUiBundleId(provisional, 'provisional', {
		bundleFormatVersion: 1,
		protocolVersion: '1',
		serverVersion: '1.0.0',
		hostCompatibility: compatibility,
	});
	const path = `/remote-app/${bundleId}/index.html`;
	return {
		bytes,
		manifest: {
			schemaVersion: 1,
			bundleId,
			entryPath: path,
			protocolVersion: '1',
			serverVersion: '1.0.0',
			contentSecurityPolicy: DEFAULT_UI_BUNDLE_CONTENT_SECURITY_POLICY,
			bundleFormatVersion: 1,
			hostCompatibility: compatibility,
			assets: [{ ...provisional[0], path }],
		},
	};
}

function archiveFixture(name = 'opaque', bundleIdOverride) {
	const bundleId = bundleIdOverride ?? `archive_${name}_0001`;
	return {
		bundleId,
		bytes: gzipSync(
			tar([
				[
					'terminay-bundle.json',
					JSON.stringify({
						archiveFormatVersion: 1,
						bundleId,
						entryPath: 'nested/generated/server-entry.html',
						applicationProtocolVersion: '1',
					}),
				],
				[
					'nested/generated/server-entry.html',
					'<!doctype html><script type=module src=./assets/main.mjs></script>',
				],
				['nested/generated/assets/main.mjs', 'globalThis.started=true'],
			]),
		),
	};
}
function tar(entries) {
	const records = [];
	for (const [path, value, type = '0'] of entries) {
		const body = Buffer.from(value);
		const header = Buffer.alloc(512);
		header.write(path, 0, 100, 'utf8');
		header.write('0000644\0', 100, 'ascii');
		header.write('0000000\0', 108, 'ascii');
		header.write('0000000\0', 116, 'ascii');
		header.write(
			`${body.length.toString(8).padStart(11, '0')}\0`,
			124,
			'ascii',
		);
		header.write('00000000000\0', 136, 'ascii');
		Buffer.alloc(8, 0x20).copy(header, 148);
		header.write(type, 156, 'ascii');
		header.write('ustar\0', 257, 'ascii');
		header.write('00', 263, 'ascii');
		let sum = 0;
		for (const byte of header) sum += byte;
		header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
		records.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
	}
	return Buffer.concat([...records, Buffer.alloc(1024)]);
}

// @covers server-runtime-and-protocol: Bundle acquisition per host
test('Local UI session verifies once per window and never owns a listener or credential', async () => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-local-ui-session-'));
	try {
		const selected = fixture();
		const localRoot = join(root, 'local');
		await mkdir(localRoot);
		await writeFile(
			join(localRoot, 'manifest.json'),
			JSON.stringify(selected.manifest),
		);
		await writeFile(join(localRoot, 'index.html'), selected.bytes);
		const session = new LocalServerUiSession({
			bundleRoot: localRoot,
			cacheRoot: join(root, 'cache'),
			serverId: 'desktop-0123456789abcdefghijklmnopqrstuvwxyzAB',
		});
		const first = await session.prepare(41);
		const repeated = await session.prepare(41);
		assert.equal(first, repeated);
		assert.equal(first.source, 'embedded');
		assert.equal(
			first.context.profileId,
			LocalServerUiSession.profileIdFor(
				'desktop-0123456789abcdefghijklmnopqrstuvwxyzAB',
			),
		);
		assert.equal(session.launchFor(41), first);
		assert.equal('authToken' in session, false);
		assert.equal('listener' in session, false);
		session.release(41);
		assert.equal(session.launchFor(41), undefined);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

// @covers connections-and-client-hosts: Desktop persistence allowlist
test('host-state migration discards server authority and rejects unclassified persistence', () => {
	const migrated = migrateDesktopHostState({
		workspaceSnapshot: { projects: ['secret'] },
		terminalState: ['secret'],
		credentialReferences: ['credential:one'],
		devicePreferences: { reduceMotion: true },
	});
	assert.equal('workspaceSnapshot' in migrated, false);
	assert.deepEqual(migrated.credentialReferences, ['credential:one']);
	assert.throws(
		() => migrateDesktopHostState({ mysteryFeatureState: {} }),
		/not classified/,
	);
});

test('Desktop has no second host action/context schema', async () => {
	const legacy = await readFile(
		new URL('../src/main/hostBridge.ts', import.meta.url),
		'utf8',
	);
	const electronContract = await readFile(
		new URL('../../../electron/serverUiHostContract.ts', import.meta.url),
		'utf8',
	);
	assert.doesNotMatch(
		legacy,
		/clipboard\.read|export interface DesktopHostContext|export type DesktopHostAction\s*=\s*\{/u,
	);
	assert.doesNotMatch(
		electronContract,
		/export type ServerUiHostContext|export type ServerUiHostAction/u,
	);
});

test('normal packaged Desktop startup launches the verified bundle through the canonical narrow preload', async () => {
	const [main, vite, host, endpoint] = await Promise.all([
		readFile(new URL('../../../electron/main.ts', import.meta.url), 'utf8'),
		readFile(new URL('../../../vite.config.ts', import.meta.url), 'utf8'),
		readFile(
			new URL('../../../electron/serverUiHost.ts', import.meta.url),
			'utf8',
		),
		readFile(
			new URL('../../../electron/serverUiDocumentEndpoint.ts', import.meta.url),
			'utf8',
		),
	]);
	assert.match(main, /new LocalServerUiSession/u);
	assert.match(main, /bindServerUiWindow\(\{/u);
	assert.match(
		main,
		/pathToFileURL\(\s*path\.join\(launch\.assetRoot, launch\.entryPath\),?\s*\)/u,
	);
	assert.match(main, /serverUiPreload\.cjs/u);
	assert.doesNotMatch(
		main,
		/localServerUiSession[\s\S]{0,500}loadFile\([\s\S]{0,100}RENDERER_DIST/u,
	);
	assert.doesNotMatch(vite, /serverUiPreload:\s*path\.join/u);
	assert.match(host, /path\.relative\(allowedFileRoot, candidate\)/u);
	const preload = await readFile(
		new URL('../../../electron/serverUiPreload.ts', import.meta.url),
		'utf8',
	);
	assert.match(preload, /exposeInMainWorld\('terminayBytes'/u);
	assert.match(
		preload,
		/parseTerminayHostBytePacket\(\s*message\.data,\s*bound\.serverId,?\s*\)/u,
	);
	assert.match(endpoint, /server-ui-host:byte-endpoint/u);
});

// @covers connections-and-client-hosts: Development and packaged Desktop parity
test('actual Local Desktop, remote Desktop, and session browser compositions launch one server identity', async () => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-four-host-paths-'));
	try {
		const selected = fixture();
		const serverId = 'server-shared';
		const profileId = 'profile-shared';
		const localRoot = join(root, 'local');
		await mkdir(localRoot);
		await writeFile(
			join(localRoot, 'manifest.json'),
			JSON.stringify(selected.manifest),
		);
		await writeFile(join(localRoot, 'index.html'), selected.bytes);
		const archive = archiveFixture('shared', selected.manifest.bundleId);
		const desktop = new DesktopServerBundleHost({ capabilities: {} });
		const local = await desktop.prepareLocal({
			profileId,
			serverId,
			origin: 'http://localhost:4317',
			windowId: 'local-window',
			artifact: { rootDirectory: localRoot },
		});
		// A remote window runs the packaged bundle too; only its server identity
		// and transport differ from Local.
		const remote = await desktop.prepareLocal({
			profileId,
			serverId,
			origin: 'https://shared.example',
			windowId: 'remote-window',
			artifact: { rootDirectory: localRoot },
		});
		const browserContext = (sourceId) => ({
			schemaVersion: 1,
			bootstrapVersion: 1,
			sourceId,
			windowId: `${sourceId}-window`,
			serverId,
			profileId,
			bundleId: selected.manifest.bundleId,
			applicationProtocolVersion: selected.manifest.protocolVersion,
			hostKind: 'browser',
			hostBridgeVersion: 1,
			byteEndpointVersion: 1,
			capabilities: { notifications: 1, clipboardWrite: 1 },
		});
		const browser = await createBrowserSessionBundleHost(
			new MemoryCacheStorage(),
		).installAndPrepare({
			expectedServerId: serverId,
			sessionOrigin: 'https://shared.example',
			context: browserContext('session-browser'),
			endpoint,
			compressedArchive: archive.bytes,
		});
		assert.equal(await browser.persisted, true);
		const identities = [local.context, remote.context, browser.context].map(
			({ bundleId, serverId, profileId, applicationProtocolVersion }) => ({
				bundleId,
				serverId,
				profileId,
				applicationProtocolVersion,
			}),
		);
		assert.deepEqual(
			identities,
			Array.from({ length: 3 }, () => identities[0]),
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
