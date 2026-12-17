import { execFile } from 'node:child_process';
import { chmod, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ensureLoginShell } from '../account.js';
import { derivePublicHost, PUBLIC_HOST_NEEDS_LITERAL } from '../address.js';
import { ADVERTISED_PORT_SPAN } from '../advertise.js';
import {
	type AppArmorHost,
	installBotAppArmorProfile,
	reportAppArmorInstall,
} from '../apparmor.js';
import type { DaemonOptions } from '../args.js';
import { type CommandContext, sendToInstalledServer } from '../context.js';
import {
	discardDownloads,
	downloadAsset,
	downloadBytes,
	downloadText,
} from '../download.js';
import { waitForReady } from '../health.js';
import {
	installLatestHelperInstalled,
	installUpgradeHelper,
	isUpgradeHelperProcess,
	upgradeHelperInstalled,
} from '../helper.js';
import { activate, activeVersion, installArchive, retain } from '../install.js';
import { installLauncher } from '../launcher.js';
import { stagedName, versionDirectory, writeInstallRecord } from '../layout.js';
import { readArchiveManifest, releaseSharesTmpSafely } from '../manifest.js';
import { releaseLabel, UpgradeRun } from '../outcome.js';
import {
	assertChannelToFollow,
	NoChannelError,
	orderAgainstInstalled,
	resolveUpgradeTarget,
} from '../plan.js';
import { hostArchitecture } from '../platform.js';
import type { ResolvedRef } from '../resolve.js';
import { installResourceGrants } from '../resourceGrants.js';
import { buildFromSource } from '../source.js';
import {
	unitForRelease,
	unitMatchesRelease,
	withEnvironmentValue,
	unitSafetyMessages,
	withUnitSafety,
} from '../unit.js';
import { describeFailures, serverFailed, verifyUsable } from '../usable.js';
import { verifyArchive } from '../verify.js';
import { installDesktopSetupHelper } from '../desktopHelper.js';

/**
 * `daemon upgrade` — follow the installed channel, and never leave the machine
 * without a working server.
 *
 * The sequence is the one the release and update policy names: verify, stage
 * beside the running version, stop, switch, start, wait for readiness, and on
 * failure switch back and start what was working. No server state in the data
 * root is read or written, so a rollback restores the previous version against
 * the same state it was already running with.
 *
 * Every run holds the install-wide lock and leaves a start record and then
 * exactly one ending beside `versions/` (see `outcome.ts`), because the
 * server that asked for the upgrade is restarted by it, or cannot see it at
 * all through the helper, and has no other way to learn how it ended
 * (ADR-0125).
 */

export interface UpgradeDependencies {
	readonly repository?: string;
	readonly apiBase?: string;
	readonly webBase?: string;
	readonly architecture?: 'x64' | 'arm64';
	readonly readinessTimeoutMs?: number;
	/** See `InstallDependencies.releasePublicKeyPem`: a test seam, not a bypass. */
	readonly releasePublicKeyPem?: string;
	/** Who is running this. Overridden by tests; root maintains the helper. */
	readonly uid?: number;
	readonly env?: Readonly<Record<string, string | undefined>>;
	/** Where the bot AppArmor profile goes. Overridden by tests. */
	readonly appArmor?: AppArmorHost;
	/** The host's memory. Overridden by tests. */
	readonly memoryBytes?: number;
	/**
	 * Runs the new release's `daemon host-setup` after the switch. Overridden
	 * by tests; the default executes `<release>/bin/terminay`.
	 */
	readonly runReleaseHostSetup?: (releaseDirectory: string) => Promise<void>;
	/** Whether a lock holder still runs. Overridden by tests. */
	readonly isRunning?: (pid: number) => boolean;
}

export interface UpgradeResult {
	readonly from: string;
	readonly to: string;
	readonly rolledBack: boolean;
	readonly upToDate: boolean;
}

export class UpgradeError extends Error {}

/**
 * Fetch a release archive and verify it against its published checksum and
 * the release signature, or build one when the reference is a source ref.
 * Shared by every upgrade path, so none of them can verify less than another.
 */
export async function obtainArchive(options: {
	readonly resolved: ResolvedRef;
	/** Where the download is staged; discarded by the caller afterwards. */
	readonly prefix: string;
	readonly write: (line: string) => void;
	readonly releasePublicKeyPem?: string;
}): Promise<string> {
	const { resolved, prefix, write } = options;
	if (resolved.channel === 'source') {
		write(
			`Building ${resolved.sourceRef ?? resolved.version} from source. This takes a while.`,
		);
		const built = await buildFromSource({
			ref: resolved.sourceRef ?? resolved.version,
			...(resolved.revision === undefined
				? {}
				: { revision: resolved.revision }),
			destination: prefix,
			write,
		});
		return built.archivePath;
	}
	const assets = resolved.assets;
	if (assets === undefined)
		throw new UpgradeError('the resolved release names no archive to download');
	write('Downloading and verifying …');
	const asset = await downloadAsset(assets.archive, prefix);
	const [sidecar, signature] = await Promise.all([
		downloadText(assets.sha256),
		downloadBytes(assets.signature),
	]);
	await verifyArchive({
		archivePath: asset.path,
		sidecar,
		signature,
		digest: asset.sha256,
		...(options.releasePublicKeyPem === undefined
			? {}
			: { publicKeyPem: options.releasePublicKeyPem }),
	});
	return asset.path;
}

const HOST_SETUP_TIMEOUT_MS = 120_000;

async function runReleaseHostSetup(releaseDirectory: string): Promise<void> {
	const { stdout } = await promisify(execFile)(
		join(releaseDirectory, 'bin', 'terminay'),
		['daemon', 'host-setup'],
		{ timeout: HOST_SETUP_TIMEOUT_MS },
	);
	for (const line of stdout.split('\n'))
		if (line.trim() !== '') process.stdout.write(`${line}\n`);
}

function reasonOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Write the service unit through a temporary file and a rename, so a write
 * that fails (a full disk) leaves the unit that was there whole rather than
 * truncated.
 */
async function writeUnit(path: string, contents: string): Promise<void> {
	const temporary = `${path}.tmp`;
	try {
		await writeFile(temporary, contents, { mode: 0o644 });
		// The mode given to writeFile is masked by the umask.
		await chmod(temporary, 0o644);
		await rename(temporary, path);
	} catch (error) {
		await rm(temporary, { force: true }).catch(() => undefined);
		throw error;
	}
}

/** Whether the active release declares it may share the host's `/tmp`. */
async function activeReleaseSharesTmp(
	layout: CommandContext['layout'],
): Promise<boolean> {
	const name = await activeVersion(layout);
	if (name === undefined) return false;
	const manifest = await readArchiveManifest(
		versionDirectory(layout, name),
	).catch(() => undefined);
	return manifest !== undefined && releaseSharesTmpSafely(manifest);
}

/**
 * Put the unit's temporary-directory setting right for the release that is
 * already running, and restart it once so the running service has it.
 *
 * This is the path for every run that does not move to another release:
 * already current, nothing to follow, offline, or a release that could not be
 * staged. It needs nothing from the network, so the server's own repair
 * request (it found itself under a private `/tmp` after an older CLI upgraded
 * it) is honoured whatever else goes wrong.
 */
async function repairUnitInPlace(
	context: CommandContext,
	unit: string,
	sharedTmpSafe: boolean,
	dependencies: UpgradeDependencies,
): Promise<void> {
	const { layout, record, systemd, write } = context;
	const safety = withUnitSafety(unit, layout.scope);
	await writeUnit(layout.unitPath, unitForRelease(safety.unit, sharedTmpSafe));
	await systemd.daemonReload();
	for (const message of unitSafetyMessages(safety)) write(message);
	if (!unitMatchesRelease(safety.unit, sharedTmpSafe))
		write(
			sharedTmpSafe
				? 'Updated the service unit so terminals keep a working /tmp across restarts.'
				: 'Updated the service unit to give this release a private /tmp.',
		);
	await systemd.restart();
	// Not an upgrade, so no upgrade outcome is written: the server sees the
	// repair for itself, by starting with the host's /tmp.
	if (
		(await waitForReady(record.healthPort, dependencies.readinessTimeoutMs)) ===
		undefined
	)
		write('The service was restarted but has not reported ready yet.');
}

export async function runUpgrade(
	ref: string | undefined,
	options: DaemonOptions,
	context: CommandContext,
	dependencies: UpgradeDependencies = {},
): Promise<UpgradeResult> {
	// Checked before anything that needs a channel or the network: a unit
	// whose temporary-directory setting does not match the running release is
	// repaired even when there is nothing to upgrade to.
	const unit = await readFile(context.layout.unitPath, 'utf8').catch(() => '');
	const activeSafe = await activeReleaseSharesTmp(context.layout);
	// So is one without the kill mode or the isolation directives (ADR-0194):
	// the server asks for exactly this when an older CLI upgraded it.
	const repair =
		unit !== '' &&
		(!unitMatchesRelease(unit, activeSafe) ||
			withUnitSafety(unit, context.layout.scope).unit !== unit);
	const progress = { switched: false };
	const { record } = context;
	const run = await UpgradeRun.begin({
		resultPath: context.layout.resultPath,
		from: {
			channel: record.channel,
			version: record.version,
			revision: record.revision,
		},
		...(dependencies.isRunning === undefined
			? {}
			: { isRunning: dependencies.isRunning }),
	});
	try {
		const result = await upgradeRelease(
			ref,
			options,
			context,
			dependencies,
			progress,
			run,
		);
		if (repair && !progress.switched)
			await repairUnitInPlace(context, unit, activeSafe, dependencies);
		// Already current: the one path that returns without an ending.
		await run.end(result.upToDate ? 'unchanged' : 'succeeded');
		return result;
	} catch (error) {
		// The run's ending is recorded whatever the repair does.
		if (repair && !progress.switched)
			await repairUnitInPlace(context, unit, activeSafe, dependencies).catch(
				(repairError: unknown) =>
					context.write(
						`Warning: the service unit could not be repaired (${reasonOf(repairError)}).`,
					),
			);
		await run
			.end('failed', {
				reason: progress.switched
					? `the upgrade stopped part-way: ${reasonOf(error)}`
					: `nothing was changed: ${reasonOf(error)}`,
			})
			.catch(() => undefined);
		throw error;
	} finally {
		await run.release();
	}
}

async function upgradeRelease(
	ref: string | undefined,
	options: DaemonOptions,
	context: CommandContext,
	dependencies: UpgradeDependencies,
	progress: { switched: boolean },
	run: UpgradeRun,
): Promise<UpgradeResult> {
	const { layout, record, systemd, write } = context;

	// A system-scope service cannot upgrade itself, so root leaves it the
	// helper that can (see `helper.ts`). An install made before the helper
	// existed gains it here, on the one manual upgrade it needs — whether or
	// not there turns out to be a newer release to move to. The helper's own
	// oneshot never touches its units while it is running inside one.
	if (
		layout.upgradeHelper !== undefined &&
		(dependencies.uid ?? process.getuid?.()) === 0 &&
		!isUpgradeHelperProcess(dependencies.env) &&
		(!(await upgradeHelperInstalled(layout)) ||
			!(await installLatestHelperInstalled(layout)))
	) {
		await installUpgradeHelper({ layout, runAs: record.runAs, systemd });
		write('Installed the upgrade helper, so this server can upgrade itself.');
	}
	// The desktop-setup helper is kept current on every upgrade root runs,
	// the upgrade helper's own included: these are never the units that run
	// is inside.
	if (
		layout.upgradeHelper !== undefined &&
		(dependencies.uid ?? process.getuid?.()) === 0
	)
		await installDesktopSetupHelper({
			layout,
			runAs: record.runAs,
			systemd,
		}).catch((error: unknown) => {
			write(
				`Warning: the desktop setup helper could not be installed (${error instanceof Error ? error.message : String(error)}). The server desktop can still be set up with \`sudo terminay daemon desktop install\`.`,
			);
		});
	// Root keeps the host's bot AppArmor profile current (ADR-0120), whether or
	// not there is a newer release: `sudo terminay daemon upgrade` is the fix
	// the server names when a bot's browser sandbox is refused.
	if (
		layout.scope === 'system' &&
		(dependencies.uid ?? process.getuid?.()) === 0
	)
		reportAppArmorInstall(
			await installBotAppArmorProfile(dependencies.appArmor),
			write,
		);
	// So are the server's memory and disk priority (ADR-0218). A release that
	// is switched to below writes its own from its host setup.
	await installResourceGrants({
		layout,
		systemd,
		write,
		uid: dependencies.uid,
		memoryBytes: dependencies.memoryBytes,
	});
	// An account created before it was given a login shell is corrected on
	// the upgrade that reaches it; the helper's oneshot runs as root too.
	if ((dependencies.uid ?? process.getuid?.()) === 0)
		await ensureLoginShell({
			scope: layout.scope,
			runAs: record.runAs,
			write,
		});

	let architecture: 'x64' | 'arm64';
	let resolved: ResolvedRef;
	try {
		// Said before anything else is asked of the machine: an install with
		// no channel has nothing to resolve, whatever host it is on.
		assertChannelToFollow(ref, record);
		architecture = dependencies.architecture ?? hostArchitecture();
		resolved = await resolveUpgradeTarget(ref, record, {
			architecture,
			...(dependencies.repository === undefined
				? {}
				: { repository: dependencies.repository }),
			...(dependencies.apiBase === undefined
				? {}
				: { apiBase: dependencies.apiBase }),
			...(dependencies.webBase === undefined
				? {}
				: { webBase: dependencies.webBase }),
		});
	} catch (error) {
		if (error instanceof NoChannelError) throw new UpgradeError(error.message);
		throw error;
	}

	const order = orderAgainstInstalled(resolved, record);
	if (order === 'same') {
		write(
			resolved.channel === 'tag'
				? `Already on ${record.version}. Nothing to do.`
				: `Already on the newest ${record.channel} build. Nothing to do.`,
		);
		return Object.freeze({
			from: record.version,
			to: record.version,
			rolledBack: false,
			upToDate: true,
		});
	}
	if (order === 'older' && !options.allowDowngrade) {
		throw new UpgradeError(
			resolved.channel === 'tag'
				? `refusing to move from ${record.version} down to ${resolved.version}. Pass --allow-downgrade if that is what you want.`
				: `the ${resolved.channel} release published at ${resolved.publishedAt} is older than the installed one from ${record.publishedAt}. Pass --allow-downgrade to install it anyway.`,
		);
	}

	const previous =
		(await activeVersion(layout)) ??
		stagedName(record.channel, record.version, record.revision);

	// Staged beside the running version: nothing below this point has stopped
	// the service yet.
	let installed: Awaited<ReturnType<typeof installArchive>>;
	try {
		const archivePath = await obtainArchive({
			resolved,
			prefix: layout.prefix,
			write,
			...(dependencies.releasePublicKeyPem === undefined
				? {}
				: { releasePublicKeyPem: dependencies.releasePublicKeyPem }),
		});
		installed = await installArchive({
			layout,
			archivePath,
			channel: resolved.channel,
			expected: {
				channel: resolved.channel,
				architecture,
				...(resolved.channel === 'tag' ? { version: resolved.version } : {}),
				...(resolved.revision === undefined
					? {}
					: { revision: resolved.revision }),
			},
		});
	} catch (error) {
		// Nothing was switched, so the release that was running still is. The
		// record says so, because a server that asked for this upgrade through
		// the helper sees neither this process nor its exit status.
		await run
			.end('failed', {
				...(resolved.revision === undefined
					? {
							toLabel: releaseLabel(
								resolved.channel,
								resolved.version,
								undefined,
							),
						}
					: {
							to: {
								channel: resolved.channel,
								version: resolved.version,
								revision: resolved.revision,
							},
						}),
				reason: `the new release could not be staged, so nothing was changed: ${reasonOf(error)}`,
			})
			.catch(() => undefined);
		await discardDownloads(layout.prefix).catch(() => undefined);
		throw error;
	}
	await discardDownloads(layout.prefix);
	const toRelease = {
		channel: resolved.channel,
		version: installed.manifest.version,
		revision: installed.manifest.revision,
	};

	if (installed.name === previous) {
		write(`Already running ${installed.manifest.version}. Nothing to do.`);
		// The build is the one already running, but the record may not have
		// known when it was published. Learning it here is what lets the next
		// check answer from the release metadata alone.
		if (
			resolved.publishedAt !== undefined &&
			resolved.publishedAt !== record.publishedAt &&
			resolved.channel === record.channel
		) {
			await writeInstallRecord(layout, {
				...record,
				publishedAt: resolved.publishedAt,
			});
		}
		return Object.freeze({
			from: record.version,
			to: installed.manifest.version,
			rolledBack: false,
			upToDate: true,
		});
	}

	write(`Upgrading ${record.version} → ${installed.manifest.version} …`);
	// A unit written before terminal sessions outlived the server stops its
	// whole control group, which would end every shell on this very upgrade.
	// It is repaired before the stop, so the stop already honours it.
	// Nor may one terminal running out of memory stop the server (ADR-0194).
	// Rollback keeps both: an older release runs unchanged under them.
	const unitBefore = await readFile(layout.unitPath, 'utf8').catch(() => '');
	const safety = withUnitSafety(unitBefore, layout.scope);
	const unitAfter = safety.unit;
	if (unitAfter !== unitBefore) {
		await writeUnit(layout.unitPath, unitAfter);
		await systemd.daemonReload();
		for (const message of unitSafetyMessages(safety)) write(message);
	}
	// Changed only between the stop and the start, and put back exactly on
	// rollback: the release that runs decides whether it may share /tmp
	// (ADR-0116), so an older one never runs without its private /tmp.
	const unitForNew = unitForRelease(
		unitAfter,
		releaseSharesTmpSafely(installed.manifest),
	);
	// What the switch got through, so a rollback undoes exactly that. The step
	// names are fixed phrases: the recorded reason never carries raw error
	// text, which can name paths and accounts (ADR-0125).
	let step = 'switching to it';
	let unitRewritten = false;
	let failure: { readonly step: string; readonly error: string } | undefined;
	let started = false;
	progress.switched = true;
	await systemd.stop();
	// From the stop to the start, every failure ends in the rollback below:
	// nothing may leave the service stopped with nobody to start it.
	try {
		await activate(layout, installed.name);
		if (unitForNew !== unitAfter) {
			step = 'rewriting the service unit';
			await writeUnit(layout.unitPath, unitForNew);
			unitRewritten = true;
			step = 'reloading the service manager';
			await systemd.daemonReload();
			write(
				releaseSharesTmpSafely(installed.manifest)
					? 'Updated the service unit so terminals keep a working /tmp across restarts.'
					: 'Updated the service unit to give this release a private /tmp.',
			);
		}
		step = 'starting it';
		// This process is the release being replaced, so the release being
		// installed applies its own host setup before it starts. A failure is a
		// warning: the server runs without it.
		if (
			layout.scope === 'system' &&
			(dependencies.uid ?? process.getuid?.()) === 0
		)
			await (dependencies.runReleaseHostSetup ?? runReleaseHostSetup)(
				versionDirectory(layout, installed.name),
			).catch((error: unknown) =>
				write(
					`Warning: the new release's host setup did not complete (${reasonOf(error)}).`,
				),
			);
		// A unit that will not start is the same failure as one that starts and
		// never reports ready: either way the previous version goes back.
		started = await systemd.start().then(
			() => true,
			() => false,
		);
	} catch (error) {
		failure = { step, error: reasonOf(error) };
	}

	// Outside the rollback's reach on purpose: a check that throws on this
	// side says nothing about whether the server is healthy.
	const usable = started
		? await verifyUsable(record, {
				send: (request) => sendToInstalledServer(context, request),
				...(dependencies.readinessTimeoutMs === undefined
					? {}
					: { timeoutMs: dependencies.readinessTimeoutMs }),
			})
		: undefined;
	if (usable !== undefined && !usable.usable && !serverFailed(usable)) {
		// The server is fine; only this side could not reach its socket.
		for (const line of describeFailures(usable)) write(line);
	}
	if (failure !== undefined || usable === undefined || serverFailed(usable)) {
		if (failure !== undefined)
			write(
				`The upgrade failed while ${failure.step} (${failure.error}). Rolling back.`,
			);
		else {
			write('The upgraded server is not usable. Rolling back.');
			if (usable !== undefined)
				for (const line of describeFailures(usable)) write(line);
		}
		const cause =
			failure === undefined
				? `the upgrade to ${installed.manifest.version} did not become ready`
				: `the upgrade to ${installed.manifest.version} failed while ${failure.step}`;
		// Ends the run as failed through `runUpgrade`, with the service left
		// stopped: starting would run a release that just failed, or the
		// previous one under a unit it must not run with (ADR-0116).
		const leaveStopped = async (
			what: string,
			error: unknown,
		): Promise<never> => {
			write(`Could not ${what} (${reasonOf(error)}).`);
			const reason = `${cause}, and ${what} failed, so the service was left stopped.`;
			// Recorded here, where the attempted release is known; the ending
			// `runUpgrade` would write after this is then ignored.
			await run.end('failed', { to: toRelease, reason }).catch(() => undefined);
			throw new UpgradeError(reason);
		};
		await systemd.stop().catch(() => undefined);
		if (unitRewritten) {
			// The forward reload was attempted whenever the unit was rewritten,
			// and one that reported failure (a D-Bus timeout) may still have
			// loaded the new unit: the restore must reload before any start.
			await writeUnit(layout.unitPath, unitAfter).catch((error: unknown) =>
				leaveStopped(
					`putting back the unit ${record.version} ran under`,
					error,
				),
			);
			await systemd
				.daemonReload()
				.catch((error: unknown) =>
					leaveStopped('reloading the service manager', error),
				);
		}
		// One atomic rename: when it fails, `current` may still name the
		// previous release because the forward switch never happened either.
		await activate(layout, previous).catch(async (error: unknown) => {
			if ((await activeVersion(layout)) !== previous)
				await leaveStopped(`switching back to ${record.version}`, error);
		});
		const restarted = await systemd.start().then(
			() => true,
			() => false,
		);
		const recovered =
			restarted &&
			(await waitForReady(
				record.healthPort,
				dependencies.readinessTimeoutMs,
			)) !== undefined;
		const reason = `${cause}, so ${record.version} was restored and ${recovered ? 'is running again' : 'was started, but has not reported ready either'}.`;
		await run
			.end('rolled-back', { to: toRelease, reason })
			.catch(() => undefined);
		write(await systemd.journal(20).catch(() => ''));
		throw new UpgradeError(reason);
	}
	// Ready on the new release: that is the outcome, and nothing below may
	// replace it (ADR-0125).
	await run.end('succeeded', { to: toRelease }).catch(() => undefined);
	// An install made before the launcher existed gains it here.
	await installLauncher({
		layout,
		write,
		...(dependencies.env === undefined ? {} : { env: dependencies.env }),
	});

	// A server installed before the renderer directory was written has an
	// environment naming only the local UI bundle, so it pairs a device and then
	// serves a placeholder workspace. The symptom gives no hint that the remedy
	// is an upgrade, so the upgrade repairs it rather than waiting to be asked.
	const environmentBefore = await readFile(
		layout.environmentFile,
		'utf8',
	).catch(() => '');
	if (
		environmentBefore.length > 0 &&
		!/^TERMINAY_UI_RENDERER_DIRECTORY=/mu.test(environmentBefore)
	) {
		const uiBundle = /^TERMINAY_UI_BUNDLE=(.*)$/mu.exec(environmentBefore)?.[1];
		if (uiBundle !== undefined && uiBundle.length > 0) {
			await writeFile(
				layout.environmentFile,
				withEnvironmentValue(
					environmentBefore,
					'TERMINAY_UI_RENDERER_DIRECTORY',
					uiBundle,
				),
				{ mode: 0o640 },
			);
			write('Added the workspace UI directory the server reads.');
		}
	}

	// A public host given here stands for both routes, exactly as at install.
	// An advertised address given beside it still wins for that one setting,
	// and a host that is a name or loopback leaves the advertised address as it
	// was. Absent, the recorded host and what it derived carry forward untouched.
	const derived =
		options.publicHost === undefined
			? undefined
			: derivePublicHost(options.publicHost, record.port);
	const advertiseAddress =
		options.advertiseAddress ?? derived?.advertiseAddress;

	// How the server is reached lives in the environment file rather than in the
	// version that was staged. Absent, the recorded values carry forward with
	// the rest of the record.
	if (derived !== undefined || advertiseAddress !== undefined) {
		let environment = await readFile(layout.environmentFile, 'utf8').catch(
			() => '',
		);
		if (derived !== undefined) {
			environment = withEnvironmentValue(
				withEnvironmentValue(
					environment,
					'TERMINAY_PUBLIC_HOST',
					options.publicHost,
				),
				'TERMINAY_DIRECT_ORIGIN',
				derived.directOrigin,
			);
		}
		if (advertiseAddress !== undefined) {
			environment = withEnvironmentValue(
				environment,
				'TERMINAY_WEBRTC_ADVERTISE_ADDRESS',
				advertiseAddress === '' ? undefined : advertiseAddress,
			);
		}
		await writeFile(layout.environmentFile, environment, { mode: 0o640 });
		// The upgraded service was started against the previous environment, and
		// a public host is only worth recording if the server is serving it.
		if (derived !== undefined) {
			await systemd.restart();
			await waitForReady(record.healthPort, dependencies.readinessTimeoutMs);
		}
	}

	// Cleared means the key is absent, not present and undefined, so the record
	// is rebuilt without it rather than assigned over.
	const { advertiseAddress: recorded, ...withoutAdvertised } = record;
	const advertisedFields =
		advertiseAddress === undefined
			? recorded === undefined
				? {}
				: { advertiseAddress: recorded }
			: advertiseAddress === ''
				? {}
				: { advertiseAddress };

	await writeInstallRecord(layout, {
		...withoutAdvertised,
		...advertisedFields,
		...(derived === undefined
			? {}
			: {
					publicHost: options.publicHost as string,
					directOrigin: derived.directOrigin,
				}),
		channel: resolved.channel,
		version: installed.manifest.version,
		revision: installed.manifest.revision,
		...(resolved.publishedAt === undefined
			? {}
			: { publishedAt: resolved.publishedAt }),
		installedAt: new Date().toISOString(),
	});
	const removed = await retain(layout, [installed.name, previous]);
	write(
		`Upgraded to ${installed.manifest.version}. Kept ${previous} to roll back to.`,
	);
	if (removed.length > 0)
		write(`Removed older versions: ${removed.join(', ')}.`);
	if (derived !== undefined) {
		const advertised = advertisedFields.advertiseAddress;
		write(`  public host  ${options.publicHost}`);
		write(`  direct URL   ${derived.directOrigin}`);
		if (advertised !== undefined) {
			const first = Number(advertised.slice(advertised.lastIndexOf(':') + 1));
			const last = first + ADVERTISED_PORT_SPAN - 1;
			write(`  advertised   ${advertised}`);
			write(
				`UDP ports ${first}-${last} must reach this machine for that address to work.`,
			);
		}
		if (derived.advertiseAddress === undefined)
			write(PUBLIC_HOST_NEEDS_LITERAL);
	}

	return Object.freeze({
		from: record.version,
		to: installed.manifest.version,
		rolledBack: false,
		upToDate: false,
	});
}
