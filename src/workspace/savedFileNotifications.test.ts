import assert from 'node:assert/strict';
import test from 'node:test';
import type { TerminalActivityOverviewItem } from './activityStates.ts';
import {
	createSavedFileNotifications,
	openLabel,
	revealLabel,
	revealPlatform,
	savedFileOpenKind,
	savedFileProblemText,
	withSavedFileNotifications,
} from './savedFileNotifications.ts';

const token = (n: number) => String(n).padStart(32, 'T');

// @covers agent-status-and-sidebar: Saved file notification rows
test('saved-file rows are newest first, capped, and release every token they drop', () => {
	const released: string[] = [];
	const store = createSavedFileNotifications((t) => released.push(t), 3);
	for (let i = 0; i < 4; i++)
		store.add({ name: `f${i}.html`, token: token(i), savedAt: i });
	assert.deepEqual(
		store.list().map((row) => row.name),
		['f3.html', 'f2.html', 'f1.html'],
	);
	assert.deepEqual(released, [token(0)], 'the oldest row and its token go');

	const [newest] = store.list();
	store.setProblem(newest?.id ?? '', 'missing');
	assert.equal(store.list()[0]?.problem, 'missing');
	store.setProblem(newest?.id ?? '', undefined);
	assert.equal('problem' in (store.list()[0] ?? {}), false);

	store.dismiss(newest?.id ?? '');
	assert.deepEqual(released, [token(0), token(3)]);
	store.clear();
	assert.deepEqual(
		released.sort(),
		[token(0), token(1), token(2), token(3)].sort(),
	);
	assert.deepEqual(store.list(), []);
});

test('labels follow the platform and the file', () => {
	assert.equal(
		revealLabel(revealPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')),
		'Show in Finder',
	);
	assert.equal(
		revealLabel(revealPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')),
		'Show in Explorer',
	);
	assert.equal(
		revealLabel(revealPlatform('Mozilla/5.0 (X11; Linux x86_64)')),
		'Show in Files',
	);
	assert.equal(savedFileOpenKind('xclio-rack-3d.HTML'), 'browser');
	assert.equal(openLabel('browser'), 'Open in browser');
	assert.equal(savedFileOpenKind('report.pdf'), 'open');
	assert.equal(openLabel('open'), 'Open');
	for (const name of [
		'logs.zip',
		'run.sh',
		'setup.exe',
		'README',
		'.html',
		'.pdf',
		'x.toString',
	])
		assert.equal(savedFileOpenKind(name), undefined, name);
	assert.equal(savedFileProblemText('missing'), 'Moved or deleted');
	assert.equal(savedFileProblemText('unopenable'), "Can't open this file");
});

const row = (
	state: TerminalActivityOverviewItem['state'],
	title: string,
): TerminalActivityOverviewItem => ({
	category: 'terminal',
	color: '',
	emoji: '',
	isAgentStatus: false,
	panelId: title,
	projectEmoji: '',
	projectId: 'p',
	projectTitle: 'P',
	sessionId: title,
	state,
	title,
});

// @covers agent-status-and-sidebar: Notifications list
// @covers agent-status-and-sidebar: Header Notifications control
test('saved files are listed after every other row and counted with them', () => {
	const store = createSavedFileNotifications(() => undefined);
	store.add({ name: 'old.html', token: token(1), savedAt: 1 });
	store.add({ name: 'new.pdf', token: token(2), savedAt: 2 });
	const attention = row('attention', 'needs you');
	const finished = row('unviewed', 'finished');
	const merged = withSavedFileNotifications(
		{
			items: [attention, finished],
			notifications: [attention, finished],
			notificationCount: 2,
		},
		store.list(),
	);
	assert.deepEqual(
		merged.notifications.map((item) => item.savedFile?.name ?? item.title),
		['needs you', 'finished', 'new.pdf', 'old.html'],
	);
	assert.equal(merged.notificationCount, 4);
	assert.equal(merged.notifications[2]?.title, 'File saved');
	const none = { items: [], notifications: [], notificationCount: 0 };
	assert.equal(withSavedFileNotifications(none, []), none);
});
