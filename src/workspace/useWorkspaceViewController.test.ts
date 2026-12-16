import assert from 'node:assert/strict';
import test from 'node:test';
import { WORKSPACE_VIEW_REQUEST_OPS, WorkspaceViewRefusal } from '@terminay/client-core';
import { applyViewRequest, withLiveServer } from './useWorkspaceViewController.ts';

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
		currentServerId: () => 'server-a',
	};
	return { window, held, shown: () => shown };
}

const focus = {
	op: 'focus',
	params: { projectId: 'late', tab: { sessionId: 's' } },
};

// @covers mcp-workspace-view: A view request waits for a project on its way to the window
test('a focus request waits for a project still on its way to the window', async () => {
	const fake = fakeWindow();
	setTimeout(() => fake.held.add('late'), 40);
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	await applyViewRequest(fake.window as any, focus as any, { serverId: 'server-a' });
	assert.equal(fake.shown(), 'late');
});

// @covers mcp-workspace-view: A view request waits for a project on its way to the window
test('a project that never arrives is refused and the view does not move', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const fake = fakeWindow();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	const result = applyViewRequest(fake.window as any, focus as any, { serverId: 'server-a' });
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

// @covers mcp-workspace-view: A view request waits for a project on its way to the window
test('every wait of one operation shares the 9-second deadline', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const fake = fakeWindow({ activates: false });
	let settledAt: number | undefined;
	const start = Date.now();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	const result = applyViewRequest(fake.window as any, focus as any, { serverId: 'server-a' }).catch(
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

// A window shows server A's workspace; server B is attached too and can send
// it view requests (#1014). Only A may read or change what A's window shows.
const fromOtherServer = { serverId: 'server-b' };

/** Apply a request from server B and say whether it was served or refused. */
async function fromServerB(window: unknown, request: unknown) {
	try {
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		return { served: await applyViewRequest(window as any, request as any, fromOtherServer) };
	} catch (error) {
		return { refused: error as { code?: string; message?: string } };
	}
}

function assertRefusedAsOtherServer(outcome: Awaited<ReturnType<typeof fromServerB>>, op: string): void {
	assert.ok(
		outcome.refused !== undefined,
		`${op} from server B was served against server A's workspace: ${JSON.stringify(outcome.served)}`,
	);
	// Only this class carries its code onto the wire, as renderer_unavailable.
	assert.ok(outcome.refused instanceof WorkspaceViewRefusal, op);
	assert.equal(outcome.refused.code, 'unavailable', op);
	assert.match(outcome.refused.message ?? '', /another server/, op);
}

// @covers mcp-workspace-view: A window applies view requests only from the server it shows
test("a layout request on another server's connection is refused and describes nothing", async () => {
	const fake = desktopWindow();
	assertRefusedAsOtherServer(await fromServerB(fake.window, { op: 'layout', params: {} }), 'layout');
});

test("a closeTab request on another server's connection is refused and closes nothing", async () => {
	const fake = desktopWindow();
	const closed: string[] = [];
	const window = {
		...fake.window,
		workspace: () => ({
			viewApi: () => fake.api,
			requestClosePanel: async (id: string) => {
				closed.push(id);
			},
		}),
	};
	const outcome = await fromServerB(window, { op: 'closeTab', params: { tab: { sessionId: 'term' } } });
	assert.deepEqual(closed, [], "server B closed a tab of server A's project");
	assertRefusedAsOtherServer(outcome, 'closeTab');
});

test("an arrange request on another server's connection is refused and moves nothing", async () => {
	const fake = desktopWindow();
	const outcome = await fromServerB(fake.window, { op: 'arrange', params: { tabs: [{ sessionId: 'term' }, { sessionId: 'other' }], arrangement: 'tabs' } });
	assert.deepEqual(fake.moves, [], "server B rearranged server A's project");
	assertRefusedAsOtherServer(outcome, 'arrange');
});

test("every op but showHome is refused on another server's connection", async () => {
	for (const op of WORKSPACE_VIEW_REQUEST_OPS.filter((candidate) => candidate !== 'showHome')) {
		const fake = desktopWindow();
		const outcome = await fromServerB(fake.window, {
			op,
			params: { projectId: 'proj', folderId: 'folder', viewId: 'view', tab: { sessionId: 'other' }, beside: { sessionId: 'term' }, arrangement: 'tabs', path: 'README.md' },
		});
		assertRefusedAsOtherServer(outcome, op);
		assert.equal(fake.window.shownProjectId(), 'proj', op);
		assert.equal(fake.api.activePanel?.id, 'p:term', op);
		assert.deepEqual(fake.moves, [], op);
		assert.deepEqual(fake.opened, [], op);
	}
});

test("showHome is still served on another server's connection; presentView is refused", async () => {
	const fake = desktopWindow();
	let section: string | undefined;
	const presented: string[] = [];
	const window = {
		...fake.window,
		showHome: (s: string) => {
			section = s;
		},
		shownHomeSection: () => section,
		presentView: async (id: string) => {
			presented.push(id);
		},
	};
	assert.deepEqual(await fromServerB(window, { op: 'showHome', params: { section: 'tabs' } }), { served: { section: 'tabs' } });
	// On Desktop, presenting opens a native window bound to this window's own
	// server, which would be server A's window for server B's view id.
	assertRefusedAsOtherServer(await fromServerB(window, { op: 'presentView', params: { viewId: 'v' } }), 'presentView');
	assert.deepEqual(presented, []);
});

test("another server's request is refused before the window reads or waits for anything", async () => {
	const touched: string[] = [];
	const window = new Proxy(
		{ currentServerId: () => 'server-a' },
		{
			get(target, key) {
				if (key === 'currentServerId') return target.currentServerId;
				if (key === 'then') return undefined;
				touched.push(String(key));
				throw new Error(`read ${String(key)}`);
			},
		},
	);
	for (const op of ['layout', 'focus', 'arrange', 'openFile', 'closeTab', 'presentView']) {
		const started = Date.now();
		const outcome = await fromServerB(window, { op, params: { projectId: 'late', tab: { sessionId: 'term' }, viewId: 'v' } });
		assertRefusedAsOtherServer(outcome, op);
		assert.ok(Date.now() - started < 1_000, `${op} waited before refusing`);
	}
	assert.deepEqual(touched, []);
});

test('a window that shows no server refuses every view request but showHome', async () => {
	const fake = desktopWindow();
	let section: string | undefined;
	const window = {
		...fake.window,
		currentServerId: () => undefined,
		showHome: (s: string) => {
			section = s;
		},
		shownHomeSection: () => section,
	};
	assert.deepEqual(await fromServerB(window, { op: 'showHome', params: {} }), { served: { section: 'home' } });
	for (const op of WORKSPACE_VIEW_REQUEST_OPS.filter((candidate) => candidate !== 'showHome')) {
		const outcome = await fromServerB(window, { op, params: { tabs: [{ sessionId: 'term' }, { sessionId: 'other' }], arrangement: 'tabs', tab: { sessionId: 'term' } } });
		assertRefusedAsOtherServer(outcome, op);
	}
	assert.deepEqual(fake.moves, []);
});

test("the current server's own layout and arrange requests are still served", async () => {
	const fake = desktopWindow();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	const layout = (await applyViewRequest(fake.window as any, { op: 'layout', params: {} } as any, { serverId: 'server-a' })) as { layout: { projectId: string } };
	assert.equal(layout.layout.projectId, 'proj');
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	await applyViewRequest(fake.window as any, { op: 'arrange', params: { tabs: [{ sessionId: 'term' }, { sessionId: 'other' }], arrangement: 'tabs' } } as any, { serverId: 'server-a' });
	assert.equal(fake.moves.length, 1);
});

test("the current server's layout request is served while the window shows Home", async () => {
	const fake = desktopWindow();
	fake.showHome();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	const result = (await applyViewRequest(fake.window as any, { op: 'layout', params: {} } as any, { serverId: 'server-a' })) as { layout: { projectId: string } };
	assert.equal(result.layout.projectId, 'proj');
});

// @covers mcp-workspace-view: A window applies view requests only from the server it shows
test('a request waiting for its project is refused once the window switches to another server', async () => {
	const fake = fakeWindow();
	let server = 'server-a';
	const window = { ...fake.window, currentServerId: () => server };
	setTimeout(() => {
		// The user switches this window to server B, which also has a project
		// with this id.
		server = 'server-b';
		fake.held.add('late');
	}, 40);
	await assert.rejects(
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		applyViewRequest(window as any, focus as any, { serverId: 'server-a' }),
		(error: { code?: string; message?: string }) => error.code === 'unavailable' && /another server/.test(error.message ?? ''),
	);
	assert.equal(fake.shown(), undefined);
});

test("a closed tab's layout is not described once the window has switched to another server", async () => {
	const fake = desktopWindow();
	let server = 'server-a';
	const window = {
		...fake.window,
		currentServerId: () => server,
		workspace: () => ({
			viewApi: () => fake.api,
			// The user is asked to confirm, and switches server meanwhile.
			requestClosePanel: async () => {
				server = 'server-b';
			},
		}),
	};
	await assert.rejects(
		// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
		applyViewRequest(window as any, { op: 'closeTab', params: { tab: { sessionId: 'term' } } } as any, { serverId: 'server-a' }),
		(error: { code?: string; message?: string }) => error.code === 'unavailable' && /another server/.test(error.message ?? ''),
	);
});

test('the window a request is applied to reports the server it shows now, not when the request arrived', () => {
	const ref = { current: { currentServerId: () => 'server-a' } };
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	const window = withLiveServer(ref as any);
	// A later render, after the user switched this window to server B.
	ref.current = { currentServerId: () => 'server-b' };
	assert.equal(window.currentServerId(), 'server-b');
});

test("the current server's arrange request is served while the window shows Home", async () => {
	const fake = desktopWindow();
	fake.showHome();
	// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
	await applyViewRequest(fake.window as any, { op: 'arrange', params: { tabs: [{ sessionId: 'term' }, { sessionId: 'other' }], arrangement: 'tabs' } } as any, { serverId: 'server-a' });
	assert.equal(fake.moves.length, 1);
});

/** A window whose folder records the files it is asked to open. */
function fileWindow(answer: (path: string, grantId: string | undefined) => string | undefined) {
	const fake = desktopWindow();
	const opened: { path: string; grantId?: string }[] = [];
	const base = fake.window.workspace();
	const state = { ready: true };
	fake.window.workspace = () => ({
		...base,
		isReady: () => state.ready,
		openFileTab: async (path: string, options?: { grantId?: string }) => {
			opened.push({ path, ...(options?.grantId === undefined ? {} : { grantId: options.grantId }) });
			return answer(path, options?.grantId);
		},
	});
	return { window: fake.window, opened, state };
}

async function openFileOn(window: unknown, params: Record<string, unknown>) {
	try {
		return {
			// biome-ignore lint/suspicious/noExplicitAny: a structural test double.
			served: (await applyViewRequest(window as any, { op: 'openFile', params: { projectId: 'proj', ...params } } as any, { serverId: 'server-a' })) as { tab?: string },
		};
	} catch (error) {
		return { refused: error as { code?: string; message?: string } };
	}
}

// @covers mcp-workspace-view: A file outside the root opens through a read-only grant
test('an openFile request carrying a grant opens the grant tab for that path', async () => {
	const fake = fileWindow((_path, grantId) => (grantId === undefined ? undefined : 'file-1'));
	const outcome = await openFileOn(fake.window, { path: '/elsewhere/image.png', grantId: 'grant-1' });
	assert.equal(outcome.served?.tab, 'file-1');
	assert.deepEqual(fake.opened, [{ path: '/elsewhere/image.png', grantId: 'grant-1' }]);
});

// @covers mcp-workspace-view: Opening a file
test('an openFile request is refused as outside the folder only when it carries no grant', async () => {
	const fake = fileWindow(() => undefined);
	const plain = await openFileOn(fake.window, { path: '/elsewhere/notes.md' });
	assert.equal(plain.refused?.code, 'bad_request');
	const granted = await openFileOn(fake.window, { path: '/elsewhere/notes.md', grantId: 'grant-1' });
	assert.equal(granted.refused?.code, 'unavailable');
	assert.doesNotMatch(granted.refused?.message ?? '', /not inside/);
});

// @covers mcp-workspace-view: A file outside the root opens through a read-only grant
test('an openFile request waits for a folder still mounting before it opens the tab', async () => {
	const fake = fileWindow((_path, grantId) => (grantId === undefined ? undefined : 'file-1'));
	fake.state.ready = false;
	const pending = openFileOn(fake.window, { path: '/elsewhere/image.png', grantId: 'grant-1' });
	await new Promise((resolve) => setTimeout(resolve, 50));
	// Nothing is handed a grant it would have to give back.
	assert.deepEqual(fake.opened, []);
	fake.state.ready = true;
	assert.equal((await pending).served?.tab, 'file-1');
	assert.equal(fake.opened.length, 1);
});
