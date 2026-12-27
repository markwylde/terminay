import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
	AutomationDefinition,
	AutomationDraft,
	AutomationState,
} from '@terminay/client-core';
import { AutomationChangedError, saveAutomation } from './automationsModel.ts';

const opened: AutomationDefinition = {
	id: 'a1',
	name: 'Nightly',
	enabled: true,
	trigger: { kind: 'schedule', cron: '0 9 * * *' },
	action: { kind: 'runCommand', command: 'old', maxDurationSeconds: 100 },
	settings: {
		keepTerminalAfterRun: false,
		recordSession: false,
		cooldownSeconds: 60,
	},
} as AutomationDefinition;

const draft = { ...opened, name: 'Renamed' } as AutomationDraft;

/** A server holding `current` at `revision`, refusing any other revision. */
function server(revision: number, current?: AutomationDefinition) {
	const sent: number[] = [];
	const state = () =>
		({
			revision,
			automations: current === undefined ? [] : [current],
		}) as unknown as AutomationState;
	return {
		sent,
		get: async () => state(),
		upsert: async (
			_draft: AutomationDraft,
			options: { expectedRevision?: number } = {},
		) => {
			sent.push(options.expectedRevision as number);
			if (options.expectedRevision !== revision)
				throw Object.assign(new Error('automation revision is stale'), {
					code: 'conflict',
				});
			return state();
		},
	};
}

// @covers automations: Saving keeps changes made elsewhere
test('a change to the edited automation stops the save', async () => {
	const changed = {
		...opened,
		enabled: false,
		action: { ...opened.action, command: 'new' },
	} as AutomationDefinition;
	const client = server(5, changed);
	await assert.rejects(
		saveAutomation(client, draft, { revision: 3, automation: opened }),
		(error: unknown) =>
			error instanceof AutomationChangedError &&
			error.current.revision === 5 &&
			error.current.automation === changed,
	);
	assert.deepEqual(client.sent, [3]);
});

// @covers automations: Saving keeps changes made elsewhere
test('a run limit changed within the same minute stops the save', async () => {
	const client = server(5, {
		...opened,
		action: { ...opened.action, maxDurationSeconds: 110 },
	} as AutomationDefinition);
	await assert.rejects(
		saveAutomation(client, draft, { revision: 3, automation: opened }),
		AutomationChangedError,
	);
});

// @covers automations: Saving keeps changes made elsewhere
test('a change to another automation does not stop the save', async () => {
	// The same definition, its keys in another order and its schedule moved on.
	const { id, ...rest } = opened;
	const client = server(5, {
		...rest,
		id,
		evaluatedThrough: 99,
	} as AutomationDefinition);
	await saveAutomation(client, draft, { revision: 3, automation: opened });
	assert.deepEqual(client.sent, [3, 5]);
});

test('a save already made, its reply lost, is not reported as a conflict', async () => {
	const client = server(5, { ...opened, name: 'Renamed' });
	const state = await saveAutomation(client, draft, {
		revision: 3,
		automation: opened,
	});
	assert.equal(state.revision, 5);
	assert.deepEqual(client.sent, [3]);
});

test('a conflict the client wrapped is still read as one', async () => {
	const client = server(5, { ...opened, enabled: false });
	const upsert = client.upsert;
	client.upsert = async (sent, options) => {
		try {
			return await upsert(sent, options);
		} catch (cause) {
			throw new Error('command failed', { cause });
		}
	};
	await assert.rejects(
		saveAutomation(client, draft, { revision: 3, automation: opened }),
		AutomationChangedError,
	);
});

test('a deleted automation is not written back', async () => {
	const client = server(5);
	await assert.rejects(
		saveAutomation(client, draft, { revision: 3, automation: opened }),
		/was deleted/,
	);
	assert.deepEqual(client.sent, [3]);
});

test('a collection that keeps changing gives up and says so', async () => {
	const client = server(5, opened);
	let revision = 5;
	client.get = async () =>
		({
			revision: ++revision,
			automations: [opened],
		}) as unknown as AutomationState;
	await assert.rejects(
		saveAutomation(client, draft, { revision: 3, automation: opened }),
		/Save again/,
	);
	assert.equal(client.sent.length, 3);
});

test('another refusal is passed on without a second attempt', async () => {
	let reads = 0;
	await assert.rejects(
		saveAutomation(
			{
				get: async () => {
					reads += 1;
					throw new Error('unused');
				},
				upsert: async () => {
					throw new Error('automation command is invalid');
				},
			},
			draft,
			{ revision: 3, automation: opened },
		),
		/command is invalid/,
	);
	assert.equal(reads, 0);
});

// @covers automations: Saving keeps changes made elsewhere
test('a new automation is sent without a revision', async () => {
	const sent: unknown[] = [];
	await saveAutomation(
		{
			get: async () => {
				throw new Error('unused');
			},
			upsert: async (_draft, options) => {
				sent.push(options);
				return {} as AutomationState;
			},
		},
		draft,
	);
	assert.deepEqual(sent, [undefined]);
});
