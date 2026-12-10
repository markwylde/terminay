import assert from 'node:assert/strict';
import test from 'node:test';
import { loadLivePreview } from './loadLivePreview.ts';

const encoder = new TextEncoder();

function fakeClient({
	compile,
	resource,
}: {
	compile?: () => Promise<unknown>;
	resource?: (resourceId: string, offset: number, length: number) => Promise<unknown>;
} = {}) {
	const disposed: string[] = [];
	const client = {
		compile:
			compile ??
			(async () => ({
				runtimeId: 'runtime-1',
				revision: 'r1',
				entryResourceId: 'entry',
				entryPath: 'page.mdx',
				dependencies: [],
				resources: [
					{ resourceId: 'img', mimeType: 'image/png', totalLength: 3 },
					{ resourceId: 'css', mimeType: 'text/css', totalLength: 2 },
				],
				code: encoder.encode('use(__terminay_resource_img__, __terminay_resource_css__)'),
			})),
		resource:
			resource ??
			(async (_projectId: string, runtimeId: string, resourceId: string, offset: number, length: number) => ({
				runtimeId,
				resourceId,
				offset,
				totalLength: resourceId === 'img' ? 3 : 2,
				mimeType: 'application/octet-stream',
				bytes: new Uint8Array(length).fill(1),
			})),
		async dispose(_projectId: string, runtimeId: string) {
			disposed.push(runtimeId);
		},
	};
	return { client: client as never, disposed };
}

function urls() {
	let next = 0;
	const live = new Set<string>();
	return {
		live,
		createObjectURL: () => {
			const url = `blob:test/${next++}`;
			live.add(url);
			return url;
		},
		revokeObjectURL: (url: string) => {
			live.delete(url);
		},
	};
}

test('a loaded preview substitutes every resource with its object URL', async () => {
	const { client, disposed } = fakeClient();
	const objectUrls = urls();
	const loaded = await loadLivePreview({ client, projectId: 'p', path: 'page.mdx', ...objectUrls });
	assert.equal(loaded.runtimeId, 'runtime-1');
	assert.equal(loaded.source, 'use(blob:test/0, blob:test/1)');
	assert.deepEqual(loaded.objectUrls, ['blob:test/0', 'blob:test/1']);
	assert.deepEqual(disposed, []);
});

test('a resource failure revokes the URLs made so far and disposes the runtime', async () => {
	const { client, disposed } = fakeClient({
		resource: async (...args: unknown[]) => {
			const resourceId = args[2] as string;
			if (resourceId === 'css') throw new Error('transfer failed');
			return {
				runtimeId: 'runtime-1',
				resourceId,
				offset: 0,
				totalLength: 3,
				mimeType: 'image/png',
				bytes: new Uint8Array(3),
			};
		},
	});
	const objectUrls = urls();
	await assert.rejects(
		loadLivePreview({ client, projectId: 'p', path: 'page.mdx', ...objectUrls }),
		/transfer failed/u,
	);
	assert.equal(objectUrls.live.size, 0, 'no object URL outlives the failure');
	assert.deepEqual(disposed, ['runtime-1']);
});

test('a compile that finishes after the client timed out is disposed when it arrives', async () => {
	let finish!: (value: unknown) => void;
	const { client, disposed } = fakeClient({
		compile: () => new Promise((resolve) => {
			finish = resolve;
		}),
	});
	await assert.rejects(
		loadLivePreview({ client, projectId: 'p', path: 'page.mdx', timeoutMs: 5 }),
		/MDX compilation timed out/u,
	);
	assert.deepEqual(disposed, []);
	finish({ runtimeId: 'late-runtime', resources: [], code: new Uint8Array() });
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(disposed, ['late-runtime']);
});

test('a refused compile disposes nothing', async () => {
	const { client, disposed } = fakeClient({
		compile: async () => {
			throw new Error('forbidden');
		},
	});
	await assert.rejects(
		loadLivePreview({ client, projectId: 'p', path: 'page.mdx' }),
		/forbidden/u,
	);
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(disposed, []);
});
