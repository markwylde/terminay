import type { MdxRuntimeClient } from '@terminay/client-core';

export interface LoadedLivePreview {
	readonly runtimeId: string;
	readonly source: string;
	readonly objectUrls: readonly string[];
}

export interface LoadLivePreviewOptions {
	readonly client: Pick<MdxRuntimeClient, 'compile' | 'resource' | 'dispose'>;
	readonly projectId: string;
	readonly path: string;
	readonly timeoutMs?: number;
	readonly createObjectURL?: (blob: Blob) => string;
	readonly revokeObjectURL?: (url: string) => void;
	readonly setTimeout?: (handler: () => void, ms: number) => unknown;
	readonly clearTimeout?: (id: unknown) => void;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const RESOURCE_CHUNK_BYTES = 1024 * 1024;

/**
 * Compile a document and materialize its imported resources as object URLs.
 * A failure part-way through owns its cleanup: the object URLs already made
 * are revoked and the server runtime is disposed, including one whose compile
 * finishes only after the client gave up waiting for it.
 */
export async function loadLivePreview(
	options: LoadLivePreviewOptions,
): Promise<LoadedLivePreview> {
	const { client, projectId } = options;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const createObjectURL =
		options.createObjectURL ?? ((blob: Blob) => URL.createObjectURL(blob));
	const revokeObjectURL =
		options.revokeObjectURL ?? ((url: string) => URL.revokeObjectURL(url));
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
	const objectUrls: string[] = [];
	try {
		let source = new TextDecoder().decode(result.code);
		for (const resource of result.resources) {
			const bytes = await readResource(
				client,
				projectId,
				result.runtimeId,
				resource.resourceId,
				resource.totalLength,
				within,
			);
			const copy = bytes.buffer.slice(
				bytes.byteOffset,
				bytes.byteOffset + bytes.byteLength,
			) as ArrayBuffer;
			const url = createObjectURL(new Blob([copy], { type: resource.mimeType }));
			objectUrls.push(url);
			source = source.replaceAll(
				`__terminay_resource_${resource.resourceId}__`,
				url,
			);
		}
		return { runtimeId: result.runtimeId, source, objectUrls };
	} catch (error) {
		for (const url of objectUrls) revokeObjectURL(url);
		await client.dispose(projectId, result.runtimeId).catch(() => {});
		throw error;
	}
}

async function readResource(
	client: Pick<MdxRuntimeClient, 'resource'>,
	projectId: string,
	runtimeId: string,
	resourceId: string,
	totalLength: number,
	within: <T>(value: Promise<T>, operation: string) => Promise<T>,
): Promise<Uint8Array> {
	const chunks: Uint8Array[] = [];
	let offset = 0;
	while (offset < totalLength) {
		const part = await within(
			client.resource(
				projectId,
				runtimeId,
				resourceId,
				offset,
				Math.min(RESOURCE_CHUNK_BYTES, totalLength - offset),
			),
			'MDX resource transfer',
		);
		if (
			part.offset !== offset ||
			part.totalLength !== totalLength ||
			part.bytes.byteLength === 0
		)
			throw new Error('MDX resource transfer is incomplete.');
		chunks.push(part.bytes);
		offset += part.bytes.byteLength;
	}
	const output = new Uint8Array(totalLength);
	let cursor = 0;
	for (const chunk of chunks) {
		output.set(chunk, cursor);
		cursor += chunk.byteLength;
	}
	return output;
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
