import assert from 'node:assert/strict';
import test from 'node:test';
import { followPanelTitles } from './followPanelTitles.ts';

type Listener<T> = (value: T) => void;

function emitter<T>() {
	const listeners = new Set<Listener<T>>();
	return {
		on(listener: Listener<T>) {
			listeners.add(listener);
			return { dispose: () => void listeners.delete(listener) };
		},
		fire(value: T) {
			for (const listener of [...listeners]) listener(value);
		},
		get size() {
			return listeners.size;
		},
	};
}

function panel(id: string, params?: Record<string, unknown>) {
	const titles = emitter<{ title: string }>();
	return {
		id,
		params,
		titles,
		api: { onDidTitleChange: titles.on },
	};
}

function dock(initial: ReturnType<typeof panel>[] = []) {
	const added = emitter<ReturnType<typeof panel>>();
	const removed = emitter<ReturnType<typeof panel>>();
	return {
		added,
		removed,
		source: {
			panels: initial,
			onDidAddPanel: added.on,
			onDidRemovePanel: removed.on,
		},
	};
}

// @covers workspace-and-project-tabs: Compact switcher panel rows
test('a desktop tab named after it was added is published again under its new title', () => {
	const { added, source } = dock();
	const published: string[] = [];
	followPanelTitles(source, (id) => published.push(id));

	// The tab is added as "Desktop"; the inventory was taken then.
	const desktop = panel('server-desktop-1');
	added.fire(desktop);
	assert.deepEqual(published, []);

	// It learns its server's label later, whenever that is.
	desktop.titles.fire({ title: 'Desktop · example.host' });
	assert.deepEqual(published, ['server-desktop-1']);
});

test('panels already in the layout are followed, and a removed one is not', () => {
	const existing = panel('file-1');
	const { removed, source } = dock([existing]);
	const published: string[] = [];
	const following = followPanelTitles(source, (id) => published.push(id));

	existing.titles.fire({ title: 'README.md' });
	assert.deepEqual(published, ['file-1']);

	removed.fire(existing);
	assert.equal(existing.titles.size, 0);
	existing.titles.fire({ title: 'gone' });
	assert.deepEqual(published, ['file-1']);

	following.dispose();
});

test('disposing stops following every panel and the layout', () => {
	const { added, removed, source } = dock();
	const published: string[] = [];
	const following = followPanelTitles(source, (id) => published.push(id));
	const desktop = panel('server-desktop-2');
	added.fire(desktop);

	following.dispose();
	assert.equal(desktop.titles.size, 0);
	assert.equal(added.size, 0);
	assert.equal(removed.size, 0);
	desktop.titles.fire({ title: 'Desktop · example.host' });
	assert.deepEqual(published, []);
});

// @covers server-owned-workspace-state: Terminal output does not commit workspace state
test('a terminal retitling itself is not followed: an agent CLI does it many times a second', () => {
	const terminal = panel('terminal-1', { sessionId: 'session-1' });
	const desktop = panel('desktop-1', { serverId: 'server-1' });
	const { source, added } = dock([terminal]);
	const changed: string[] = [];
	followPanelTitles(source, (id) => changed.push(id));
	for (let frame = 0; frame < 40; frame += 1) terminal.titles.fire({ title: `working ${frame}` });
	added.fire(desktop);
	desktop.titles.fire({ title: 'Desktop · 127.0.0.1:4000' });
	assert.deepEqual(changed, ['desktop-1']);
	assert.equal(terminal.titles.size, 0, 'nothing listens to the terminal');
});
