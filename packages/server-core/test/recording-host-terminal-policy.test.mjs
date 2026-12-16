import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	RecordingService,
	ServerRecordingAdapter,
	recordNewTerminalsFrom,
	startHostTerminalRecording,
} from '../dist/index.js';

const launch = (sessionId, projectId = 'project-a') => ({
	identity: { serverId: 'server-a', projectId, sessionId },
	cwd: '/work/a',
	shellPath: '/bin/zsh',
	cols: 100,
	rows: 30,
});
const project = { name: 'Alpha', root: '/work/a', color: '#336699' };
const read = (projectId) => ({
	serverId: 'server-a',
	scope: 'read',
	projectId,
});

async function withService(settings, run) {
	const home = await mkdtemp(join(tmpdir(), 'terminay-recording-host-policy-'));
	try {
		const service = new RecordingService({
			homeDirectory: home,
			recordingRoot: join(home, 'recordings'),
			serverId: 'server-a',
			defaultRecordNewTerminals: () => recordNewTerminalsFrom(settings.value),
		});
		await run(
			service,
			new ServerRecordingAdapter(service, { serverId: 'server-a' }),
		);
	} finally {
		await rm(home, { recursive: true, force: true });
	}
}

// @covers recording: Host-created terminals follow the server recording setting
test('Record new terminals is read from the server settings and only an explicit true is on', () => {
	assert.equal(
		recordNewTerminalsFrom({ recording: { recordNewTerminals: true } }),
		true,
	);
	assert.equal(
		recordNewTerminalsFrom({ recording: { recordNewTerminals: false } }),
		false,
	);
	for (const settings of [
		undefined,
		{},
		{ recording: null },
		{ recording: [] },
		{ recording: 'on' },
		{ recording: { recordNewTerminals: 'true' } },
	])
		assert.equal(
			recordNewTerminalsFrom(settings),
			false,
			JSON.stringify(settings),
		);
});

// @covers recording: Host-created terminals follow the server recording setting
test('a host-opened terminal is not recorded while the server setting is off', async () => {
	await withService(
		{ value: { recording: { recordNewTerminals: false } } },
		(service, adapter) => {
			assert.equal(
				startHostTerminalRecording(service, launch('session-off'), {
					serverId: 'server-a',
					project,
				}),
				false,
			);
			assert.equal(service.getState('session-off').status, 'idle');
			assert.equal(
				adapter.list({
					authorization: read('project-a'),
					options: { projectId: 'project-a', limit: 10 },
				}).items.length,
				0,
			);
		},
	);
});

// @covers recording: Host-created terminals follow the server recording setting
test('a host-opened terminal is recorded from before its first output and listed under its project when the setting is on', async () => {
	await withService(
		{ value: { recording: { recordNewTerminals: true } } },
		(service, adapter) => {
			assert.equal(
				startHostTerminalRecording(service, launch('session-on'), {
					serverId: 'server-a',
					project,
				}),
				true,
			);
			// The PTY's first output arrives after the start.
			service.appendOutput('session-on', 'first prompt\n');
			const listed = adapter.list({
				authorization: read('project-a'),
				options: { projectId: 'project-a', limit: 10 },
			});
			assert.equal(listed.items.length, 1);
			assert.equal(listed.items[0].projectId, 'project-a');
			assert.equal(listed.items[0].projectName, 'Alpha');
			assert.equal(listed.items[0].recordingState, 'recording');
			assert.equal(listed.items[0].shellName, 'zsh');
			assert.equal(listed.items[0].cols, 100);
			const replay = adapter.replay({
				authorization: read('project-a'),
				recordingId: listed.items[0].recordingId,
				maxBytes: 4096,
			});
			assert.match(replay.content, /first prompt/);
		},
	);
});

// @covers recording: Host-created terminals follow the server recording setting
test('turning the setting off leaves a running recording alone and the next host-opened terminal unrecorded', async () => {
	const settings = { value: { recording: { recordNewTerminals: true } } };
	await withService(settings, (service) => {
		assert.equal(
			startHostTerminalRecording(service, launch('session-1'), {
				serverId: 'server-a',
				project,
			}),
			true,
		);
		settings.value = { recording: { recordNewTerminals: false } };
		assert.equal(
			startHostTerminalRecording(service, launch('session-2'), {
				serverId: 'server-a',
				project,
			}),
			false,
		);
		assert.equal(service.getState('session-1').status, 'recording');
		assert.equal(service.getState('session-2').status, 'idle');
	});
});

// @covers recording: Host-created terminals follow the server recording setting
test('a recording that cannot start never stops the host-opened terminal', () => {
	const throwing = {
		startIfEnabled: () => {
			throw new Error('disk full');
		},
	};
	assert.equal(
		startHostTerminalRecording(throwing, launch('session-x'), {
			serverId: 'server-a',
		}),
		false,
	);
	const failed = {
		startIfEnabled: (sessionId) => ({
			sessionId,
			recordingId: null,
			status: 'failed',
			bytesWritten: 0,
			eventCount: 0,
			startedAt: null,
			errorMessage: 'disk full',
		}),
	};
	assert.equal(
		startHostTerminalRecording(failed, launch('session-y'), {
			serverId: 'server-a',
		}),
		false,
	);
});
