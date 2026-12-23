import assert from 'node:assert/strict';
import test from 'node:test';
import { codesignWithRetry } from './codesign-with-retry.mjs';

const TIMESTAMP_FAILURE = Object.assign(new Error('Command failed: codesign'), {
	stderr: 'koffi.node: The timestamp service is not available.\n',
});

function harness(failures) {
	const calls = [];
	const waits = [];
	const lines = [];
	return {
		calls,
		waits,
		lines,
		options: {
			run: async (command, args, options) => {
				calls.push({ command, args, options });
				if (calls.length <= failures.length) throw failures[calls.length - 1];
			},
			wait: async (ms) => void waits.push(ms),
			log: (line) => void lines.push(line),
			delays: [10, 20],
		},
	};
}

test('a signature that succeeds first time is not repeated or reported', async () => {
	const { calls, waits, lines, options } = harness([]);
	await codesignWithRetry('/stage/koffi.node', 'Developer ID', options);
	assert.equal(calls.length, 1);
	assert.equal(calls[0].command, 'codesign');
	assert.deepEqual(calls[0].args, [
		'--force',
		'--options',
		'runtime',
		'--timestamp',
		'--sign',
		'Developer ID',
		'/stage/koffi.node',
	]);
	assert.ok(calls[0].options.timeout > 0);
	assert.deepEqual([waits, lines], [[], []]);
});

test('a passing timestamp failure is reported and retried', async () => {
	const { calls, waits, lines, options } = harness([TIMESTAMP_FAILURE]);
	await codesignWithRetry('/stage/koffi.node', 'Developer ID', options);
	assert.equal(calls.length, 2);
	assert.deepEqual(waits, [10]);
	assert.equal(lines.length, 1);
	assert.match(lines[0], /attempt 1\/3 .*timestamp service is not available/u);
});

test('a lasting failure stops and carries the reason codesign gave', async () => {
	const { calls, waits, lines, options } = harness(
		Array(3).fill(TIMESTAMP_FAILURE),
	);
	await assert.rejects(
		codesignWithRetry('/stage/koffi.node', 'Developer ID', options),
		/after 3 attempts: \/stage\/koffi\.node: .*timestamp service is not available/u,
	);
	assert.equal(calls.length, 3);
	assert.deepEqual(waits, [10, 20]);
	assert.equal(lines.length, 3);
});

test('a stalled attempt is reported as a timeout', async () => {
	const { lines, options } = harness([
		Object.assign(new Error('Command failed'), { killed: true, stderr: '' }),
	]);
	await codesignWithRetry('/stage/koffi.node', 'Developer ID', options);
	assert.match(lines[0], /timed out after 60s/u);
});
