import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { downloadAsset, hashFile, strongEntityTag } from '../dist/download.js';
import { startHttpsFixture } from './https-fixture.mjs';

const BUILD_A = randomBytes(64 * 1024);
const BUILD_B = randomBytes(64 * 1024);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const TAG_A = '"build-a"';
const TAG_B = '"build-b"';

async function withPrefix(run) {
	const prefix = await mkdtemp(join(tmpdir(), 'terminay-download-'));
	try {
		await run(prefix);
	} finally {
		await rm(prefix, { recursive: true, force: true });
	}
}

const downloads = (prefix) => join(prefix, '.downloads');
const partialOf = (prefix) => join(downloads(prefix), 'archive.tar.gz.part');
const validatorOf = (prefix) => `${partialOf(prefix)}.etag`;
const leftovers = (prefix) => readdir(downloads(prefix)).catch(() => []);

/**
 * One release asset: one name whose bytes may change when a rolling channel
 * republishes. It honours `If-Range` and a bare `Range` as GitHub's asset
 * hosts do. `state.answer` lets a test take over a request to play a
 * misbehaving server; returning true means it answered.
 */
async function serveAsset(initial = { bytes: BUILD_A, etag: TAG_A }) {
	const state = {
		...initial,
		stallAfter: undefined,
		ignoreRange: false,
		answer: undefined,
		requests: [],
	};
	const stalled = new Set();
	const fixture = await startHttpsFixture((request, response) => {
		const { bytes, etag } = state;
		const range = request.headers.range;
		const ifRange = request.headers['if-range'];
		state.requests.push({ range, ifRange });
		if (state.answer?.(request, response, state) === true) return;
		const headers = etag === undefined ? {} : { etag };
		if (
			typeof range === 'string' &&
			!state.ignoreRange &&
			(ifRange === undefined || ifRange === etag)
		) {
			const start = Number(/bytes=(\d+)-/u.exec(range)?.[1] ?? '0');
			if (start >= bytes.length) {
				response.writeHead(416, {
					...headers,
					'content-range': `bytes */${bytes.length}`,
				});
				response.end();
				return;
			}
			const slice = bytes.subarray(start);
			response.writeHead(206, {
				...headers,
				'content-length': slice.length,
				'content-range': `bytes ${start}-${bytes.length - 1}/${bytes.length}`,
			});
			response.end(slice);
			return;
		}
		response.writeHead(200, { ...headers, 'content-length': bytes.length });
		if (state.stallAfter !== undefined) {
			// Send a prefix and hold the connection open, as a slow network
			// does when the operator's install is killed.
			response.write(bytes.subarray(0, state.stallAfter));
			stalled.add(response);
			return;
		}
		response.end(bytes);
	});
	return {
		...fixture,
		state,
		url: `${fixture.origin}/archive.tar.gz`,
		async close() {
			for (const response of stalled) response.destroy();
			await fixture.close();
		},
	};
}

/**
 * Starts `downloadAsset` in a child process and kills it once `bytes` have
 * reached the partial file, leaving the partial exactly as a killed install
 * would: no catch block or cleanup gets to run.
 */
async function interruptDownload(server, prefix, bytes = 20_000) {
	server.state.stallAfter = bytes;
	const moduleUrl = new URL('../dist/download.js', import.meta.url).href;
	const child = spawn(
		process.execPath,
		[
			'--input-type=module',
			'-e',
			`const { downloadAsset } = await import(${JSON.stringify(moduleUrl)});
			await downloadAsset(${JSON.stringify(server.url)}, ${JSON.stringify(prefix)});`,
		],
		{
			env: { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0' },
			stdio: 'ignore',
		},
	);
	const exited = new Promise((resolve) => child.once('exit', resolve));
	const deadline = Date.now() + 30_000;
	while (
		((await stat(partialOf(prefix)).catch(() => undefined))?.size ?? 0) < bytes
	) {
		if (Date.now() > deadline || child.exitCode !== null) {
			child.kill('SIGKILL');
			throw new Error('the interrupted download never wrote its partial file');
		}
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	child.kill('SIGKILL');
	await exited;
	server.state.stallAfter = undefined;
	server.state.requests.length = 0;
}

/** Runs `body` against a fresh asset server and install prefix. */
async function withAsset(initial, body) {
	const server = await serveAsset(initial);
	try {
		await withPrefix((prefix) => body(server, prefix));
	} finally {
		await server.close();
	}
}

test('an asset is streamed to disk and hashed', async () => {
	await withAsset(undefined, async (server, prefix) => {
		const asset = await downloadAsset(server.url, prefix);
		assert.equal(asset.sha256, sha256(BUILD_A));
		assert.equal(asset.bytes, BUILD_A.length);
		assert.deepEqual(await readFile(asset.path), BUILD_A);
		assert.ok(
			asset.path.startsWith(prefix),
			'the partial file stays under the install prefix',
		);
		assert.equal(await hashFile(asset.path), sha256(BUILD_A));
		assert.equal(await readFile(validatorOf(prefix), 'utf8'), TAG_A);
	});
});

// @covers daemon-cli: Download resume
test('an interrupted download of the same build resumes from the partial file', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);
		assert.equal(await readFile(validatorOf(prefix), 'utf8'), TAG_A);

		const asset = await downloadAsset(server.url, prefix);
		assert.equal(asset.sha256, sha256(BUILD_A));
		assert.equal(asset.bytes, BUILD_A.length);
		assert.deepEqual(
			server.state.requests,
			[{ range: 'bytes=20000-', ifRange: TAG_A }],
			'expected a single ranged request conditional on the recorded tag',
		);
	});
});

// @covers daemon-cli: Download resume
test('a partial file from an earlier build is not resumed into a republished one', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);

		// The channel republishes under the same asset name.
		server.state.bytes = BUILD_B;
		server.state.etag = TAG_B;

		const asset = await downloadAsset(server.url, prefix);
		assert.equal(
			asset.sha256,
			sha256(BUILD_B),
			'the download must be the republished build, not build A spliced onto build B',
		);
		assert.deepEqual(await readFile(asset.path), BUILD_B);
		assert.deepEqual(server.state.requests, [
			{ range: 'bytes=20000-', ifRange: TAG_A },
		]);
		assert.equal(await readFile(validatorOf(prefix), 'utf8'), TAG_B);
	});
});

test('a server that ignores the range request replaces the partial file', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);
		server.state.ignoreRange = true;
		const asset = await downloadAsset(server.url, prefix);
		assert.deepEqual(server.state.requests, [
			{ range: 'bytes=20000-', ifRange: TAG_A },
		]);
		assert.equal(
			asset.sha256,
			sha256(BUILD_A),
			'a whole-body response must not be appended to the partial file',
		);
	});
});

// @covers daemon-cli: Download resume
test('a partial file with no recorded entity tag is downloaded again from the start', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);
		await rm(validatorOf(prefix));
		const asset = await downloadAsset(server.url, prefix);
		assert.deepEqual(server.state.requests, [
			{ range: undefined, ifRange: undefined },
		]);
		assert.equal(asset.sha256, sha256(BUILD_A));
	});
});

// @covers daemon-cli: Download resume
test('a weak entity tag is never recorded, so the partial file is not resumed', async () => {
	await withAsset(
		{ bytes: BUILD_A, etag: 'W/"build-a"' },
		async (server, prefix) => {
			await interruptDownload(server, prefix);
			assert.deepEqual(await leftovers(prefix), ['archive.tar.gz.part']);
			const asset = await downloadAsset(server.url, prefix);
			assert.deepEqual(server.state.requests, [
				{ range: undefined, ifRange: undefined },
			]);
			assert.equal(asset.sha256, sha256(BUILD_A));
		},
	);
});

test('a corrupt validator file is not replayed as a header', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);
		await writeFile(validatorOf(prefix), '"build-a"\r\nx-injected: 1');
		const asset = await downloadAsset(server.url, prefix);
		assert.deepEqual(server.state.requests, [
			{ range: undefined, ifRange: undefined },
		]);
		assert.equal(asset.sha256, sha256(BUILD_A));
	});
});

test('only strong, visible-ASCII entity tags are accepted', () => {
	assert.equal(strongEntityTag('"abc"'), '"abc"');
	assert.equal(strongEntityTag('""'), '""');
	assert.equal(strongEntityTag('W/"abc"'), undefined);
	assert.equal(strongEntityTag('abc'), undefined);
	assert.equal(strongEntityTag('"a"b"'), undefined);
	assert.equal(strongEntityTag('"a b"'), undefined);
	assert.equal(strongEntityTag('"a\r\nb"'), undefined);
	assert.equal(strongEntityTag(`"${'a'.repeat(300)}"`), undefined);
	assert.equal(strongEntityTag(['"a"']), undefined);
	assert.equal(strongEntityTag(undefined), undefined);
});

// @covers daemon-cli: Download resume
test('a partial file that already holds the whole asset is downloaded once more', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);
		// Killed after the last byte landed but before verification ran.
		await writeFile(partialOf(prefix), BUILD_A);
		const asset = await downloadAsset(server.url, prefix);
		assert.deepEqual(server.state.requests, [
			{ range: `bytes=${BUILD_A.length}-`, ifRange: TAG_A },
			{ range: undefined, ifRange: undefined },
		]);
		assert.equal(asset.sha256, sha256(BUILD_A));
	});
});

// @covers daemon-cli: Download resume
test('a range failure after the one restart fails the download and leaves nothing', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);
		server.state.answer = (_request, response) => {
			response.writeHead(416);
			response.end();
			return true;
		};
		await assert.rejects(
			() => downloadAsset(server.url, prefix),
			/status 416/u,
		);
		assert.equal(server.state.requests.length, 2, 'exactly one restart');
		assert.deepEqual(await leftovers(prefix), []);
	});
});

test('a range failure on a request that asked for no range is not retried', async () => {
	await withAsset(undefined, async (server, prefix) => {
		server.state.answer = (_request, response) => {
			response.writeHead(416);
			response.end();
			return true;
		};
		await assert.rejects(
			() => downloadAsset(server.url, prefix),
			/status 416/u,
		);
		assert.equal(server.state.requests.length, 1);
		assert.deepEqual(await leftovers(prefix), []);
	});
});

/** A server that answers a resumed request with a 206 of its own making. */
function partialAnswer(headers, body = BUILD_A.subarray(20_000)) {
	return (_request, response) => {
		response.writeHead(206, { 'content-length': body.length, ...headers });
		response.end(body);
		return true;
	};
}

const BAD_RANGE_ANSWERS = [
	[
		'an unsolicited partial range',
		false,
		partialAnswer(
			{
				etag: TAG_A,
				'content-range': `bytes 0-${BUILD_A.length - 1}/${BUILD_A.length}`,
			},
			BUILD_A,
		),
	],
	['no Content-Range', true, partialAnswer({ etag: TAG_A })],
	[
		'a malformed Content-Range',
		true,
		partialAnswer({ etag: TAG_A, 'content-range': 'bytes 20000-/65536' }),
	],
	[
		'a range that starts elsewhere',
		true,
		partialAnswer({
			etag: TAG_A,
			'content-range': `bytes 10000-${BUILD_A.length - 1}/${BUILD_A.length}`,
		}),
	],
	[
		'a range that stops short of the end',
		true,
		partialAnswer(
			{ etag: TAG_A, 'content-range': `bytes 20000-30000/${BUILD_A.length}` },
			BUILD_A.subarray(20_000, 30_001),
		),
	],
	[
		'the tag of a different build',
		true,
		partialAnswer(
			{
				etag: TAG_B,
				'content-range': `bytes 20000-${BUILD_B.length - 1}/${BUILD_B.length}`,
			},
			BUILD_B.subarray(20_000),
		),
	],
];

for (const [label, resumed, answer] of BAD_RANGE_ANSWERS) {
	// @covers daemon-cli: Download resume
	test(`a partial answer with ${label} fails and leaves nothing`, async () => {
		await withAsset(undefined, async (server, prefix) => {
			if (resumed) await interruptDownload(server, prefix);
			server.state.answer = answer;
			await assert.rejects(() => downloadAsset(server.url, prefix));
			assert.deepEqual(await leftovers(prefix), []);
		});
	});
}

// @covers daemon-cli: Download resume
test('a resumed request answered whole without a tag leaves no stale validator', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);
		server.state.bytes = BUILD_B;
		server.state.etag = undefined;
		const asset = await downloadAsset(server.url, prefix);
		assert.equal(asset.sha256, sha256(BUILD_B));
		assert.deepEqual(await leftovers(prefix), ['archive.tar.gz.part']);
	});
});

test('a resumed request that fails removes the partial file and its validator', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);
		server.state.answer = (_request, response) => {
			response.writeHead(503);
			response.end();
			return true;
		};
		await assert.rejects(
			() => downloadAsset(server.url, prefix),
			/status 503/u,
		);
		assert.deepEqual(await leftovers(prefix), []);
	});
});

test('a partial answer longer than its Content-Range is cut off and discarded', async () => {
	await withAsset(undefined, async (server, prefix) => {
		await interruptDownload(server, prefix);
		const body = Buffer.concat([BUILD_A.subarray(20_000), randomBytes(1024)]);
		server.state.answer = partialAnswer(
			{
				etag: TAG_A,
				'content-range': `bytes 20000-${BUILD_A.length - 1}/${BUILD_A.length}`,
			},
			body,
		);
		await assert.rejects(
			() => downloadAsset(server.url, prefix),
			/more than the/u,
		);
		assert.deepEqual(await leftovers(prefix), []);
	});
});

test('a failed download leaves nothing behind', async () => {
	await withAsset(undefined, async (server, prefix) => {
		server.state.answer = (_request, response) => {
			response.writeHead(404);
			response.end();
			return true;
		};
		await assert.rejects(
			() => downloadAsset(server.url, prefix),
			/status 404/u,
		);
		assert.deepEqual(
			await leftovers(prefix),
			[],
			'the partial file and its validator must be removed',
		);
	});
});

test('a download cut off mid-stream leaves nothing behind', async () => {
	await withAsset(undefined, async (server, prefix) => {
		server.state.answer = (_request, response, state) => {
			response.writeHead(200, {
				etag: state.etag,
				'content-length': state.bytes.length,
			});
			response.write(state.bytes.subarray(0, 20_000));
			response.destroy();
			return true;
		};
		await assert.rejects(() => downloadAsset(server.url, prefix));
		assert.deepEqual(await leftovers(prefix), []);
	});
});

test('plain HTTP is refused', async () => {
	await withPrefix(async (prefix) => {
		await assert.rejects(
			() => downloadAsset('http://example.com/archive.tar.gz', prefix),
			/non-HTTPS/u,
		);
	});
});
