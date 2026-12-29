import assert from 'node:assert/strict';
import test from 'node:test';
import type {
	DocumentationCatalog,
	DocumentationClient,
	FileObservationClient,
	FileWatchEvent,
	FileWatchHandle,
} from '@terminay/client-core';
import { DocumentationCatalogController } from './DocumentationCatalogController.ts';

function catalog(
	documents: DocumentationCatalog['documents'],
	extra: Partial<DocumentationCatalog> = {},
): DocumentationCatalog {
	return {
		revision: extra.revision ?? `r-${documents.map((document) => document.relativePath).join(',')}`,
		scannedEntries: documents.length,
		scannedFiles: documents.length,
		partial: extra.partial ?? false,
		observationCapability: extra.observationCapability ?? 'watching',
		folders: extra.folders ?? [],
		documents,
		...extra,
	};
}

function document(relativePath: string, title = relativePath): DocumentationCatalog['documents'][number] {
	return {
		kind: 'document',
		relativePath,
		extension: relativePath.endsWith('.mdx') ? 'mdx' : 'md',
		title,
		titleSource: 'filename',
	};
}

function fakeClient(
	responses: Array<DocumentationCatalog | Error>,
): DocumentationClient & { readonly calls: unknown[] } {
	const calls: unknown[] = [];
	return {
		calls,
		async catalog(_projectId, request) {
			calls.push(request ?? {});
			const next = responses.shift();
			if (next instanceof Error) throw next;
			if (next === undefined) throw new Error('unexpected catalog request');
			return next;
		},
	} as DocumentationClient & { readonly calls: unknown[] };
}

// @covers documentation-sidebar-and-editor: Coalesced catalog refresh from root observation
test('ordinary watch events coalesce one refresh and keep the last good tree', async () => {
	const timers: Array<{ id: number; callback: () => void }> = [];
	let nextId = 1;
	const client = fakeClient([
		catalog([document('README.md')]),
		catalog([document('README.md'), document('guide.md', 'Guide')]),
	]);
	const controller = new DocumentationCatalogController({
		client,
		projectId: 'project-a',
		scopeKey: '/project',
		delayMs: 20,
		setTimeoutFn: (callback) => {
			const id = nextId++;
			timers.push({ id, callback });
			return id;
		},
		clearTimeoutFn: (id) => {
			const index = timers.findIndex((timer) => timer.id === id);
			if (index >= 0) timers.splice(index, 1);
		},
	});
	controller.refresh('immediate');
	await Promise.resolve();
	assert.equal(controller.snapshot.catalog?.documents.length, 1);
	controller.handleWatchEvent({ kind: 'changed' });
	controller.handleWatchEvent({ kind: 'created' });
	assert.equal(timers.length, 1);
	assert.equal(controller.snapshot.catalog?.documents[0].relativePath, 'README.md');
	timers[0]?.callback();
	await Promise.resolve();
	assert.equal(controller.snapshot.catalog?.documents.length, 2);
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Coalesced catalog refresh from root observation
test('overflow or resync fetches a fresh catalog without knownRevision', async () => {
	const client = fakeClient([
		catalog([document('README.md')], { revision: 'r1' }),
		catalog([document('other.md')], { revision: 'r2' }),
	]);
	const controller = new DocumentationCatalogController({
		client,
		projectId: 'project-a',
		scopeKey: '/project',
		delayMs: 5,
		setTimeoutFn: (callback) => {
			callback();
			return 1;
		},
		clearTimeoutFn() {},
	});
	controller.refresh('immediate');
	await Promise.resolve();
	controller.handleWatchEvent({ kind: 'resync' });
	await Promise.resolve();
	assert.deepEqual(client.calls[1], {});
	assert.equal(controller.snapshot.catalog?.documents[0].relativePath, 'other.md');
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Coalesced catalog refresh from root observation
test('stale catalog responses are rejected', async () => {
	let resolveSlow: ((value: DocumentationCatalog) => void) | undefined;
	let calls = 0;
	const client = {
		async catalog() {
			calls += 1;
			if (calls === 1) {
				return new Promise<DocumentationCatalog>((resolve) => {
					resolveSlow = resolve;
				});
			}
			return catalog([document('fresh.md')], { revision: 'fresh' });
		},
	} as unknown as DocumentationClient;
	const controller = new DocumentationCatalogController({
		client,
		projectId: 'project-a',
		scopeKey: '/project',
	});
	controller.refresh('immediate');
	controller.refresh('fresh');
	await Promise.resolve();
	resolveSlow?.(catalog([document('stale.md')], { revision: 'stale' }));
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(controller.snapshot.catalog?.documents[0].relativePath, 'fresh.md');
	controller.dispose();
});

test('dispose cancels timers and watch subscriptions', async () => {
	const stopped: string[] = [];
	let timeoutId: number | undefined;
	const observationClient = {
		async startWatch() {
			return { subscriptionId: 'watch-1', projectId: 'project-a', resource: '', cursor: 0 };
		},
		async readWatch() {
			return { subscriptionId: 'watch-1', cursor: 0, events: [], resyncRequired: false };
		},
		async stopWatch(id: string) {
			stopped.push(id);
		},
		async subscribeWatch(_handle: FileWatchHandle, _listener: (event: FileWatchEvent) => void) {
			return () => {
				stopped.push('unsubscribe');
			};
		},
	} as unknown as FileObservationClient;
	const controller = new DocumentationCatalogController({
		client: fakeClient([catalog([document('README.md')])]),
		observationClient,
		projectId: 'project-a',
		scopeKey: '/project',
		setTimeoutFn: (_callback) => {
			timeoutId = 7;
			return 7;
		},
		clearTimeoutFn: (id) => {
			if (id === timeoutId) timeoutId = undefined;
		},
	});
	await controller.start();
	controller.handleWatchEvent({ kind: 'changed' });
	assert.equal(timeoutId, 7);
	controller.dispose();
	assert.equal(timeoutId, undefined);
	assert.deepEqual(stopped, ['unsubscribe', 'watch-1']);
});

// @covers documentation-sidebar-and-editor: Distinguishable failure states
test('refresh failure keeps the last good tree and recovers', async () => {
	const client = fakeClient([
		catalog([document('README.md')]),
		new Error('temporary failure'),
		catalog([document('README.md'), document('guide.md')]),
	]);
	const controller = new DocumentationCatalogController({
		client,
		projectId: 'project-a',
		scopeKey: '/project',
	});
	controller.refresh('immediate');
	await Promise.resolve();
	controller.refresh('fresh');
	await Promise.resolve();
	assert.equal(controller.snapshot.catalog?.documents.length, 1);
	assert.equal(controller.snapshot.error, 'temporary failure');
	controller.refresh('fresh');
	await Promise.resolve();
	assert.equal(controller.snapshot.catalog?.documents.length, 2);
	assert.equal(controller.snapshot.error, undefined);
	controller.dispose();
});

test('expansion and selection survive a catalog refresh', async () => {
	const controller = new DocumentationCatalogController({
		client: fakeClient([
			catalog([document('docs/guide.md')], {
				folders: [{ kind: 'folder', relativePath: 'docs', title: 'Docs' }],
			}),
			catalog([document('docs/guide.md'), document('docs/api.md')], {
				folders: [{ kind: 'folder', relativePath: 'docs', title: 'Docs' }],
			}),
		]),
		projectId: 'project-a',
		scopeKey: '/project',
		expandedFolderIds: ['docs'],
	});
	controller.refresh('immediate');
	await Promise.resolve();
	controller.select('docs/guide.md');
	controller.refresh('fresh');
	await Promise.resolve();
	assert.equal(controller.snapshot.selectedPath, 'docs/guide.md');
	assert.equal(controller.snapshot.expandedFolders.has('docs'), true);
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Indexing progress and cancellation in the pane header
test('stopping an in-flight build keeps the last good tree and drops the late response', async () => {
	let resolveSlow: ((value: DocumentationCatalog) => void) | undefined;
	let calls = 0;
	const client = {
		async catalog() {
			calls += 1;
			if (calls === 1) return catalog([document('README.md')]);
			return new Promise<DocumentationCatalog>((resolve) => {
				resolveSlow = resolve;
			});
		},
	} as unknown as DocumentationClient;
	const controller = new DocumentationCatalogController({
		client,
		projectId: 'project-a',
		scopeKey: '/project',
	});
	controller.refresh('immediate');
	await Promise.resolve();
	controller.refresh('fresh');
	assert.equal(controller.snapshot.loading, true);
	controller.stop();
	assert.equal(controller.snapshot.loading, false);
	assert.equal(controller.snapshot.catalog?.documents[0].relativePath, 'README.md');
	resolveSlow?.(catalog([document('late.md')]));
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(controller.snapshot.catalog?.documents[0].relativePath, 'README.md');
	assert.equal(controller.snapshot.loading, false);
	controller.dispose();
});

test('stopping the first build leaves an empty tree rather than an error', async () => {
	const client = {
		async catalog() {
			return new Promise<DocumentationCatalog>(() => {});
		},
	} as unknown as DocumentationClient;
	const controller = new DocumentationCatalogController({
		client,
		projectId: 'project-a',
		scopeKey: '/project',
	});
	controller.refresh('immediate');
	controller.stop();
	await Promise.resolve();
	assert.equal(controller.snapshot.catalog, undefined);
	assert.equal(controller.snapshot.error, undefined);
	assert.equal(controller.snapshot.loading, false);
	controller.dispose();
});

test('stop cancels a pending coalesced refresh but keeps the watch subscription', async () => {
	const timers: Array<{ id: number; callback: () => void }> = [];
	let nextId = 1;
	const stopped: string[] = [];
	let listener: ((event: FileWatchEvent) => void) | undefined;
	const observationClient = {
		async startWatch() {
			return { subscriptionId: 'watch-1', projectId: 'project-a', resource: '', cursor: 0 };
		},
		async readWatch() {
			return { subscriptionId: 'watch-1', cursor: 0, events: [], resyncRequired: false };
		},
		async stopWatch(id: string) {
			stopped.push(id);
		},
		async subscribeWatch(_handle: FileWatchHandle, next: (event: FileWatchEvent) => void) {
			listener = next;
			return () => {
				stopped.push('unsubscribe');
			};
		},
	} as unknown as FileObservationClient;
	const controller = new DocumentationCatalogController({
		client: fakeClient([
			catalog([document('README.md')]),
			catalog([document('README.md'), document('guide.md')]),
		]),
		observationClient,
		projectId: 'project-a',
		scopeKey: '/project',
		delayMs: 20,
		setTimeoutFn: (callback) => {
			const id = nextId++;
			timers.push({ id, callback });
			return id;
		},
		clearTimeoutFn: (id) => {
			const index = timers.findIndex((timer) => timer.id === id);
			if (index >= 0) timers.splice(index, 1);
		},
	});
	await controller.start();
	await Promise.resolve();
	controller.handleWatchEvent({ kind: 'changed' });
	assert.equal(timers.length, 1);
	controller.stop();
	assert.equal(timers.length, 0);
	assert.deepEqual(stopped, []);
	listener?.({ kind: 'changed' } as FileWatchEvent);
	assert.equal(timers.length, 1);
	timers[0]?.callback();
	await Promise.resolve();
	assert.equal(controller.snapshot.catalog?.documents.length, 2);
	controller.dispose();
});

function refreshCatalog(controller: DocumentationCatalogController): Promise<void> {
	return new Promise<void>((resolve) => {
		const unsubscribe = controller.subscribe(() => {
			if (controller.snapshot.loading) return;
			unsubscribe();
			resolve();
		});
		controller.refresh();
	});
}

// @covers documentation-sidebar-and-editor: Document catalog query
test('catalog pages follow empty-page cursors and merge documents by relative path', async () => {
	const shared = document('docs/guide.md');
	const other = document('docs/other.md', shared.title);
	const folder = { kind: 'folder' as const, relativePath: 'docs', title: 'Docs' };
	const client = fakeClient([
		catalog([], { partial: true, nextCursor: 'draft.txt' }),
		catalog([], { partial: true, nextCursor: 'notes.txt' }),
		catalog([shared], { folders: [folder], partial: true, nextCursor: shared.relativePath }),
		catalog([document(shared.relativePath, 'Changed title'), other], { folders: [folder] }),
	]);
	const controller = new DocumentationCatalogController({
		client,
		projectId: 'project-a',
		scopeKey: '/project',
	});

	await refreshCatalog(controller);

	assert.deepEqual(client.calls, [{}, { cursor: 'draft.txt' }, { cursor: 'notes.txt' }, { cursor: shared.relativePath }]);
	assert.deepEqual(controller.snapshot.catalog?.documents, [shared, other]);
	assert.deepEqual(controller.snapshot.catalog?.folders, [folder]);
	assert.equal(controller.snapshot.partial, false);
	controller.dispose();
});

// @covers documentation-sidebar-and-editor: Document catalog query
for (const partialReason of ['depth_limit', 'unreadable_directory'] as const) {
	test(`a prior ${partialReason} omission keeps the merged catalog partial after its last page`, async () => {
		const omission = partialReason === 'depth_limit'
			? { partialReason }
			: { partialReason: 'file_limit', skippedUnreadableDirectory: true };
		const client = fakeClient([
			catalog([document('first.md')], { ...omission, partial: true, nextCursor: 'first.md' }),
			catalog([document('last.md')]),
		]);
		const controller = new DocumentationCatalogController({ client, projectId: 'project-a', scopeKey: '/project' });

		await refreshCatalog(controller);

		assert.equal(controller.snapshot.partial, true);
		assert.equal(controller.snapshot.catalog?.partialReason, partialReason);
		assert.deepEqual(controller.snapshot.catalog?.documents.map((entry) => entry.relativePath), ['first.md', 'last.md']);
		controller.dispose();
	});
}

test('a cursor cycle stops paging and keeps the merged catalog partial', async () => {
	const client = fakeClient([
		catalog([], { partial: true, nextCursor: 'a' }),
		catalog([document('b.md')], { partial: true, nextCursor: 'b' }),
		catalog([document('b.md')], { partial: true, nextCursor: 'a' }),
	]);
	const controller = new DocumentationCatalogController({ client, projectId: 'project-a', scopeKey: '/project' });

	await refreshCatalog(controller);

	assert.equal(client.calls.length, 3);
	assert.equal(controller.snapshot.error, undefined);
	assert.equal(controller.snapshot.partial, true);
	assert.equal(controller.snapshot.catalog?.documents.length, 1);
	controller.dispose();
});

for (const moreAfterLastPage of [false, true]) {
	test(`the eighth page retains its completion state (more pages: ${moreAfterLastPage})`, async () => {
		const client = fakeClient(Array.from({ length: 8 }, (_, index) => {
			const path = `${index}.md`;
			const hasMore = index < 7 || moreAfterLastPage;
			return catalog([document(path)], hasMore ? { partial: true, nextCursor: path } : {});
		}));
		const controller = new DocumentationCatalogController({ client, projectId: 'project-a', scopeKey: '/project' });

		await refreshCatalog(controller);

		assert.equal(client.calls.length, 8);
		assert.equal(controller.snapshot.error, undefined);
		assert.equal(controller.snapshot.partial, moreAfterLastPage);
		assert.equal(controller.snapshot.catalog?.documents.length, 8);
		controller.dispose();
	});
}
