import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, createWriteStream, type WriteStream } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { openStream, request } from './http.js';

/**
 * Fetching a release asset onto the operator's disk.
 *
 * The archive is around 90 MB, so it is streamed to a partial file and hashed
 * by reading that file back rather than buffered in memory. A download that
 * fails while this process is running deletes its partial file: a truncated
 * archive that lingered would fail verification on the next attempt with a
 * message about a bad signature rather than a bad download.
 *
 * A partial file left by a killed process is resumed only when it is provably
 * the same build. Rolling channels publish every build under one asset name,
 * so the strong entity tag of the answer that began the partial file is kept
 * beside it and sent back in `If-Range`: a server whose asset has changed
 * answers with the whole new asset instead of its tail.
 */

const DOWNLOAD_DIRECTORY = '.downloads';
const MAX_ASSET_BYTES = 512 * 1024 * 1024;
const VALIDATOR_SUFFIX = '.etag';
const MAX_ENTITY_TAG_LENGTH = 256;
// RFC 9110 strong entity tag, limited to visible ASCII: a value read back
// from disk becomes a request header, so nothing else may pass.
const STRONG_ENTITY_TAG = /^"[\x21\x23-\x7e]*"$/u;
const CONTENT_RANGE = /^bytes (\d+)-(\d+)\/(\d+)$/u;

export interface DownloadedAsset {
	readonly path: string;
	readonly sha256: string;
	readonly bytes: number;
}

export async function hashFile(path: string): Promise<string> {
	const hash = createHash('sha256');
	await pipeline(createReadStream(path), hash);
	return hash.digest('hex');
}

async function sizeOf(path: string): Promise<number> {
	const info = await stat(path).catch(() => undefined);
	return info?.isFile() === true ? info.size : 0;
}

/** The value when it is a strong entity tag this client will replay, else undefined. */
export function strongEntityTag(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	if (value.length > MAX_ENTITY_TAG_LENGTH) return undefined;
	return STRONG_ENTITY_TAG.test(value) ? value : undefined;
}

interface ContentRange {
	readonly start: number;
	readonly end: number;
	readonly total: number;
}

function parseContentRange(value: unknown): ContentRange | undefined {
	if (typeof value !== 'string') return undefined;
	const match = CONTENT_RANGE.exec(value);
	if (match === null) return undefined;
	const [start, end, total] = match.slice(1).map(Number) as [
		number,
		number,
		number,
	];
	if (![start, end, total].every(Number.isSafeInteger)) return undefined;
	if (start > end || end >= total) return undefined;
	return { start, end, total };
}

/**
 * Passes at most `limit` bytes. Headers can be absent or lie, so the cap is
 * enforced on the bytes themselves while they stream to disk.
 */
function capped(url: string, limit: number): Transform {
	let seen = 0;
	return new Transform({
		transform(chunk: Buffer, _encoding, done) {
			seen += chunk.length;
			if (seen > limit)
				done(new Error(`${url} sent more than the ${limit} bytes expected`));
			else done(null, chunk);
		},
	});
}

async function discardPartial(target: string, validator: string) {
	// The validator goes first: a partial file without one is never resumed,
	// whereas a validator left beside other bytes would vouch for them.
	try {
		await rm(validator, { force: true });
	} finally {
		await rm(target, { force: true });
	}
}

async function recordedTag(validator: string): Promise<string | undefined> {
	// The tag is short; a larger file is not one this client wrote.
	if ((await sizeOf(validator)) > MAX_ENTITY_TAG_LENGTH) return undefined;
	const recorded = await readFile(validator, 'utf8').catch(() => undefined);
	return strongEntityTag(recorded);
}

async function fetchInto(
	url: string,
	target: string,
	validator: string,
	mayRestart: boolean,
): Promise<number | undefined> {
	const existing = await sizeOf(target);
	const tag = existing > 0 ? await recordedTag(validator) : undefined;
	// Nothing proves which build an untagged partial file came from.
	if (tag === undefined) await discardPartial(target, validator);
	const resumeFrom = tag === undefined ? 0 : existing;
	const response = await openStream(
		url,
		'*/*',
		undefined,
		tag === undefined
			? undefined
			: { range: `bytes=${resumeFrom}-`, 'if-range': tag },
	);
	// The socket can fail while the file system work below is awaited, before
	// a pipeline listens: the error must reject this download, not crash the
	// process past every cleanup.
	response.on('error', () => undefined);
	let sink: WriteStream | undefined;
	try {
		return await receive(response);
	} catch (error) {
		response.destroy();
		sink?.destroy();
		throw error;
	}

	async function receive(
		response: IncomingMessage,
	): Promise<number | undefined> {
		const status = response.statusCode ?? 0;

		if (status === 416 && resumeFrom > 0 && mayRestart) {
			// The partial file already reaches the asset's end, or past it: start
			// over once rather than fail the operator's command.
			response.destroy();
			await discardPartial(target, validator);
			return fetchInto(url, target, validator, false);
		}

		if (status === 206) {
			const range = parseContentRange(response.headers['content-range']);
			const answeredTag = response.headers.etag;
			const problem =
				resumeFrom === 0
					? 'answered a whole-asset request with a partial range'
					: range === undefined
						? 'answered a resumed request without a usable Content-Range'
						: range.start !== resumeFrom || range.end + 1 !== range.total
							? `answered bytes ${range.start}-${range.end}/${range.total} for a request from byte ${resumeFrom}`
							: answeredTag !== undefined && answeredTag !== tag
								? 'answered a resumed request for a different build'
								: range.total > MAX_ASSET_BYTES
									? `offered an asset larger than the ${MAX_ASSET_BYTES}-byte limit`
									: undefined;
			if (problem !== undefined || range === undefined) {
				response.resume();
				throw new Error(`downloading ${url} failed: the server ${problem}`);
			}
			await pipeline(
				response,
				capped(url, range.end + 1 - range.start),
				createWriteStream(target, { flags: 'a' }),
			);
			return range.total;
		}

		if (status !== 200) {
			response.resume();
			throw new Error(`downloading ${url} failed with status ${status}`);
		}

		// A whole asset, whether or not a range was asked for.
		const lengthHeader = response.headers['content-length'];
		const declared =
			lengthHeader === undefined ? undefined : Number(lengthHeader);
		if (
			declared !== undefined &&
			Number.isFinite(declared) &&
			declared > MAX_ASSET_BYTES
		) {
			response.resume();
			throw new Error(
				`refusing to download ${url}: it is larger than the ${MAX_ASSET_BYTES}-byte limit`,
			);
		}
		// Order matters across a crash: the old validator goes, then the old bytes,
		// and only then is the new build's tag recorded, so a validator on disk
		// always describes the bytes beside it.
		await rm(validator, { force: true });
		sink = createWriteStream(target, { flags: 'w', mode: 0o600 });
		await once(sink, 'open');
		const fresh = strongEntityTag(response.headers.etag);
		if (fresh !== undefined)
			await writeFile(validator, fresh, { flag: 'w', mode: 0o600 });
		const limit =
			declared !== undefined && Number.isSafeInteger(declared) && declared >= 0
				? declared
				: MAX_ASSET_BYTES;
		await pipeline(response, capped(url, limit), sink);
		return declared !== undefined && Number.isSafeInteger(declared)
			? declared
			: undefined;
	}
}

export async function downloadAsset(
	url: string,
	prefix: string,
	name = basename(new URL(url).pathname),
): Promise<DownloadedAsset> {
	const directory = join(prefix, DOWNLOAD_DIRECTORY);
	await mkdir(directory, { recursive: true, mode: 0o700 });
	const target = join(directory, `${name}.part`);
	const validator = `${target}${VALIDATOR_SUFFIX}`;
	try {
		const expected = await fetchInto(url, target, validator, true);
		const bytes = await sizeOf(target);
		if (bytes === 0)
			throw new Error(`downloading ${url} produced an empty file`);
		if (bytes > MAX_ASSET_BYTES)
			throw new Error(
				`${url} is larger than the ${MAX_ASSET_BYTES}-byte limit`,
			);
		if (expected !== undefined && bytes !== expected)
			throw new Error(
				`downloading ${url} produced ${bytes} bytes where ${expected} were expected`,
			);
		return Object.freeze({
			path: target,
			sha256: await hashFile(target),
			bytes,
		});
	} catch (error) {
		// The download's own failure is the one the operator needs to see.
		await discardPartial(target, validator).catch(() => undefined);
		throw error;
	}
}

/** Sidecars are tiny, so they are read into memory rather than staged. */
export async function downloadText(url: string): Promise<string> {
	const response = await request(url, '*/*');
	if (response.status !== 200)
		throw new Error(`downloading ${url} failed with status ${response.status}`);
	return response.body;
}

export async function downloadBytes(url: string): Promise<Buffer> {
	const response = await openStream(url, '*/*');
	const status = response.statusCode ?? 0;
	if (status !== 200) {
		response.resume();
		throw new Error(`downloading ${url} failed with status ${status}`);
	}
	const chunks: Buffer[] = [];
	let total = 0;
	for await (const chunk of response) {
		total += (chunk as Buffer).length;
		if (total > 64 * 1024) {
			response.destroy();
			throw new Error(`${url} is unexpectedly large for a signature`);
		}
		chunks.push(chunk as Buffer);
	}
	return Buffer.concat(chunks);
}

export async function discardDownloads(prefix: string): Promise<void> {
	await rm(join(prefix, DOWNLOAD_DIRECTORY), { recursive: true, force: true });
}
