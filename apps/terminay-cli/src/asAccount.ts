import { execFile } from 'node:child_process';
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
	/** Gives the data root, recursively, back to the account and its group. */
	readonly restoreOwnership?: (
		dataRoot: string,
		account: string,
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

function id(field: string | undefined): number | undefined {
	return field !== undefined && /^\d{1,10}$/u.test(field)
		? Number(field)
		: undefined;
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
	// A non-root name that maps to uid 0 would make the drop a no-op.
	if (uid === 0 && name !== 'root')
		throw new AccountLookupError(
			`The account ${name}, which the service runs as, has uid 0.`,
		);
	return Object.freeze({ uid, gid, home });
}

async function chownDataRoot(dataRoot: string, account: string): Promise<void> {
	// -R without -L never follows a link out of the data root.
	await execFileAsync('chown', ['-R', `${account}:${account}`, dataRoot], {
		timeout: 60_000,
	});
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
	/** Gives the data root back to the account when root runs this. */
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
			await (dependencies.restoreOwnership ?? chownDataRoot)(
				record.dataRoot,
				record.runAs,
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
