import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { dirname } from 'node:path';
import {
	assertRootForSystemScope,
	type ElevationSpawner,
	elevatedArguments,
	elevateThroughSudo,
	ensureLoginShell,
	prepareDataRoot,
	selectRunAs,
	selectScope,
	shellQuote,
} from '../account.js';
import {
	defaultDirectOrigin,
	derivePublicHost,
	PUBLIC_HOST_NEEDS_LITERAL,
} from '../address.js';
import { ADVERTISED_PORT_SPAN } from '../advertise.js';
import {
	type AppArmorHost,
	installBotAppArmorProfile,
	reportAppArmorInstall,
} from '../apparmor.js';
import type { DaemonOptions, InstallScope } from '../args.js';
import { type CommandContext, serviceNode } from '../context.js';
import {
	discardDownloads,
	downloadAsset,
	downloadBytes,
	downloadText,
} from '../download.js';
import { installUpgradeHelper } from '../helper.js';
import {
	activate,
	installArchive,
	installedVersions,
	retain,
} from '../install.js';
import { installLauncher } from '../launcher.js';
import {
	type InstallLayout,
	type InstallRecord,
	installLayout,
	writeInstallRecord,
} from '../layout.js';
import { releaseSharesTmpSafely } from '../manifest.js';
import { hostArchitecture } from '../platform.js';
import {
	defaultStreams,
	isInteractive,
	type PromptStreams,
} from '../prompt.js';
import { type ResolvedRef, resolveRef } from '../resolve.js';
import { installResourceGrants } from '../resourceGrants.js';
import { approvalSocketPath, sendAsUser } from '../socket.js';
import { buildFromSource } from '../source.js';
import { createSystemd } from '../systemd.js';
import {
	parseEnvironmentFile,
	renderEnvironmentFile,
	renderUnit,
} from '../unit.js';
import {
	describeFailures,
	type UsableReport,
	verifyUsable,
} from '../usable.js';
import { verifyArchive } from '../verify.js';
import { runPairing } from './pairing.js';
import { installDesktopSetupHelper } from '../desktopHelper.js';

/**
 * `daemon install` — one command from a clean Linux box to a running,
 * exposed, pairable server.
 *
 * The order matters: resolve, download, verify, unpack, verify again against
 * the manifest, and only then touch systemd. Everything that can fail on the
 * operator's behalf fails before the machine has been changed.
 */

export const DEFAULT_PORT = 8443;
export const DEFAULT_HEALTH_PORT = 8444;
/** The production hosted endpoints (ADR-0136). The server validates them. */
export const DEFAULT_APP_SERVER = 'https://app.terminay.com';
export const DEFAULT_SESSION_SERVER = 'https://<session>.terminay.com';
export const DEFAULT_EXPOSE = 'hosted,direct';

export function assertDirectOrigin(value: string): void {
	let origin: URL;
	try {
		origin = new URL(value);
	} catch {
		throw new Error('--direct-origin must be a valid HTTPS origin.');
	}
	if (
		origin.protocol !== 'https:' ||
		origin.username !== '' ||
		origin.password !== '' ||
		origin.pathname !== '/' ||
		origin.search !== '' ||
		origin.hash !== ''
	)
		throw new Error(
			'--direct-origin must be a valid HTTPS origin without credentials, a path, query, or fragment.',
		);
}

export function shouldWarnMissingAdvertisedUdp(
	directOrigin: string,
	advertisedAddress: string | undefined,
): boolean {
	if (advertisedAddress?.trim()) return false;
	let host: string;
	try {
		host = new URL(directOrigin).hostname
			.replace(/^\[|\]$/gu, '')
			.toLowerCase();
	} catch {
		return false;
	}
	return ['localhost', '127.0.0.1', '::1'].includes(host);
}

export interface InstallDependencies {
	readonly home?: string;
	readonly streams?: PromptStreams;
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly write?: (line: string) => void;
	readonly repository?: string;
	readonly apiBase?: string;
	readonly webBase?: string;
	readonly architecture?: 'x64' | 'arm64';
	readonly serverId?: string;
	readonly uid?: number;
	readonly readinessTimeoutMs?: number;
	/**
	 * Verify against this key instead of the embedded one. A test seam for
	 * fixtures signed by a throwaway key; it still demands a valid signature,
	 * so it relaxes nothing. The `terminay` binary never passes it.
	 */
	readonly releasePublicKeyPem?: string;
	/**
	 * Install an archive already on this disk instead of resolving a release.
	 * It is treated exactly as a source build is — no publisher, so no
	 * signature, and the manifest checked as always — which is what the
	 * systemd container smoke installs. The `terminay` binary never passes it.
	 */
	readonly localArchivePath?: string;
	/** Relocates the system layout for the tests, which cannot write `/opt`. */
	readonly systemRoot?: string;
	/** The command line as typed, so a re-run through `sudo` repeats it. */
	readonly argv?: readonly string[];
	/** Runs `sudo`. Overridden by tests. */
	readonly elevate?: ElevationSpawner;
	/** Decides whether the installed server is usable. Overridden by tests. */
	readonly verify?: () => Promise<UsableReport>;
	/** The pairing session an interactive install ends in. Overridden by tests. */
	readonly pair?: (context: CommandContext) => Promise<unknown>;
	/** Where the bot AppArmor profile goes. Overridden by tests. */
	readonly appArmor?: AppArmorHost;
	/** The host's memory. Overridden by tests. */
	readonly memoryBytes?: number;
}

/** The install ran again as root, through `sudo`, and this is how it ended. */
export interface ElevatedInstall {
	readonly elevated: true;
	readonly exitCode: number;
}

export interface InstallResult {
	readonly version: string;
	readonly channel: string;
	readonly revision: string;
	readonly publicHost?: string;
	readonly directOrigin?: string;
	readonly advertiseAddress?: string;
	readonly ready: boolean;
}

/** Fetch and verify an archive, or build one when the ref is a source ref. */
async function stageArchive(
	resolved: ResolvedRef,
	layout: InstallLayout,
	write: (line: string) => void,
	publicKeyPem?: string,
): Promise<{ readonly archivePath: string; readonly signed: boolean }> {
	if (resolved.channel === 'source') {
		write(
			`Building ${resolved.sourceRef ?? resolved.version} from source. This takes a while.`,
		);
		const built = await buildFromSource({
			ref: resolved.sourceRef ?? resolved.version,
			...(resolved.revision === undefined
				? {}
				: { revision: resolved.revision }),
			destination: layout.prefix,
			write,
		});
		return { archivePath: built.archivePath, signed: false };
	}
	const assets = resolved.assets;
	if (assets === undefined)
		throw new Error('the resolved release names no archive to download');
	write(
		`Downloading ${resolved.channel === 'tag' ? resolved.version : `${resolved.channel} channel`} …`,
	);
	const asset = await downloadAsset(assets.archive, layout.prefix);
	const [sidecar, signature] = await Promise.all([
		downloadText(assets.sha256),
		downloadBytes(assets.signature),
	]);
	await verifyArchive({
		archivePath: asset.path,
		sidecar,
		signature,
		digest: asset.sha256,
		...(publicKeyPem === undefined ? {} : { publicKeyPem }),
	});
	write('Checksum and signature verified.');
	return { archivePath: asset.path, signed: true };
}

export async function runInstall(
	ref: string | undefined,
	options: DaemonOptions,
	dependencies: InstallDependencies = {},
): Promise<InstallResult | ElevatedInstall> {
	if (
		options.directOrigin !== undefined &&
		(options.expose ?? DEFAULT_EXPOSE).split(',').includes('direct')
	)
		assertDirectOrigin(options.directOrigin);
	const home = dependencies.home ?? homedir();
	const streams = dependencies.streams ?? defaultStreams();
	const write =
		dependencies.write ?? ((line: string) => process.stdout.write(`${line}\n`));

	const scope: InstallScope = await selectScope({
		...(options.scope === undefined ? {} : { requested: options.scope }),
		streams,
	});
	const uid = dependencies.uid ?? process.getuid?.();
	if (scope === 'system' && uid !== 0) {
		const elevated = elevatedArguments({
			argv: dependencies.argv ?? [
				'daemon',
				'install',
				...(ref === undefined ? [] : [ref]),
			],
		});
		const exitCode = await elevateThroughSudo({
			arguments: elevated,
			streams,
			...(dependencies.env === undefined ? {} : { env: dependencies.env }),
			...(dependencies.elevate === undefined
				? {}
				: { spawner: dependencies.elevate }),
			write,
		});
		if (exitCode !== undefined)
			return Object.freeze({ elevated: true as const, exitCode });
		assertRootForSystemScope(elevated.map(shellQuote).join(' '), uid);
	}
	const selection = await selectRunAs({
		scope,
		...(options.runAs === undefined ? {} : { requested: options.runAs }),
		streams,
	});

	await ensureLoginShell({ scope, runAs: selection.runAs, write });

	const layout = installLayout(scope, home, dependencies.systemRoot);
	const architecture = dependencies.architecture ?? hostArchitecture();
	const resolved: ResolvedRef =
		dependencies.localArchivePath === undefined
			? await resolveRef(ref, {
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
				})
			: Object.freeze({ channel: 'source' as const, version: 'local' });

	await mkdir(layout.prefix, { recursive: true, mode: 0o755 });
	// The downloaded archive is only an input to unpacking: whether that
	// succeeds or anything before it fails, it must not stay behind to be
	// resumed by the next install.
	let installed: Awaited<ReturnType<typeof installArchive>>;
	try {
		const staged =
			dependencies.localArchivePath === undefined
				? await stageArchive(
						resolved,
						layout,
						write,
						dependencies.releasePublicKeyPem,
					)
				: { archivePath: dependencies.localArchivePath, signed: false };
		installed = await installArchive({
			layout,
			archivePath: staged.archivePath,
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
		await discardDownloads(layout.prefix).catch(() => undefined);
		throw error;
	}
	await discardDownloads(layout.prefix);

	const port = options.port ?? DEFAULT_PORT;
	const dataRoot = layout.defaultDataRoot;
	await prepareDataRoot(dataRoot, selection.runAs, scope);

	// A reinstall keeps the identity paired devices already know.
	const existing = parseEnvironmentFile(
		await readFile(layout.environmentFile, 'utf8').catch(() => ''),
	);
	const serverId =
		existing.TERMINAY_SERVER_ID ?? dependencies.serverId ?? hostname();

	const expose = options.expose ?? DEFAULT_EXPOSE;
	const wantsDirect = expose.split(',').includes('direct');
	// One public host stands for both routes; either setting given by name
	// still wins over what the host derives for it.
	const derived =
		options.publicHost === undefined
			? undefined
			: derivePublicHost(options.publicHost, port);
	const statedOrigin = options.directOrigin ?? derived?.directOrigin;
	const directOrigin = wantsDirect
		? (statedOrigin ?? (await defaultDirectOrigin(port)))
		: statedOrigin;
	// An empty value clears; undefined means the operator said nothing.
	const advertised =
		options.advertiseAddress === undefined
			? derived?.advertiseAddress
			: options.advertiseAddress;
	if (wantsDirect && directOrigin === undefined) {
		throw new Error(
			'direct exposure needs an origin devices can reach, and this machine has no routable address to derive one from. Pass --direct-origin https://<host>:<port>.',
		);
	}

	await mkdir(dirname(layout.environmentFile), {
		recursive: true,
		mode: 0o755,
	});
	await writeFile(
		layout.environmentFile,
		renderEnvironmentFile({
			serverId,
			dataRoot,
			projectRoot: options.projectRoot ?? selection.home,
			port,
			healthPort: DEFAULT_HEALTH_PORT,
			expose,
			appServer: options.appServer ?? DEFAULT_APP_SERVER,
			sessionServer: options.sessionServer ?? DEFAULT_SESSION_SERVER,
			...(options.publicHost === undefined
				? {}
				: { publicHost: options.publicHost }),
			...(directOrigin === undefined ? {} : { directOrigin }),
			...(advertised === undefined ? {} : { advertiseAddress: advertised }),
			uiBundle: `${layout.currentLink}/ui`,
		}),
		{ mode: 0o640 },
	);
	// Readable only by the account the service runs as.
	await chmod(layout.environmentFile, 0o640);

	await activate(layout, installed.name);
	await installLauncher({
		layout,
		write,
		...(dependencies.env === undefined ? {} : { env: dependencies.env }),
	});

	await mkdir(dirname(layout.unitPath), { recursive: true, mode: 0o755 });
	await writeFile(
		layout.unitPath,
		renderUnit({
			layout,
			runAs: selection.runAs,
			workingDirectory: options.projectRoot ?? selection.home,
			sharedTmpSafe: releaseSharesTmpSafely(installed.manifest),
		}),
		{ mode: 0o644 },
	);

	// Before the service starts, so its first bot containers can use it
	// (ADR-0120). Only root on a system-scope install writes host policy.
	if (scope === 'system')
		reportAppArmorInstall(
			await installBotAppArmorProfile(dependencies.appArmor),
			write,
		);

	const systemd = createSystemd({
		scope,
		...(dependencies.env === undefined ? {} : { env: dependencies.env }),
	});
	await installResourceGrants({
		layout,
		systemd,
		write,
		uid,
		memoryBytes: dependencies.memoryBytes,
	});
	await systemd.daemonReload();
	if (scope === 'user') await systemd.enableLinger(selection.runAs);
	// `enable --now` starts a stopped unit and does nothing to a running one.
	// Install rewrites the environment file every time, so on a machine whose
	// service is already up the two would disagree: the operator reads the new
	// configuration in this command's output while the process serves the old.
	if (await systemd.isActive()) {
		await systemd.enable();
		await systemd.restart();
	} else {
		await systemd.enableNow();
	}
	// A system-scope service runs as an account that cannot restart its own
	// unit, so root leaves it a helper that can upgrade it (see `helper.ts`).
	// A user-scope service upgrades as itself and has none.
	if (scope === 'system') {
		await installUpgradeHelper({ layout, runAs: selection.runAs, systemd });
		// And one that can install what the server desktop needs, when someone
		// asks for the desktop (see `desktopHelper.ts`). It installs nothing now.
		await installDesktopSetupHelper({
			layout,
			runAs: selection.runAs,
			systemd,
		});
	}

	const report = await (
		dependencies.verify ??
		(() =>
			verifyUsable(
				{ healthPort: DEFAULT_HEALTH_PORT, runAs: selection.runAs },
				{
					send: (request) =>
						sendAsUser(
							approvalSocketPath(dataRoot),
							request,
							selection.runAs,
							undefined,
							undefined,
							serviceNode(layout),
						),
					...(dependencies.readinessTimeoutMs === undefined
						? {}
						: { timeoutMs: dependencies.readinessTimeoutMs }),
				},
			))
	)();
	const ready = report.usable;

	const record: InstallRecord = {
		schemaVersion: 1,
		scope,
		channel: resolved.channel,
		version: installed.manifest.version,
		revision: installed.manifest.revision,
		...(resolved.publishedAt === undefined
			? {}
			: { publishedAt: resolved.publishedAt }),
		runAs: selection.runAs,
		dataRoot,
		projectRoot: options.projectRoot ?? selection.home,
		port,
		healthPort: DEFAULT_HEALTH_PORT,
		expose,
		appServer: options.appServer ?? DEFAULT_APP_SERVER,
		sessionServer: options.sessionServer ?? DEFAULT_SESSION_SERVER,
		...(options.publicHost === undefined
			? {}
			: { publicHost: options.publicHost }),
		...(directOrigin === undefined ? {} : { directOrigin }),
		...(advertised === undefined || advertised === ''
			? {}
			: { advertiseAddress: advertised }),
		installedAt: new Date().toISOString(),
	};
	await writeInstallRecord(layout, record);
	await retain(layout, [
		installed.name,
		...(await installedVersions(layout))
			.filter((name) => name !== installed.name)
			.slice(-1),
	]);

	write('');
	write(
		`Terminay Server ${installed.manifest.version} is installed${ready ? ' and running' : ', but it is not usable yet'}.`,
	);
	write(`  scope        ${scope}`);
	write(`  runs as      ${selection.runAs}`);
	write(`  channel      ${resolved.channel}`);
	write(`  data root    ${dataRoot}`);
	write(`  exposure     ${expose}`);
	if (options.publicHost !== undefined)
		write(`  public host  ${options.publicHost}`);
	if (advertised !== undefined && advertised !== '') {
		const first = Number(advertised.slice(advertised.lastIndexOf(':') + 1));
		const last = first + ADVERTISED_PORT_SPAN - 1;
		write(`  advertised   ${advertised}`);
		write('');
		write(
			`UDP ports ${first}-${last} must reach this machine for that address to work.`,
		);
		write(
			'Forwarding them is the one step this command cannot take for you — in',
		);
		write(
			`Docker, publish them with -p ${first}-${last}:${first}-${last}/udp.`,
		);
	}
	if (directOrigin !== undefined) {
		write(`  direct URL   ${directOrigin}`);
		write('');
		write(
			'If devices cannot reach that address — the machine is behind NAT, or has a',
		);
		write('DNS name — reinstall with --direct-origin https://<host>:<port>.');
		if (shouldWarnMissingAdvertisedUdp(directOrigin, advertised)) {
			write(
				'WARNING: this loopback origin only routes signaling. In a container, publish the WebRTC UDP port range and set --advertise-address to a host-reachable address:port, or peers may connect briefly and then drop.',
			);
		}
	}
	if (
		derived !== undefined &&
		(advertised === undefined || advertised === '')
	) {
		write('');
		write(PUBLIC_HOST_NEEDS_LITERAL);
	}
	if (!ready) {
		write('');
		write('These checks failed:');
		for (const line of describeFailures(report)) write(line);
		if (report.health === undefined) {
			write('');
			write('Recent log lines:');
			write(await systemd.journal(20));
		}
		write('');
		write('Check again with:  terminay daemon doctor');
		write('Once it passes, pair a device with:  terminay daemon qr-code');
	} else if (isInteractive(streams)) {
		// Pairing is the next step anyway, so it follows here rather than
		// being one more command to find.
		write('');
		write(
			'Pair a device now. Ctrl+C ends pairing; the server keeps running, and `terminay daemon qr-code` brings this back.',
		);
		write('');
		const context: CommandContext = {
			layout,
			record,
			systemd,
			write,
		};
		// The install has succeeded whatever happens here, so a pairing
		// failure is reported, not turned into a failed install.
		try {
			await (dependencies.pair ?? ((ctx) => runPairing(options, ctx)))(context);
		} catch (error) {
			write(
				`Pairing stopped: ${error instanceof Error ? error.message : String(error)}`,
			);
			write('Try again with:  terminay daemon qr-code');
		}
	} else {
		write('');
		write('Pair a device with:  terminay daemon qr-code');
	}

	return Object.freeze({
		version: installed.manifest.version,
		channel: resolved.channel,
		revision: installed.manifest.revision,
		...(options.publicHost === undefined
			? {}
			: { publicHost: options.publicHost }),
		...(directOrigin === undefined ? {} : { directOrigin }),
		...(advertised === undefined || advertised === ''
			? {}
			: { advertiseAddress: advertised }),
		ready,
	});
}
