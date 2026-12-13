import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';

// The file viewer's diff refresh overlaps: opening the Diff view, watching the
// file, and finishing a save can each start a request while another is still in
// flight. This drives the runner that decides which response the panel keeps.
const directory = await mkdtemp(path.join(os.tmpdir(), 'terminay-diff-sequencing-'));
const outputPath = path.join(directory, 'latest-request-runner.cjs');
await build({
	bundle: true,
	entryPoints: ['src/components/file-viewer/latestRequestRunner.ts'],
	format: 'cjs',
	logLevel: 'silent',
	outfile: outputPath,
	platform: 'node',
});
const { createLatestRequestRunner } = createRequire(import.meta.url)(outputPath);

test.after(() => rm(directory, { force: true, recursive: true }));

function deferred() {
	let reject;
	let resolve;
	const promise = new Promise((res, rej) => {
		reject = rej;
		resolve = res;
	});
	return { promise, reject, resolve };
}

// @covers file-viewer: Diff refreshes keep their newest response
test('a slower first diff response never replaces the newer diff', async () => {
	const run = createLatestRequestRunner();
	const first = deferred();
	const second = deferred();
	const delivered = [];

	const firstRun = run(() => first.promise, {
		onResult: (value) => delivered.push(value),
	});
	const secondRun = run(() => second.promise, {
		onResult: (value) => delivered.push(value),
	});

	// The newer request is answered first; the older one answers afterwards.
	second.resolve('newer diff');
	await secondRun;
	first.resolve('older diff');
	await firstRun;

	assert.deepEqual(delivered, ['newer diff']);
});

test('a stale failure never replaces the newer diff', async () => {
	const run = createLatestRequestRunner();
	const first = deferred();
	const second = deferred();
	const delivered = [];
	const failures = [];

	const handlers = {
		onError: (error) => failures.push(String(error)),
		onResult: (value) => delivered.push(value),
	};
	const firstRun = run(() => first.promise, handlers);
	const secondRun = run(() => second.promise, handlers);

	second.resolve('newer diff');
	await secondRun;
	first.reject(new Error('older failure'));
	await firstRun;

	assert.deepEqual(delivered, ['newer diff']);
	assert.deepEqual(failures, []);
});

test('a lone request delivers its result', async () => {
	const run = createLatestRequestRunner();
	const delivered = [];
	await run(async () => 'only diff', {
		onResult: (value) => delivered.push(value),
	});
	assert.deepEqual(delivered, ['only diff']);
});

test('an older response arriving while the newer refresh is in flight is not shown', async () => {
	const run = createLatestRequestRunner();
	const first = deferred();
	const second = deferred();
	const delivered = [];

	const firstRun = run(() => first.promise, {
		onResult: (value) => delivered.push(value),
	});
	const secondRun = run(() => second.promise, {
		onResult: (value) => delivered.push(value),
	});

	first.resolve('older diff');
	await firstRun;
	assert.deepEqual(delivered, []);

	second.resolve('newer diff');
	await secondRun;
	assert.deepEqual(delivered, ['newer diff']);
});

// @covers file-viewer: Diff refreshes keep their newest response
test('a newer failure replaces an older success', async () => {
	const run = createLatestRequestRunner();
	const first = deferred();
	const second = deferred();
	const delivered = [];
	const failures = [];

	const firstRun = run(() => first.promise, {
		onResult: (value) => delivered.push(value),
	});
	const secondRun = run(() => second.promise, {
		onError: (error) => failures.push(String(error)),
		onResult: (value) => delivered.push(value),
	});

	first.resolve('older diff');
	await firstRun;
	second.reject(new Error('newer failure'));
	await secondRun;

	assert.deepEqual(delivered, []);
	assert.deepEqual(failures, ['Error: newer failure']);
});

test('the Diff panel routes its refreshes through the runner', async () => {
	const panel = await readFile(
		'src/components/file-viewer/FilePanel.tsx',
		'utf8',
	);
	assert.match(panel, /import \{ createLatestRequestRunner \}/);
	assert.match(panel, /const runLatestDiffRequestRef = useRef</);
	assert.match(panel, /await runLatestDiffRequest\(/);
});

