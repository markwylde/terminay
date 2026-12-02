import assert from 'node:assert/strict';
import test from 'node:test';
import { applyViewRequest } from './useWorkspaceViewController.ts';

function fakeWindow(options: { activates?: boolean } = {}) {
	const panel = { id: 'panel', params: { sessionId: 's' } };
	const api = {
		activePanel: undefined as typeof panel | undefined,
		panels: [panel],
		getPanel: (id: string) => (id === panel.id ? panel : undefined),
		toJSON: () => ({
			grid: { root: { type: 'branch', data: [] } },
			panels: {},
		}),
	};
	const workspace = {
		viewApi: () => api,
		activateTerminal: () => {
			if (options.activates !== false) api.activePanel = panel;
		},
		activatePanel: () => {},
	};
	const held = new Set<string>();
	let shown: string | undefined;
	const window = {
		projectIds: () => [...held],
		folderIds: () => ['folder'],
		workspace: () => workspace,
		showProject: (id: string) => {
			shown = id;
		},
		shownProjectId: () => shown,
		selectFolder: () => {},
		selectedFolderId: () => 'folder',
		targetProjectId: () => shown,
	};
	return { window, held, shown: () => shown };
}

const focus = {
	op: 'focus',
	params: { projectId: 'late', tab: { sessionId: 's' } },
};

test('a focus request waits for a project still on its way to the window', async () => {
	const fake = fakeWindow();
	setTimeout(() => fake.held.add('late'), 40);
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	await applyViewRequest(fake.window as any, focus as any);
	assert.equal(fake.shown(), 'late');
});

test('a project that never arrives is refused and the view does not move', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const fake = fakeWindow();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	const result = applyViewRequest(fake.window as any, focus as any);
	const refused = assert.rejects(
		result,
		(error: { code?: string }) => error.code === 'unavailable',
	);
	for (let elapsed = 0; elapsed <= 5_100; elapsed += 16) {
		t.mock.timers.tick(16);
		await Promise.resolve();
	}
	await refused;
	assert.equal(fake.shown(), undefined);
});

test('every wait of one operation shares the 9-second deadline', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const fake = fakeWindow({ activates: false });
	let settledAt: number | undefined;
	const start = Date.now();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	const result = applyViewRequest(fake.window as any, focus as any).catch(
		(error) => {
			settledAt = Date.now() - start;
			return error;
		},
	);
	for (
		let elapsed = 0;
		elapsed <= 10_000 && settledAt === undefined;
		elapsed += 16
	) {
		if (elapsed >= 4_900) fake.held.add('late');
		t.mock.timers.tick(16);
		await new Promise((resolve) => setImmediate(resolve));
	}
	const error = (await result) as { code?: string };
	assert.equal(error.code, 'unavailable');
	assert.ok(
		settledAt !== undefined && settledAt <= 9_016,
		`settled at ${settledAt}`,
	);
});

/** A window with one folder whose Dockview gains a desktop tab when asked. */
function desktopWindow(options: { serverId?: string; mounts?: boolean; showsFolder?: boolean } = {}) {
	type Panel = { id: string; params: Record<string, unknown>; group: Group; api: { setActive: () => void; moveTo: (to: unknown) => void } };
	type Group = { id: string; panels: Panel[]; activePanel?: Panel };
	const groups: Group[] = [];
	const panels: Panel[] = [];
	const api = {
		activePanel: undefined as Panel | undefined,
		get panels() {
			return panels;
		},
		getPanel: (id: string) => panels.find((p) => p.id === id),
		toJSON: () => ({ grid: { root: { type: 'branch', data: [] } }, panels: {} }),
	};
	const moves: { panel: string; to: unknown }[] = [];
	const add = (id: string, params: Record<string, unknown>) => {
		const group: Group = { id: `g${groups.length + 1}`, panels: [] };
		groups.push(group);
		const panel: Panel = {
			id,
			params,
			group,
			api: {
				setActive: () => {
					api.activePanel = panel;
					panel.group.activePanel = panel;
				},
				moveTo: (to) => {
					moves.push({ panel: id, to });
					// Into a pane, as Dockview does: the moved tab is in front there.
					const target = (to as { group: Group; position: string }).group;
					panel.group.panels = panel.group.panels.filter((p) => p !== panel);
					panel.group = target;
					target.panels.push(panel);
					target.activePanel = panel;
				},
			},
		};
		group.panels.push(panel);
		group.activePanel = panel;
		panels.push(panel);
		return panel;
	};
	const terminal = add('p:term', { sessionId: 'term' });
	add('p:other', { sessionId: 'other' });
	api.activePanel = terminal;
	const workspace = {
		viewApi: () => api,
		activateTerminal: (id: string) => api.getPanel(id)?.api.setActive(),
		activatePanel: (id: string) => api.getPanel(id)?.api.setActive(),
	};
	let shown: string | undefined = 'proj';
	const opened: { projectId: string; folderId: string }[] = [];
	const forgotten: string[] = [];
	const window = {
		projectIds: () => ['proj'],
		folderIds: () => ['folder'],
		workspace: () => workspace,
		showProject: (id: string) => {
			shown = id;
		},
		shownProjectId: () => shown,
		selectFolder: () => {},
		selectedFolderId: () => 'folder',
		targetProjectId: () => 'proj',
		currentServerId: () => options.serverId ?? 'server-a',
		openDesktopTab: (projectId: string, folderId: string) => {
			opened.push({ projectId, folderId });
			const id = `server-desktop-${opened.length}`;
			if (options.mounts !== false)
				// The folder mounts the tab and, being on screen, brings it forward.
				setTimeout(() => add(id, { tabId: id }).api.setActive(), 20);
			return id;
		},
		closeDesktopTab: (id: string) => forgotten.push(id),
	};
	return { window, api, opened, moves, forgotten, groups, showHome: () => (shown = undefined) };
}

const openDesktop = (params: Record<string, unknown>) => ({ op: 'openDesktop', params: { projectId: 'proj', ...params } });

test('open_desktop opens a desktop tab in the shown folder and brings it to the front', async () => {
	const fake = desktopWindow();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	const result = (await applyViewRequest(fake.window as any, openDesktop({ position: 'right', focus: true }) as any, { serverId: 'server-a' })) as { tab: string };
	assert.equal(result.tab, 'server-desktop-1');
	assert.deepEqual(fake.opened, [{ projectId: 'proj', folderId: 'folder' }]);
	assert.equal(fake.api.activePanel?.id, 'server-desktop-1');
	assert.equal(fake.moves.length, 0);
});

test('open_desktop places the tab beside another', async () => {
	const fake = desktopWindow();
	await applyViewRequest(
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		fake.window as any,
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		openDesktop({ beside: { sessionId: 'other' }, position: 'center', focus: true }) as any,
		{ serverId: 'server-a' },
	);
	assert.equal(fake.moves.length, 1);
	assert.equal(fake.moves[0]?.panel, 'server-desktop-1');
	assert.deepEqual(fake.moves[0]?.to, { group: fake.api.getPanel('p:other')?.group, position: 'center' });
});

test('open_desktop with focus false leaves the tab in front where it was', async () => {
	const fake = desktopWindow();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	await applyViewRequest(fake.window as any, openDesktop({ position: 'right', focus: false }) as any, { serverId: 'server-a' });
	assert.equal(fake.api.activePanel?.id, 'p:term');
	assert.ok(fake.api.getPanel('server-desktop-1'));
});

test('open_desktop from Home shows the project with the desktop in front', async () => {
	const fake = desktopWindow();
	fake.showHome();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	await applyViewRequest(fake.window as any, openDesktop({ position: 'right', focus: true }) as any, { serverId: 'server-a' });
	assert.equal(fake.window.shownProjectId(), 'proj');
	assert.equal(fake.api.activePanel?.id, 'server-desktop-1');
});

test('open_desktop on another server\'s connection is refused and opens nothing', async () => {
	const fake = desktopWindow({ serverId: 'server-b' });
	await assert.rejects(
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		applyViewRequest(fake.window as any, openDesktop({ position: 'right', focus: true }) as any, { serverId: 'server-a' }),
		(error: { code?: string }) => error.code === 'unavailable',
	);
	assert.deepEqual(fake.opened, []);
});

test('a desktop tab that never mounts is refused by the deadline', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const fake = desktopWindow({ mounts: false });
	const result = applyViewRequest(
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		fake.window as any,
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		openDesktop({ position: 'right', focus: true }) as any,
		{ serverId: 'server-a' },
	);
	const refused = assert.rejects(result, (error: { code?: string }) => error.code === 'unavailable');
	for (let elapsed = 0; elapsed <= 5_100; elapsed += 16) {
		t.mock.timers.tick(16);
		await Promise.resolve();
	}
	await refused;
	// The agent was told it failed, so the tab is not left to appear later.
	assert.deepEqual(fake.forgotten, ['server-desktop-1']);
});

test('open_desktop finds a beside tab in any project held when no project is named', async () => {
	const fake = desktopWindow();
	const request = { op: 'openDesktop', params: { beside: { sessionId: 'other' }, position: 'below', focus: true } };
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	await applyViewRequest(fake.window as any, request as any, { serverId: 'server-a' });
	assert.equal(fake.moves[0]?.panel, 'server-desktop-1');
});

test('open_desktop with focus false into another pane leaves that pane showing what it showed', async () => {
	const fake = desktopWindow();
	await applyViewRequest(
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		fake.window as any,
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		openDesktop({ beside: { sessionId: 'other' }, position: 'center', focus: false }) as any,
		{ serverId: 'server-a' },
	);
	const pane = fake.api.getPanel('p:other')?.group;
	assert.equal(pane?.activePanel?.id, 'p:other');
	assert.ok(pane?.panels.some((p) => p.id === 'server-desktop-1'));
	assert.equal(fake.api.activePanel?.id, 'p:term');
});
