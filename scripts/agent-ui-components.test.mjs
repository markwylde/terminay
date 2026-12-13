import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(join(process.cwd(), '.agent-ui-test-'));

async function bundleComponent(entryPoint, outputName) {
	const outputPath = join(testDirectory, outputName);
	await build({
		entryPoints: [entryPoint],
		outfile: outputPath,
		bundle: true,
		format: 'cjs',
		platform: 'node',
		external: ['react'],
		loader: { '.css': 'empty' },
		logLevel: 'silent',
	});
	return require(outputPath);
}

const { AgentStatusIndicator } = await bundleComponent(
	'src/components/AgentStatusIndicator.tsx',
	'agent-status-indicator.cjs',
);
const { AgentsSidebar, activateAgentFromSnapshot } = await bundleComponent(
	'src/components/AgentsSidebar.tsx',
	'agents-sidebar.cjs',
);
const { reorderSidebarPanelIds } = await bundleComponent(
	'src/components/sidebar/SidebarPanelStack.tsx',
	'sidebar-panel-stack.cjs',
);
const { DockTabChrome } = await bundleComponent(
	'src/components/DockTabChrome.tsx',
	'dock-tab-chrome.cjs',
);

test.after(async () => {
	await rm(testDirectory, { recursive: true, force: true });
});

// @covers agent-status-and-sidebar: Canonical agent states
test('status indicator uses operational RAG semantics and hides idle by default', () => {
	assert.equal(
		renderToStaticMarkup(
			React.createElement(AgentStatusIndicator, { state: 'idle' }),
		),
		'',
	);

	const working = renderToStaticMarkup(
		React.createElement(AgentStatusIndicator, { state: 'working' }),
	);
	assert.match(working, /agent-status-indicator--working/);
	assert.match(working, /aria-label="Agent working"/);

	const waiting = renderToStaticMarkup(
		React.createElement(AgentStatusIndicator, { state: 'waiting' }),
	);
	assert.match(waiting, /agent-status-indicator--waiting/);
	assert.match(waiting, /aria-label="Agent waiting for input"/);
	const waitingAttention = renderToStaticMarkup(
		React.createElement(AgentStatusIndicator, {
			state: 'waiting',
			needsAttention: true,
		}),
	);
	assert.match(waitingAttention, /aria-label="Agent waiting for input"/);

	const done = renderToStaticMarkup(
		React.createElement(AgentStatusIndicator, { state: 'done' }),
	);
	assert.match(done, /agent-status-indicator--done/);
	assert.doesNotMatch(done, /agent-status-indicator--attention/);
});

test('dock tabs render canonical agent state without removing ordinary activity state', () => {
	const markup = renderToStaticMarkup(
		React.createElement(DockTabChrome, {
			title: 'Agent terminal',
			panelId: 'panel-1',
			isActive: false,
			activityState: 'unviewed',
			agentState: 'done',
			closeAriaLabel: 'Close terminal',
			onClose: () => {},
		}),
	);

	assert.match(markup, /data-terminal-activity="unviewed"/);
	assert.match(markup, /agent-status-indicator--done/);
	assert.match(markup, />Agent terminal</);
});

test('dock tabs can distinguish fallback terminal activity from agent status', () => {
	const markup = renderToStaticMarkup(
		React.createElement(DockTabChrome, {
			title: 'Plain terminal',
			panelId: 'panel-2',
			isActive: false,
			agentState: 'blocked',
			agentNeedsAttention: true,
			agentStatusLabel: 'Terminal needs attention',
			closeAriaLabel: 'Close terminal',
			onClose: () => {},
		}),
	);
	assert.match(markup, /aria-label="Terminal needs attention"/);
});

// @covers agent-status-and-sidebar: Agents pane presentation
test('sidebar filters by project, nests subagents, and keeps unread separate from RAG color', () => {
	const rootEntry = {
		entryId: 'root-entry',
		kind: 'root',
		provider: 'codex',
		agentId: 'root',
		sessionId: 'session',
		activationTerminalSessionId: 'terminal',
		displayName: 'Lead agent',
		state: 'done',
		stateStartedAt: 10,
		updatedAt: 10,
		lastEventKind: 'agent.done',
		lastEventSequence: 2,
		active: false,
		activeTools: [],
		unread: true,
		terminalSessionId: 'terminal',
		inProcess: false,
	};
	const childEntry = {
		entryId: 'child-entry',
		kind: 'subagent',
		provider: 'codex',
		agentId: 'child',
		sessionId: 'session',
		activationTerminalSessionId: 'terminal',
		displayName: 'Researcher',
		state: 'working',
		stateStartedAt: 8,
		updatedAt: 8,
		lastEventKind: 'subagent.started',
		lastEventSequence: 1,
		active: true,
		activeTools: [],
		unread: false,
		terminalSessionId: null,
		inProcess: true,
		parentAgentId: 'root',
		parentEntryId: 'root-entry',
	};
	const otherProjectEntry = {
		...rootEntry,
		entryId: 'other-root-entry',
		agentId: 'other-root',
		displayName: 'Other project agent',
	};

	const markup = renderToStaticMarkup(
		React.createElement(AgentsSidebar, {
			projectId: 'project-a',
			agents: [
				{
					entry: childEntry,
					projectId: 'project-a',
					model: 'gpt-5',
					prompt: 'Research the implementation',
				},
				{
					entry: rootEntry,
					projectId: 'project-a',
					model: 'gpt-5',
					prompt: 'Implement the feature',
					terminalTitle: 'Terminal 7',
				},
				{ entry: otherProjectEntry, projectId: 'project-b' },
			],
			expandedEntryIds: ['root-entry'],
			onToggleEntryExpanded: () => {},
			onActivateTerminal: () => {},
		}),
	);

	assert.match(markup, /Lead agent/);
	assert.match(markup, /Researcher/);
	assert.doesNotMatch(markup, /Other project agent/);
	assert.match(markup, /agents-sidebar__row--unread/);
	assert.match(markup, /agent-status-indicator--done/);
	assert.doesNotMatch(markup, /agent-status-indicator--attention/);
	assert.ok(markup.indexOf('Lead agent') < markup.indexOf('Researcher'));
	assert.match(markup, /Collapse 1 subagent for Lead agent/);
	assert.match(
		markup,
		/aria-controls="agents-sidebar-subagents-root-entry"[\s\S]*id="agents-sidebar-subagents-root-entry"/u,
	);
	assert.match(markup, /Research the implementation/);
	assert.match(markup, /Terminal 7 · Codex · gpt-5/);
	assert.doesNotMatch(
		markup,
		/aria-label="Focus Researcher terminal"(?:(?!<\/button>).)*agents-sidebar__metadata/s,
	);
});

test('sidebar does not use a generic terminal tab title as the agent name', () => {
	const grokEntry = {
		entryId: 'grok-root-entry',
		kind: 'root',
		provider: 'com.terminay.builtin-agents/agents',
		harness: 'grok',
		providerDisplayName: 'Grok',
		agentId: 'grok-root',
		sessionId: 'grok-session',
		activationTerminalSessionId: 'grok-terminal',
		state: 'idle',
		stateStartedAt: 10,
		updatedAt: 10,
		lastEventKind: 'session.started',
		lastEventSequence: 1,
		active: true,
		activeTools: [],
		unread: false,
		terminalSessionId: 'grok-terminal',
		inProcess: false,
	};

	const untitled = renderToStaticMarkup(
		React.createElement(AgentsSidebar, {
			projectId: 'project-a',
			agents: [
				{
					entry: grokEntry,
					projectId: 'project-a',
					terminalTitle: 'Terminal 1',
				},
			],
			expandedEntryIds: [],
			onToggleEntryExpanded: () => {},
			onActivateTerminal: () => {},
		}),
	);
	assert.match(untitled, />Grok</);
	assert.doesNotMatch(untitled, /agents-sidebar__name">Terminal 1</);

	const titled = renderToStaticMarkup(
		React.createElement(AgentsSidebar, {
			projectId: 'project-a',
			agents: [
				{
					entry: { ...grokEntry, displayName: 'Native Grok chat' },
					projectId: 'project-a',
					model: 'grok-4.6',
					terminalTitle: 'Terminal 1',
				},
			],
			expandedEntryIds: [],
			onToggleEntryExpanded: () => {},
			onActivateTerminal: () => {},
		}),
	);
	assert.match(titled, />Native Grok chat</);
	assert.match(titled, /Grok · grok-4\.6/);
});

test('sidebar presents omp with its provider display name', () => {
	const ompEntry = {
		entryId: 'omp-root-entry',
		kind: 'root',
		provider: 'com.terminay.builtin-agents/agents',
		harness: 'oh-my-pi',
		providerDisplayName: 'omp',
		agentId: 'omp-root',
		sessionId: 'omp-session',
		activationTerminalSessionId: 'omp-terminal',
		state: 'working',
		stateStartedAt: 10,
		updatedAt: 10,
		lastEventKind: 'session.started',
		lastEventSequence: 1,
		active: true,
		activeTools: [],
		unread: false,
		terminalSessionId: 'omp-terminal',
		inProcess: false,
	};

	const markup = renderToStaticMarkup(
		React.createElement(AgentsSidebar, {
			projectId: 'project-a',
			agents: [{ entry: ompEntry, projectId: 'project-a' }],
			expandedEntryIds: [],
			onToggleEntryExpanded: () => {},
			onActivateTerminal: () => {},
		}),
	);

	assert.match(markup, />omp</);
});

test('sidebar marks an external session and makes its row inert', () => {
	const externalEntry = {
		entryId: 'com.terminay.builtin-agents/agents/session-x',
		kind: 'root',
		provider: 'com.terminay.builtin-agents/agents',
		harness: 'claude-code',
		harnessDisplayName: 'Claude Code',
		agentId: 'session-x',
		sessionId: 'session-x',
		activationTerminalSessionId: null,
		external: true,
		projectIds: ['project-a'],
		state: 'done',
		stateStartedAt: 10,
		updatedAt: 10,
		lastEventSequence: 0,
		active: true,
		activeTools: [],
		unread: true,
		terminalSessionId: null,
		inProcess: false,
	};

	const markup = renderToStaticMarkup(
		React.createElement(AgentsSidebar, {
			projectId: 'project-a',
			agents: [{ entry: externalEntry, projectId: 'project-a' }],
			expandedEntryIds: [],
			onToggleEntryExpanded: () => {},
			onActivateTerminal: () => {},
		}),
	);
	assert.match(markup, />External</);
	assert.match(markup, />Claude Code</);
	assert.match(markup, /data-agent-external="true"/);
	assert.match(markup, /aria-disabled="true"/);
	assert.doesNotMatch(markup, /agents-sidebar__row--unread/);

	const activated = [];
	const acknowledged = [];
	activateAgentFromSnapshot(
		externalEntry,
		(sessionId) => activated.push(sessionId),
		(entryId) => acknowledged.push(entryId),
	);
	assert.deepEqual(activated, []);
	assert.deepEqual(acknowledged, []);

	const boundEntry = {
		...externalEntry,
		activationTerminalSessionId: 'term-a',
		terminalSessionId: 'term-a',
		external: false,
	};
	activateAgentFromSnapshot(
		boundEntry,
		(sessionId) => activated.push(sessionId),
		(entryId) => acknowledged.push(entryId),
	);
	assert.deepEqual(activated, ['term-a']);
	assert.deepEqual(acknowledged, [boundEntry.entryId]);
});

test('sidebar disables its row and disclosure animation when reduced motion is requested', async () => {
	const stylesheet = await readFile('src/components/AgentsSidebar.css', 'utf8');
	assert.match(
		stylesheet,
		/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.agents-sidebar__row,[\s\S]*\.agents-sidebar__disclosure-chevron \{[\s\S]*transition: none;/u,
	);
});

test('sidebar panel ordering supports before and after moves without losing panels', () => {
	assert.deepEqual(
		reorderSidebarPanelIds(
			['explorer', 'agents', 'git'],
			'agents',
			'git',
			'after',
		),
		['explorer', 'git', 'agents'],
	);
	assert.deepEqual(
		reorderSidebarPanelIds(
			['explorer', 'git', 'agents'],
			'agents',
			'explorer',
			'before',
		),
		['agents', 'explorer', 'git'],
	);
});
