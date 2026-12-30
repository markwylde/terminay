import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PROTOCOL_LIMITS, encodeFrame } from '@terminay/protocol';
import {
	TerminayTerminalClient,
	TerminayTerminalPanelClient,
	resetTerminalStreamDiagnostics,
	terminalStreamDiagnosticConsole,
	terminalStreamDiagnosticSnapshot,
} from '../dist/index.js';

const identity = {
	serverId: 'server-a',
	projectId: 'project-a',
	sessionId: 'session-a',
};

function output(position, text, replay = false) {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return {
		...identity,
		type: 'output',
		position,
		nextPosition: position + bytes.length,
		bytes: btoa(binary),
		replay,
	};
}

function fakeTransport() {
	const calls = [];
	const listeners = new Set();
	let attachment = 0;
	let currentAttachmentId;
	let currentClientId;
	return {
		calls,
		emit(payload, body) {
			const routedPayload =
				typeof payload === 'object' &&
				payload !== null &&
				!Array.isArray(payload) &&
				typeof payload.type === 'string' &&
				typeof payload.attachmentId !== 'string' &&
				typeof currentAttachmentId === 'string' &&
				typeof currentClientId === 'string'
					? {
							...payload,
							attachmentId: currentAttachmentId,
							clientId: currentClientId,
						}
					: payload;
			for (const listener of listeners)
				listener({
					subscriptionId: 'sub',
					revision: 1,
					cursor: '1',
					event: 'terminal',
					payload: routedPayload,
					...(body === undefined ? {} : { body }),
				});
		},
		async command(operation, payload) {
			calls.push([operation, payload]);
			if (operation === 'terminal.attach' || operation === 'terminal.resume') {
				attachment += 1;
				currentAttachmentId = `attachment-${attachment}`;
				currentClientId = payload.clientId;
				return {
					attachmentId: currentAttachmentId,
					presentation: { ...payload.identity, revision: 0, role: 'read_only' },
					fromPosition: payload.fromPosition,
					position: payload.fromPosition,
					events:
						payload.fromPosition === 0
							? [
									{
										...output(0, 'abc', true),
										...(typeof payload.identity === 'object' &&
										payload.identity !== null
											? payload.identity
											: {}),
										attachmentId: currentAttachmentId,
										clientId: currentClientId,
									},
								]
							: [],
				};
			}
			return null;
		},
		async subscribe() {
			return {
				id: 'sub',
				fromRevision: 0,
				unsubscribe: async () => {
					listeners.clear();
				},
				onEvent(listener) {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
			};
		},
	};
}

test('TerminayTerminalClient attaches, detaches, resumes, and suppresses duplicate output', async () => {
	const transport = fakeTransport();
	const client = new TerminayTerminalClient(transport);
	const first = await client.attach({ ...identity, clientId: 'client-a' });
	assert.equal(first.position, 3);
	assert.deepEqual(
		[...first.initialEvents].map((event) => event.type),
		['output'],
	);

	const events = [];
	first.onEvent((event) => events.push(event));
	transport.emit(output(0, 'abc', true));
	transport.emit(output(3, 'def'));
	assert.deepEqual(
		events.map((event) => new TextDecoder().decode(event.bytes)),
		['def'],
	);
	assert.equal(first.position, 6);

	await first.ack(6);
	await first.detach();
	assert.equal(first.closed, true);
	assert.equal(transport.calls.at(-1)[0], 'terminal.detach');

	const resumed = await client.resume({
		...identity,
		clientId: 'client-a',
		fromPosition: 0,
	});
	assert.equal(resumed.position, 3);
	const resumedEvents = [];
	resumed.onEvent((event) => resumedEvents.push(event));
	transport.emit(output(3, 'def', true));
	const rawBody = new TextEncoder().encode('ghi');
	transport.emit(
		{ ...identity, type: 'output', position: 6, nextPosition: 9 },
		rawBody,
	);
	assert.deepEqual(
		resumedEvents.map((event) => new TextDecoder().decode(event.bytes)),
		['def', 'ghi'],
	);
	assert.equal(
		transport.calls
			.filter(([operation]) => operation === 'terminal.resume')
			.at(-1)[1].fromPosition,
		0,
	);
	await resumed.detach();
});

test('an explicit display cursor replays behind the reconnect watermark for a fresh surface', async () => {
	const transport = fakeTransport();
	transport.command = async (operation, payload) => {
		transport.calls.push([operation, payload]);
		if (operation === 'terminal.attach' || operation === 'terminal.resume') {
			return {
				attachmentId: `${operation}-attachment`,
				fromPosition: payload.fromPosition,
				position: 6,
				events: payload.fromPosition === 0 ? [output(0, 'abcdef', true)] : [],
			};
		}
		return null;
	};
	const client = new TerminayTerminalClient(transport);
	const first = await client.attach({ ...identity, clientId: 'client-a' });
	assert.equal(first.position, 6);
	await first.detach();
	const moved = await client.resume({
		...identity,
		clientId: 'client-a',
		fromPosition: 0,
	});
	assert.equal(
		transport.calls
			.filter(([operation]) => operation === 'terminal.resume')
			.at(-1)[1].fromPosition,
		0,
	);
	assert.equal(
		new TextDecoder().decode(moved.initialEvents[0].bytes),
		'abcdef',
	);
	assert.equal(moved.position, 6);
	await moved.detach();
});

test('a remounted blank emulator forces position-zero recovery despite a reconnect watermark', async () => {
	const transport = fakeTransport();
	const client = new TerminayTerminalClient(transport);
	const first = await client.attach({ ...identity, clientId: 'client-a' });
	assert.equal(first.position, 3);
	transport.emit(output(3, 'def'));
	assert.equal(first.position, 6);
	await first.detach();
	const fresh = await client.resume({
		...identity,
		clientId: 'client-a',
		freshPresentation: true,
	});
	const call = transport.calls
		.filter(([operation]) => operation === 'terminal.resume')
		.at(-1);
	assert.equal(call[1].fromPosition, 0);
	assert.equal(call[1].freshPresentation, true);
	assert.equal(new TextDecoder().decode(fresh.initialEvents[0].bytes), 'abc');
	await fresh.detach();
});

// @covers terminal-workspace: Subscription established before attach
test('subscription is live before attach so output emitted during the command handoff is retained', async () => {
	const listeners = new Set();
	const transport = {
		async command(operation, payload) {
			if (operation === 'terminal.attach') {
				for (const listener of listeners) {
					listener({
						subscriptionId: 'fast-sub',
						revision: 1,
						cursor: '1',
						event: 'terminal',
						payload: {
							...output(0, 'fast'),
							attachmentId: 'fast',
							clientId: 'client-a',
						},
					});
				}
				return {
					attachmentId: 'fast',
					fromPosition: payload.fromPosition,
					position: 0,
					events: [],
				};
			}
			return null;
		},
		async subscribe() {
			return {
				id: 'fast-sub',
				fromRevision: 0,
				unsubscribe: async () => {},
				onEvent(listener) {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
			};
		},
	};
	const client = new TerminayTerminalClient(transport);
	const attachment = await client.attach({ ...identity, clientId: 'client-a' });
	assert.equal(
		new TextDecoder().decode(attachment.initialEvents[0].bytes),
		'fast',
	);
	assert.equal(attachment.position, 4);
	await attachment.detach();
});

// @covers terminal-workspace: Client terminal command surface
test('TerminayTerminalClient creates a server-owned terminal session', async () => {
	const transport = fakeTransport();
	transport.command = async (operation, payload) => {
		transport.calls.push([operation, payload]);
		if (operation === 'terminal.create')
			return {
				serverId: 'server-a',
				projectId: payload.projectId,
				sessionId: 'server-session',
				cwd: payload.cwd ?? '.',
				status: 'running',
				createdAt: 1,
				outputPosition: 0,
				replayFrom: 0,
				dimensions: { cols: payload.cols ?? 80, rows: payload.rows ?? 24 },
				pid: 123,
			};
		return null;
	};
	const client = new TerminayTerminalClient(transport);
	const session = await client.create({
		projectId: 'project-a',
		profileId: 'profile-zsh',
		activePanelId: 'panel-a',
		cwd: '/workspace',
		cols: 120,
		rows: 40,
	});
	assert.equal(session.sessionId, 'server-session');
	assert.deepEqual(session.dimensions, { cols: 120, rows: 40 });
	assert.equal(transport.calls[0][0], 'terminal.create');
	assert.deepEqual(transport.calls[0][1], {
		projectId: 'project-a',
		profileId: 'profile-zsh',
		activePanelId: 'panel-a',
		cwd: '/workspace',
		cols: 120,
		rows: 40,
	});

	// A terminal is placed in a folder by id. No directory travels with it: the
	// server decides where a linked folder starts a terminal.
	await client.create({ projectId: 'project-a', folderId: 'folder-wt' });
	assert.deepEqual(transport.calls[1][1], {
		projectId: 'project-a',
		folderId: 'folder-wt',
	});
	await assert.rejects(
		() => client.create({ projectId: 'project-a', folderId: '' }),
		/terminal folderId is invalid/,
	);
});

test('TerminayTerminalClient waits on canonical server inactivity with exact identity', async () => {
	const calls = [];
	const client = new TerminayTerminalClient({
		async query(operation, payload) {
			calls.push({ operation, payload });
			return {
				result: {
					serverId: 'server-a',
					projectId: payload.projectId,
					sessionId: payload.sessionId,
					inactive: true,
				},
			};
		},
		async command() {
			throw new Error('unexpected command');
		},
		async subscribe() {
			throw new Error('unexpected subscription');
		},
	});
	await client.waitForInactivity('project-a', 'session-a', 250);
	assert.deepEqual(calls, [
		{
			operation: 'terminal.wait-inactivity',
			payload: {
				projectId: 'project-a',
				sessionId: 'session-a',
				durationMs: 250,
			},
		},
	]);
	await assert.rejects(
		() => client.waitForInactivity('project-a', 'session-a', -1),
		/duration/u,
	);
});

test('TerminayTerminalClient reads live cwd without mutating spawn metadata', async () => {
	const calls = [];
	const client = new TerminayTerminalClient({
		async query(operation, payload) {
			calls.push({ operation, payload });
			return {
				result: {
					serverId: 'server-a',
					projectId: payload.projectId,
					sessionId: payload.sessionId,
					cwd: '/workspace/live',
					source: 'observed',
				},
			};
		},
		async command() {
			throw new Error('unexpected command');
		},
		async subscribe() {
			throw new Error('unexpected subscription');
		},
	});
	assert.deepEqual(await client.currentCwd('project-a', 'session-a'), {
		serverId: 'server-a',
		projectId: 'project-a',
		sessionId: 'session-a',
		cwd: '/workspace/live',
		source: 'observed',
	});
	assert.deepEqual(calls, [
		{
			operation: 'terminal.cwd',
			payload: { projectId: 'project-a', sessionId: 'session-a' },
		},
	]);
});

// @covers terminal-workspace: Client terminal command surface
test('TerminayTerminalClient ignores live terminal events that cross the identity boundary', async () => {
	const transport = fakeTransport();
	const client = new TerminayTerminalClient(transport);
	const attachment = await client.attach({ ...identity, clientId: 'client-a' });
	const events = [];
	attachment.onEvent((event) => events.push(event));
	assert.doesNotThrow(() =>
		transport.emit({ ...output(3, 'x'), projectId: 'project-other' }),
	);
	assert.deepEqual(events, []);
	await attachment.detach();
});

test('TerminayTerminalClient ignores multiplexed events for other terminal attachments', async () => {
	const transport = fakeTransport();
	const client = new TerminayTerminalClient(transport);
	const attachment = await client.attach({ ...identity, clientId: 'client-a' });
	const events = [];
	attachment.onEvent((event) => events.push(event));

	transport.emit({
		...output(3, 'ignored'),
		projectId: 'project-other',
		attachmentId: 'attachment-other',
		clientId: 'client-a',
	});
	transport.emit({
		...output(3, 'ignored'),
		projectId: 'project-other',
		attachmentId: attachment.attachmentId,
		clientId: 'client-other',
	});
	transport.emit({
		...output(3, 'ok'),
		attachmentId: attachment.attachmentId,
		clientId: 'client-a',
	});

	assert.deepEqual(
		events.map((event) => new TextDecoder().decode(event.bytes)),
		['ok'],
	);
	await attachment.detach();
});

test('TerminayTerminalClient keeps same-browser terminal attachments isolated', async () => {
	const transport = fakeTransport();
	const client = new TerminayTerminalClient(transport);
	const first = await client.attach({
		...identity,
		sessionId: 'session-a',
		clientId: 'client-a',
	});
	const second = await client.attach({
		...identity,
		sessionId: 'session-b',
		clientId: 'client-a',
		fromPosition: 3,
	});
	const firstEvents = [];
	const secondEvents = [];
	first.onEvent((event) => firstEvents.push(event));
	second.onEvent((event) => secondEvents.push(event));

	assert.doesNotThrow(() => {
		transport.emit({
			type: 'output',
			attachmentId: first.attachmentId,
			clientId: 'client-a',
			position: 3,
			nextPosition: 6,
			bytes: 'YmFk',
		});
	});
	transport.emit({
		...output(3, 'two'),
		sessionId: 'session-b',
		attachmentId: second.attachmentId,
		clientId: 'client-a',
	});
	transport.emit({
		...output(3, 'one'),
		attachmentId: first.attachmentId,
		clientId: 'client-a',
	});

	assert.deepEqual(
		firstEvents.map((event) => new TextDecoder().decode(event.bytes)),
		['one'],
	);
	assert.deepEqual(
		secondEvents.map((event) => new TextDecoder().decode(event.bytes)),
		['two'],
	);
	await first.detach();
	await second.detach();
});

test('TerminayTerminalClient ignores mismatched initial replay without disconnecting the attachment', async () => {
	const listeners = new Set();
	const calls = [];
	const transport = {
		calls,
		emit(payload) {
			for (const listener of listeners) {
				listener({
					subscriptionId: 'sub',
					revision: 1,
					cursor: '1',
					event: 'terminal',
					payload,
				});
			}
		},
		async command(operation, payload) {
			calls.push([operation, payload]);
			if (operation === 'terminal.attach') {
				return {
					attachmentId: 'attachment-a',
					fromPosition: payload.fromPosition,
					position: payload.fromPosition,
					events: [
						{
							...output(0, 'wrong', true),
							projectId: 'project-other',
							attachmentId: 'attachment-a',
							clientId: 'client-a',
						},
					],
				};
			}
			return null;
		},
		async subscribe() {
			return {
				id: 'sub',
				fromRevision: 0,
				unsubscribe: async () => {
					listeners.clear();
				},
				onEvent(listener) {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
			};
		},
	};
	const client = new TerminayTerminalClient(transport);
	const attachment = await client.attach({ ...identity, clientId: 'client-a' });
	assert.deepEqual(attachment.initialEvents, []);

	const events = [];
	attachment.onEvent((event) => events.push(event));
	transport.emit({
		...output(0, 'ok'),
		attachmentId: attachment.attachmentId,
		clientId: 'client-a',
	});

	assert.deepEqual(
		events.map((event) => new TextDecoder().decode(event.bytes)),
		['ok'],
	);
	await attachment.write('x');
	assert.equal(transport.calls.at(-1)[0], 'terminal.input');
	await attachment.detach();
});

test('panel attachments send bounded paste metadata with the original input bytes', async () => {
	const transport = fakeTransport();
	const panel = new TerminayTerminalPanelClient(new TerminayTerminalClient(transport));
	const attachment = await panel.attach({ ...identity, clientId: 'client-a' });
	const data = `\x1b[200~${'p'.repeat(16 * 1024 - 6)}`;
	const bracketedPaste = { id: 'p'.repeat(36), phase: 'start' };
	await attachment.write(data, { bracketedPaste });
	const [operation, payload] = transport.calls.at(-1);
	assert.equal(operation, 'terminal.input');
	assert.deepEqual(payload.bracketedPaste, bracketedPaste);
	assert.equal(Buffer.from(payload.dataBase64, 'base64').toString(), data);
	assert.doesNotThrow(() =>
		encodeFrame({
			type: 'command',
			commandId: 'command-paste',
			correlationId: 'paste-correlation',
			operation,
			payload,
		}, new Uint8Array(), DEFAULT_PROTOCOL_LIMITS),
	);
	await attachment.write('ls\r');
	assert.equal(transport.calls.at(-1)[1].bracketedPaste, undefined);
	await attachment.detach();
});

test('TerminayTerminalClient rejects a conflicting compatibility authorization identity', async () => {
	const transport = fakeTransport();
	const client = new TerminayTerminalClient(transport);

	await assert.rejects(
		() =>
			client.attach({
				...identity,
				clientId: 'client-a',
				authorization: {
					...identity,
					sessionId: 'legacy-session',
					scope: 'write',
				},
			}),
		/authorization identity must match the attachment identity/,
	);
	assert.deepEqual(transport.calls, []);
});

test('materializeClipboardImage uploads raw bytes and returns the server path', async () => {
	const calls = [];
	// A class-based transport, because the real renderer transport is one. A
	// transport method invoked without its receiver must not silently pass here.
	class BinaryTransport {
		constructor() {
			this.calls = calls;
		}
		async command() {
			return null;
		}
		async commandWithBody(operation, payload, body) {
			this.calls.push({ operation, payload, body: Array.from(body) });
			return { path: '/tmp/terminay-clipboard/clipboard-1.png' };
		}
		async subscribe() {
			return {
				id: 'sub',
				fromRevision: 0,
				unsubscribe: async () => {},
				onEvent() {
					return () => {};
				},
			};
		}
	}
	const client = new TerminayTerminalClient(new BinaryTransport());
	const path = await client.materializeClipboardImage({
		identity,
		mimeType: 'image/png',
		bytes: Uint8Array.from([1, 2, 3]),
	});
	assert.equal(path, '/tmp/terminay-clipboard/clipboard-1.png');
	assert.equal(calls[0].operation, 'terminal.materialize-clipboard-image');
	assert.deepEqual(calls[0].payload, {
		identity,
		mimeType: 'image/png',
	});
	assert.deepEqual(calls[0].body, [1, 2, 3]);
});

test('materializeClipboardImage fails closed when binary upload is unavailable', async () => {
	const client = new TerminayTerminalClient({
		async command() {
			return null;
		},
		async subscribe() {
			return {
				id: 'sub',
				fromRevision: 0,
				unsubscribe: async () => {},
				onEvent() {
					return () => {};
				},
			};
		},
	});
	await assert.rejects(
		() =>
			client.materializeClipboardImage({
				identity,
				mimeType: 'image/png',
				bytes: Uint8Array.from([1]),
			}),
		/does not support clipboard image upload/,
	);
});

test('an attachment carries the server saying its session lost its temporary directory, and nothing else', async () => {
	const attachWith = async (extra) => {
		const transport = fakeTransport();
		transport.command = async (operation, payload) => {
			if (operation === 'terminal.attach')
				return {
					attachmentId: 'attachment-degraded',
					fromPosition: payload.fromPosition,
					position: 0,
					events: [],
					...extra,
				};
			return null;
		};
		return new TerminayTerminalClient(transport).attach({ ...identity, clientId: 'client-a' });
	};
	const degraded = await attachWith({ degraded: 'tmp-unusable' });
	assert.equal(degraded.degraded, 'tmp-unusable');
	await degraded.detach();
	const plain = await attachWith({});
	assert.equal(plain.degraded, undefined);
	await plain.detach();
	await assert.rejects(attachWith({ degraded: '/tmp/x' }), /degradation is invalid/u);
});

test('an attachment carries the path quoting its server reports, and POSIX for none or an unknown one', async () => {
	const attachWith = async (extra) => {
		const transport = fakeTransport();
		transport.command = async (operation, payload) => {
			if (operation === 'terminal.attach')
				return {
					attachmentId: 'attachment-quoting',
					fromPosition: payload.fromPosition,
					position: 0,
					events: [],
					...extra,
				};
			return null;
		};
		return new TerminayTerminalClient(transport).attach({ ...identity, clientId: 'client-a' });
	};
	for (const [extra, expected] of [
		[{ pathQuoting: 'cmd' }, 'cmd'],
		[{ pathQuoting: 'powershell' }, 'powershell'],
		[{ pathQuoting: 'fish' }, 'fish'],
		[{}, 'posix'],
		[{ pathQuoting: 'nushell' }, 'posix'],
		[{ pathQuoting: 7 }, 'posix'],
	]) {
		const attachment = await attachWith(extra);
		assert.equal(attachment.pathQuoting, expected, JSON.stringify(extra));
		await attachment.detach();
	}
});

test('a panel attachment carries the path quoting of the attachment it wraps', async () => {
	const transport = fakeTransport();
	transport.command = async (operation, payload) =>
		operation === 'terminal.attach'
			? { attachmentId: 'attachment-panel', fromPosition: payload.fromPosition, position: 0, events: [], pathQuoting: 'powershell' }
			: null;
	const panel = await new TerminayTerminalPanelClient(new TerminayTerminalClient(transport)).attach({ ...identity, clientId: 'client-a' });
	assert.equal(panel.pathQuoting, 'powershell');
	await panel.detach();
});

function skip(fromPosition, toPosition, reason) {
	return { ...identity, type: 'skip', fromPosition, toPosition, reason };
}

function streamGapRecords() {
	return terminalStreamDiagnosticSnapshot().history.filter((record) => record.event === 'stream_gap');
}

// @covers terminal-stream-congestion-and-recovery: Skip ordering is monotonic while output is contiguous
test('an attachment-closed skip that overtakes output advances monotonically without a fault', async () => {
	resetTerminalStreamDiagnostics();
	terminalStreamDiagnosticConsole().echo(false);
	const transport = fakeTransport();
	const client = new TerminayTerminalClient(transport);
	const attachment = await client.attach({ ...identity, clientId: 'client-a' });
	const events = [];
	attachment.onEvent((event) => events.push(event));
	transport.emit(output(3, 'def'));
	assert.equal(attachment.position, 6);

	// The skip travels the state lane and reaches the client ahead of the
	// terminal-lane output it describes.
	transport.emit(skip(6, 12, 'attachment_closed'));
	assert.equal(attachment.position, 12);
	transport.emit(output(6, 'ghijkl'));
	// A skip naming a range already passed advances nothing.
	transport.emit(skip(2, 5, 'attachment_closed'));
	assert.equal(attachment.position, 12);

	assert.deepEqual(
		events.map((event) => event.type === 'output' ? new TextDecoder().decode(event.bytes) : `${event.type}:${event.fromPosition}-${event.toPosition}`),
		['def', 'skip:6-12', 'skip:2-5'],
	);
	assert.deepEqual(streamGapRecords(), [], 'monotonic skips are not reported as a fault');
	await attachment.detach();
	resetTerminalStreamDiagnostics();
});

// @covers terminal-stream-congestion-and-recovery: Skip ordering is monotonic while output is contiguous
test('output that does not continue from the client position ends the stream observably', async () => {
	resetTerminalStreamDiagnostics();
	terminalStreamDiagnosticConsole().echo(false);
	const warn = console.warn;
	console.warn = () => {};
	try {
		const transport = fakeTransport();
		const client = new TerminayTerminalClient(transport);
		const attachment = await client.attach({ ...identity, clientId: 'client-a' });
		const events = [];
		attachment.onEvent((event) => events.push(event));
		transport.emit(output(3, 'def'));
		// Bytes 6..9 never arrived: delivered output is discontiguous.
		transport.emit(output(9, 'xyz'));

		assert.deepEqual(
			events.map((event) => event.type === 'output' ? new TextDecoder().decode(event.bytes) : `${event.type}:${event.reason}:${event.fromPosition}-${event.toPosition}`),
			['def', 'skip:attachment_closed:6-12'],
			'discontiguous bytes are never rendered; the attachment is closed in band',
		);
		assert.deepEqual(
			streamGapRecords().map((record) => ({ expected: record.detail.expected, received: record.detail.received })),
			[{ expected: 6, received: 9 }],
			'the failure is observable',
		);
		await attachment.detach();
	} finally {
		console.warn = warn;
		resetTerminalStreamDiagnostics();
	}
});
