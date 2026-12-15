import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import {
	BrowserSessionBundleHost,
	CacheStorageBrowserBundleStore,
	createBrowserSessionBundleHost,
	extractTerminayArchive,
	MemoryBrowserBundleStore,
} from '../dist/index.js';

class MemoryCache {
	constructor() { this.records = new Map(); }
	async match(request) { return this.records.get(request.url)?.clone(); }
	async put(request, response) { this.records.set(request.url, response.clone()); }
}
class MemoryCacheStorage {
	constructor() { this.caches = new Map(); }
	async open(name) { if (!this.caches.has(name)) this.caches.set(name, new MemoryCache()); return this.caches.get(name); }
	async delete(name) { return this.caches.delete(name); }
	async keys() { return [...this.caches.keys()]; }
	async has(name) { return this.caches.has(name); }
}
/** Fails any write that would hold more than `limit` records in total. */
class LimitedCacheStorage extends MemoryCacheStorage {
	constructor(limit) { super(); this.limit = limit; }
	records() { let count = 0; for (const cache of this.caches.values()) count += cache.records.size; return count; }
	async open(name) {
		const cache = await super.open(name);
		const storage = this;
		return {
			match: (request) => cache.match(request),
			async put(request, response) {
				if (!cache.records.has(request.url) && storage.records() >= storage.limit) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
				return cache.put(request, response);
			},
		};
	}
}
class QuotaCacheStorage extends MemoryCacheStorage {
	constructor() { super(); this.full = false; }
	async open(name) {
		const cache = await super.open(name);
		const storage = this;
		return {
			match: (request) => cache.match(request),
			async put(request, response) {
				if (storage.full) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
				return cache.put(request, response);
			},
		};
	}
}

function endpoint() { return Object.freeze({ async send() {}, subscribe() { return () => {}; } }); }
function context(bundleId, overrides = {}) {
	return {
		schemaVersion: 1, bootstrapVersion: 1, sourceId: 'browser-manager', windowId: 'browser-session',
		serverId: 'server-prod', profileId: 'profile-prod', bundleId, applicationProtocolVersion: '1',
		hostKind: 'browser', hostBridgeVersion: 1, byteEndpointVersion: 1, capabilities: {}, ...overrides,
	};
}

function fixture(name, entries = []) {
	const bundleId = `archive_${name}_0001`;
	return {
		bundleId,
		archive: gzipSync(tar([
			['terminay-bundle.json', JSON.stringify({ archiveFormatVersion: 1, bundleId, entryPath: 'generated/workspace.html', applicationProtocolVersion: '1' })],
			['generated/workspace.html', `<!doctype html><script type="module" src="./assets/${name}.mjs"></script>`],
			[`generated/assets/${name}.mjs`, `globalThis.archiveName=${JSON.stringify(name)}`],
			...entries,
		])),
	};
}

function tar(entries) {
	const records = [];
	for (const [path, value, type = '0'] of entries) {
		const body = Buffer.isBuffer(value) ? value : Buffer.from(value);
		const header = Buffer.alloc(512);
		header.write(path, 0, 100, 'utf8');
		header.write('0000644\0', 100, 'ascii');
		header.write('0000000\0', 108, 'ascii'); header.write('0000000\0', 116, 'ascii');
		header.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
		header.write('00000000000\0', 136, 'ascii');
		Buffer.alloc(8, 0x20).copy(header, 148); header.write(type, 156, 'ascii');
		header.write('ustar\0', 257, 'ascii'); header.write('00', 263, 'ascii');
		let sum = 0; for (const byte of header) sum += byte;
		header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
		records.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
	}
	return Buffer.concat([...records, Buffer.alloc(1024)]);
}

test('one gzip archive installs arbitrary nested generated names and launches its metadata entry', async () => {
	const selected = fixture('opaque-build-name');
	const host = new BrowserSessionBundleHost({ store: new MemoryBrowserBundleStore() });
	const launch = await host.installAndPrepare({ expectedServerId: 'server-prod', sessionOrigin: 'https://prod.example.test', context: context(selected.bundleId), endpoint: endpoint(), compressedArchive: selected.archive });
	assert.equal(launch.entryUrl, 'https://prod.example.test/remote-app/archive_opaque-build-name_0001/generated/workspace.html');
	assert.equal(launch.context.bundleId, selected.bundleId);
	assert.equal(launch.bundle.assets.get(`/remote-app/${selected.bundleId}/generated/assets/opaque-build-name.mjs`) instanceof Uint8Array, true);
});

test('archive extraction is atomic: malformed or interrupted replacement retains the previous bundle', async () => {
	const store = new MemoryBrowserBundleStore(); const host = new BrowserSessionBundleHost({ store });
	const first = fixture('first');
	assert.equal(await (await host.installAndPrepare({ expectedServerId: 'server-prod', sessionOrigin: 'https://prod.example.test', context: context(first.bundleId), endpoint: endpoint(), compressedArchive: first.archive })).persisted, true);
	const broken = fixture('broken'); broken.archive[broken.archive.length - 3] ^= 0xff;
	await assert.rejects(host.installAndPrepare({ expectedServerId: 'server-prod', sessionOrigin: 'https://prod.example.test', context: context(broken.bundleId), endpoint: endpoint(), compressedArchive: broken.archive }), /gzip|archive/u);
	assert.equal((await store.current('https://prod.example.test'))?.metadata.bundleId, first.bundleId);
});

test('cache storage publishes archive metadata last and restores only the exact server bundle', async () => {
	const cacheStorage = new MemoryCacheStorage(); const store = new CacheStorageBrowserBundleStore(cacheStorage);
	const selected = fixture('durable'); const host = new BrowserSessionBundleHost({ store });
	const launch = await host.installAndPrepare({ expectedServerId: 'server-prod', sessionOrigin: 'https://prod.example.test', context: context(selected.bundleId), endpoint: endpoint(), compressedArchive: selected.archive });
	assert.equal(await launch.persisted, true);
	const restored = await store.current('https://prod.example.test');
	assert.equal(restored?.metadata.bundleId, selected.bundleId);
	assert.ok(restored?.assets.has(`/remote-app/${selected.bundleId}/generated/workspace.html`));
	assert.equal(await store.current('https://other.example.test'), undefined);
});

// @covers server-runtime-and-protocol: Browser gating by declared contracts, not user agent
test('the session bundle host never gates on browser brand or generated filenames', async () => {
	const selected = fixture('any-output-name');
	const host = createBrowserSessionBundleHost(new MemoryCacheStorage());
	const launch = await host.installAndPrepare({ expectedServerId: 'server-prod', sessionOrigin: 'https://prod.example.test', context: context(selected.bundleId), endpoint: endpoint(), compressedArchive: selected.archive });
	assert.equal(launch.bundle.metadata.entryPath, 'generated/workspace.html');
});

test('direct browser archives accept exact IPv4 and IPv6 loopback session origins', async () => {
	const selected = fixture('loopback-origin');
	for (const origin of ['http://127.0.0.1:4317', 'http://[::1]:4317']) {
		const host = createBrowserSessionBundleHost(new MemoryCacheStorage());
		const launch = await host.installAndPrepare({ expectedServerId: 'server-prod', sessionOrigin: origin, context: context(selected.bundleId), endpoint: endpoint(), compressedArchive: selected.archive });
		assert.equal(launch.entryUrl, `${origin}/remote-app/${selected.bundleId}/generated/workspace.html`);
	}
});

// @covers server-runtime-and-protocol: Bundle snapshot integrity and transfer
test('tar extraction rejects traversal, links, duplicates, metadata drift, and every configured resource limit', () => {
	const bundleId = 'archive_security_0001';
	const metadata = JSON.stringify({ archiveFormatVersion: 1, bundleId, entryPath: 'index.html', applicationProtocolVersion: '1' });
	const good = () => [['terminay-bundle.json', metadata], ['index.html', 'ok']];
	assert.throws(() => extractTerminayArchive(tar([...good(), ['../escape', 'no']])), /unsafe/u);
	assert.throws(() => extractTerminayArchive(tar([...good(), ['linked', 'target', '2']])), /only regular/u);
	assert.throws(() => extractTerminayArchive(tar([...good(), ['index.html', 'second']])), /duplicate/u);
	assert.throws(() => extractTerminayArchive(tar([['terminay-bundle.json', JSON.stringify({ archiveFormatVersion: 1, bundleId, entryPath: 'missing.html', applicationProtocolVersion: '1' })], ['index.html', 'ok']])), /entry is missing/u);
	assert.throws(() => extractTerminayArchive(tar(good()), { maxEntries: 1 }), /entry limit/u);
	assert.throws(() => extractTerminayArchive(tar([...good(), ['large.bin', Buffer.alloc(8)]]), { maxEntryBytes: 4 }), /size limit/u);
	assert.throws(() => extractTerminayArchive(tar(good()), { maxExpandedBytes: 1 }), /expanded size/u);
	assert.throws(() => extractTerminayArchive(tar([['terminay-bundle.json', metadata], ['a'.repeat(20), 'x'], ['index.html', 'ok']]), { maxPathBytes: 10 }), /unsafe/u);
});

// @covers connections-and-client-hosts: Bundle content stays out of the manager origin
// @covers server-runtime-and-protocol: Bundle acquisition per host
test('the browser installs only the primary session origin bundle and never binds it to a server', async () => {
	const store = new MemoryBrowserBundleStore();
	const host = new BrowserSessionBundleHost({ store });
	const selected = fixture('primary-only');
	// No bundle-to-server identity binding: the context's bundle id and
	// application-protocol version are not compared against the archive, because
	// one bundle drives the primary connection and every attached server.
	const launch = await host.installAndPrepare({
		expectedServerId: 'server-prod',
		sessionOrigin: 'https://prod.example.test',
		context: context('archive_some-other-build_0001', { applicationProtocolVersion: '7' }),
		endpoint: endpoint(),
		compressedArchive: selected.archive,
	});
	assert.equal(launch.bundle.metadata.bundleId, selected.bundleId);
	assert.equal(await launch.persisted, true);
	// The store is keyed by the primary session origin, so there is no path that
	// installs a second server's bundle.
	assert.equal((await store.current('https://prod.example.test'))?.metadata.bundleId, selected.bundleId);
	assert.equal(await store.current('server-prod'), undefined);
	await assert.rejects(host.installAndPrepare({
		expectedServerId: 'server-attached',
		sessionOrigin: 'https://prod.example.test',
		context: context(selected.bundleId),
		endpoint: endpoint(),
		compressedArchive: selected.archive,
	}), /does not match this session/u);
});

test('browser archive handling imports only the browser-safe shared archive subpath', async () => {
	const [source, packageJson] = await Promise.all([
		readFile(new URL('../src/archiveBundle.ts', import.meta.url), 'utf8'),
		readFile(new URL('../../../packages/ui-bundle/package.json', import.meta.url), 'utf8'),
	]);
	assert.match(source, /from '@terminay\/ui-bundle\/archive'/u);
	assert.doesNotMatch(source, /from '@terminay\/ui-bundle';/u);
	const exports = JSON.parse(packageJson).exports;
	assert.equal(exports['./archive'].import, './dist/archive.js');
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('installing a newer bundle deletes the session origin\'s older bundle caches and keeps other origins', async () => {
	const cacheStorage = new MemoryCacheStorage();
	const host = createBrowserSessionBundleHost(cacheStorage);
	const install = async (origin, selected) => {
		const launch = await host.installAndPrepare({ expectedServerId: 'server-prod', sessionOrigin: origin, context: context(selected.bundleId), endpoint: endpoint(), compressedArchive: selected.archive });
		assert.equal(await launch.persisted, true);
	};
	// A cache outside the store's namespace, such as a service worker's.
	await (await cacheStorage.open('session-worker.runtime')).put(new Request('https://prod.example.test/sw.js'), new Response('sw'));
	const other = fixture('other-origin');
	await install('https://other.example.test', other);
	// A lookalike origin whose encoded name extends the primary's prefix.
	const lookalike = fixture('lookalike-origin');
	await install('https://prod.example.test.evil', lookalike);
	for (const name of ['update-one', 'update-two', 'update-three']) await install('https://prod.example.test', fixture(name));
	const bundleCaches = (await cacheStorage.keys()).filter((name) => name.includes('.bundle.')).sort();
	assert.deepEqual(bundleCaches, [
		`terminay.session-archives.v1.bundle.${encodeURIComponent('https://other.example.test')}.${other.bundleId}`,
		`terminay.session-archives.v1.bundle.${encodeURIComponent('https://prod.example.test.evil')}.${lookalike.bundleId}`,
		`terminay.session-archives.v1.bundle.${encodeURIComponent('https://prod.example.test')}.${fixture('update-three').bundleId}`,
	].sort());
	assert.ok((await cacheStorage.keys()).includes('session-worker.runtime'));
	assert.ok((await cacheStorage.keys()).includes('terminay.session-archives.v1.active'));
	const store = new CacheStorageBrowserBundleStore(cacheStorage);
	assert.equal((await store.current('https://prod.example.test'))?.metadata.bundleId, fixture('update-three').bundleId);
	assert.equal((await store.current('https://other.example.test'))?.metadata.bundleId, other.bundleId);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('a Cache Storage quota rejection does not fail the launch of a verified bundle', async () => {
	const cacheStorage = new QuotaCacheStorage();
	const host = createBrowserSessionBundleHost(cacheStorage);
	const first = fixture('before-quota');
	const firstLaunch = await host.installAndPrepare({ expectedServerId: 'server-prod', sessionOrigin: 'https://prod.example.test', context: context(first.bundleId), endpoint: endpoint(), compressedArchive: first.archive });
	assert.equal(await firstLaunch.persisted, true);
	cacheStorage.full = true;
	const next = fixture('quota-exceeded');
	const launch = await host.installAndPrepare({ expectedServerId: 'server-prod', sessionOrigin: 'https://prod.example.test', context: context(next.bundleId), endpoint: endpoint(), compressedArchive: next.archive });
	assert.equal(launch.entryUrl, `https://prod.example.test/remote-app/${next.bundleId}/generated/workspace.html`);
	assert.equal(await launch.persisted, false);
	// The failed write leaves no partial cache and keeps the previous complete bundle.
	assert.deepEqual((await cacheStorage.keys()).filter((name) => name.includes(next.bundleId)), []);
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current('https://prod.example.test'))?.metadata.bundleId, first.bundleId);
});

const PROD = 'https://prod.example.test';
const PROD_BUNDLE_PREFIX = `terminay.session-archives.v1.bundle.${encodeURIComponent(PROD)}.`;
function installInput(selected, origin = PROD) {
	return { expectedServerId: 'server-prod', sessionOrigin: origin, context: context(selected.bundleId), endpoint: endpoint(), compressedArchive: selected.archive };
}

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('an origin whose stale bundles fill its quota frees them before writing the new bundle', async () => {
	const cacheStorage = new LimitedCacheStorage(100);
	await (await cacheStorage.open('session-worker.runtime')).put(new Request(`${PROD}/sw.js`), new Response('sw'));
	const host = createBrowserSessionBundleHost(cacheStorage);
	// The active bundle: three assets and the pointer.
	const active = fixture('active-at-quota');
	assert.equal(await (await host.installAndPrepare(installInput(active))).persisted, true);
	for (const stale of ['archive_stale_one_0001', 'archive_stale_two_0001', 'archive_stale_three_0001']) {
		const cache = await cacheStorage.open(`${PROD_BUNDLE_PREFIX}${stale}`);
		for (const file of ['a', 'b']) await cache.put(new Request(`https://terminay.invalid/remote-app/${stale}/${file}`), new Response(file));
	}
	assert.equal(cacheStorage.records(), 11);
	// Room for the worker record, the active bundle and the new bundle's three
	// assets, with the pointer replaced in place: only if the stale go first.
	cacheStorage.limit = 8;
	const selected = fixture('after-full');
	const open = cacheStorage.open.bind(cacheStorage);
	let activeKeptDuringWrite = true;
	cacheStorage.open = async (name) => {
		const cache = await open(name);
		if (name !== `${PROD_BUNDLE_PREFIX}${selected.bundleId}`) return cache;
		return { match: (request) => cache.match(request), async put(request, response) {
			activeKeptDuringWrite &&= cacheStorage.caches.has(`${PROD_BUNDLE_PREFIX}${active.bundleId}`);
			return cache.put(request, response);
		} };
	};
	const launch = await host.installAndPrepare(installInput(selected));
	assert.equal(await launch.persisted, true);
	assert.equal(activeKeptDuringWrite, true);
	assert.deepEqual((await cacheStorage.keys()).filter((name) => name.startsWith(PROD_BUNDLE_PREFIX)), [`${PROD_BUNDLE_PREFIX}${selected.bundleId}`]);
	assert.ok((await cacheStorage.keys()).includes('session-worker.runtime'));
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, selected.bundleId);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('the active bundle is kept until a newer one is published, and launching it again writes nothing', async () => {
	const cacheStorage = new QuotaCacheStorage();
	const host = createBrowserSessionBundleHost(cacheStorage);
	const active = fixture('already-active');
	assert.equal(await (await host.installAndPrepare(installInput(active))).persisted, true);
	cacheStorage.full = true;
	const again = await host.installAndPrepare(installInput(active));
	assert.equal(await again.persisted, true);
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, active.bundleId);
	// A newer bundle that cannot be written never costs the active one.
	assert.equal(await (await host.installAndPrepare(installInput(fixture('cannot-fit')))).persisted, false);
	assert.deepEqual((await cacheStorage.keys()).filter((name) => name.startsWith(PROD_BUNDLE_PREFIX)), [`${PROD_BUNDLE_PREFIX}${active.bundleId}`]);
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, active.bundleId);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('a failed cache delete does not stop the others and reports the write as not persisted', async () => {
	const cacheStorage = new MemoryCacheStorage();
	const stuck = `${PROD_BUNDLE_PREFIX}archive_stuck_0001`;
	const removable = `${PROD_BUNDLE_PREFIX}archive_removable_0001`;
	await cacheStorage.open(stuck); await cacheStorage.open(removable);
	const remove = cacheStorage.delete.bind(cacheStorage);
	cacheStorage.delete = async (name) => { if (name === stuck) throw new DOMException('busy', 'UnknownError'); return remove(name); };
	const selected = fixture('after-stuck');
	const launch = await createBrowserSessionBundleHost(cacheStorage).installAndPrepare(installInput(selected));
	assert.equal(await launch.persisted, false);
	const keys = await cacheStorage.keys();
	assert.ok(keys.includes(stuck));
	assert.ok(!keys.includes(removable));
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, selected.bundleId);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('storage never delays or fails a verified launch', async () => {
	const selected = fixture('storage-independent');
	const pending = new BrowserSessionBundleHost({ store: { current: async () => undefined, commit: () => new Promise(() => {}) } });
	const waiting = await pending.installAndPrepare(installInput(selected));
	assert.equal(waiting.bundle.metadata.bundleId, selected.bundleId);
	const throwing = new BrowserSessionBundleHost({ store: { current: async () => undefined, commit() { throw new Error('storage refused synchronously'); } } });
	assert.equal(await (await throwing.installAndPrepare(installInput(selected))).persisted, false);
	const withoutCacheStorage = await createBrowserSessionBundleHost(undefined).installAndPrepare(installInput(selected));
	assert.equal(withoutCacheStorage.entryUrl, `${PROD}/remote-app/${selected.bundleId}/generated/workspace.html`);
	assert.equal(await withoutCacheStorage.persisted, true);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('an archive that fails verification fails the launch and stores nothing', async () => {
	const cacheStorage = new MemoryCacheStorage();
	const broken = fixture('unverified'); broken.archive[broken.archive.length - 3] ^= 0xff;
	await assert.rejects(createBrowserSessionBundleHost(cacheStorage).installAndPrepare(installInput(broken)), /gzip|archive/u);
	assert.deepEqual(await cacheStorage.keys(), []);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('a pointer to a missing bundle cache is repaired by the next launch of that bundle', async () => {
	const cacheStorage = new MemoryCacheStorage();
	const host = createBrowserSessionBundleHost(cacheStorage);
	const selected = fixture('repaired');
	assert.equal(await (await host.installAndPrepare(installInput(selected))).persisted, true);
	const name = `${PROD_BUNDLE_PREFIX}${selected.bundleId}`;
	await cacheStorage.delete(name);
	assert.equal(await (await host.installAndPrepare(installInput(selected))).persisted, true);
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, selected.bundleId);
	// A read of a missing cache creates nothing.
	await cacheStorage.delete(name);
	assert.equal(await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD), undefined);
	assert.equal(await cacheStorage.has(name), false);
	// A cache missing one file is written again.
	const partial = await cacheStorage.open(name);
	assert.equal(await (await host.installAndPrepare(installInput(selected))).persisted, true);
	partial.records.delete(`https://terminay.invalid/remote-app/${selected.bundleId}/generated/workspace.html`);
	assert.equal(await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD), undefined);
	assert.equal(await (await host.installAndPrepare(installInput(selected))).persisted, true);
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, selected.bundleId);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('launching the active bundle again clears bundles earlier launches left behind', async () => {
	const cacheStorage = new MemoryCacheStorage();
	const host = createBrowserSessionBundleHost(cacheStorage);
	const selected = fixture('active-again');
	assert.equal(await (await host.installAndPrepare(installInput(selected))).persisted, true);
	const leftover = `${PROD_BUNDLE_PREFIX}archive_left_behind_0001`;
	await cacheStorage.open(leftover);
	assert.equal(await (await host.installAndPrepare(installInput(selected))).persisted, true);
	assert.deepEqual((await cacheStorage.keys()).filter((name) => name.startsWith(PROD_BUNDLE_PREFIX)), [`${PROD_BUNDLE_PREFIX}${selected.bundleId}`]);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('a pointer that cannot be read deletes nothing', async () => {
	const cacheStorage = new MemoryCacheStorage();
	const host = createBrowserSessionBundleHost(cacheStorage);
	const active = fixture('unreadable-pointer');
	assert.equal(await (await host.installAndPrepare(installInput(active))).persisted, true);
	const open = cacheStorage.open.bind(cacheStorage);
	cacheStorage.open = async (name) => {
		const cache = await open(name);
		if (!name.endsWith('.active')) return cache;
		return { match: async () => { throw new DOMException('storage unavailable', 'UnknownError'); }, put: (request, response) => cache.put(request, response) };
	};
	assert.equal(await (await host.installAndPrepare(installInput(fixture('while-unreadable')))).persisted, false);
	cacheStorage.open = open;
	assert.deepEqual((await cacheStorage.keys()).filter((name) => name.startsWith(PROD_BUNDLE_PREFIX)), [`${PROD_BUNDLE_PREFIX}${active.bundleId}`]);
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, active.bundleId);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('a bundle cache removed by another tab mid-write is never published', async () => {
	const cacheStorage = new MemoryCacheStorage();
	const host = createBrowserSessionBundleHost(cacheStorage);
	const active = fixture('kept-active');
	assert.equal(await (await host.installAndPrepare(installInput(active))).persisted, true);
	const next = fixture('pruned-mid-write');
	const nextName = `${PROD_BUNDLE_PREFIX}${next.bundleId}`;
	const open = cacheStorage.open.bind(cacheStorage);
	cacheStorage.open = async (name) => {
		const cache = await open(name);
		if (name !== nextName) return cache;
		return { match: (request) => cache.match(request), async put(request, response) { await cache.put(request, response); await cacheStorage.delete(nextName); } };
	};
	assert.equal(await (await host.installAndPrepare(installInput(next))).persisted, false);
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, active.bundleId);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('a quota error after part of the bundle is written leaves no partial cache and the active bundle in place', async () => {
	const cacheStorage = new LimitedCacheStorage(100);
	const host = createBrowserSessionBundleHost(cacheStorage);
	const active = fixture('active-before-partial');
	assert.equal(await (await host.installAndPrepare(installInput(active))).persisted, true);
	// Room for one of the next bundle's three assets.
	cacheStorage.limit = cacheStorage.records() + 1;
	const next = fixture('partly-written');
	assert.equal(await (await host.installAndPrepare(installInput(next))).persisted, false);
	assert.equal(await cacheStorage.has(`${PROD_BUNDLE_PREFIX}${next.bundleId}`), false);
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, active.bundleId);
});

// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned
test('a corrupt pointer is replaced and never names a cache outside its origin', async () => {
	const cacheStorage = new MemoryCacheStorage();
	const other = `terminay.session-archives.v1.bundle.${encodeURIComponent('https://prod.example.test.evil')}.archive_victim_0001`;
	await cacheStorage.open(other);
	const pointer = await cacheStorage.open('terminay.session-archives.v1.active');
	await pointer.put(new Request(`https://terminay.invalid/terminay.session-archives.v1/active/${encodeURIComponent(PROD)}`), new Response(JSON.stringify({
		metadata: { archiveFormatVersion: 1, bundleId: 'evil.archive_victim_0001', entryPath: 'x', applicationProtocolVersion: '1' },
		paths: [':not-a-path'],
	})));
	const selected = fixture('after-corrupt');
	assert.equal(await (await createBrowserSessionBundleHost(cacheStorage).installAndPrepare(installInput(selected))).persisted, true);
	assert.equal(await cacheStorage.has(other), true);
	assert.equal((await new CacheStorageBrowserBundleStore(cacheStorage).current(PROD))?.metadata.bundleId, selected.bundleId);
});
