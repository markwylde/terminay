import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	approvalSocketPath,
	handleApprovalSocketRequest,
	parseApprovalSocketRequest,
	sendApprovalSocketRequest,
	startApprovalSocket,
} from '../dist/remote/approvalSocket.js';
import { probeShell } from '../dist/remote/terminalProbe.js';
import { chmod, writeFile } from 'node:fs/promises';

function authority(exposure = {}) {
	const pending = new Map([
		[
			'approval-1',
			{
				approvalId: 'approval-1',
				deviceName: 'Phone',
				matchCode: 'K7Q2M',
				expiresAt: 5_000,
			},
		],
	]);
	let room = 0;
	return {
		...(exposure.modes === undefined
			? {}
			: {
					exposureModes: () => exposure.modes,
					pairingHandoffs: (rotate) => {
						if (rotate) room += 1;
						return exposure.modes.map((mode) => ({
							mode,
							pairingUrl: `https://${mode}.example.test/v1/?hostName=box#secret-${room}`,
							pairingExpiresAt: '2026-07-27T19:00:00.000Z',
							serverId: 'server-a',
						}));
					},
				}),
		listPendingApprovals: () => [...pending.values()],
		approveEnrollment(approvalId) {
			const entry = pending.get(approvalId);
			if (!entry) throw new Error('pairing approval is no longer pending');
			pending.delete(approvalId);
			return { deviceName: entry.deviceName };
		},
		denyEnrollment(approvalId) {
			const entry = pending.get(approvalId);
			if (!entry) throw new Error('pairing approval is no longer pending');
			pending.delete(approvalId);
			return { deviceName: entry.deviceName };
		},
	};
}

test('approval requests are a closed shape', () => {
	assert.deepEqual(parseApprovalSocketRequest({ op: 'list' }), { op: 'list' });
	assert.deepEqual(
		parseApprovalSocketRequest({ op: 'approve', approvalId: 'approval-1' }),
		{ op: 'approve', approvalId: 'approval-1' },
	);
	assert.throws(
		() => parseApprovalSocketRequest({ op: 'approve' }),
		/invalid/u,
	);
	assert.throws(
		() => parseApprovalSocketRequest({ op: 'approve', approvalId: 'bad id' }),
		/invalid/u,
	);
	assert.throws(
		() => parseApprovalSocketRequest({ op: 'list', extra: true }),
		/invalid/u,
	);
	assert.throws(() => parseApprovalSocketRequest({ op: 'drop' }), /invalid/u);
	assert.deepEqual(parseApprovalSocketRequest({ op: 'pairing' }), {
		op: 'pairing',
	});
	assert.deepEqual(
		parseApprovalSocketRequest({ op: 'pairing', rotate: true }),
		{ op: 'pairing', rotate: true },
	);
	assert.deepEqual(
		parseApprovalSocketRequest({ op: 'pairing', rotate: false }),
		{ op: 'pairing', rotate: false },
	);
	assert.throws(
		() => parseApprovalSocketRequest({ op: 'pairing', rotate: 'yes' }),
		/invalid/u,
	);
	assert.throws(
		() =>
			parseApprovalSocketRequest({ op: 'pairing', approvalId: 'approval-1' }),
		/invalid/u,
	);
});

// @covers server-runtime-and-protocol: Live pairing lookup over the data-root socket
test('the pairing op reports one live handoff per exposure mode and can mint a fresh room', async () => {
	const exposed = authority({ modes: ['hosted', 'direct'] });
	const current = await handleApprovalSocketRequest({ op: 'pairing' }, exposed);
	assert.deepEqual(current.exposure, ['hosted', 'direct']);
	assert.deepEqual(
		current.handoffs.map((handoff) => handoff.mode),
		['hosted', 'direct'],
	);
	assert.equal(current.handoffs[0].serverId, 'server-a');
	assert.equal(
		current.handoffs[0].pairingExpiresAt,
		'2026-07-27T19:00:00.000Z',
	);
	// Nothing but the URL, its expiry, and the mode crosses the socket.
	for (const handoff of current.handoffs) {
		assert.deepEqual(Object.keys(handoff).sort(), [
			'mode',
			'pairingExpiresAt',
			'pairingUrl',
			'serverId',
		]);
	}
	assert.equal(JSON.stringify(current).includes('hostKey'), false);

	const unchanged = await handleApprovalSocketRequest(
		{ op: 'pairing', rotate: false },
		exposed,
	);
	assert.deepEqual(unchanged.handoffs, current.handoffs);
	const rotated = await handleApprovalSocketRequest(
		{ op: 'pairing', rotate: true },
		exposed,
	);
	assert.notEqual(
		rotated.handoffs[0].pairingUrl,
		current.handoffs[0].pairingUrl,
	);
});

test('the status op reports readiness, build, and reachability, and nothing else', async () => {
	assert.deepEqual(parseApprovalSocketRequest({ op: 'status' }), {
		op: 'status',
	});
	assert.throws(
		() => parseApprovalSocketRequest({ op: 'status', verbose: true }),
		/invalid/u,
	);

	const full = await handleApprovalSocketRequest(
		{ op: 'status' },
		{
			...authority({ modes: ['hosted', 'direct'] }),
			serverStatus: () => ({
				ready: true,
				version: '4.2.0',
				revision: 'abc123def4567890',
				exposeModes: ['hosted', 'direct'],
				publicHost: '192.168.2.218',
				advertiseAddress: '192.168.2.218:51000',
				// An authority that carries more than the summary still cannot
				// send it: the response is rebuilt from the six named fields.
				dataRoot: '/var/lib/terminay',
				hostKey: 'never',
			}),
		},
	);
	assert.deepEqual(full, {
		ok: true,
		status: {
			ready: true,
			version: '4.2.0',
			revision: 'abc123def4567890',
			exposeModes: ['hosted', 'direct'],
			publicHost: '192.168.2.218',
			advertiseAddress: '192.168.2.218:51000',
		},
	});

	// What a server was not told is absent rather than empty.
	const bare = await handleApprovalSocketRequest(
		{ op: 'status' },
		{
			...authority(),
			serverStatus: () => ({ ready: false, version: '4.2.0', exposeModes: [] }),
		},
	);
	assert.deepEqual(bare, {
		ok: true,
		status: { ready: false, version: '4.2.0', exposeModes: [] },
	});

	assert.deepEqual(
		await handleApprovalSocketRequest({ op: 'status' }, authority()),
		{ ok: false, error: 'this server does not report its status' },
	);
});

test('the status op carries a unit repair state, and only a known one', async () => {
	for (const unitRepair of ['requested', 'needed']) {
		assert.deepEqual(
			await handleApprovalSocketRequest(
				{ op: 'status' },
				{
					...authority(),
					serverStatus: () => ({
						ready: true,
						version: '4.2.0',
						exposeModes: [],
						unitRepair,
					}),
				},
			),
			{
				ok: true,
				status: { ready: true, version: '4.2.0', exposeModes: [], unitRepair },
			},
		);
	}
	assert.deepEqual(
		await handleApprovalSocketRequest(
			{ op: 'status' },
			{
				...authority(),
				serverStatus: () => ({
					ready: true,
					version: '4.2.0',
					exposeModes: [],
					unitRepair: '/var/lib/terminay',
				}),
			},
		),
		{ ok: true, status: { ready: true, version: '4.2.0', exposeModes: [] } },
	);
});

// @covers server-runtime-and-protocol: Live pairing lookup over the data-root socket
test('a server nobody exposed answers the pairing op with no URL at all', async () => {
	assert.deepEqual(
		await handleApprovalSocketRequest({ op: 'pairing' }, authority()),
		{
			ok: true,
			exposure: 'off',
			handoffs: [],
		},
	);
	assert.deepEqual(
		await handleApprovalSocketRequest(
			{ op: 'pairing' },
			authority({ modes: [] }),
		),
		{
			ok: true,
			exposure: 'off',
			handoffs: [],
		},
	);
});

test('the socket lists only metadata and applies approve and deny once', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-approval-socket-'));
	const socketPath = approvalSocketPath(directory);
	const server = await startApprovalSocket({
		socketPath,
		authority: authority(),
	});
	try {
		assert.equal((await stat(socketPath)).mode & 0o777, 0o600);
		const listed = await sendApprovalSocketRequest(socketPath, { op: 'list' });
		assert.deepEqual(listed, {
			ok: true,
			pending: [
				{
					approvalId: 'approval-1',
					deviceName: 'Phone',
					matchCode: 'K7Q2M',
					expiresAt: 5_000,
				},
			],
		});
		assert.equal(JSON.stringify(listed).includes('publicKey'), false);
		assert.deepEqual(
			await sendApprovalSocketRequest(socketPath, {
				op: 'approve',
				approvalId: 'approval-1',
			}),
			{
				ok: true,
				approvalId: 'approval-1',
				outcome: 'approved',
				deviceName: 'Phone',
			},
		);
		assert.deepEqual(
			await sendApprovalSocketRequest(socketPath, {
				op: 'deny',
				approvalId: 'approval-1',
			}),
			{
				ok: false,
				error: 'pairing approval is no longer pending',
			},
		);
	} finally {
		await server.close();
		await rm(directory, { force: true, recursive: true });
	}
	await assert.rejects(
		sendApprovalSocketRequest(socketPath, { op: 'list' }),
		/no running server/u,
	);
});

test('handler never throws across the socket boundary', async () => {
	assert.deepEqual(
		await handleApprovalSocketRequest(
			{ op: 'deny', approvalId: 'missing' },
			authority(),
		),
		{
			ok: false,
			error: 'pairing approval is no longer pending',
		},
	);
});

test('approval and denial responses wait for the consumed pairing room refresh', async () => {
	for (const op of ['approve', 'deny']) {
		let refreshFinished = false;
		const pendingAuthority = authority();
		const method = op === 'approve' ? 'approveEnrollment' : 'denyEnrollment';
		let asked;
		const refreshing = new Promise((resolve) => {
			asked = resolve;
		});
		let finishRefresh;
		const refreshed = new Promise((resolve) => {
			finishRefresh = resolve;
		});
		const response = handleApprovalSocketRequest(
			{ op, approvalId: 'approval-1' },
			{
				...pendingAuthority,
				[method]: async (approvalId) => {
					const resolved = pendingAuthority[method](approvalId);
					asked();
					// The room refresh finishes only when the test lets it.
					await refreshed;
					refreshFinished = true;
					return resolved;
				},
			},
		);
		await refreshing;
		finishRefresh();
		const result = await response;
		assert.equal(result.ok, true, op);
		assert.equal(refreshFinished, true, op);
		// What the refresh resolved to is what is answered, so the answer was
		// made after it.
		assert.equal(result.deviceName, 'Phone', op);
	}
});

test('a terminal probe reports a shell that runs, one that refuses, and one that hangs', async (t) => {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-terminal-probe-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const nologin = join(directory, 'nologin');
	await writeFile(nologin, '#!/bin/sh\necho "This account is currently not available."\nexit 1\n');
	await chmod(nologin, 0o755);
	const hangs = join(directory, 'hangs');
	await writeFile(hangs, '#!/bin/sh\nsleep 30\n');
	await chmod(hangs, 0o755);

	assert.deepEqual(await probeShell('/bin/sh'), { ok: true, shell: '/bin/sh' });
	assert.deepEqual(await probeShell(nologin), {
		ok: false,
		shell: nologin,
		reason: 'exit',
		exitCode: 1,
		output: 'This account is currently not available.',
	});
	assert.deepEqual(await probeShell(hangs, { timeoutMs: 200 }), {
		ok: false,
		shell: hangs,
		reason: 'timeout',
	});
	assert.deepEqual(await probeShell(null), { ok: false, reason: 'no-shell' });
});

test('the socket answers probe-terminal with the probe, field by field', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-approval-socket-'));
	const socketPath = approvalSocketPath(directory);
	const server = await startApprovalSocket({
		socketPath,
		authority: {
			...authority(),
			probeTerminal: async () => ({
				ok: false,
				shell: '/usr/sbin/nologin',
				reason: 'exit',
				exitCode: 1,
				output: 'x'.repeat(5000),
				smuggled: 'secret',
			}),
		},
	});
	try {
		const response = await sendApprovalSocketRequest(socketPath, { op: 'probe-terminal' });
		assert.equal(response.ok, true);
		assert.equal(response.terminal.ok, false);
		assert.equal(response.terminal.exitCode, 1);
		assert.equal(response.terminal.output.length, 1024);
		assert.equal('smuggled' in response.terminal, false);
		assert.deepEqual(
			await sendApprovalSocketRequest(socketPath, { op: 'probe-terminal', extra: 1 }),
			{ ok: false, error: 'approval request is invalid' },
		);
	} finally {
		await server.close();
		await rm(directory, { recursive: true, force: true });
	}
});

// @covers account-sync: A standalone administrator allows account access from the command line
test('account access is listed, allowed by code and turned off, over a closed shape', async () => {
	const done = [];
	const accountAccess = {
		read: () => ({ access: done.at(-1) === 'AB12-CD34-EF56-0789' ? 'allowed' : 'off', requests: [] }),
		allow: (code) => done.push(code),
		off: () => done.push('off'),
	};
	const run = (request, extra = { accountAccess }) =>
		handleApprovalSocketRequest(parseApprovalSocketRequest(request), { ...authority(), ...extra });
	assert.equal((await run({ op: 'account-access' })).accountAccess.access, 'off');
	assert.equal((await run({ op: 'account-access-allow', code: 'AB12-CD34-EF56-0789' })).accountAccess.access, 'allowed');
	assert.equal((await run({ op: 'account-access-off' })).accountAccess.access, 'off');
	assert.deepEqual(done, ['AB12-CD34-EF56-0789', 'off']);
	assert.equal((await run({ op: 'account-access' }, {})).ok, false);
	for (const bad of [{ op: 'account-access', code: 'x' }, { op: 'account-access-allow' }, { op: 'account-access-allow', code: 'nope' }])
		assert.throws(() => parseApprovalSocketRequest(bad), /invalid/u);
});
