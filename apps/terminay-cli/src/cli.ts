#!/usr/bin/env node
import { ScopeError } from './account.js';
import { HOST_SETUP_COMMAND, runHostSetup } from './apparmor.js';
import { DESKTOP_COMMAND, runDesktopCommand } from './desktop.js';
import { installDesktopSetupHelperFromRecord } from './desktopHelper.js';
import { HELP_TEXT, parseCommandLine, UsageError } from './args.js';
import { runUpgradeCheck } from './commands/check.js';
import { runContainerUpgrade } from './commands/containerUpgrade.js';
import { runDoctor } from './commands/doctor.js';
import { runInstall } from './commands/install.js';
import {
	runForegroundStatus,
	runStart,
	runStatus,
	runStop,
} from './commands/lifecycle.js';
import {
	runAccountAccess,
	runApprovals,
	runPairing,
	runResolveApproval,
} from './commands/pairing.js';
import {
	HELPER_COMMAND,
	runContainerRecreateHelper,
	runRecreate,
} from './commands/recreate.js';
import { runResetIdentity, runUninstall } from './commands/uninstall.js';
import { runUpgrade } from './commands/upgrade.js';
import { isContainerManaged, runContainerRelease } from './container.js';
import {
	assertNotContainerManaged,
	assertSystemRootNotRelocated,
	ContainerManagedError,
	NotInstalledError,
	RelocatedRootError,
	resolveContext,
	resolveForeground,
} from './context.js';
import { installLayout } from './layout.js';
import { ManifestError } from './manifest.js';
import { assertSupportedHost, UnsupportedHostError } from './platform.js';
import { installResourceGrants } from './resourceGrants.js';
import { SocketError } from './socket.js';
import { createSystemd } from './systemd.js';
import { VerificationError } from './verify.js';

/**
 * The `terminay` binary.
 *
 * Every daemon command passes the platform gate first, so an operator who runs
 * this on their laptop is told immediately rather than part-way through an
 * install. Failures print one clear line and exit non-zero; the stack trace is
 * not the operator's problem.
 */

const write = (line: string) => process.stdout.write(`${line}\n`);

async function main(argv: readonly string[]): Promise<number> {
	// Not a command for people, so not in the help: the official image's
	// entrypoint asks which release to start (see `container.ts`).
	if (argv[0] === 'container-release')
		return runContainerRelease(argv.slice(1));
	// Nor is this one: it is what the helper container of a recreate runs,
	// on the new image, to replace the old container (see
	// `commands/recreate.ts`).
	if (argv[0] === HELPER_COMMAND)
		return runContainerRecreateHelper(argv.slice(1));
	// Nor this: `daemon upgrade`, as root on a system-scope install, runs it
	// from the release it has just switched to, so that release applies its
	// own host setup before it starts (ADR-0120).
	if (argv[0] === 'daemon' && argv[1] === HOST_SETUP_COMMAND) {
		const exit = await runHostSetup(argv.slice(2), write);
		if (exit !== 0) return exit;
		const layout = installLayout('system');
		const systemd = createSystemd({ scope: 'system' });
		await installResourceGrants({ layout, systemd, write });
		await installDesktopSetupHelperFromRecord(
			layout,
			systemd,
		).catch((error: unknown) => {
			write(
				`Warning: the desktop setup helper could not be installed (${error instanceof Error ? error.message : String(error)}). The server desktop can still be set up with \`sudo terminay daemon desktop install\`.`,
			);
		});
		return 0;
	}
	// `daemon desktop install` is matched here, before anything is parsed or
	// resolved: its command line is fixed, it needs no install record, and the
	// root helper and the official image run exactly it.
	if (argv[0] === 'daemon' && argv[1] === DESKTOP_COMMAND)
		return runDesktopCommand(argv.slice(2), write);

	const parsed = parseCommandLine(argv);
	if (parsed.command === 'help') {
		process.stdout.write(HELP_TEXT);
		return 0;
	}

	// Before the platform gate: where a container runtime owns the lifecycle,
	// that is the answer, whatever else the host is missing.
	assertNotContainerManaged(parsed.command);

	if (parsed.command === 'upgrade') {
		const contained = isContainerManaged();
		// A check describes the installation to the server that runs it, as
		// exactly one line of JSON on stdout and nothing else.
		if (parsed.options.check === true) {
			if (!contained) assertSupportedHost();
			write(JSON.stringify(await runUpgradeCheck(parsed.options)));
			return 0;
		}
		// Replacing the container is its own path, and refuses anywhere that
		// is not a container with a usable Docker socket.
		if (parsed.options.recreate === true) {
			await runRecreate(parsed.options, { write });
			return 0;
		}
		// Inside the image there is no unit to drive: the release is staged on
		// the data volume and the entrypoint restarts the server on it.
		if (contained) {
			await runContainerUpgrade(parsed.ref, parsed.options, { write });
			return 0;
		}
	}

	// A relocated system root would have a state-changing command read one
	// installation's record and drive the machine's real unit. Refuse it before
	// anything is resolved; read-only commands, and `upgrade --check`, may still
	// inspect the root.
	assertSystemRootNotRelocated(parsed.command, parsed.options);

	// A foreground server needs neither systemd nor an install, so the commands
	// that only talk to one are resolved before the gate rather than behind it.
	const target = await resolveForeground({
		command: parsed.command,
		options: parsed.options,
		write,
	});
	if (target !== undefined) {
		switch (parsed.command) {
			case 'status':
				await runForegroundStatus(target);
				return 0;
			case 'qr-code':
				await runPairing(parsed.options, target);
				return 0;
			case 'approvals':
				await runApprovals(target);
				return 0;
			case 'account-access':
				await runAccountAccess(
					parsed.accountAccess ?? { action: 'status' },
					target,
				);
				return 0;
			case 'approve':
			case 'deny':
				await runResolveApproval(
					parsed.command,
					parsed.approvalId as string,
					target,
				);
				return 0;
		}
	}

	assertSupportedHost();

	if (parsed.command === 'install') {
		const result = await runInstall(parsed.ref, parsed.options, {
			write,
			argv,
		});
		if ('elevated' in result) return result.exitCode;
		return result.ready ? 0 : 1;
	}

	const context = await resolveContext({ options: parsed.options, write });

	switch (parsed.command) {
		case 'upgrade':
			await runUpgrade(parsed.ref, parsed.options, context);
			return 0;
		case 'start':
			return (await runStart(context)) ? 0 : 1;
		case 'stop':
			await runStop(context);
			return 0;
		case 'status':
			await runStatus(context);
			return 0;
		case 'doctor':
			return (await runDoctor(context)).ok ? 0 : 1;
		case 'uninstall':
			await runUninstall(parsed.options, context);
			return 0;
		case 'qr-code':
			await runPairing(parsed.options, context);
			return 0;
		case 'approvals':
			await runApprovals(context);
			return 0;
		case 'account-access':
			await runAccountAccess(
				parsed.accountAccess ?? { action: 'status' },
				context,
			);
			return 0;
		case 'approve':
		case 'deny':
			await runResolveApproval(
				parsed.command,
				parsed.approvalId as string,
				context,
			);
			return 0;
		case 'reset-identity':
			await runResetIdentity(parsed.options, context);
			return 0;
	}
}

/** Errors the operator caused or must act on print as one line, not a trace. */
const EXPECTED_ERRORS = [
	UsageError,
	UnsupportedHostError,
	ScopeError,
	NotInstalledError,
	ContainerManagedError,
	RelocatedRootError,
	VerificationError,
	ManifestError,
	SocketError,
];

try {
	process.exitCode = await main(process.argv.slice(2));
} catch (error) {
	const expected =
		EXPECTED_ERRORS.some((kind) => error instanceof kind) ||
		(error instanceof Error && error.name.endsWith('Error'));
	process.stderr.write(
		`${error instanceof Error ? error.message : String(error)}\n`,
	);
	if (error instanceof UsageError)
		process.stderr.write('\nRun `terminay --help` for usage.\n');
	if (
		!expected &&
		error instanceof Error &&
		error.stack !== undefined &&
		process.env.TERMINAY_DEBUG === '1'
	) {
		process.stderr.write(`${error.stack}\n`);
	}
	process.exitCode = 1;
}
