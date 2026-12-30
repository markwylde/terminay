import assert from 'node:assert/strict';
import test from 'node:test';
import type { ServerWorkspaceSnapshot } from '../../shared/serverWorkspaceReconciliation.ts';
import { resolveMessageTerminal } from './messageTerminalTarget.ts';

const reference = { sessionId: 'one', createdAt: 123 };
function projection(serverId = 'server-a', projectId = 'a', createdAt = 123) {
	return {
		serverId,
		projects: {
			a: { id: 'a', serverId, panelIds: projectId === 'a' ? ['tab-one'] : [] },
			b: {
				id: 'b',
				serverId,
				panelIds: projectId === 'b' ? ['tab-two', 'tab-one'] : ['tab-two'],
			},
		},
		panels: {
			'tab-one': {
				id: 'tab-one',
				type: 'terminal',
				sessionId: 'one',
				projectId,
				title: 'Build',
			},
			'tab-two': {
				id: 'tab-two',
				type: 'terminal',
				sessionId: 'two',
				projectId: 'b',
				title: 'Build',
			},
		},
		terminalSessions: {
			one: { serverId, projectId, createdAt, id: 'one' },
			two: { serverId, projectId: 'b', createdAt, id: 'two' },
		},
	} as unknown as ServerWorkspaceSnapshot;
}

// @covers bot-message-log: Opening a terminal reference focuses its exact tab
test('terminal references resolve the exact instance through re-home and a folderless panel', () => {
	const initial = resolveMessageTerminal(projection(), 'server-a', reference);
	assert.equal(initial?.project.id, 'a');
	assert.equal(initial?.panel.id, 'tab-one');
	assert.equal(initial?.panel.folderId, undefined);
	const moved = resolveMessageTerminal(
		projection('server-a', 'b'),
		'server-a',
		reference,
	);
	assert.equal(moved?.project.id, 'b');
	assert.equal(moved?.panel.id, 'tab-one');
});

test('terminal references reject an unready projection, an inaccessible project and stale or foreign instances', () => {
	assert.equal(resolveMessageTerminal(null, 'server-a', reference), undefined);
	assert.equal(
		resolveMessageTerminal(projection('server-b'), 'server-a', reference),
		undefined,
	);
	assert.equal(
		resolveMessageTerminal(
			projection('server-a', 'a', 456),
			'server-a',
			reference,
		),
		undefined,
	);
	const state = projection();
	assert.equal(
		resolveMessageTerminal(
			{ ...state, projects: { b: state.projects.b! } },
			'server-a',
			reference,
		),
		undefined,
	);
	assert.equal(
		resolveMessageTerminal(
			{ ...state, panels: { 'tab-two': state.panels['tab-two']! } },
			'server-a',
			reference,
		),
		undefined,
	);
});
