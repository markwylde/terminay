/**
 * The Import & Export bundle file: a versioned JSON document of portable items.
 * It carries no server id, item id, revision, or vault secret, and references
 * between items travel by name (ADR-0111). A bundle is validated in full
 * before anything from it is shown.
 */

import type { ColumnSnapshot, KindSnapshot } from './kinds.ts';
import { referencesOf, validatePortable } from './kinds.ts';
import {
	ITEM_KINDS,
	isItemReference,
	isRecord,
	itemKey,
	type ItemKind,
	type PortableItem,
	portableKey,
	type ServerItem,
} from './model.ts';

export const BUNDLE_FORMAT = 'terminay.import-export';
/** The version a bundle records is the lowest whose reader keeps all of it: 3
 * when a template step carries `after`, 2 when it carries a built-in shell
 * profile reference, and 1 otherwise. */
export const BUNDLE_VERSION = 1;
export const BUILT_IN_REFERENCE_BUNDLE_VERSION = 2;
export const STEP_DEPENDENCY_BUNDLE_VERSION = 3;
const SUPPORTED_VERSIONS = [
	BUNDLE_VERSION,
	BUILT_IN_REFERENCE_BUNDLE_VERSION,
	STEP_DEPENDENCY_BUNDLE_VERSION,
] as const;

export type BundleVersion = (typeof SUPPORTED_VERSIONS)[number];
export const MAX_BUNDLE_BYTES = 4 * 1024 * 1024;

export type Bundle = Readonly<{
	format: typeof BUNDLE_FORMAT;
	version: BundleVersion;
	exportedAt: string;
	source: Readonly<{ label: string }>;
	items: readonly PortableItem[];
}>;

export class BundleError extends Error {
	override readonly name = 'BundleError';
}

/**
 * The selected items plus every item they reference, so that an automation
 * exported alone can still be restored.
 */
export function withDependencies(
	selected: readonly ServerItem[],
	all: readonly ServerItem[],
): ServerItem[] {
	const byKey = new Map<string, ServerItem[]>();
	for (const item of all) {
		const key = portableKey(item.portable);
		const matches = byKey.get(key) ?? [];
		matches.push(item);
		byKey.set(key, matches);
	}
	const chosen = new Map<string, ServerItem>();
	const visit = (item: ServerItem) => {
		const key = portableKey(item.portable);
		if (chosen.has(key)) return;
		chosen.set(key, item);
		for (const reference of item.references.filter(isItemReference)) {
			const matches = byKey.get(itemKey(reference.kind, reference.name));
			if (matches === undefined) continue;
			if (matches.length > 1) {
				const kind = reference.kind === 'macro' ? 'macro' : 'shell profile';
				throw new BundleError(
					`"${item.portable.name}" references ${kind} "${reference.name}". The source has more than one ${kind} with that name.`,
				);
			}
			visit(matches[0]);
		}
	};
	for (const item of selected) visit(item);
	return [...chosen.values()];
}

function hasStepDependencies(item: PortableItem): boolean {
	if (item.kind !== 'workflowTemplate') return false;
	const steps = item.content.steps;
	return Array.isArray(steps) && steps.some((step) => isRecord(step) && step.after !== undefined);
}

function bundleVersion(items: readonly ServerItem[]): BundleVersion {
	if (items.some((item) => hasStepDependencies(item.portable))) return STEP_DEPENDENCY_BUNDLE_VERSION;
	return items.some((item) => item.references.some((reference) => !isItemReference(reference)))
		? BUILT_IN_REFERENCE_BUNDLE_VERSION
		: BUNDLE_VERSION;
}

export function encodeBundle(
	items: readonly ServerItem[],
	sourceLabel: string,
	now: Date = new Date(),
): string {
	const bundle: Bundle = {
		format: BUNDLE_FORMAT,
		version: bundleVersion(items),
		exportedAt: now.toISOString(),
		source: { label: sourceLabel },
		items: items.map((item) => item.portable),
	};
	const text = `${JSON.stringify(bundle, null, 2)}\n`;
	if (new TextEncoder().encode(text).byteLength > MAX_BUNDLE_BYTES)
		throw new BundleError('The selection is larger than the 4 MiB bundle limit.');
	return text;
}

/** Parses and validates a bundle. Throws a BundleError with the reason. */
export function decodeBundle(text: string): Bundle {
	if (new TextEncoder().encode(text).byteLength > MAX_BUNDLE_BYTES)
		throw new BundleError('The file is larger than the 4 MiB bundle limit.');
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw new BundleError('The file is not valid JSON.');
	}
	if (!isRecord(value)) throw new BundleError('The file is not an Import & export bundle.');
	if (value.format !== BUNDLE_FORMAT)
		throw new BundleError('The file is not an Import & export bundle.');
	if (!(SUPPORTED_VERSIONS as readonly unknown[]).includes(value.version))
		throw new BundleError(`Bundle version ${String(value.version)} is not supported.`);
	for (const key of Object.keys(value)) {
		if (!['format', 'version', 'exportedAt', 'source', 'items'].includes(key))
			throw new BundleError(`The bundle has a field it may not carry: ${key}`);
	}
	if (typeof value.exportedAt !== 'string') throw new BundleError('The bundle has no export time.');
	if (!isRecord(value.source) || typeof value.source.label !== 'string')
		throw new BundleError('The bundle does not name its source.');
	if (!Array.isArray(value.items)) throw new BundleError('The bundle has no items.');

	const items: PortableItem[] = [];
	const keys = new Set<string>();
	for (const raw of value.items) {
		let item: PortableItem;
		try {
			item = validatePortable(raw);
		} catch (error) {
			throw new BundleError(error instanceof Error ? error.message : 'An item is invalid.');
		}
		const key = itemKey(item.kind, item.name);
		if (keys.has(key)) throw new BundleError(`Two items are named "${item.name}".`);
		keys.add(key);
		items.push(item);
	}
	for (const item of items) {
		// A built-in shell profile is bound on the target, never carried.
		for (const reference of referencesOf(item).filter(isItemReference)) {
			if (!keys.has(itemKey(reference.kind, reference.name)))
				throw new BundleError(
					`"${item.name}" names "${reference.name}", which is not in the bundle.`,
				);
		}
	}
	return {
		format: BUNDLE_FORMAT,
		version: value.version as BundleVersion,
		exportedAt: value.exportedAt,
		source: { label: value.source.label },
		items,
	};
}

/** A bundle as a read-only matrix column. */
export function bundleSnapshot(bundle: Bundle): ColumnSnapshot {
	const byKind = Object.fromEntries(
		ITEM_KINDS.map((kind) => [kind, [] as ServerItem[]]),
	) as Record<ItemKind, ServerItem[]>;
	for (const item of bundle.items) {
		byKind[item.kind].push({ portable: item, references: referencesOf(item), dangling: false });
	}
	return Object.fromEntries(
		ITEM_KINDS.map((kind): [ItemKind, KindSnapshot] => [
			kind,
			{ state: 'ok', revision: 0, items: byKind[kind] },
		]),
	) as Readonly<Record<ItemKind, KindSnapshot>>;
}
