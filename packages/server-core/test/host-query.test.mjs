import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { runHostQuery } from '../dist/index.js';

const node = (source, options) =>
	runHostQuery(process.execPath, ['-e', source], options);

async function temporaryFile(t) {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-host-query-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	return join(directory, 'marker');
}

async function contentsOf(path) {
	for (let attempt = 0; attempt < 500; attempt += 1) {
		const contents = await readFile(path, 'utf8').catch(() => '');
		if (contents !== '') return contents;
		await delay(10);
	}
	throw new Error(`${path} was not written`);
}

test('a host query answers with its output and keeps no abort listener', async () => {
	const { signal } = new AbortController();
	const { stdout } = await node("process.stdout.write('answer')", { signal });
	assert.equal(stdout, 'answer');
	assert.equal(getEventListeners(signal, 'abort').length, 0);
});

test('a failed host query carries the output so far and keeps no abort listener', async () => {
	const { signal } = new AbortController();
	await assert.rejects(
		node("process.stdout.write('part', () => process.exit(3))", { signal }),
		{ code: 3, stdout: 'part' },
	);
	assert.equal(getEventListeners(signal, 'abort').length, 0);
});

test('a host query for a tool that is not there fails and keeps no abort listener', async () => {
	const { signal } = new AbortController();
	await assert.rejects(runHostQuery('/nonexistent/tool', [], { signal }), {
		code: 'ENOENT',
	});
	assert.equal(getEventListeners(signal, 'abort').length, 0);
});

// @covers terminal-workspace: Abandoned host queries
test('a host query abandoned before it starts runs nothing', async (t) => {
	const marker = await temporaryFile(t);
	const reason = new Error('already abandoned');
	await assert.rejects(
		node(`require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran')`, {
			signal: AbortSignal.abort(reason),
		}),
		(error) => error === reason,
	);
	await delay(200);
	await assert.rejects(access(marker), { code: 'ENOENT' });
});

// @covers terminal-workspace: Abandoned host queries
test('abandoning a host query releases its caller with the reason, asks the process to stop, and discards what it writes after', {
	skip: process.platform === 'win32',
}, async (t) => {
	const started = await temporaryFile(t);
	const stopped = await temporaryFile(t);
	const controller = new AbortController();
	const reason = new Error('cwd observation timeout');
	// The process answers only once it is told to stop, then takes its time.
	const query = node(
		`const { writeFileSync } = require('fs');
		process.on('SIGTERM', () => {
			process.stdout.write('late'.repeat(50000), () => {
				writeFileSync(${JSON.stringify(stopped)}, 'stopped');
				process.exit(0);
			});
		});
		setTimeout(() => {}, 30000);
		writeFileSync(${JSON.stringify(started)}, 'started');`,
		{ signal: controller.signal },
	);
	let outcome = 'pending';
	query.then(
		() => {
			outcome = 'answered';
		},
		(error) => {
			outcome = error;
		},
	);
	await contentsOf(started);
	controller.abort(reason);
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(outcome, reason);
	// More than a pipe holds was written, so all of it was read.
	assert.equal(await contentsOf(stopped), 'stopped');
	await delay(50);
	assert.equal(outcome, reason);
});
