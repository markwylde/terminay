import path from 'node:path';
import { type Page, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

export type SharedWebShellFixture = {
	close: () => Promise<void>;
	/**
	 * The modules the server has compiled since it was started, in order. A
	 * ready fixture compiles nothing more while its named pages load.
	 */
	compiledModules: () => readonly string[];
	origin: string;
	url: string;
};

/**
 * Install the browser host boundary that owns a remote application's transport.
 *
 * `server.html` is a server application entry, not a standalone connection
 * manager. Production injects this contract before the application module is
 * evaluated. Browser tests must do the same instead of relying on the legacy
 * ambient transport globals that the single-owner transport work removed.
 */
export async function installSessionTransportHostStub(
	page: Page,
): Promise<void> {
	await page.addInitScript(() => {
		const unavailable = (): never => {
			throw new Error(
				'The E2E session transport stub does not provide a live endpoint.',
			);
		};

		Object.defineProperty(window, '__TERMINAY_SESSION_TRANSPORT__', {
			configurable: false,
			enumerable: false,
			writable: false,
			value: Object.freeze({
				authenticatedTransportVersion: 2,
				version: 1,
				sessionId: 'e2e-browser-session',
				origin: window.location.origin,
				prepareWorkspace: unavailable,
				connect: unavailable,
			}),
		});
	});
}

const SHARED_WEB_SHELL_PAGE = '/e2e/fixtures/shared-web-shell.html';

export type SharedWebShellFixtureOptions = {
	/** A fixed port, for an origin another server allows; 0 picks a free one. */
	port?: number;
	/**
	 * Every page, as a path from the fixture origin, that the caller will
	 * navigate to. Each is compiled before the fixture is returned, so no
	 * navigation pays for a cold compile.
	 */
	pages?: readonly string[];
};

/**
 * Start a Vite dev server for the browser-shell fixture pages and return it
 * only once those pages are ready: every module they load is already
 * compiled and served from memory, so a test's first navigation fits the
 * same budget as any other.
 */
export async function startSharedWebShellFixture({
	port = 0,
	pages = [SHARED_WEB_SHELL_PAGE],
}: SharedWebShellFixtureOptions = {}): Promise<SharedWebShellFixture> {
	const repoDir = path.resolve(import.meta.dirname, '../..');
	const compiled: string[] = [];
	const server: ViteDevServer = await createServer({
		configFile: false,
		root: repoDir,
		logLevel: 'error',
		plugins: [
			{
				name: 'terminay-e2e-compiled-modules',
				transform(_code, id) {
					compiled.push(id);
				},
			},
		],
		server: {
			host: '127.0.0.1',
			port,
			strictPort: port !== 0,
		},
		resolve: {
			alias: {
				'@terminay/client-core': path.join(
					repoDir,
					'packages/client-core/src/index.ts',
				),
				'@terminay/protocol': path.join(
					repoDir,
					'packages/protocol/src/index.ts',
				),
				'@terminay/responsive-ui': path.join(
					repoDir,
					'packages/responsive-ui/src/index.ts',
				),
			},
		},
	});
	await server.listen();
	const address = server.httpServer?.address();
	if (
		address === undefined ||
		address === null ||
		typeof address === 'string'
	) {
		await server.close();
		throw new Error('Unable to allocate the shared web shell fixture port.');
	}
	const origin = `http://127.0.0.1:${address.port}`;
	const deadline = reserveReadinessTime();
	const started = Date.now();
	try {
		await warmSharedWebShellPages(origin, pages, {
			signal: AbortSignal.timeout(READINESS_BUDGET_MS),
		});
	} catch (error) {
		await server.close();
		throw error;
	}
	deadline.settle(Date.now() - started);
	return {
		close: () => server.close(),
		compiledModules: () => [...compiled],
		origin,
		url: `${origin}${SHARED_WEB_SHELL_PAGE}`,
	};
}

const OPTIMIZED_DEPENDENCY_URL =
	/["'](\/node_modules\/\.vite\/deps\/[^"']+)["']/gu;

/**
 * Bundle the fixture's dependencies once, before any test starts a fixture.
 *
 * Every fixture server shares Vite's dependency cache, but a cold bundle of
 * the web shell's dependencies (Monaco, pdf.js, xterm, …) can take longer on
 * a busy CI runner than a test's 30 s hook or 5 s navigation budget. A server
 * killed mid-bundle never writes the cache, so every retry and every later
 * spec started cold again and the whole shard failed. Warming the cache here,
 * with no per-test deadline, means each fixture starts from a finished bundle.
 */
export async function prebundleSharedWebShellDependencies(): Promise<void> {
	// Bundling waits on one dependency below, with no per-test deadline.
	const fixture = await startSharedWebShellFixture({ pages: [] });
	try {
		// A fixture entry that imports `react-dom/client` directly, so its
		// transformed source names an optimized dependency to wait on.
		for (const entry of ['/e2e/fixtures/shared-web-shell-main.tsx']) {
			const response = await fetch(`${fixture.origin}${entry}`, {
				signal: AbortSignal.timeout(300_000),
			});
			const source = await response.text();
			// Requesting any optimized dependency waits for the whole bundle.
			const dependency = OPTIMIZED_DEPENDENCY_URL.exec(source)?.[1];
			OPTIMIZED_DEPENDENCY_URL.lastIndex = 0;
			if (dependency === undefined) continue;
			await (
				await fetch(`${fixture.origin}${dependency}`, {
					signal: AbortSignal.timeout(300_000),
				})
			).arrayBuffer();
		}
	} finally {
		await fixture.close();
	}
}

/** The longest a fixture may spend compiling its pages before it fails. */
const READINESS_BUDGET_MS = 120_000;
const SCRIPT_TAG = /<script\b([^>]*)>/giu;
const MODULE_TYPE = /\btype\s*=\s*["']?module["']?/iu;
const SOURCE_ATTRIBUTE = /\bsrc\s*=\s*["']([^"']+)["']/iu;
const IMPORTED_URL =
	/(?:\bfrom\s*|\bimport\s*(?:\(\s*(?:\/\*[^*]*\*\/\s*)?)?)["']([^"'\s]+)["']/gu;
const JAVASCRIPT = /\b(?:java|ecma)script\b/iu;
const WARM_CONCURRENCY = 8;

/**
 * Compile every module the named pages load before any test navigates.
 *
 * A Vite dev server compiles a module the first time a browser asks for it
 * and serves it from memory afterwards. Each fixture server starts with an
 * empty compile cache, so without this its first navigation compiles the
 * whole page graph inside the test's navigation budget, which a loaded CI
 * runner cannot meet. This walks the graph as the browser would, through the
 * same server pipeline, following static and dynamic imports, so the first
 * navigation only reads memory.
 *
 * A named page that is not served, or a module the server fails to compile,
 * fails the walk. A URL the walk found only by matching text, which the
 * server does not have, is skipped: the browser never asks for it.
 */
export async function warmSharedWebShellPages(
	origin: string,
	pages: readonly string[],
	{ signal }: { signal?: AbortSignal } = {},
): Promise<{ modules: number }> {
	const seen = new Set<string>();
	const queue: string[] = [];
	const enqueue = (specifier: string, base: string): void => {
		let url: URL;
		try {
			url = new URL(specifier, base);
		} catch {
			return;
		}
		if (url.origin !== origin) return;
		url.hash = '';
		const key = url.pathname + url.search;
		if (seen.has(key)) return;
		seen.add(key);
		queue.push(key);
	};
	for (const page of pages) {
		const response = await fetch(`${origin}${page}`, { signal });
		if (!response.ok) {
			throw new Error(
				`The browser-shell fixture cannot serve ${page}: HTTP ${response.status}.`,
			);
		}
		const html = await response.text();
		for (const [, attributes] of html.matchAll(SCRIPT_TAG)) {
			if (!MODULE_TYPE.test(attributes)) continue;
			const source = SOURCE_ATTRIBUTE.exec(attributes)?.[1];
			if (source !== undefined) enqueue(source, `${origin}${page}`);
		}
	}
	const worker = async (): Promise<void> => {
		for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
			const response = await fetch(`${origin}${next}`, { signal });
			if (response.status >= 500) {
				throw new Error(
					`The browser-shell fixture failed to compile ${next}: HTTP ${response.status}: ${(await response.text()).slice(0, 500)}`,
				);
			}
			if (
				!response.ok ||
				!JAVASCRIPT.test(response.headers.get('content-type') ?? '')
			) {
				await response.arrayBuffer();
				continue;
			}
			const source = await response.text();
			for (const match of source.matchAll(IMPORTED_URL)) {
				enqueue(match[1], `${origin}${next}`);
			}
		}
	};
	// The queue grows while it drains; keep draining until no worker adds more.
	while (queue.length > 0) {
		await Promise.all(Array.from({ length: WARM_CONCURRENCY }, worker));
	}
	return { modules: seen.size };
}

/**
 * Reserve time for the one-off compile in the hook or test that starts a
 * fixture, then hand back what it did not use.
 *
 * The compile happens once per fixture, before any navigation, and is bounded
 * by its own budget. Reserving that budget up front means a loaded runner
 * cannot move the failure from the first navigation to the starting hook;
 * settling afterwards leaves the hook's own steps the time they had.
 * Outside a test, for example in global setup, there is no deadline to move.
 */
function reserveReadinessTime(): { settle: (elapsed: number) => void } {
	let info: ReturnType<typeof test.info>;
	try {
		info = test.info();
	} catch {
		return { settle: () => {} };
	}
	const base = info.timeout;
	if (base <= 0) return { settle: () => {} };
	info.setTimeout(base + READINESS_BUDGET_MS);
	return { settle: (elapsed) => info.setTimeout(base + elapsed) };
}
