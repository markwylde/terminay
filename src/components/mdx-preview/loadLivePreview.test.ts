import assert from 'node:assert/strict';
import test from 'node:test';
import { loadLivePreview } from './loadLivePreview.ts';

const encoder = new TextEncoder();

function fakeClient({
	compile,
	resource,
}: {
	compile?: () => Promise<unknown>;
	resource?: (
		projectId: string,
		runtimeId: string,
		resourceId: string,
		offset: number,
		length: number,
	) => Promise<unknown>;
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
				code: encoder.encode(
					'use(__terminay_resource_img__, __terminay_resource_css__)',
				),
			})),
		resource:
			resource ??
			(async (
				_projectId: string,
				runtimeId: string,
				resourceId: string,
				offset: number,
			) => ({
				runtimeId,
				resourceId,
				offset,
				totalLength: resourceId === 'img' ? 3 : 2,
				mimeType: 'application/octet-stream',
				bytes: Uint8Array.of(offset + 1),
			})),
		async dispose(_projectId: string, runtimeId: string) {
			disposed.push(runtimeId);
		},
	};
	return { client: client as never, disposed };
}

test('the loaded preview carries the unchanged bundle and authorized resource bytes', async () => {
	const { client, disposed } = fakeClient();
	const loaded = await loadLivePreview({
		client,
		projectId: 'p',
		path: 'page.mdx',
	});
	assert.equal(loaded.runtimeId, 'runtime-1');
	assert.equal(
		new TextDecoder().decode(loaded.code),
		'use(__terminay_resource_img__, __terminay_resource_css__)',
	);
	const resources = await Promise.all(
		loaded.resources.map(async ({ resourceId, blob }) => ({
			resourceId,
			type: blob.type,
			bytes: [...new Uint8Array(await blob.arrayBuffer())],
		})),
	);
	assert.deepEqual(resources, [
		{ resourceId: 'img', type: 'image/png', bytes: [1, 2, 3] },
		{ resourceId: 'css', type: 'text/css', bytes: [1, 2] },
	]);
	assert.deepEqual(disposed, []);
});

test('a failed resource transfer disposes the server runtime', async () => {
	const { client, disposed } = fakeClient({
		resource: async (_projectId, runtimeId, resourceId) => {
			if (resourceId === 'css') throw new Error('transfer failed');
			return {
				runtimeId,
				resourceId,
				offset: 0,
				totalLength: 3,
				mimeType: 'image/png',
				bytes: new Uint8Array(3),
			};
		},
	});
	await assert.rejects(
		loadLivePreview({ client, projectId: 'p', path: 'page.mdx' }),
		/transfer failed/u,
	);
	assert.deepEqual(disposed, ['runtime-1']);
});

test('an oversized chunk rejects the preview and disposes its runtime', async () => {
	const { client, disposed } = fakeClient({
		resource: async (_projectId, runtimeId, resourceId, offset, length) => ({
			runtimeId,
			resourceId,
			offset,
			totalLength: 3,
			bytes: new Uint8Array(length + 1),
		}),
	});
	await assert.rejects(
		loadLivePreview({ client, projectId: 'p', path: 'page.mdx' }),
		/MDX resource transfer is incomplete/u,
	);
	assert.deepEqual(disposed, ['runtime-1']);
});

test('a compile that finishes after the client timed out is disposed when it arrives', async () => {
	let finish!: (value: unknown) => void;
	const { client, disposed } = fakeClient({
		compile: () =>
			new Promise((resolve) => {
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
