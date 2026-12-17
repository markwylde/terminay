import {
	chmod,
	mkdir,
	readFile,
	rename,
	rm,
	rmdir,
	writeFile,
} from 'node:fs/promises';
import { totalmem } from 'node:os';
import { dirname, join } from 'node:path';

import type { InstallLayout } from './layout.js';
import type { Systemd } from './systemd.js';
import { withUnitSafety } from './unit.js';

/**
 * What only root can give the server: memory the kernel reclaims last, and
 * disk time ahead of other work (ADR-0218).
 *
 * The server protects its own memory with `memory.low` inside its delegated
 * control group, but the kernel honours that against the rest of the host only
 * when every group above grants some too. So there are two systemd drop-ins,
 * one for the service and one for `system.slice`. They are drop-ins so that
 * old and new units get them alike and removing a file undoes them, and they
 * sort first so that an operator's own drop-in wins.
 */

export const GRANTS_FILE_NAME = '00-terminay.conf';

/**
 * The server's and holders' shares together, as server-core's `serviceCgroup`
 * sets them: 10% up to 1 GiB, and 5% up to 512 MiB.
 */
const MEMORY_LOW_PERCENT = 15;
const MEMORY_LOW_MAX_BYTES = 1.5 * 1024 ** 3;

export function grantedMemoryLow(memoryBytes: number): number {
	return Math.min(
		MEMORY_LOW_MAX_BYTES,
		Math.floor((memoryBytes * MEMORY_LOW_PERCENT) / 100),
	);
}

const sets = (text: string, key: string) =>
	new RegExp(`^\\s*${key}=`, 'mu').test(text);

/**
 * Whether the unit delegates a list that `io` can be added to. systemd merges
 * `Delegate=` lists, so adding to `no`, or to nothing, would turn delegation
 * on; `yes` already has every controller.
 */
function delegatesWithoutIo(unit: string): boolean {
	const values = [...unit.matchAll(/^\s*Delegate=(.*)$/gmu)];
	const controllers = (values.at(-1)?.[1] ?? '').trim().split(/\s+/u);
	return controllers.includes('cpu') && !controllers.includes('io');
}

const HEADER =
	'# Managed by Terminay (ADR-0218): rewritten on upgrade, removed on uninstall.\n# To change a value, set it in a drop-in that sorts after this one.\n';

const render = (section: string, lines: readonly string[]) =>
	lines.length === 0 ? '' : `${HEADER}[${section}]\n${lines.join('\n')}\n`;

/** The service's drop-in, or an empty string when the unit sets everything. */
export function renderServiceGrants(unit: string, memoryBytes: number): string {
	return render('Service', [
		...(sets(unit, 'MemoryLow')
			? []
			: [`MemoryLow=${grantedMemoryLow(memoryBytes)}`]),
		...(sets(unit, 'IOWeight') ? [] : ['IOWeight=1000']),
		...(delegatesWithoutIo(unit) ? ['Delegate=io'] : []),
	]);
}

/** `system.slice`'s drop-in, or an empty string when its own file sets it. */
export function renderSliceGrants(slice: string, memoryBytes: number): string {
	return render(
		'Slice',
		sets(slice, 'MemoryLow')
			? []
			: [`MemoryLow=${grantedMemoryLow(memoryBytes)}`],
	);
}

function grantPaths(layout: InstallLayout) {
	const slice = join(dirname(layout.unitPath), 'system.slice');
	return {
		slice,
		serviceGrants: join(`${layout.unitPath}.d`, GRANTS_FILE_NAME),
		sliceGrants: join(`${slice}.d`, GRANTS_FILE_NAME),
	};
}

/** Remove our file, and its directory unless something else is in it. */
async function removeGrant(path: string): Promise<void> {
	await rm(path, { force: true });
	await rmdir(dirname(path)).catch(() => undefined);
}

/** Make `path` hold `contents`, or not exist when empty. Returns whether it changed. */
async function putGrant(path: string, contents: string): Promise<boolean> {
	const current = await readFile(path, 'utf8').catch(() => '');
	if (current === contents) return false;
	if (contents === '') {
		await removeGrant(path);
		return true;
	}
	// `.tmp` is not a name systemd reads, and a rename never leaves half a file.
	const temporary = `${path}.tmp`;
	try {
		await mkdir(dirname(path), { recursive: true, mode: 0o755 });
		await writeFile(temporary, contents, { mode: 0o644 });
		// The mode given to writeFile is masked by the umask.
		await chmod(temporary, 0o644);
		await rename(temporary, path);
	} catch (error) {
		await rm(temporary, { force: true }).catch(() => undefined);
		throw error;
	}
	return true;
}

/**
 * Write both drop-ins and have systemd read them. For root, at system scope;
 * elsewhere, and where there is no service unit, it does nothing. Never
 * throws: the server runs without them, so a failure is a warning.
 */
export async function installResourceGrants(options: {
	readonly layout: InstallLayout;
	readonly systemd: Pick<Systemd, 'daemonReload'>;
	readonly write: (line: string) => void;
	readonly uid?: number | undefined;
	readonly memoryBytes?: number | undefined;
}): Promise<void> {
	const { layout, systemd, write } = options;
	if (layout.scope !== 'system') return;
	if ((options.uid ?? process.getuid?.()) !== 0) return;
	const memoryBytes = options.memoryBytes ?? totalmem();
	const paths = grantPaths(layout);
	try {
		const unit = await readFile(layout.unitPath, 'utf8').catch(() => undefined);
		if (unit === undefined) return;
		const slice = await readFile(paths.slice, 'utf8').catch(() => '');
		// As this run's own repair leaves the unit, which may not be yet.
		const repaired = withUnitSafety(unit, layout.scope).unit;
		const changed = [
			await putGrant(
				paths.serviceGrants,
				renderServiceGrants(repaired, memoryBytes),
			),
			await putGrant(paths.sliceGrants, renderSliceGrants(slice, memoryBytes)),
		].includes(true);
		if (!changed) return;
		await systemd.daemonReload();
		write(
			'Reserved memory and disk priority for the server, so it keeps responding when the host is busy.',
		);
	} catch (error) {
		write(
			`Warning: memory and disk priority for the server could not be set (${error instanceof Error ? error.message : String(error)}). It may respond slowly when the host is busy; see docs/operations/standalone-server.md.`,
		);
	}
}

/** Remove both drop-ins. The caller reloads systemd. */
export async function removeResourceGrants(
	layout: InstallLayout,
): Promise<void> {
	if (layout.scope !== 'system') return;
	const paths = grantPaths(layout);
	await removeGrant(paths.serviceGrants);
	await removeGrant(paths.sliceGrants);
}
