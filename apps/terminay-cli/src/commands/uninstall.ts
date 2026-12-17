import { rm } from 'node:fs/promises';

import {
	type AppArmorHost,
	BOT_APPARMOR_PROFILE_PATH,
	removeBotAppArmorProfile,
} from '../apparmor.js';
import type { DaemonOptions } from '../args.js';
import { prepareServerRun, type RunAsDependencies } from '../asAccount.js';
import type { CommandContext } from '../context.js';
import { removeUpgradeHelper } from '../helper.js';
import { removeLauncher } from '../launcher.js';
import { removeResourceGrants } from '../resourceGrants.js';
import {
	confirm,
	defaultStreams,
	isInteractive,
	type PromptStreams,
} from '../prompt.js';
import { removeDesktopSetupHelper } from '../desktopHelper.js';

/**
 * `daemon uninstall` — remove the service, keep the data.
 *
 * The data root holds the host key, the paired device records, and whatever
 * the operator's projects left behind. Removing it means every paired device
 * has to pair again and anything not backed up is gone, so it survives an
 * uninstall unless `--purge` asks for it and the operator confirms.
 */

export interface UninstallResult {
	readonly removedVersions: boolean;
	readonly removedDataRoot: boolean;
}

export class UninstallError extends Error {}

export async function runUninstall(
	options: DaemonOptions,
	context: CommandContext,
	streams: PromptStreams = defaultStreams(),
	appArmor?: AppArmorHost,
): Promise<UninstallResult> {
	const { layout, record, systemd, write } = context;

	let purge = false;
	if (options.purge) {
		if (options.yes) {
			purge = true;
		} else if (isInteractive(streams)) {
			purge = await confirm(
				`Remove ${record.dataRoot} as well? Every paired device will have to pair again, and anything stored there is gone.`,
				streams,
			);
			if (!purge) write('Keeping the data root.');
		} else {
			throw new UninstallError(
				'--purge removes the data root, so it needs --yes when there is no terminal to confirm on.',
			);
		}
	}

	// Stopped before the unit is removed, or systemd keeps supervising a
	// service whose definition no longer exists.
	await systemd.stop().catch(() => undefined);
	// Terminal sessions outlive the server by design, so stopping it is not
	// enough: uninstalling must not leave shells running that nothing can reach.
	// The server binary ends them, because it owns the holder's protocol.
	await endTerminalSessions(context).catch((error: unknown) => {
		write(
			`Could not end running terminal sessions or the server desktop (${error instanceof Error ? error.message : String(error)}). Sessions that remain end on their own after the configured limit; a desktop that remains ends when its data directory is removed or the host restarts.`,
		);
	});
	await systemd.disable();
	await rm(layout.unitPath, { force: true });
	await removeResourceGrants(layout, write);
	// The upgrade helper goes with the service it upgrades: a watch left armed
	// would start an upgrader that is about to be removed.
	// The desktop-setup helper first: it shares the upgrade helper's request
	// directory. A running desktop was ended above, with the terminal sessions.
	await removeDesktopSetupHelper({ layout, systemd });
	await removeUpgradeHelper({ layout, systemd });
	// The file only: unloading the profile would unconfine bot containers that
	// are still running. The loaded copy is gone at the next boot (ADR-0120).
	if (
		layout.scope === 'system' &&
		(await removeBotAppArmorProfile(appArmor).catch(() => false))
	)
		write(
			`Removed ${BOT_APPARMOR_PROFILE_PATH}. The loaded profile keeps confining any bot containers still running until the host restarts.`,
		);
	await systemd.daemonReload();
	await systemd.resetFailed();

	await rm(layout.versionsDirectory, { recursive: true, force: true });
	await rm(layout.currentLink, { force: true });
	await rm(layout.recordPath, { force: true });
	await removeLauncher(layout);
	await rm(layout.resultPath, { force: true });
	await rm(layout.environmentFile, { force: true });

	if (purge) await rm(record.dataRoot, { recursive: true, force: true });

	write('Terminay Server is uninstalled.');
	write(
		purge
			? `Removed the data root at ${record.dataRoot}.`
			: `Kept the data root at ${record.dataRoot}.`,
	);
	return Object.freeze({ removedVersions: true, removedDataRoot: purge });
}

async function endTerminalSessions(context: CommandContext): Promise<void> {
	const { execFile } = await import('node:child_process');
	const { promisify } = await import('node:util');
	await promisify(execFile)(
		`${context.layout.currentLink}/bin/terminay-server`,
		['end-sessions'],
		{
			timeout: 60_000,
			env: { ...process.env, TERMINAY_DATA_ROOT: context.record.dataRoot },
		},
	);
}

/**
 * `daemon reset-identity` — rotate the host key and revoke every device.
 *
 * The server owns the rotation; the CLI only wraps it in the stop and start it
 * requires. Confirmation is not politeness here: every paired device loses
 * access the moment this completes.
 */
export async function runResetIdentity(
	options: DaemonOptions,
	context: CommandContext,
	streams: PromptStreams = defaultStreams(),
	runAs: RunAsDependencies = {},
): Promise<boolean> {
	const { systemd, write } = context;
	if (!options.yes) {
		if (!isInteractive(streams)) {
			throw new UninstallError(
				'resetting the identity unpairs every device, so it needs --yes when there is no terminal to confirm on.',
			);
		}
		const confirmed = await confirm(
			"Rotate this server's host key and revoke every paired device? They will all have to pair again.",
			streams,
		);
		if (!confirmed) {
			write('Left the identity unchanged.');
			return false;
		}
	}

	// The rotation rewrites the device record and host key in the data root,
	// which the service reads as its run-as account: run as root, it would
	// leave files the service cannot open, and the unit would loop on EACCES.
	// The account is resolved before the stop, so a failed lookup leaves the
	// service running.
	const server = await prepareServerRun(context, runAs);
	await systemd.stop();
	try {
		// The server reads the device record before it rotates, so state an
		// earlier root-run reset left root-owned is given back first.
		await server.restoreOwnership();
	} catch (error) {
		// Nothing has been rotated yet, so the service comes back as it was.
		const restarted = await systemd.start().then(
			() => true,
			() => false,
		);
		throw new UninstallError(
			`Could not prepare the identity reset: ${error instanceof Error ? error.message : String(error)}. ${restarted ? 'The service was started again, unchanged.' : 'The service could not be started again; start it with `terminay daemon start`.'}`,
		);
	}
	// A failed rotation leaves the unit stopped: the reset may be revoking a
	// compromised device, and starting would put it back online.
	await server.run(['reset-identity'], 120_000).catch((error: unknown) => {
		throw new UninstallError(
			`The identity reset failed: ${error instanceof Error ? error.message : String(error)}. The service is left stopped so no revoked device reconnects; run the reset again, or start it with \`terminay daemon start\` to keep the old identity.`,
		);
	});
	await systemd.start();
	write(
		'The host key is rotated and every device is revoked. Pair again with `terminay daemon qr-code`.',
	);
	return true;
}
