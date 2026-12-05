import type { ForgeItemReference, ForgeValidation } from './forge.js';
import { isSafeHttpsUrl } from './worktree.js';

/**
 * Images an item's body or comments refer to (ADR-0176). A source fetches
 * them with its own credential; Terminay asks only for credential-free HTTPS
 * URLs on the item's origin that the item refers to, and accepts only bounded
 * raster images.
 */

export type ForgeImageMediaType =
	| 'image/png'
	| 'image/jpeg'
	| 'image/gif'
	| 'image/webp';

export interface ForgeImage {
	mediaType: ForgeImageMediaType;
	bytes: Uint8Array;
}

/** The largest image Terminay accepts from a source. */
export const FORGE_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

const SIGNATURES: Readonly<
	Record<ForgeImageMediaType, (bytes: Uint8Array) => boolean>
> = {
	'image/png': (bytes) =>
		startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
	'image/jpeg': (bytes) => startsWith(bytes, [0xff, 0xd8, 0xff]),
	'image/gif': (bytes) =>
		startsWith(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
		startsWith(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
	'image/webp': (bytes) =>
		startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
		startsWith(bytes.subarray(8), [0x57, 0x45, 0x42, 0x50]),
};

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
	if (bytes.length < prefix.length) return false;
	return prefix.every((byte, index) => bytes[index] === byte);
}

export function isForgeImageMediaType(
	value: unknown,
): value is ForgeImageMediaType {
	return typeof value === 'string' && Object.hasOwn(SIGNATURES, value);
}

/** The media type a source's `Content-Type` names, without parameters, if it is one Terminay accepts. */
export function forgeImageMediaType(
	contentType: string | null | undefined,
): ForgeImageMediaType | undefined {
	const value = (contentType ?? '').split(';')[0]?.trim().toLowerCase();
	return isForgeImageMediaType(value) ? value : undefined;
}

/** A URL Terminay may ask a source for: credential-free HTTPS on the item's origin. */
export function validateForgeImageRequest(
	reference: ForgeItemReference,
	url: unknown,
): ForgeValidation<string> {
	if (!isSafeHttpsUrl(url))
		return {
			ok: false,
			reason: 'image URL must be a credential-free HTTPS URL',
		};
	const parsed = new URL(url);
	if (parsed.origin !== reference.origin)
		return { ok: false, reason: 'image URL is not on the item origin' };
	return { ok: true, value: parsed.href };
}

/** One image answer: a known raster type, its signature, at most 4 MiB. */
export function validateForgeImage(
	value: unknown,
): ForgeValidation<ForgeImage> {
	if (typeof value !== 'object' || value === null)
		return { ok: false, reason: 'image must be an object' };
	const record = value as Record<string, unknown>;
	if (!isForgeImageMediaType(record.mediaType))
		return { ok: false, reason: 'image media type is not accepted' };
	if (!(record.bytes instanceof Uint8Array))
		return { ok: false, reason: 'image bytes must be a Uint8Array' };
	const bytes = record.bytes;
	if (bytes.byteLength === 0 || bytes.byteLength > FORGE_IMAGE_MAX_BYTES)
		return { ok: false, reason: 'image is empty or larger than 4 MiB' };
	if (!SIGNATURES[record.mediaType](bytes))
		return { ok: false, reason: 'image bytes do not match the media type' };
	return { ok: true, value: { mediaType: record.mediaType, bytes } };
}

/** The repository's web URL, which relative links and images in an item resolve against. */
export function forgeRepositoryUrl(
	reference: Pick<ForgeItemReference, 'origin' | 'owner' | 'name'>,
): string {
	return `${reference.origin}/${encodeURIComponent(reference.owner)}/${encodeURIComponent(reference.name)}/`;
}

/**
 * Resolves a link or image target written in an item against its
 * repository. Returns a credential-free HTTPS URL, or undefined for anything
 * else (`javascript:`, `data:`, `http:`, malformed).
 */
export function resolveForgeUrl(
	reference: Pick<ForgeItemReference, 'origin' | 'owner' | 'name'>,
	target: string,
): string | undefined {
	const trimmed = target.trim();
	if (trimmed.length === 0) return undefined;
	let url: URL;
	try {
		url = new URL(trimmed, forgeRepositoryUrl(reference));
	} catch {
		return undefined;
	}
	return isSafeHttpsUrl(url.href) ? url.href : undefined;
}

/** A form two spellings of one URL share, so that `%5B` and `[` compare equal. */
export function canonicalForgeUrl(url: string): string {
	let href: string;
	try {
		href = new URL(url).href;
	} catch {
		return url;
	}
	try {
		return decodeURI(href);
	} catch {
		return href;
	}
}

const ENTITIES: Readonly<Record<string, string>> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
};

/** Decodes the HTML character references that can appear in an attribute or link target. */
export function decodeForgeEntities(text: string): string {
	return text.replace(
		/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]+);/giu,
		(match, name: string) => {
			if (name.startsWith('#x') || name.startsWith('#X'))
				return codePoint(Number.parseInt(name.slice(2), 16), match);
			if (name.startsWith('#'))
				return codePoint(Number.parseInt(name.slice(1), 10), match);
			return ENTITIES[name.toLowerCase()] ?? match;
		},
	);
}

function codePoint(value: number, fallback: string): string {
	try {
		return value > 0 ? String.fromCodePoint(value) : fallback;
	} catch {
		return fallback;
	}
}

const SRC_ATTRIBUTE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/giu;
// Lookaheads consume nothing, so a target that runs into the next `](` does
// not hide it: `![a](x)![b](y)` yields both.
const INLINE_TARGET = /\]\(\s*(?=<([^<>\n]*)>|(\S+))/gu;
// Anywhere on a line, so definitions in block quotes and list items count.
const DEFINITION = /\[[^\]\n]+\]:\s*(?=<([^<>\n]*)>|(\S+))/gu;

/**
 * Every URL an item's text could make Terminay show: `src` attribute values,
 * inline link and image targets, and link reference definitions, each
 * resolved against the repository and in canonical form. This is a superset
 * of what a Markdown renderer requests, found without parsing Markdown, so
 * the server can check an image request against the item without trusting
 * the client.
 */
export function forgeReferencedUrls(
	reference: Pick<ForgeItemReference, 'origin' | 'owner' | 'name'>,
	texts: readonly string[],
): Set<string> {
	const found = new Set<string>();
	const add = (raw: string | undefined) => {
		if (raw === undefined) return;
		for (const spelling of new Set([
			raw,
			raw.replace(/\\([!-/:-@[-`{-~])/gu, '$1'),
		])) {
			const resolved = resolveForgeUrl(
				reference,
				decodeForgeEntities(spelling),
			);
			if (resolved !== undefined) found.add(canonicalForgeUrl(resolved));
		}
	};
	for (const text of texts) {
		for (const match of text.matchAll(SRC_ATTRIBUTE))
			add(match[1] ?? match[2] ?? match[3]);
		for (const match of text.matchAll(DEFINITION)) add(match[1] ?? match[2]);
		for (const match of text.matchAll(INLINE_TARGET)) {
			if (match[1] !== undefined) {
				add(match[1]);
				continue;
			}
			// A destination may hold balanced parentheses, so every prefix ending
			// before a `)` is a candidate, as is the whole run.
			const run = match[2] as string;
			add(run);
			for (
				let index = run.indexOf(')');
				index >= 0;
				index = run.indexOf(')', index + 1)
			)
				add(run.slice(0, index));
		}
	}
	return found;
}
