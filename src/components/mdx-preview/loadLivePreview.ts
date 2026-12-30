import type { MdxRuntimeClient } from '@terminay/client-core';
import type { PreviewResource } from './previewRuntime.ts';

export interface LoadedLivePreview {
	readonly runtimeId: string;
	readonly code: Uint8Array;
	readonly resources: readonly PreviewResource[];
}

export interface LoadLivePreviewOptions {
	readonly client: Pick<MdxRuntimeClient, 'compile' | 'resource' | 'dispose'>;
	readonly projectId: string;
	readonly path: string;
	readonly timeoutMs?: number;
	readonly setTimeout?: (handler: () => void, ms: number) => unknown;
	readonly clearTimeout?: (id: unknown) => void;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const RESOURCE_CHUNK_BYTES = 1024 * 1024;

/** Compile and read authorized assets for the sandbox bootstrap. A partial
 * failure disposes the server runtime, including a compile that arrives late.
 */
export async function loadLivePreview(
	options: LoadLivePreviewOptions,
): Promise<LoadedLivePreview> {
	const { client, projectId } = options;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const within = <T>(value: Promise<T>, operation: string) =>
		withTimeout(value, timeoutMs, operation, options);
	const compiling = client.compile(projectId, options.path);
	let result: Awaited<typeof compiling>;
	try {
		result = await within(compiling, 'MDX compilation');
	} catch (error) {
		// A compile the client stopped waiting for still creates a runtime on
		// the server when it finishes; release it then.
		void compiling.then(
			(late) => client.dispose(projectId, late.runtimeId).catch(() => {}),
			() => {},
		);
		throw error;
	}
	const resources: PreviewResource[] = [];
	try {
		for (const resource of result.resources) {
			const blob = await readResource(
				client,
				projectId,
				result.runtimeId,
				resource,
				within,
			);
			resources.push({ resourceId: resource.resourceId, blob });
		}
		return { runtimeId: result.runtimeId, code: result.code, resources };
	} catch (error) {
		await client.dispose(projectId, result.runtimeId).catch(() => {});
		throw error;
	}
}

async function readResource(
	client: Pick<MdxRuntimeClient, 'resource'>,
	projectId: string,
	runtimeId: string,
	resource: { resourceId: string; totalLength: number; mimeType: string },
	within: <T>(value: Promise<T>, operation: string) => Promise<T>,
): Promise<Blob> {
	const { resourceId, totalLength, mimeType } = resource;
	if (!Number.isSafeInteger(totalLength) || totalLength < 0)
		throw new Error('MDX resource transfer is incomplete.');
	const chunks: BlobPart[] = [];
	let offset = 0;
	while (offset < totalLength) {
		const length = Math.min(RESOURCE_CHUNK_BYTES, totalLength - offset);
		const part = await within(
			client.resource(projectId, runtimeId, resourceId, offset, length),
			'MDX resource transfer',
		);
		if (
			part.offset !== offset ||
			part.totalLength !== totalLength ||
			part.bytes.byteLength === 0 ||
			part.bytes.byteLength > length
		)
			throw new Error('MDX resource transfer is incomplete.');
		chunks.push(part.bytes.slice());
		offset += part.bytes.byteLength;
	}
	// Asset MIME types are plain type/subtype values. They also become part of
	// the font data URLs substituted into the compiled bundle.
	const type = /^[\w.+-]+\/[\w.+-]+$/u.test(mimeType)
		? mimeType
		: 'application/octet-stream';
	return new Blob(chunks, { type });
}

function withTimeout<T>(
	value: Promise<T>,
	timeoutMs: number,
	operation: string,
	timers: Pick<LoadLivePreviewOptions, 'setTimeout' | 'clearTimeout'>,
): Promise<T> {
	const set =
		timers.setTimeout ??
		((handler: () => void, ms: number) => globalThis.setTimeout(handler, ms));
	const clear =
		timers.clearTimeout ??
		((id: unknown) =>
			globalThis.clearTimeout(id as ReturnType<typeof globalThis.setTimeout>));
	return new Promise<T>((resolve, reject) => {
		const timeout = set(
			() => reject(new Error(`${operation} timed out.`)),
			timeoutMs,
		);
		void value.then(
			(result) => {
				clear(timeout);
				resolve(result);
			},
			(error: unknown) => {
				clear(timeout);
				reject(error);
			},
		);
	});
}
