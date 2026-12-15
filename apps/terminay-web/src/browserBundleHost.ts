import {
	parseTerminayHostContext,
	type TerminayHostContext,
} from '@terminay/protocol';
import {
	decompressTerminayArchive,
	extractTerminayArchive,
	TERMINAY_ARCHIVE_BUNDLE_ID,
	type TerminayArchiveMetadata,
} from './archiveBundle.js';

const MAX_COMPRESSED_BYTES = 32 * 1024 * 1024;

export interface VerifiedBrowserBundle {
	readonly metadata: TerminayArchiveMetadata;
	/** Absolute Cache Storage paths. These are derived only after archive
	 * extraction, never supplied by a server manifest. */
	readonly assets: ReadonlyMap<string, Uint8Array>;
}

/** Keyed by the primary session origin, never by a server identity: a browser
 * window installs exactly one bundle, the one its primary connection's session
 * origin serves. An attached server delivers no bundle. */
export interface BrowserBundleStore {
	current(sessionOrigin: string): Promise<VerifiedBrowserBundle | undefined>;
	/** Implementations publish the active pointer only after every asset commits. */
	commit(sessionOrigin: string, bundle: VerifiedBrowserBundle): Promise<void>;
}

export interface OpaqueBrowserByteEndpoint {
	send(frame: Uint8Array): Promise<void>;
	subscribe(listener: (frame: Uint8Array) => void): () => void;
}

/** Kept as a presentation capability seam. Archive installation itself is
 * intentionally independent of browser name and generated app layout. */
export interface BrowserCapabilityPlatform {
	readonly clipboard?: Readonly<{ writeText?: unknown }>;
	readonly Notification?: unknown;
}

export interface BrowserBundleLaunch {
	readonly context: TerminayHostContext;
	readonly bundle: VerifiedBrowserBundle;
	readonly entryUrl: string;
	readonly endpoint: OpaqueBrowserByteEndpoint;
	/** Best-effort storage of the verified bundle, started after verification.
	 * Resolves `true` once stored, `false` on any storage failure, and never
	 * rejects: browser storage never gates a verified launch. */
	readonly persisted: Promise<boolean>;
}

export class MemoryBrowserBundleStore implements BrowserBundleStore {
	private readonly bundles = new Map<string, VerifiedBrowserBundle>();
	async current(sessionOrigin: string): Promise<VerifiedBrowserBundle | undefined> {
		return this.bundles.get(sessionOrigin);
	}
	async commit(sessionOrigin: string, bundle: VerifiedBrowserBundle): Promise<void> {
		this.bundles.set(sessionOrigin, bundle);
	}
}

/** Exact-session-origin Cache Storage backend. The immutable cache receives
 * every extracted file before the active record changes, so interruption keeps
 * the previous complete archive. The store owns only names in its namespace:
 * it keeps at most the origin's active bundle and the one being written, and
 * never touches another origin's caches or caches it did not create. */
export class CacheStorageBrowserBundleStore implements BrowserBundleStore {
	constructor(
		private readonly cacheStorage: CacheStorage,
		private readonly namespace = 'terminay.session-archives.v1',
	) {}

	async current(sessionOrigin: string): Promise<VerifiedBrowserBundle | undefined> {
		const metadataCache = await this.cacheStorage.open(`${this.namespace}.active`);
		const response = await metadataCache.match(this.metadataRequest(sessionOrigin));
		if (response === undefined) return undefined;
		const value = await response.json();
		if (!record(value) || !Array.isArray(value.paths)) return undefined;
		let metadata: TerminayArchiveMetadata;
		try { metadata = parseStoredMetadata(value.metadata); } catch { return undefined; }
		const paths = value.paths;
		if (paths.length === 0 || paths.some((path) => typeof path !== 'string')) return undefined;
		const name = this.bundleCache(sessionOrigin, metadata.bundleId);
		// Opening a missing cache would create it; a read never writes.
		if (!(await this.cacheStorage.has(name))) return undefined;
		const cache = await this.cacheStorage.open(name);
		const assets = new Map<string, Uint8Array>();
		for (const path of paths) {
			const asset = await cache.match(this.assetRequest(path));
			if (asset === undefined) return undefined;
			assets.set(path, new Uint8Array(await asset.arrayBuffer()));
		}
		return Object.freeze({ metadata, assets: readonlyAssets(assets) });
	}

	async commit(sessionOrigin: string, bundle: VerifiedBrowserBundle): Promise<void> {
		const bundleId = bundle.metadata.bundleId;
		// A pointer that cannot be read rejects here, before anything is deleted.
		const active = await this.activeBundle(sessionOrigin);
		if (active?.bundleId === bundleId && active.complete) {
			// The active bundle is complete: launching it again writes nothing and
			// only clears what earlier launches left behind.
			const failure = await this.pruneBundles(sessionOrigin, [bundleId]);
			if (failure !== undefined) throw failure;
			return;
		}
		const keptActive = active?.complete === true ? active.bundleId : undefined;
		// Free stale bundles first, so an origin already at its quota can store
		// the new one. A complete active bundle stays until the pointer moves.
		const staleFailure = await this.pruneBundles(sessionOrigin, [keptActive, bundleId]);
		const cacheName = this.bundleCache(sessionOrigin, bundleId);
		const cache = await this.cacheStorage.open(cacheName);
		try {
			for (const [path, bytes] of bundle.assets)
				await cache.put(this.assetRequest(path), new Response(bytes as BodyInit, { headers: { 'Content-Type': contentType(path) } }));
			// Another tab of this origin may have pruned the cache mid-write; never
			// point at a cache that is gone.
			if (!(await this.cacheStorage.has(cacheName))) throw new Error('the bundle cache was removed while it was written');
			const pointer = await this.cacheStorage.open(`${this.namespace}.active`);
			await pointer.put(this.metadataRequest(sessionOrigin), new Response(JSON.stringify({ metadata: bundle.metadata, paths: [...bundle.assets.keys()] }), { headers: { 'Content-Type': 'application/json' } }));
		} catch (error) {
			await this.cacheStorage.delete(cacheName).catch(() => false);
			throw error;
		}
		// Only the bundle this commit replaced: a bundle another tab is writing
		// right now is not this commit's to delete.
		let previousFailure: unknown;
		if (active !== undefined && active.bundleId !== bundleId)
			await this.cacheStorage.delete(this.bundleCache(sessionOrigin, active.bundleId)).catch((error: unknown) => { previousFailure = error; });
		const failure = staleFailure ?? previousFailure;
		if (failure !== undefined) throw failure;
	}

	/** The bundle the pointer names, and whether its cache holds every file.
	 * A missing or malformed pointer is no active bundle; a storage error
	 * rejects. */
	private async activeBundle(sessionOrigin: string): Promise<{ readonly bundleId: string; readonly complete: boolean } | undefined> {
		const pointer = await this.cacheStorage.open(`${this.namespace}.active`);
		const response = await pointer.match(this.metadataRequest(sessionOrigin));
		if (response === undefined) return undefined;
		// A body that cannot be read is a storage error and rejects; a body that
		// is not JSON is a malformed pointer.
		const text = await response.text();
		let value: unknown;
		try { value = JSON.parse(text); } catch { return undefined; }
		if (!record(value) || !Array.isArray(value.paths)) return undefined;
		let bundleId: string;
		try { bundleId = parseStoredMetadata(value.metadata).bundleId; } catch { return undefined; }
		const name = this.bundleCache(sessionOrigin, bundleId);
		if (value.paths.length === 0 || !(await this.cacheStorage.has(name))) return { bundleId, complete: false };
		const cache = await this.cacheStorage.open(name);
		for (const path of value.paths) {
			if (typeof path !== 'string' || !path.startsWith('/')) return { bundleId, complete: false };
			let request: Request;
			try { request = this.assetRequest(path); } catch { return { bundleId, complete: false }; }
			if ((await cache.match(request)) === undefined) return { bundleId, complete: false };
		}
		return { bundleId, complete: true };
	}

	/** Deletes this origin's bundle caches except `keep`, attempting every one,
	 * and returns the first failure. A name is the origin's only when what
	 * follows its prefix is a bundle id, which never contains a dot, so
	 * `https://a.test` cannot match the caches of `https://a.test.example`. */
	private async pruneBundles(sessionOrigin: string, keep: readonly (string | undefined)[]): Promise<unknown> {
		const prefix = this.bundleCache(sessionOrigin, '');
		let failure: unknown;
		let names: readonly string[];
		try { names = await this.cacheStorage.keys(); } catch (error) { return error; }
		for (const name of names) {
			if (!name.startsWith(prefix)) continue;
			const bundleId = name.slice(prefix.length);
			if (!TERMINAY_ARCHIVE_BUNDLE_ID.test(bundleId) || keep.includes(bundleId)) continue;
			try { await this.cacheStorage.delete(name); } catch (error) { failure ??= error; }
		}
		return failure;
	}

	private metadataRequest(sessionOrigin: string): Request { return new Request(`https://terminay.invalid/${this.namespace}/active/${encodeURIComponent(sessionOrigin)}`); }
	private assetRequest(path: string): Request { return new Request(`https://terminay.invalid${path}`); }
	private bundleCache(sessionOrigin: string, bundleId: string): string { return `${this.namespace}.bundle.${encodeURIComponent(sessionOrigin)}.${bundleId}`; }
}

export class BrowserSessionBundleHost {
	constructor(private readonly options: Readonly<{ store: BrowserBundleStore; }>) {}

	async installAndPrepare(input: Readonly<{
		expectedServerId: string;
		sessionOrigin: string;
		context: unknown;
		endpoint: OpaqueBrowserByteEndpoint;
		compressedArchive: Uint8Array;
	}>): Promise<BrowserBundleLaunch> {
		const origin = exactSessionOrigin(input.sessionOrigin);
		const archive = extractTerminayArchive(await decompressTerminayArchive(input.compressedArchive, MAX_COMPRESSED_BYTES));
		const suppliedContext = parseTerminayHostContext(input.context);
		// Bundle-to-host checks only. The bundle is not bound to a server
		// identity or an application-protocol version: one bundle drives the
		// primary connection and every attached one, and compatibility with each
		// server is negotiated by the bundle's client, not by the host.
		if (
			suppliedContext.hostKind !== 'browser' ||
			suppliedContext.serverId !== input.expectedServerId
		) throw new TypeError('browser host context does not match this session');
		const prefix = `/remote-app/${archive.metadata.bundleId}/`;
		const assets = new Map<string, Uint8Array>();
		for (const entry of archive.entries) assets.set(`${prefix}${entry.path}`, Uint8Array.from(entry.bytes));
		const entryPath = `${prefix}${archive.metadata.entryPath}`;
		if (!assets.has(entryPath)) throw new TypeError('server UI archive entry is missing');
		const bundle = Object.freeze({ metadata: archive.metadata, assets: readonlyAssets(assets) });
		// Storage is best-effort and never delays or fails a verified launch:
		// a full quota must not stop a runnable bundle from opening.
		const store = this.options.store;
		const persisted = Promise.resolve().then(() => store.commit(origin, bundle)).then(() => true, () => false);
		return Object.freeze({ context: suppliedContext, bundle, entryUrl: new URL(entryPath, origin).toString(), endpoint: input.endpoint, persisted });
	}
}

/** The session origin owns workspace bundle installation. The PWA manager
 * never creates this host or receives bundle bytes. */
export function createBrowserSessionBundleHost(cacheStorage: CacheStorage | undefined): BrowserSessionBundleHost {
	// A browser without Cache Storage still launches; the bundle stays in memory.
	const store = cacheStorage === undefined
		? new MemoryBrowserBundleStore()
		: new CacheStorageBrowserBundleStore(cacheStorage, 'terminay.session-archives.v1');
	return new BrowserSessionBundleHost({ store });
}

/** No browser brand detection: capability negotiation remains available to the
 * application bridge but is not a server-archive acceptance gate. */
export function negotiateBrowserHostCapabilities(platform: BrowserCapabilityPlatform = browserCapabilityPlatform()): Readonly<Record<'clipboardWrite' | 'notifications', 1 | undefined>> {
	return Object.freeze({
		clipboardWrite: typeof platform.clipboard?.writeText === 'function' ? 1 : undefined,
		notifications: typeof platform.Notification === 'function' ? 1 : undefined,
	});
}

function browserCapabilityPlatform(): BrowserCapabilityPlatform {
	const browser = globalThis as typeof globalThis & { navigator?: { clipboard?: Readonly<{ writeText?: unknown }> }; Notification?: unknown; };
	return Object.freeze({ clipboard: browser.navigator?.clipboard, Notification: browser.Notification });
}
function parseStoredMetadata(value: unknown): TerminayArchiveMetadata {
	// Reuse full archive parser's strict metadata shape without accepting a
	// synthetic file inventory in the cache pointer.
	if (!record(value) || value.archiveFormatVersion !== 1 || typeof value.bundleId !== 'string' || !TERMINAY_ARCHIVE_BUNDLE_ID.test(value.bundleId) || typeof value.entryPath !== 'string' || typeof value.applicationProtocolVersion !== 'string') throw new TypeError('stored archive metadata is invalid');
	return Object.freeze({ archiveFormatVersion: 1, bundleId: value.bundleId, entryPath: value.entryPath, applicationProtocolVersion: value.applicationProtocolVersion });
}
function contentType(path: string): string {
	const lower = path.toLowerCase();
	if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
	if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'text/javascript; charset=utf-8';
	if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
	if (lower.endsWith('.json') || lower.endsWith('.webmanifest')) return 'application/json; charset=utf-8';
	if (lower.endsWith('.svg')) return 'image/svg+xml';
	if (lower.endsWith('.png')) return 'image/png';
	if (lower.endsWith('.woff2')) return 'font/woff2';
	return 'application/octet-stream';
}
function exactSessionOrigin(value: string): string {
	const parsed = new URL(value);
	const loopback = parsed.protocol === 'http:' && isLoopbackHostname(parsed.hostname);
	if ((!loopback && parsed.protocol !== 'https:') || parsed.origin !== value || parsed.username || parsed.password) throw new TypeError('browser session origin must be an exact HTTPS or loopback origin');
	return parsed.origin;
}
function isLoopbackHostname(hostname: string): boolean { return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1' || hostname === '[::1]'; }
function readonlyAssets(assets: Map<string, Uint8Array>): ReadonlyMap<string, Uint8Array> { return new Map([...assets].map(([path, bytes]) => [path, Uint8Array.from(bytes)])); }
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
