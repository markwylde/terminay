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

import { type InstallLayout, UNIT_NAME } from './layout.js';
import type { Systemd } from './systemd.js';

/**
 * What only root can give the server: memory the kernel never reclaims, and
 * disk time ahead of other work (ADR-0223).
 *
 * The server protects its own memory with `memory.min` inside its delegated
 * control group, but the kernel honours that against the rest of the host only
 * when every group above grants some too. So there are two systemd drop-ins,
 * one for the service and one for `system.slice`. They are drop-ins so that
 * old and new units get them alike and removing a file undoes them, and they
 * sort first so that an operator's own drop-in wins.
 */

export const GRANTS_FILE_NAME = '00-terminay.conf';

/**
 * The server's and holders' shares together, as server-core's `serviceCgroup`
 * sets them: 10% up to 2 GiB, and 5% up to 512 MiB.
 */
const MEMORY_MIN_PERCENT = 15;
const MEMORY_MIN_MAX_BYTES = 2.5 * 1024 ** 3;

export function grantedMemoryMin(memoryBytes: number): number {
	return Math.min(
		MEMORY_MIN_MAX_BYTES,
		Math.floor((memoryBytes * MEMORY_MIN_PERCENT) / 100),
	);
}

// systemd allows spaces around the `=`.
const sets = (text: string, key: string) =>
	new RegExp(`^[ \\t]*${key}[ \\t]*=`, 'mu').test(text);

/**
 * Whether the unit delegates a list that `io` can be added to. systemd merges
 * `Delegate=` lists, so adding to `no`, or to nothing, would turn delegation
 * on, and hide a unit that lacks it from the server's repair check; `yes`
 * already has every controller.
 */
function delegatesWithoutIo(unit: string): boolean {
	let controllers = new Set<string>();
	for (const [, text = ''] of unit.matchAll(
		/^[ \t]*Delegate[ \t]*=(.*)$/gmu,
	)) {
		const value = text.trim();
		// An empty value, `yes` and `no` each replace what came before.
		if (value === '' || /^(?:no|false|off|0|n|f)$/iu.test(value))
			controllers = new Set();
		else if (/^(?:yes|true|on|1|y|t)$/iu.test(value))
			controllers = new Set(['cpu', 'io']);
		else for (const name of value.split(/\s+/u)) controllers.add(name);
	}
	return controllers.has('cpu') && !controllers.has('io');
}

const HEADER =
	'# Managed by Terminay (ADR-0223): rewritten on upgrade, removed on uninstall.\n# To change a value, set it in a drop-in that sorts after this one.\n';

const render = (section: string, lines: readonly string[]) =>
	lines.length === 0 ? '' : `${HEADER}[${section}]\n${lines.join('\n')}\n`;

/** The service's drop-in, or an empty string when the unit sets everything. */
export function renderServiceGrants(unit: string, memoryBytes: number): string {
	return render('Service', [
		...(sets(unit, 'MemoryMin')
			? []
			: [`MemoryMin=${grantedMemoryMin(memoryBytes)}`]),
		...(sets(unit, 'IOWeight') ? [] : ['IOWeight=1000']),
		...(delegatesWithoutIo(unit) ? ['Delegate=io'] : []),
	]);
}

/** `system.slice`'s drop-in, or an empty string when its own file sets it. */
export function renderSliceGrants(slice: string, memoryBytes: number): string {
	return render(
		'Slice',
		sets(slice, 'MemoryMin')
			? []
			: [`MemoryMin=${grantedMemoryMin(memoryBytes)}`],
	);
}

function grantPaths(layout: InstallLayout) {
	const slice = join(dirname(layout.unitPath), 'system.slice');
	return {
		slice,
		units: [UNIT_NAME, 'system.slice'],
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
	const current = await readFile(path, 'utf8').catch(() => undefined);
	if (current === (contents === '' ? undefined : contents)) return false;
	if (contents === '') {
		await removeGrant(path);
		return true;
	}
	// `.tmp` is not a name systemd reads, and a rename never leaves half a file.
	const temporary = `${path}.tmp`;
	try {
		// The modes given here are masked by the umask. Only a directory made
		// now is corrected: one that was there is the operator's.
		const made = await mkdir(dirname(path), { recursive: true, mode: 0o755 });
		if (made !== undefined) await chmod(dirname(path), 0o755);
		await writeFile(temporary, contents, { mode: 0o644 });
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
	readonly systemd: Pick<Systemd, 'daemonReload' | 'needsDaemonReload'>;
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
		const results = await Promise.allSettled([
			putGrant(paths.serviceGrants, renderServiceGrants(unit, memoryBytes)),
			putGrant(paths.sliceGrants, renderSliceGrants(slice, memoryBytes)),
		]);
		const changed = results.some(
			(result) => result.status === 'fulfilled' && result.value,
		);
		// Asked as well, because an earlier run may have written them and then
		// failed to reload. Whichever one was written is loaded even when the
		// other failed.
		if (changed || (await systemd.needsDaemonReload(paths.units)))
			await systemd.daemonReload();
		const failed = results.find((result) => result.status === 'rejected');
		if (failed !== undefined) throw failed.reason;
		if (!changed) return;
		write(
			'Reserved memory and disk priority for the server, so it keeps responding when the host is busy.',
		);
	} catch (error) {
		write(
			`Warning: memory and disk priority for the server could not be set (${error instanceof Error ? error.message : String(error)}). It may respond slowly when the host is busy; see docs/operations/standalone-server.md.`,
		);
	}
}

/**
 * Remove both drop-ins. The caller reloads systemd. Never throws: one that
 * cannot be removed is named, and must not stop the rest of an uninstall.
 */
export async function removeResourceGrants(
	layout: InstallLayout,
	write: (line: string) => void,
): Promise<void> {
	if (layout.scope !== 'system') return;
	const paths = grantPaths(layout);
	for (const path of [paths.serviceGrants, paths.sliceGrants])
		await removeGrant(path).catch((error: unknown) =>
			write(
				`Warning: ${path} could not be removed (${error instanceof Error ? error.message : String(error)}). Remove it by hand, then run \`systemctl daemon-reload\`.`,
			),
		);
}
