import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { warmSharedWebShellPages } from '../e2e/support/shared-web-shell-fixture.ts';

// A stand-in for the fixture's dev server. Each route answers with a status,
// a content type, a body and an optional delay; every request is recorded,
// with the most requests that were in flight at once.
const fanOut = Array.from({ length: 16 }, (_, index) => `/fan-${index}.ts`);
const routes = {
	'/page.html': [
		200,
		'text/html',
		'<script src="/entry.ts" type="module"></script><script>var x = 1</script><script data-src="/never.ts" data-type="module"></script>',
	],
	'/entry.ts': [
		200,
		'text/javascript',
		'import { a } from "/a.ts";\nimport "./side.css";\nconst lazy = () => import(/** @vite-ignore */ "/lazy.ts");',
	],
	'/a.ts': [
		200,
		'application/javascript',
		'export * from "/b.ts";\n// A comment that reads like code: import "/missing.ts"',
	],
	'/b.ts': [200, 'text/javascript', 'export const b = 1;'],
	'/side.css': [200, 'text/javascript', 'export default "";'],
	'/lazy.ts': [200, 'text/javascript', 'import "/a.ts";'],
	'/broken-page.html': [
		200,
		'text/html',
		'<script type="module" src="/broken.ts"></script>',
	],
	'/broken.ts': [500, 'text/plain', 'Transform failed: unexpected token'],
	'/style-page.html': [
		200,
		'text/html',
		'<script type="module" src="/styled.ts"></script>',
	],
	'/styled.ts': [200, 'text/javascript', 'import "/image.svg";'],
	'/image.svg': [200, 'image/svg+xml', '<svg>import "/never.ts"</svg>'],
	'/missing-entry.html': [
		200,
		'text/html',
		'<script type="module" src="/gone.ts"></script>',
	],
	'/fan-page.html': [
		200,
		'text/html',
		'<script type="module" src="/fan.ts"></script>',
	],
	'/fan.ts': [
		200,
		'text/javascript',
		fanOut.map((url) => `import "${url}";`).join('\n'),
	],
	...Object.fromEntries(
		fanOut.map((url) => [url, [200, 'text/javascript', '', 50]]),
	),
	'/fail-fast-page.html': [
		200,
		'text/html',
		'<script type="module" src="/fail-fast.ts"></script>',
	],
	'/fail-fast.ts': [
		200,
		'text/javascript',
		'import "/fails.ts";\nimport "/slow.ts";',
	],
	'/fails.ts': [500, 'text/plain', 'Transform failed'],
	'/slow.ts': [200, 'text/javascript', 'import "/after-slow.ts";', 300],
	'/after-slow.ts': [200, 'text/javascript', ''],
	'/outdated-page.html': [
		200,
		'text/html',
		'<script type="module" src="/outdated.ts"></script>',
	],
	'/hang-page.html': [
		200,
		'text/html',
		'<script type="module" src="/hang.ts"></script>',
	],
	'/hang.ts': [200, 'text/javascript', '', 60_000],
	// An optimized dependency chunk: two comments after `import(`, then
	// megabytes before the next comment end. A comment pattern that can span
	// them backtracks through the whole chunk (it overflowed the stack on a
	// 16 MB Monaco chunk) and matches an import that is not there.
	'/bundle-page.html': [
		200,
		'text/html',
		'<script type="module" src="/bundle.js"></script>',
	],
	'/bundle.js': [
		200,
		'text/javascript',
		`import(/* webpackIgnore: true */ /* @vite-ignore */ load());\n${'x'.repeat(4_000_000)} /* end */ "/tail.ts"`,
	],
};
let server;
let origin;
let requested;
let inFlight;
let maxInFlight;
let outdatedAnswers;

before(async () => {
	server = createServer((request, response) => {
		requested.push(request.url);
		if (request.url === '/outdated.ts' && outdatedAnswers > 0) {
			outdatedAnswers -= 1;
			response.writeHead(504, { 'content-type': 'text/plain' });
			response.end('Outdated Optimize Dep');
			return;
		}
		const [status, type, body, delay = 0] =
			routes[request.url] ??
			(request.url === '/outdated.ts'
				? [200, 'text/javascript', '']
				: [404, 'text/plain', 'Not found']);
		inFlight += 1;
		maxInFlight = Math.max(maxInFlight, inFlight);
		const timer = setTimeout(() => {
			inFlight -= 1;
			response.writeHead(status, { 'content-type': type });
			response.end(body);
		}, delay);
		response.on('close', () => {
			if (!response.writableEnded) {
				clearTimeout(timer);
				inFlight -= 1;
			}
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	origin = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
	requested = [];
	inFlight = 0;
	maxInFlight = 0;
	outdatedAnswers = 0;
});

after(() => {
	server.closeAllConnections();
	return new Promise((resolve) => server.close(resolve));
});

test('walks module scripts, static and dynamic imports once each, and skips a text match the server lacks', async () => {
	await warmSharedWebShellPages(origin, ['/page.html']);
	assert.deepEqual([...requested].sort(), [
		'/a.ts',
		'/b.ts',
		'/entry.ts',
		'/lazy.ts',
		'/missing.ts',
		'/page.html',
		'/side.css',
	]);
});

test('fetches up to eight modules at a time', async () => {
	await warmSharedWebShellPages(origin, ['/fan-page.html']);
	assert.equal(maxInFlight, 8);
	assert.equal(
		requested.filter((url) => /^\/fan-\d+\.ts$/u.test(url)).length,
		16,
	);
});

test('a module the server fails to compile fails the walk', async () => {
	await assert.rejects(
		warmSharedWebShellPages(origin, ['/broken-page.html']),
		/failed to compile \/broken\.ts: HTTP 500: Transform failed/u,
	);
});

test('the first failure cancels the requests still in flight', async () => {
	await assert.rejects(
		warmSharedWebShellPages(origin, ['/fail-fast-page.html']),
		/failed to compile \/fails\.ts/u,
	);
	await new Promise((resolve) => setTimeout(resolve, 500));
	assert.equal(requested.includes('/after-slow.ts'), false);
	assert.equal(inFlight, 0);
});

test('a named page the server does not serve fails the walk', async () => {
	await assert.rejects(
		warmSharedWebShellPages(origin, ['/typo.html']),
		/cannot serve \/typo\.html: HTTP 404/u,
	);
});

test('an entry script the server does not serve fails the walk', async () => {
	await assert.rejects(
		warmSharedWebShellPages(origin, ['/missing-entry.html']),
		/cannot serve the entry script \/gone\.ts: HTTP 404/u,
	);
});

test('an outdated optimized dependency is walked again', async () => {
	outdatedAnswers = 1;
	await warmSharedWebShellPages(origin, ['/outdated-page.html']);
	assert.equal(requested.filter((url) => url === '/outdated.ts').length, 2);
});

test('an outdated dependency that never settles fails after three walks', async () => {
	outdatedAnswers = 10;
	await assert.rejects(
		warmSharedWebShellPages(origin, ['/outdated-page.html']),
		/HTTP 504/u,
	);
	assert.equal(requested.filter((url) => url === '/outdated.ts').length, 3);
});

test('a comment after import( never spans a large bundle', async () => {
	const started = Date.now();
	await warmSharedWebShellPages(origin, ['/bundle-page.html']);
	assert.deepEqual(requested, ['/bundle-page.html', '/bundle.js']);
	assert.ok(Date.now() - started < 5_000);
});

test('a response that is not JavaScript is fetched but not read for imports', async () => {
	await warmSharedWebShellPages(origin, ['/style-page.html']);
	assert.deepEqual(requested, ['/style-page.html', '/styled.ts', '/image.svg']);
});

test('the walk stops at its deadline, even mid-request', async () => {
	const started = Date.now();
	await assert.rejects(
		warmSharedWebShellPages(origin, ['/hang-page.html'], {
			signal: AbortSignal.timeout(200),
		}),
		{ name: 'TimeoutError' },
	);
	assert.ok(Date.now() - started < 5_000);
});
