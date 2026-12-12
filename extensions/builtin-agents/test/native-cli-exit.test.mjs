import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';
import {
	nativeCliExitFailure,
	nativeCliRejectionFailure,
	waitForNativeCliExit,
} from './bots/native-cli-exit.mjs';

// A child that runs `body` in its own process group, so the helper's group kill
// reaches it exactly as it reaches a pinned CLI's MCP server.
function fakeCli(body) {
	return spawn(process.execPath, ['-e', body], {
		detached: true,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
}

// Settle the wait once `needle` appears on the child's stdout, as a check does
// when it sees the driver's terminal marker.
function onMarker(child, needle, settle) {
	let seen = '';
	child.stdout.on('data', (chunk) => {
		seen += chunk;
		if (seen.includes(needle)) settle();
	});
}

test('a clean exit within the budget passes', async () => {
	const child = fakeCli('process.exit(0)');
	const exit = waitForNativeCliExit(child, { timeoutMs: 5000, label: 'fake' });
	const result = await exit.promise;
	assert.equal(result.timedOut, false);
	assert.equal(result.code, 0);
	assert.equal(nativeCliExitFailure(result, 'fake'), null);
});

test('a clean exit after settling passes', async () => {
	const child = fakeCli(
		"process.stdout.write('turn.completed\\n'); setTimeout(() => process.exit(0), 50);",
	);
	const exit = waitForNativeCliExit(child, {
		timeoutMs: 5000,
		graceMs: 2000,
		label: 'fake',
	});
	onMarker(child, 'turn.completed', () => exit.settle());
	const result = await exit.promise;
	assert.equal(result.timedOut, false);
	assert.equal(result.code, 0);
	assert.equal(result.settled, true);
	assert.equal(nativeCliExitFailure(result, 'fake'), null);
});

// @covers builtin-agents-extension: Native bot drivers have executable compatibility evidence
test('a settled turn whose process hangs is accepted', async () => {
	const child = fakeCli(
		"process.stdout.write('turn.completed\\n'); setInterval(() => {}, 1000);",
	);
	const exit = waitForNativeCliExit(child, {
		timeoutMs: 5000,
		graceMs: 100,
		label: 'fake',
	});
	onMarker(child, 'turn.completed', () => exit.settle());
	const result = await exit.promise;
	assert.equal(result.timedOut, true);
	assert.equal(result.settled, true);
	assert.equal(result.code, null);
	assert.match(result.message, /did not exit/);
	assert.equal(nativeCliExitFailure(result, 'fake'), null);
});

// @covers builtin-agents-extension: Native bot drivers have executable compatibility evidence
test('a turn that never completes fails with a named timeout', async () => {
	const child = fakeCli('setInterval(() => {}, 1000);');
	const exit = waitForNativeCliExit(child, { timeoutMs: 100, label: 'fake' });
	const result = await exit.promise;
	assert.equal(result.timedOut, true);
	assert.equal(result.settled, false);
	assert.match(
		nativeCliExitFailure(result, 'fake'),
		/did not complete its turn/,
	);
});

test('a self-exit with a non-zero status after settling fails', async () => {
	const child = fakeCli(
		"process.stdout.write('turn.completed\\n'); setTimeout(() => process.exit(3), 30);",
	);
	const exit = waitForNativeCliExit(child, {
		timeoutMs: 5000,
		graceMs: 2000,
		label: 'fake',
	});
	onMarker(child, 'turn.completed', () => exit.settle());
	const result = await exit.promise;
	assert.equal(result.timedOut, false);
	assert.equal(result.code, 3);
	assert.match(nativeCliExitFailure(result, 'fake'), /exited with code 3/);
});

// @covers builtin-agents-extension: Native bot drivers have executable compatibility evidence
test('a rejection check that is killed fails and names the timeout', async () => {
	// Mirrors the authentication-rejection path: the terminal marker is written
	// but never settled, so a process that hangs is killed and must fail.
	const child = fakeCli(
		"process.stdout.write('result\\n'); setInterval(() => {}, 1000);",
	);
	const exit = waitForNativeCliExit(child, { timeoutMs: 100, label: 'fake' });
	const result = await exit.promise;
	assert.equal(result.timedOut, true);
	assert.equal(result.settled, false);
	assert.match(
		nativeCliRejectionFailure(result, 'fake'),
		/did not complete its turn within 100ms/,
	);
});

test('a rejection check passes when the CLI exits non-zero on its own', async () => {
	const child = fakeCli("process.stdout.write('result\\n'); process.exit(1);");
	const exit = waitForNativeCliExit(child, { timeoutMs: 5000, label: 'fake' });
	const result = await exit.promise;
	assert.equal(result.timedOut, false);
	assert.equal(result.code, 1);
	assert.equal(nativeCliRejectionFailure(result, 'fake'), null);
});

test('a rejection check fails when the CLI exits 0', async () => {
	const child = fakeCli('process.exit(0)');
	const exit = waitForNativeCliExit(child, { timeoutMs: 5000, label: 'fake' });
	const result = await exit.promise;
	assert.match(nativeCliRejectionFailure(result, 'fake'), /exited 0/);
});
