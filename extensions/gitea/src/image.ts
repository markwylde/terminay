import type { ForgeImage } from '@terminay/extension-api';

/** The largest image Terminay accepts (ADR-0176). */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** A response an image fetch can read: a body stream, or its whole bytes. */
export interface ImageResponse {
	readonly status: number;
	readonly ok: boolean;
	readonly headers?: { get(name: string): string | null };
	readonly body?: ReadableStream<Uint8Array> | null;
	arrayBuffer?(): Promise<ArrayBuffer>;
}

/** The raster type the bytes begin with; SVG and anything else is refused. */
export function sniffImage(
	bytes: Uint8Array,
): ForgeImage['mediaType'] | undefined {
	const starts = (prefix: readonly number[], at = 0) =>
		bytes.length >= at + prefix.length &&
		prefix.every((byte, index) => bytes[at + index] === byte);
	if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
		return 'image/png';
	if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
	if (
		starts([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
		starts([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
	)
		return 'image/gif';
	if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8))
		return 'image/webp';
	return undefined;
}

/** Reads at most `MAX_IMAGE_BYTES`, refusing a larger body without reading it all. */
export async function readImage(response: ImageResponse): Promise<ForgeImage> {
	const declared = Number(
		response.headers?.get('content-length') ?? Number.NaN,
	);
	if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES)
		throw new Error('the image is larger than 4 MiB');
	let bytes: Uint8Array;
	if (response.body) {
		const reader = response.body.getReader();
		const chunks: Uint8Array[] = [];
		let size = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_IMAGE_BYTES) {
				await reader.cancel().catch(() => undefined);
				throw new Error('the image is larger than 4 MiB');
			}
			chunks.push(value);
		}
		bytes = new Uint8Array(size);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.byteLength;
		}
	} else if (response.arrayBuffer) {
		bytes = new Uint8Array(await response.arrayBuffer());
		if (bytes.byteLength > MAX_IMAGE_BYTES)
			throw new Error('the image is larger than 4 MiB');
	} else throw new Error('the image could not be read');
	const mediaType = sniffImage(bytes);
	if (mediaType === undefined)
		throw new Error('the image is not a PNG, JPEG, GIF or WebP');
	return { mediaType, bytes };
}

/** Whether a URL's path is one of the given repository or forge attachment paths. */
export function isAttachmentPath(
	url: string,
	origin: string,
	prefixes: readonly string[],
): boolean {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return false;
	}
	if (
		parsed.origin !== origin ||
		parsed.username !== '' ||
		parsed.password !== ''
	)
		return false;
	const path = parsed.pathname.toLowerCase();
	if (
		path
			.split('/')
			.some((part) => part === '..' || part === '.' || part === '%2e%2e')
	)
		return false;
	return prefixes.some(
		(prefix) =>
			path.startsWith(prefix.toLowerCase()) && path.length > prefix.length,
	);
}
