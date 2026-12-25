import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const listener = fileURLToPath(
	new URL('./fixtures/upgrade-reset-listener.mjs', import.meta.url),
);

function runListener(outcome) {
	return new Promise((resolve) => {
		execFile(
			process.execPath,
			[listener, outcome],
			{ timeout: 30_000 },
			(error, _stdout, stderr) =>
				resolve({
					code: error === null ? 0 : (error.code ?? error.signal),
					stderr,
				}),
		);
	});
}

// @covers server-runtime-and-protocol: Connection-scoped failure containment
for (const outcome of ['accept', 'refuse', 'fail']) {
	test(`a reset during a pending upgrade does not end the server (${outcome})`, async () => {
		const { code, stderr } = await runListener(outcome);
		assert.equal(code, 0, stderr);
	});
}

// @covers server-runtime-and-protocol: Connection-scoped failure containment
test('a bad frame on a listener with no protocol core does not end it', async () => {
	const { code, stderr } = await runListener('bad-frame');
	assert.equal(code, 0, stderr);
});
