import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ServerDiagnosticsLog } from '../dist/serverDiagnostics/log.js';

const HOUR = 60 * 60 * 1000;

async function withFolder(run) {
	const root = await mkdtemp(join(tmpdir(), 'terminay-server-diagnostics-'));
	try {
		await run(join(root, 'diagnostics'), root);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

// @covers server-diagnostics: Server diagnostics log
test('records are private JSON lines, and the folder appears with the first one', async () => {
	await withFolder(async (directory) => {
		const log = new ServerDiagnosticsLog({ directory, now: () => 1_800_000_000_000 });
		await log.prune();
		await assert.rejects(readdir(directory));
		log.write('server.performance', { cpuPercent: 1.5 });
		log.write('client.layout', { width: 402 });
		await log.flush();
		const [name] = await readdir(directory);
		const lines = (await readFile(join(directory, name), 'utf8')).trim().split('\n').map(JSON.parse);
		assert.deepEqual(lines.map((line) => line.event), ['server.performance', 'client.layout']);
		assert.equal(lines[1].width, 402);
		if (process.platform !== 'win32') {
			assert.equal((await stat(join(directory, name))).mode & 0o777, 0o600);
			assert.equal((await stat(directory)).mode & 0o777, 0o700);
		}
	});
});

// @covers server-diagnostics: Server diagnostics log
test('size is bounded and the newest records are kept', async () => {
	await withFolder(async (directory) => {
		const log = new ServerDiagnosticsLog({ directory, now: () => 1_800_000_000_000, maxFileBytes: 400, maxFiles: 3 });
		for (let index = 0; index < 60; index += 1) log.write('client.layout', { index });
		await log.flush();
		const names = (await readdir(directory)).sort();
		assert.ok(names.length <= 3, names.join());
		let bytes = 0;
		for (const name of names) bytes += (await stat(join(directory, name))).size;
		assert.ok(bytes <= 1200, String(bytes));
		assert.match(await readFile(join(directory, names.at(-1)), 'utf8'), /"index":59/u);
	});
});

// @covers server-diagnostics: Server diagnostics log
test('records older than a day go, and other files in the folder stay', async () => {
	await withFolder(async (directory) => {
		let now = 1_800_000_000_000;
		const log = new ServerDiagnosticsLog({ directory, now: () => now });
		log.write('client.layout', { index: 1 });
		await log.flush();
		await writeFile(join(directory, 'other.jsonl'), 'kept');
		now += 24 * HOUR;
		await log.prune();
		assert.deepEqual(await readdir(directory), ['other.jsonl']);
		log.write('client.layout', { index: 2 });
		await log.clear();
		assert.deepEqual(await readdir(directory), ['other.jsonl']);
	});
});

// @covers server-diagnostics: Server diagnostics log
test('a folder that cannot be written loses records and nothing else', async () => {
	await withFolder(async (directory, root) => {
		await writeFile(directory, 'a file where the folder should be');
		const log = new ServerDiagnosticsLog({ directory });
		log.write('client.layout', { index: 1 });
		await log.flush();
		await rm(directory);
		log.write('client.layout', { index: 2 });
		await log.flush();
		assert.equal((await readdir(directory)).length, 1);
		assert.ok(root);
	});
});
