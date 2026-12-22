import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { CommandContext } from './context.js';

const execFileAsync = promisify(execFile);

/** The identity a dropped child takes on. */
export interface AccountIdentity {
	readonly uid: number;
	readonly gid: number;
	readonly home: string;
}

export interface ExecFileOptions {
	readonly timeout: number;
	readonly env: NodeJS.ProcessEnv;
	readonly cwd?: string;
	readonly uid?: number;
	readonly gid?: number;
}

export type ExecFileFunction = (
	file: string,
	args: readonly string[],
	options: ExecFileOptions,
) => Promise<{ stdout: string; stderr: string }>;

/** What `prepareServerRun` uses from the machine; the tests replace it. */
export interface RunAsDependencies {
	/** Whether this process is root, by its real or effective uid. */
	readonly isRoot?: boolean;
	readonly exec?: ExecFileFunction;
	readonly account?: (name: string) => Promise<AccountIdentity>;
	/** Gives root-owned server state files back to the account. */
	readonly restoreOwnership?: (
		dataRoot: string,
		identity: AccountIdentity,
	) => Promise<void>;
}

export class AccountLookupError extends Error {}

/** The variables a dropped child inherits; everything else is root's own. */
const INHERITED = /^(?:PATH|LANG|LANGUAGE|TZ|LC_[A-Z_]+)$/u;

async function lookUp(database: string, name: string): Promise<string[]> {
	let line: string | undefined;
	try {
		const { stdout } = await execFileAsync('getent', [database, '--', name], {
			timeout: 30_000,
		});
		line = stdout.split('\n')[0];
	} catch {
		throw new AccountLookupError(
			`Could not look up the ${database === 'group' ? 'group' : 'account'} ${name}, which the service runs as.`,
		);
	}
	const fields = line?.split(':') ?? [];
	if (fields[0] !== name)
		throw new AccountLookupError(
			`The ${database} entry for ${name}, which the service runs as, is unreadable.`,
		);
	return fields;
}

/** A uid or gid as the kernel takes it: 0 to 2^32 - 2 ((uid_t)-1 is "no change"). */
function id(field: string | undefined): number | undefined {
	if (field === undefined || !/^\d{1,10}$/u.test(field)) return undefined;
	const value = Number(field);
	return value <= 0xfffffffe ? value : undefined;
}

/**
 * The account's uid and home, and the gid of the group named after it: the
 * unit runs as `User=<account>` and `Group=<account>`, and install gives the
 * data root to `<account>:<account>`, so the child matches both.
 */
export async function accountIdentity(name: string): Promise<AccountIdentity> {
	const user = await lookUp('passwd', name);
	const group = await lookUp('group', name);
	const uid = id(user[2]);
	const gid = id(group[2]);
	const home = user[5] ?? '';
	if (uid === undefined || gid === undefined || !home.startsWith('/'))
		throw new AccountLookupError(
			`The account ${name}, which the service runs as, has an incomplete entry.`,
		);
	// A non-root name that maps to uid or gid 0 would keep root's privileges.
	if ((uid === 0 || gid === 0) && name !== 'root')
		throw new AccountLookupError(
			`The account ${name}, which the service runs as, maps to root.`,
		);
	return Object.freeze({ uid, gid, home });
}

/**
 * The state files the server reads at startup or rewrites while rotating the
 * identity. A root-run reset left these root's, mode 0600.
 */
export const SERVER_STATE_FILES = Object.freeze([
	'remote-devices.v1.json',
	'remote-invites.v1.json',
	'remote-host-key.v1.json',
	'push-enrolments.v1.json',
	// The device record's fixed temporary name, left by a crash mid-write.
	'remote-devices.v1.json.tmp',
	'remote-invites.v1.json.tmp',
]);

export class StateOwnershipError extends Error {}

/**
 * Gives each server state file that root owns back to the account.
 *
 * Root never walks the data root: the account writes there, and its terminals
 * outlive a stop of the unit, so it can plant links. Each file is opened
 * without following a link, and only a regular file with a single link that
 * root owns is changed, through its own descriptor, so the inode checked is
 * the inode changed. Anything else is refused rather than touched.
 */
export async function restoreStateOwnership(
	dataRoot: string,
	identity: AccountIdentity,
	repairUid = 0,
): Promise<void> {
	for (const name of SERVER_STATE_FILES) {
		const path = join(dataRoot, name);
		let handle: Awaited<ReturnType<typeof open>>;
		try {
			handle = await open(
				path,
				constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
			);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
			throw new StateOwnershipError(
				`Refusing to repair ${path}: ${(error as NodeJS.ErrnoException).code === 'ELOOP' ? 'it is a link' : (error as Error).message}.`,
			);
		}
		try {
			const stat = await handle.stat();
			if (stat.uid !== repairUid) continue;
			if (!stat.isFile() || stat.nlink !== 1)
				throw new StateOwnershipError(
					`Refusing to repair ${path}: it is not a regular file with a single link.`,
				);
			await handle.chown(identity.uid, identity.gid);
		} finally {
			await handle.close();
		}
	}
}

function processIsRoot(): boolean {
	return process.getuid?.() === 0 || process.geteuid?.() === 0;
}

/**
 * Prepares runs of the installed server's own binary as the install's run-as
 * account.
 *
 * Whatever that run writes in the data root is read later by the service,
 * which runs as that account, so a root CLI must not run it as root: files it
 * left would be root's, mode 0600, and the service could not load them. The
 * spawn's uid and gid make the drop, rather than `sudo -u`, so the data-root
 * environment survives and no sudo policy is needed. The account is resolved
 * here, before the caller changes anything, so a lookup failure leaves the
 * service as it was.
 */
export async function prepareServerRun(
	context: Pick<CommandContext, 'layout' | 'record'>,
	dependencies: RunAsDependencies = {},
): Promise<{
	/** Gives root-owned state files back to the account when root runs this. */
	readonly restoreOwnership: () => Promise<void>;
	readonly run: (args: readonly string[], timeout: number) => Promise<void>;
}> {
	const { layout, record } = context;
	const exec =
		dependencies.exec ?? (execFileAsync as unknown as ExecFileFunction);
	const needsDrop =
		(dependencies.isRoot ?? processIsRoot()) && record.runAs !== 'root';
	const identity = needsDrop
		? await (dependencies.account ?? accountIdentity)(record.runAs)
		: undefined;
	const server = join(layout.currentLink, 'bin', 'terminay-server');
	return Object.freeze({
		restoreOwnership: async () => {
			if (identity === undefined) return;
			await (dependencies.restoreOwnership ?? restoreStateOwnership)(
				record.dataRoot,
				identity,
			);
		},
		run: async (args: readonly string[], timeout: number) => {
			if (identity === undefined) {
				await exec(server, args, {
					timeout,
					env: { ...process.env, TERMINAY_DATA_ROOT: record.dataRoot },
				});
				return;
			}
			const env: NodeJS.ProcessEnv = {};
			for (const [name, value] of Object.entries(process.env))
				if (INHERITED.test(name) && value !== undefined) env[name] = value;
			await exec(server, args, {
				timeout,
				// Root's working directory may be one the account cannot enter.
				cwd: record.dataRoot,
				uid: identity.uid,
				gid: identity.gid,
				env: {
					...env,
					TERMINAY_DATA_ROOT: record.dataRoot,
					HOME: identity.home,
					USER: record.runAs,
					LOGNAME: record.runAs,
				},
			});
		},
	});
}
