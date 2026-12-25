import { accessSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';

import type { DaemonCommand, DaemonOptions, InstallScope } from './args.js';
import {
	type InstallLayout,
	type InstallRecord,
	installLayout,
	readInstallRecord,
} from './layout.js';
import {
	type ApprovalRequest,
	type ApprovalResponse,
	approvalSocketPath,
	noForegroundServerMessage,
	sendApprovalRequest,
	sendAsUser,
} from './socket.js';
import { createSystemd, type Systemd } from './systemd.js';

/**
 * What every command after `install` needs: which installation it is acting
 * on, and the record describing it.
 *
 * A machine can hold a system install and a user install at once, so a command
 * with no scope flag looks for whichever one actually exists rather than
 * guessing. Finding both without a flag is ambiguous and says so.
 */

export interface CommandContext {
	readonly layout: InstallLayout;
	readonly record: InstallRecord;
	readonly systemd: Systemd;
	readonly write: (line: string) => void;
}

/**
 * A server nobody installed: one run in the foreground, as a container's main
 * process is. There is no record, no unit, and no account to drop to — only
 * the data root it was started against, which the invoking account must
 * already own for the socket inside it to open.
 */
export interface ForegroundContext {
	readonly dataRoot: string;
	readonly write: (line: string) => void;
}

/** The commands that only talk to a running server, so need no install. */
export const FOREGROUND_COMMANDS: readonly DaemonCommand[] = [
	'status',
	'qr-code',
	'approvals',
	'approve',
	'deny',
	'account-access',
];

/**
 * The lifecycle commands, which a container runtime owns when it is there.
 *
 * `upgrade` is not among them: inside the image it stages the new release on
 * the data volume and has the entrypoint restart the server on it, which needs
 * nothing from the runtime (see `commands/containerUpgrade.ts`).
 */
const CONTAINER_ACTIONS: Readonly<Partial<Record<DaemonCommand, string>>> =
	Object.freeze({
		install:
			'To install a different version, pull a newer image and recreate the container.',
		start: 'To start it, run `docker start <container>`.',
		stop: 'To stop it, run `docker stop <container>`.',
		uninstall:
			'To uninstall, remove the container with `docker rm <container>`; to delete its data as well, remove its volume with `docker volume rm <volume>`.',
	});

export class NotInstalledError extends Error {}
export class ContainerManagedError extends Error {}

/**
 * Refuse a lifecycle command where a container runtime manages the server.
 *
 * Called before anything is resolved, downloaded, or written: inside an image
 * the server runs under the container's entrypoint, so there is no unit to
 * drive and an install would only leave a second, unmanaged copy beside it.
 */
export function assertNotContainerManaged(
	command: DaemonCommand,
	env: Readonly<Record<string, string | undefined>> = process.env,
): void {
	const action = CONTAINER_ACTIONS[command];
	if (action === undefined || env.TERMINAY_MANAGED_BY !== 'container') return;
	throw new ContainerManagedError(
		`this Terminay Server is managed by the container runtime, so \`daemon ${command}\` changes nothing here. ${action}`,
	);
}

export function isForeground(
	context: CommandContext | ForegroundContext,
): context is ForegroundContext {
	return !('record' in context);
}

/**
 * How a command reaches the server's owner-only socket.
 *
 * An installed server may need a drop to its run-as account. A foreground one
 * is reached as whoever is asking: no `sudo`, no systemd, and a refusal that
 * names the data root when nothing is listening there.
 */
export function socketSender(
	context: CommandContext | ForegroundContext,
): (request: ApprovalRequest) => Promise<ApprovalResponse> {
	if (isForeground(context)) {
		const socketPath = approvalSocketPath(context.dataRoot);
		const message = noForegroundServerMessage(context.dataRoot);
		return (request) => sendApprovalRequest(socketPath, request, message);
	}
	return (request) => sendToInstalledServer(context, request);
}

/**
 * The Node.js the run-as account executes the dropped socket client with.
 *
 * The installed release carries its own runtime, which the service already
 * runs on, so the account can always execute it. The CLI's own Node.js is
 * often an nvm or fnm install inside a private home directory the account
 * cannot enter; it is used only when the release has no runtime to offer.
 */
export function serviceNode(
	layout: InstallLayout,
	fallback: string = process.execPath,
): string {
	const bundled = join(layout.currentLink, 'bin', 'node');
	try {
		accessSync(bundled, constants.X_OK);
		return bundled;
	} catch {
		return fallback;
	}
}

/** One request to an installed server's socket, as its run-as account. */
export function sendToInstalledServer(
	context: CommandContext,
	request: ApprovalRequest,
): Promise<ApprovalResponse> {
	return sendAsUser(
		approvalSocketPath(context.record.dataRoot),
		request,
		context.record.runAs,
		undefined,
		undefined,
		serviceNode(context.layout),
	);
}

export interface ResolveContextOptions {
	readonly options: DaemonOptions;
	readonly home?: string;
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly write?: (line: string) => void;
	/** Relocates the system layout for the tests. */
	readonly systemRoot?: string;
	/** The path this CLI was started from. Overridden by tests. */
	readonly self?: string;
}

export interface ResolveForegroundOptions extends ResolveContextOptions {
	readonly command: DaemonCommand;
}

/**
 * Whether this process runs as root, by either uid.
 *
 * A root process that inherits `TERMINAY_SYSTEM_ROOT` must never be steered at
 * a tree someone else can write, where it could execute that tree's runtime or
 * uninstall the data root that tree names. Real and effective uid are both
 * checked so a process that is root by either is treated as root.
 */
function invokingUserIsRoot(): boolean {
	return process.getuid?.() === 0 || process.geteuid?.() === 0;
}

/**
 * The system-scope root the environment asks for, or `undefined`.
 *
 * Honoured only when `TERMINAY_SYSTEM_ROOT` is an absolute path and the caller
 * is not root. An empty or relative value is treated as unset, so a mis-set
 * variable can never silently root the layout at the working directory. The
 * `isRoot` default is a parameter so the rule is testable without running the
 * tests as root.
 */
export function systemRootOverride(
	env: Readonly<Record<string, string | undefined>> = process.env,
	isRoot: boolean = invokingUserIsRoot(),
): string | undefined {
	const value = env.TERMINAY_SYSTEM_ROOT;
	if (value === undefined || !isAbsolute(value) || isRoot) return undefined;
	return value;
}

/**
 * The root the system-scope layout is read from.
 *
 * An explicit root wins; otherwise the environment's override; `undefined`
 * leaves `installLayout`'s `/` default in place.
 */
export function resolveSystemRoot(
	options: Pick<ResolveContextOptions, 'systemRoot' | 'env'>,
	isRoot: boolean = invokingUserIsRoot(),
): string | undefined {
	if (options.systemRoot !== undefined) return options.systemRoot;
	return systemRootOverride(options.env ?? process.env, isRoot);
}

/** The commands that change a service's state, which a relocated root refuses. */
const SERVICE_CHANGING_COMMANDS: readonly DaemonCommand[] = Object.freeze([
	'start',
	'stop',
	'upgrade',
	'uninstall',
	'reset-identity',
]);

export class RelocatedRootError extends Error {}

/**
 * Refuse a command that changes a service's state when the environment
 * relocates the system root.
 *
 * Such a command reads the relocated record but still drives the machine's real
 * unit, so it would stop or remove one installation while acting on another.
 * Read-only commands (`status`, `doctor`) and `upgrade --check` may still
 * inspect a relocated root: `--check` only describes the installation, so it is
 * let through while a real upgrade is refused. An explicit root a caller passes
 * is not the environment's doing. The `isRoot` default is a parameter for the
 * same reason as above.
 */
export function assertSystemRootNotRelocated(
	command: DaemonCommand,
	options: Pick<DaemonOptions, 'check'> = {},
	env: Readonly<Record<string, string | undefined>> = process.env,
	isRoot: boolean = invokingUserIsRoot(),
): void {
	if (!SERVICE_CHANGING_COMMANDS.includes(command)) return;
	if (command === 'upgrade' && options.check === true) return;
	if (systemRootOverride(env, isRoot) === undefined) return;
	throw new RelocatedRootError(
		`TERMINAY_SYSTEM_ROOT relocates the system install, so \`daemon ${command}\` would read one installation and drive another. Unset it to manage the installed service.`,
	);
}

/**
 * The foreground server a command should talk to, when there is one.
 *
 * Only when nothing is installed and the environment names a data root. An
 * install record always wins, so a machine with a service behaves exactly as
 * it did, and a scope flag asks for an installation by name, so it is never
 * answered with a foreground server instead.
 */
export async function resolveForeground(
	options: ResolveForegroundOptions,
): Promise<ForegroundContext | undefined> {
	const dataRoot = (options.env ?? process.env).TERMINAY_DATA_ROOT;
	if (
		options.options.scope !== undefined ||
		dataRoot === undefined ||
		dataRoot.length === 0 ||
		!FOREGROUND_COMMANDS.includes(options.command)
	)
		return undefined;
	const home = options.home ?? homedir();
	const systemRoot = resolveSystemRoot(options);
	for (const scope of ['system', 'user'] as const) {
		const record = await readInstallRecord(
			installLayout(scope, home, systemRoot),
		).catch(() => undefined);
		if (record !== undefined) return undefined;
	}
	return Object.freeze({
		dataRoot: resolve(dataRoot),
		write:
			options.write ?? ((line: string) => process.stdout.write(`${line}\n`)),
	});
}

export async function resolveContext(
	options: ResolveContextOptions,
): Promise<CommandContext> {
	const home = options.home ?? homedir();
	const write =
		options.write ?? ((line: string) => process.stdout.write(`${line}\n`));
	const requested = options.options.scope;
	const systemRoot = resolveSystemRoot(options);

	const candidates: InstallScope[] =
		requested === undefined ? ['system', 'user'] : [requested];
	const found: { layout: InstallLayout; record: InstallRecord }[] = [];
	for (const scope of candidates) {
		const layout = installLayout(scope, home, systemRoot);
		const record = await readInstallRecord(layout).catch(() => undefined);
		if (record !== undefined) found.push({ layout, record });
	}

	// The CLI a server archive carries is run by that server, with no scope
	// flag, on a machine that may hold both kinds of install. It lives under
	// one prefix, and that prefix says which install it belongs to.
	if (found.length > 1) {
		const self = options.self ?? process.argv[1];
		const own =
			self === undefined
				? []
				: found.filter(({ layout }) =>
						resolve(self).startsWith(`${layout.prefix}${sep}`),
					);
		if (own.length === 1) found.splice(0, found.length, ...own);
	}

	if (found.length === 0) {
		throw new NotInstalledError(
			requested === undefined
				? 'no Terminay Server is installed on this machine. Install one with `npx terminay daemon install`.'
				: `no ${requested}-scope Terminay Server is installed on this machine.`,
		);
	}
	if (found.length > 1) {
		throw new NotInstalledError(
			'both a system-wide and a user install exist here. Choose one with --system or --user.',
		);
	}

	const [only] = found as [{ layout: InstallLayout; record: InstallRecord }];
	return Object.freeze({
		layout: only.layout,
		record: only.record,
		systemd: createSystemd({
			scope: only.layout.scope,
			...(options.env === undefined ? {} : { env: options.env }),
		}),
		write,
	});
}
