import assert from 'node:assert/strict';
import test from 'node:test';
import {
	agentModelLabel,
	isGenericTerminalTitle,
	joinMetadata,
	meaningfulDisplayName,
	presentAgentForTracking,
	presentAgentSnapshotForTracking,
	providerLabel,
	resolveAgentPresentation,
	untrackedSessionIdsFromPanels,
} from '../src/agents/agentPresentation.ts';

function root(overrides = {}) {
	return {
		active: true,
		activationTerminalSessionId: 'term-1',
		activeTools: [],
		agentId: 'a-1',
		entryId: 'e-1',
		inProcess: false,
		kind: 'root',
		lastEventKind: 'turn.started',
		lastEventSequence: 1,
		provider: 'terminay/claude-code',
		providerDisplayName: 'Claude Code',
		sessionId: 's-1',
		state: 'working',
		stateStartedAt: 0,
		terminalSessionId: 'term-1',
		unread: false,
		updatedAt: 0,
		...overrides,
	};
}

function subagent(overrides = {}) {
	return {
		...root(),
		agentId: 'a-2',
		entryId: 'e-2',
		inProcess: true,
		kind: 'subagent',
		parentAgentId: 'a-1',
		parentEntryId: 'e-1',
		terminalSessionId: null,
		...overrides,
	};
}

test('a provider with no display name is titled from its id', () => {
	assert.equal(
		providerLabel(root({ providerDisplayName: undefined, provider: 'acme/open-code' })),
		'Open Code',
	);
	assert.equal(providerLabel(root()), 'Claude Code');
});

test('placeholder display names say nothing and are discarded', () => {
	for (const displayName of ['default', 'Agent', 'SUBAGENT', 'Claude Code']) {
		assert.equal(meaningfulDisplayName(root({ displayName })), undefined);
	}
	assert.equal(meaningfulDisplayName(root({ displayName: 'Fix the parser' })), 'Fix the parser');
});

test('a workspace-given terminal name is generic; a chosen one is not', () => {
	assert.equal(isGenericTerminalTitle('Terminal'), true);
	assert.equal(isGenericTerminalTitle('terminal 12'), true);
	assert.equal(isGenericTerminalTitle('Server logs'), false);
	assert.equal(isGenericTerminalTitle(undefined), false);
});

test('metadata joins only what is present and not already said', () => {
	assert.equal(joinMetadata(['Claude Code', undefined, 'claude code', 'Opus']), 'Claude Code · Opus');
	assert.equal(joinMetadata([' ', undefined]), '');
});

// @covers agent-status-and-sidebar: Deterministic root label before a provider title
test('a root falls back through title, terminal name, prompt, then provider', () => {
	assert.equal(resolveAgentPresentation(root()).name, 'Claude Code');
	assert.equal(
		resolveAgentPresentation(root(), { prompt: 'Isolate tenants' }).name,
		'Isolate tenants',
	);
	assert.equal(
		resolveAgentPresentation(root(), {
			prompt: 'Isolate tenants',
			terminalTitle: 'Tenant work',
		}).name,
		'Tenant work',
	);
	assert.equal(
		resolveAgentPresentation(root({ displayName: 'Audit CSP' }), {
			prompt: 'Isolate tenants',
			terminalTitle: 'Tenant work',
		}).name,
		'Audit CSP',
	);
});

test('a generic terminal name never becomes the agent title', () => {
	const presentation = resolveAgentPresentation(root(), {
		prompt: 'Isolate tenants',
		terminalTitle: 'Terminal 1',
	});
	assert.equal(presentation.name, 'Isolate tenants');
	assert.equal(presentation.metadata, 'Terminal 1 · Claude Code');
});

test('a root never repeats its own name in its metadata', () => {
	const presentation = resolveAgentPresentation(root(), {
		model: 'Opus 5',
		terminalTitle: 'Claude Code',
	});
	assert.equal(presentation.name, 'Claude Code');
	assert.equal(presentation.metadata, 'Opus 5');
});

test('a prompt that is already the name is not repeated beneath it', () => {
	const presentation = resolveAgentPresentation(root(), { prompt: 'Isolate tenants' });
	assert.equal(presentation.name, 'Isolate tenants');
	assert.equal(presentation.prompt, undefined);
});

test('a subagent is numbered when it has nothing else, and inherits nothing it shares', () => {
	assert.equal(
		resolveAgentPresentation(subagent(), {}, { siblingIndex: 2 }).name,
		'Subagent 3',
	);
	const shared = resolveAgentPresentation(
		subagent(),
		{ model: 'Opus 5' },
		{ parentProvider: 'terminay/claude-code', parentModel: 'Opus 5' },
	);
	assert.equal(shared.metadata, undefined);
	const differing = resolveAgentPresentation(
		subagent({ provider: 'terminay/grok', providerDisplayName: 'Grok' }),
		{ model: 'grok-4.6' },
		{ parentProvider: 'terminay/claude-code', parentModel: 'Opus 5' },
	);
	assert.equal(differing.metadata, 'Grok · grok-4.6');
});

test('a model label prefers the display name over the id', () => {
	assert.equal(agentModelLabel(root({ model: { id: 'claude-opus-5', displayName: 'Opus 5' } })), 'Opus 5');
	assert.equal(agentModelLabel(root({ model: { id: 'claude-opus-5' } })), 'claude-opus-5');
	assert.equal(agentModelLabel(root()), undefined);
});

test('one source reporting several harnesses is labelled by the harness it declared', () => {
	const entry = root({
		provider: 'com.terminay.builtin-agents/agents',
		providerDisplayName: 'Built-in Agents',
		harness: 'oh-my-pi',
		harnessDisplayName: 'oh-my-pi',
	});
	assert.equal(providerLabel(entry), 'oh-my-pi');
	assert.equal(resolveAgentPresentation(entry).name, 'oh-my-pi');
	assert.equal(
		providerLabel(
			root({
				provider: 'com.terminay.builtin-agents/agents',
				providerDisplayName: undefined,
				harness: 'claude-code',
			}),
		),
		'Claude Code',
	);
});

test('an agent in an untracked terminal is listed idle and unread-free', () => {
	const untracked = new Set(['term-1']);
	const blocked = root({ state: 'blocked', unread: true });
	const presented = presentAgentForTracking(blocked, untracked);
	assert.equal(presented.state, 'idle');
	assert.equal(presented.unread, false);
	assert.equal(presented.entryId, blocked.entryId);
	// The server's entry is untouched, and tracked or external agents pass through.
	assert.equal(blocked.state, 'blocked');
	const tracked = root({ activationTerminalSessionId: 'term-2' });
	assert.equal(presentAgentForTracking(tracked, untracked), tracked);
	const external = root({ activationTerminalSessionId: null, external: true });
	assert.equal(presentAgentForTracking(external, untracked), external);
});

test('a projection is silenced for the terminals its panels leave untracked', () => {
	const untracked = untrackedSessionIdsFromPanels({
		p1: { activityIndicatorsEnabled: false, sessionId: 'term-1' },
		p2: { sessionId: 'term-2' },
		p3: { activityIndicatorsEnabled: false },
	});
	assert.deepEqual([...untracked], ['term-1']);
	const snapshot = {
		entries: {
			'e-1': root({ state: 'done', unread: true }),
			'e-2': root({ activationTerminalSessionId: 'term-2', entryId: 'e-2' }),
		},
		eventCursors: {},
		revision: 3,
	};
	const presented = presentAgentSnapshotForTracking(snapshot, untracked);
	assert.equal(presented.entries['e-1'].state, 'idle');
	assert.equal(presented.entries['e-2'].state, 'working');
	assert.equal(presented.revision, 3);
	assert.equal(presentAgentSnapshotForTracking(snapshot, new Set()), snapshot);
});
