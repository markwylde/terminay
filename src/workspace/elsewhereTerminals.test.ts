import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCompactSwitcherGroups, compactNeedsYou, filterCompactSwitcherGroups } from './compactSwitcherModel.ts';
import { buildCrossServerDashboardGroups } from './crossServerRows.ts';
import { elsewhereTerminals, findElsewhereAgentPanel, findElsewherePanel, workspaceSurfaceSources } from './elsewhereTerminals.ts';

const terminal = (id: string, projectId: string, title?: string) => ({
	id,
	projectId,
	type: 'terminal' as const,
	sessionId: `s-${id}`,
	folderId: `f-${projectId}`,
	...(title === undefined ? {} : { title }),
});

const snapshot = {
	viewOrder: ['main', 'side'],
	views: {
		main: { id: 'main', name: 'Workspace', projectIds: ['here'] },
		side: { id: 'side', name: 'Project 1', projectIds: ['away', 'empty'] },
	},
	projects: {
		here: { id: 'here', name: 'Terminay', panelIds: ['h1'] },
		away: { id: 'away', name: 'Beta', color: '#f00', panelIds: ['a1', 'a-file'] },
		empty: { id: 'empty', name: 'Nothing running', panelIds: [] },
		'system:automations': { id: 'system:automations', name: 'Automations', kind: 'automations', panelIds: ['x1', 'x2'] },
	},
	panels: {
		h1: terminal('h1', 'here'),
		a1: terminal('a1', 'away', 'Worker'),
		'a-file': { id: 'a-file', projectId: 'away', type: 'file' as const },
		x1: terminal('x1', 'system:automations', 'Terminal 1'),
		x2: terminal('x2', 'system:automations'),
	},
	terminalSessions: {},
} as never;

// @covers workspace-dashboard: Terminals outside the window's projects
test('every terminal this window does not show is listed, the automation space last', () => {
	const found = elsewhereTerminals(snapshot, new Set(['here']));
	assert.deepEqual(found.projects.map((project) => project.title), ['Beta · not in this window', 'Automations']);
	assert.deepEqual(found.placement, { away: 'other-view', 'system:automations': 'automations' });
	assert.deepEqual(found.inventoryByProject.away?.map((entry) => [entry.panelId, entry.title, entry.sessionId, entry.kind]), [
		['a1', 'Worker', 's-a1', 'terminal'],
	]);
	assert.deepEqual(found.inventoryByProject['system:automations']?.map((entry) => entry.title), ['Terminal 1', 'Terminal']);
});

test('a project this window shows, or one with no terminal, is not listed', () => {
	const found = elsewhereTerminals(snapshot, new Set(['here', 'away']));
	assert.deepEqual(found.projects.map((project) => project.id), ['system:automations']);
	assert.equal(found.inventoryByProject.empty, undefined);
	assert.equal(found.inventoryByProject.here, undefined);
});

const own = [{
	serverId: 'srv',
	serverLabel: 'Server',
	projects: [{ id: 'here', title: 'Terminay', color: '', emoji: '' }],
	inventoryByProject: {
		here: [{ color: '', emoji: '', isAgentStatus: false, kind: 'terminal', panelId: 'h1', projectEmoji: '', projectId: 'here', projectTitle: 'Terminay', sessionId: 's-h1', status: 'idle', title: 'Shell' }],
	},
}] as never;

test('the switcher lists only the window\'s projects, and Tabs lists every terminal', () => {
	const found = elsewhereTerminals(snapshot, new Set(['here']));
	const sources = workspaceSurfaceSources(own, 'srv', {
		...found,
		// Both of the projects elsewhere have a terminal that needs the user.
		inventoryByProject: Object.fromEntries(
			Object.entries(found.inventoryByProject).map(([id, entries]) => [id, entries.map((entry) => ({ ...entry, status: 'waiting' as const }))]),
		),
	});
	const groups = buildCompactSwitcherGroups({ sources: sources.window });
	assert.deepEqual(groups.map((group) => group.projects.map((project) => project.title)), [['Terminay']]);
	assert.deepEqual(filterCompactSwitcherGroups(groups, 'automations'), []);
	assert.deepEqual(filterCompactSwitcherGroups(groups, 'worker'), []);
	assert.deepEqual(compactNeedsYou(groups), []);
	// The same rows do need the user where every terminal is listed.
	assert.equal(compactNeedsYou(buildCompactSwitcherGroups({ sources: sources.everywhere })).length, 3);
	const tabs = buildCrossServerDashboardGroups(sources.everywhere);
	assert.deepEqual(tabs.map(({ row }) => [row.project.title, row.panels.length]), [
		['Terminay', 1],
		['Beta · not in this window', 1],
		['Automations', 2],
	]);
});

test('terminals elsewhere are added to the current server alone', () => {
	const elsewhere = elsewhereTerminals(snapshot, new Set(['here']));
	const sources = workspaceSurfaceSources(own, 'another', elsewhere);
	assert.deepEqual(sources.everywhere, sources.window);
	assert.equal(workspaceSurfaceSources(own, 'srv', undefined).everywhere, own);
});

// @covers workspace-dashboard: Terminals outside the window's projects
test('a terminal elsewhere is found by its row or its agent until it goes', () => {
	const elsewhere = elsewhereTerminals(snapshot, new Set(['here']));
	const agent = (activationTerminalSessionId: string | null, external = false) => ({ activationTerminalSessionId, external });
	assert.equal(findElsewherePanel(elsewhere, 'system:automations', 'x1')?.sessionId, 's-x1');
	assert.equal(findElsewherePanel(elsewhere, 'system:automations', 'a1'), undefined);
	assert.equal(findElsewherePanel(elsewhere, 'system:automations', 'gone'), undefined);
	assert.equal(findElsewherePanel(undefined, 'system:automations', 'x1'), undefined);
	assert.equal(findElsewhereAgentPanel(elsewhere, 'system:automations', agent('s-x1'))?.panelId, 'x1');
	assert.equal(findElsewhereAgentPanel(elsewhere, 'system:automations', agent('s-gone')), undefined);
	assert.equal(findElsewhereAgentPanel(elsewhere, 'system:automations', agent(null)), undefined);
	assert.equal(findElsewhereAgentPanel(elsewhere, 'system:automations', agent('s-x1', true)), undefined);
});
