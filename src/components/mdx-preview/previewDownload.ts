export const PREVIEW_DOWNLOAD_LIMITS = Object.freeze({
	maxBytes: 16 * 1024 * 1024,
	maxFilename: 128,
});

export function sanitizePreviewFilename(value: string): string {
	const result = [...value]
		.map((character) => {
			const code = character.codePointAt(0) ?? 0;
			return code < 0x20 || /[\\/:*?"<>|]/u.test(character) ? '_' : character;
		})
		.join('')
		.trim()
		.slice(0, PREVIEW_DOWNLOAD_LIMITS.maxFilename);
	return result.length > 0 ? result : 'download';
}

export function assertPreviewDownloadSize(byteLength: number): void {
	if (
		!Number.isSafeInteger(byteLength) ||
		byteLength < 1 ||
		byteLength > PREVIEW_DOWNLOAD_LIMITS.maxBytes
	)
		throw new Error('Preview downloads are limited to 16 MiB.');
}

export interface PreviewDownloadRequest {
	readonly bytes: Uint8Array;
	readonly filename: string;
	readonly mimeType: string;
}

export async function completePreviewDownload(
	request: PreviewDownloadRequest,
	save: (input: {
		readonly bytes: Uint8Array;
		readonly filename: string;
		readonly mimeType: string;
	}) => Promise<'saved' | 'cancelled'>,
	signal?: AbortSignal,
): Promise<'saved' | 'cancelled'> {
	if (signal?.aborted) return 'cancelled';
	assertPreviewDownloadSize(request.bytes.byteLength);
	const filename = sanitizePreviewFilename(request.filename);
	const result = await save({
		bytes: request.bytes,
		filename,
		mimeType: request.mimeType || 'application/octet-stream',
	});
	if (signal?.aborted) return 'cancelled';
	return result;
}

export interface FetchedPreviewDownload {
	readonly bytes: Uint8Array;
	readonly filename: string;
	readonly mimeType: string;
}

/**
 * Fetches a download a preview asked for. The request runs in Terminay's own
 * renderer, so it is anonymous: no cookies, HTTP authentication or referrer
 * (ADR-0197).
 */
export async function fetchPreviewDownload(
	url: string,
	requestedFilename?: string,
	signal?: AbortSignal,
	fetcher: typeof fetch = fetch,
): Promise<FetchedPreviewDownload> {
	const response = await fetcher(url, {
		credentials: 'omit',
		referrerPolicy: 'no-referrer',
		signal,
	});
	if (!response.ok)
		throw new Error(`The download request failed (${response.status}).`);
	const contentLength = Number(response.headers.get('content-length'));
	if (
		Number.isFinite(contentLength) &&
		contentLength > PREVIEW_DOWNLOAD_LIMITS.maxBytes
	)
		throw new Error('Preview downloads are limited to 16 MiB.');
	const bytes = await readBounded(response, PREVIEW_DOWNLOAD_LIMITS.maxBytes);
	if (bytes.byteLength === 0) throw new Error('The download was empty.');
	if (signal?.aborted) throw new Error('The download was cancelled.');
	return {
		bytes,
		filename:
			requestedFilename ||
			filenameFromDisposition(response.headers.get('content-disposition')) ||
			filenameFromUrl(url),
		mimeType:
			response.headers.get('content-type')?.split(';')[0]?.trim() ||
			'application/octet-stream',
	};
}

/** Reads a body, stopping as soon as it passes the limit. */
async function readBounded(
	response: Response,
	maxBytes: number,
): Promise<Uint8Array> {
	const tooLarge = () => new Error('Preview downloads are limited to 16 MiB.');
	if (response.body === null) return new Uint8Array();
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > maxBytes) {
			await reader.cancel().catch(() => undefined);
			throw tooLarge();
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

function filenameFromDisposition(value: string | null): string | undefined {
	if (value === null) return undefined;
	const encoded = value.match(/filename\*=(?:UTF-8'[^']*')?([^;]+)/iu)?.[1];
	if (encoded) {
		try {
			return decodeURIComponent(encoded.trim().replace(/"/gu, ''));
		} catch {
			// A malformed encoded name falls back to the plain one.
		}
	}
	const plain = value.match(/filename="?([^;"]+)"?/iu)?.[1]?.trim();
	return plain || undefined;
}

function filenameFromUrl(value: string): string {
	try {
		const name = new URL(value).pathname.split('/').filter(Boolean).pop();
		return name && name.length <= PREVIEW_DOWNLOAD_LIMITS.maxFilename
			? name
			: 'download';
	} catch {
		return 'download';
	}
}
