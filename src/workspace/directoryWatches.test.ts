import assert from 'node:assert/strict';
import test from 'node:test';
import type { FileWatchEvent, FileWatchHandle } from '@terminay/client-core';
import { createDirectoryWatches } from './directoryWatches.ts';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test('a replaced directory whose reopen found it gone is watched once it is named again', async () => {
	const missing = new Set<string>();
	const listeners = new Map<string, (event: FileWatchEvent) => void>();
	const started: string[] = [];
	const watching: string[] = [];
	let next = 0;
	const watches = createDirectoryWatches({
		client: {
			async startWatch(projectId, resource) {
				started.push(resource);
				if (missing.has(resource)) throw new Error('path_missing');
				next += 1;
				return { subscriptionId: `s${next}`, projectId, resource, cursor: 0 };
			},
			async stopWatch() {},
			async subscribeWatch(handle: FileWatchHandle, onEvent) {
				listeners.set(handle.resource, onEvent);
				return () => undefined;
			},
		},
		projectId: 'p',
		resourceFor: (path) => path,
		onChange: () => undefined,
		onWatching: (path) => watching.push(path),
		onUnavailable: () => undefined,
	});
	let sequence = 0;
	const nameInRoot = (resource: string) => {
		sequence += 1;
		listeners.get('')?.({
			projectId: 'p',
			resource,
			kind: 'changed',
			sequence,
		});
	};

	watches.sync(['', 'replaced']);
	await flush();
	assert.deepEqual(watching, ['', 'replaced']);

	// Deleted: the reopen lands while it is still gone.
	missing.add('replaced');
	nameInRoot('replaced');
	await flush();
	assert.equal(watching.length, 2);

	// Made again: the root names it once more and it is watched.
	missing.delete('replaced');
	nameInRoot('replaced');
	await flush();
	assert.deepEqual(watching, ['', 'replaced', 'replaced']);
	assert.deepEqual(started, ['', 'replaced', 'replaced', 'replaced']);
	watches.dispose();
});
