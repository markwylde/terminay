import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { warmSharedWebShellPages } from '../e2e/support/shared-web-shell-fixture.ts';

// A stand-in for the fixture's dev server: each path answers with a status,
// a content type and a body, and every request is recorded.
const routes = {
	'/page.html': [
		200,
		'text/html',
		'<script src="/entry.ts" type="module"></script><script>var x = 1</script>',
	],
	'/entry.ts': [
		200,
		'text/javascript',
		'import { a } from "/a.ts";\nimport "./side.css";\nconst lazy = () => import(/* @vite-ignore */ "/lazy.ts");',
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
};
let server;
let origin;
let requested = [];

before(async () => {
	server = createServer((request, response) => {
		requested.push(request.url);
		const [status, type, body] = routes[request.url] ?? [
			404,
			'text/plain',
			'Not found',
		];
		response.writeHead(status, { 'content-type': type });
		response.end(body);
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

test('walks module scripts, static and dynamic imports once each, and skips a text match the server lacks', async () => {
	requested = [];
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

test('a module the server fails to compile fails the walk', async () => {
	await assert.rejects(
		warmSharedWebShellPages(origin, ['/broken-page.html']),
		/failed to compile \/broken\.ts: HTTP 500: Transform failed/u,
	);
});

test('a named page the server does not serve fails the walk', async () => {
	await assert.rejects(
		warmSharedWebShellPages(origin, ['/typo.html']),
		/cannot serve \/typo\.html: HTTP 404/u,
	);
});

test('a response that is not JavaScript is fetched but not read for imports', async () => {
	requested = [];
	await warmSharedWebShellPages(origin, ['/style-page.html']);
	assert.deepEqual(requested, ['/style-page.html', '/styled.ts', '/image.svg']);
});

test('the walk stops at its deadline', async () => {
	await assert.rejects(
		warmSharedWebShellPages(origin, ['/page.html'], {
			signal: AbortSignal.abort(),
		}),
		{ name: 'AbortError' },
	);
});
