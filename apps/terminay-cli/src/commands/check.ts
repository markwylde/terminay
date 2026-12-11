import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { DaemonOptions } from '../args.js';
import {
	containerLayout,
	isContainerManaged,
	readStagedRecord,
	runningRelease,
	supervisedServerPid,
} from '../container.js';
import { resolveContext } from '../context.js';
import {
	installLatestHelperInstalled,
	upgradeHelperInstalled,
} from '../helper.js';
import type { InstallLayout } from '../layout.js';
import { readArchiveManifest } from '../manifest.js';
import { readUpgradeOutcome, type UpgradeOutcome } from '../outcome.js';
import { peekPublishedIdentity } from '../peek.js';
import {
	compareVersions,
	type InstalledRelease,
	orderAgainstInstalled,
	type ReleaseSource,
	resolveUpgradeTarget,
} from '../plan.js';
import { hostArchitecture } from '../platform.js';
import type { Architecture } from '../resolve.js';
import { type RecreateDependencies, recreateOffered } from './recreate.js';

/**
 * `daemon upgrade --check` — one line of JSON describing this installation and
 * whether its channel has something newer.
 *
 * This is the whole contract between a server and the upgrader its own release
 * ships. The server knows its version and nothing about how it was installed;
 * the CLI owns the install record, the layout, and release resolution. So the
 * server asks, and reads one line back, rather than learning any of that.
 *
 * It reads only what the account the server runs as can read — the install
 * record, the unit directory, the outcome record — and changes nothing. It
 * exits zero whenever it could describe the installation, including when the
 * release metadata could not be fetched: that is reported as `checkError`
 * beside an otherwise complete description, so the server keeps what it last
 * knew.
 */

/** How an upgrade can be carried out here. A container may gain `recreate`. */
export type UpgradeMode = 'in-place' | 'recreate';

export type UpgradeTrigger =
	| { readonly kind: 'spawn' }
	| {
			readonly kind: 'request-file';
			readonly path: string;
			/** The install-latest helper's request file, when it is installed. */
			readonly latestPath?: string;
	  };

export interface UpgradeCheckReport {
	readonly schemaVersion: 1;
	readonly environment: 'user' | 'system' | 'container';
	readonly installed: {
		readonly channel: string;
		readonly version: string;
		readonly revision: string;
	};
	readonly available: null | {
		readonly version: string;
		readonly revision?: string;
		readonly publishedAt?: string;
	};
	readonly canUpgrade: boolean;
	readonly modes: readonly UpgradeMode[];
	readonly trigger: UpgradeTrigger;
	readonly unavailable: null | {
		readonly reason: string;
		readonly command: string;
	};
	/**
	 * The newest release on the installed channel, whichever way it orders
	 * against the installed one (ADR-0117). Null for a source install, and when
	 * the channel could not be read or ordered.
	 */
	readonly latest: null | {
		readonly version: string;
		readonly revision?: string;
		readonly publishedAt?: string;
		readonly order: 'newer' | 'same' | 'older';
	};
	/**
	 * Why `latest` cannot be installed from here, with the command to run on the
	 * host instead; null when it can.
	 */
	readonly installLatestUnavailable: null | {
		readonly reason: string;
		readonly command: string;
	};
	/**
	 * Where the upgrader writes its run records, so the server can watch it
	 * (ADR-0125). Null when this install has none.
	 */
	readonly recordPath: string | null;
	readonly lastResult: null | Omit<UpgradeOutcome, 'schemaVersion'>;
	readonly checkError?: string;
}

export interface CheckDependencies {
	readonly home?: string;
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly repository?: string;
	readonly apiBase?: string;
	readonly webBase?: string;
	readonly architecture?: Architecture;
	/** Relocates the system layout for the tests. */
	readonly systemRoot?: string;
	/** How a container's Docker socket is reached. Overridden by the tests. */
	readonly recreate?: RecreateDependencies;
}

/** Everything about the installation that does not need the network. */
interface Described {
	readonly environment: UpgradeCheckReport['environment'];
	readonly installed: InstalledRelease;
	readonly architecture: Architecture;
	readonly trigger: UpgradeTrigger;
	readonly unavailable: UpgradeCheckReport['unavailable'];
	readonly resultPath: string;
	/** Why an older latest release cannot be installed here, before ordering it. */
	readonly installLatestUnavailable: UpgradeCheckReport['installLatestUnavailable'];
	/** A container's image release: nothing older than it can run there. */
	readonly floor?: { readonly channel: string; readonly version: string };
}

/**
 * The modes an environment offers. One place, so a mode that needs detecting
 * is added here and nowhere else.
 *
 * A container gains `recreate` only where it could actually be carried out:
 * the Docker socket is mounted and answers this account, the daemon behind it
 * knows this container, and the container is one a replacement can stand in
 * for. Anything short of that offers in-place alone, and says nothing of why:
 * the socket is an operator's opt-in, and its absence is the ordinary case.
 */
async function upgradeModes(
	environment: UpgradeCheckReport['environment'],
	env: Readonly<Record<string, string | undefined>>,
	dependencies: RecreateDependencies | undefined,
): Promise<readonly UpgradeMode[]> {
	if (
		environment === 'container' &&
		(await recreateOffered(env, { ...dependencies, env }))
	)
		return Object.freeze(['in-place', 'recreate'] as const);
	return Object.freeze(['in-place'] as const);
}

async function isFile(path: string): Promise<boolean> {
	return (await stat(path).catch(() => undefined))?.isFile() === true;
}

const NO_CHANNEL =
	'This server was built from source, so it has no release channel to follow and cannot be upgraded from here.';

async function describeService(
	layout: InstallLayout,
	installed: InstalledRelease,
	architecture: Architecture,
): Promise<Described> {
	const shipped = join(layout.currentLink, 'bin/terminay');
	// The upgrader inside the installed release needs no npm on this machine;
	// a release from before the server carried one is upgraded through npx.
	const cli = (await isFile(shipped)) ? shipped : 'npx terminay';
	const command = (argument: string) =>
		layout.scope === 'system'
			? `sudo ${cli} daemon upgrade${argument} --system`
			: `${cli} daemon upgrade${argument} --user`;

	const helper = layout.upgradeHelper;
	const helperReady =
		helper !== undefined &&
		cli === shipped &&
		(await upgradeHelperInstalled(layout));
	const latestReady =
		helperReady && (await installLatestHelperInstalled(layout));
	const trigger: UpgradeTrigger =
		helper !== undefined && helperReady
			? Object.freeze({
					kind: 'request-file',
					path: helper.requestFile,
					...(latestReady ? { latestPath: helper.latestRequestFile } : {}),
				})
			: Object.freeze({ kind: 'spawn' });

	let unavailable: Described['unavailable'] = null;
	if (installed.channel === 'source') {
		unavailable = Object.freeze({
			reason: NO_CHANNEL,
			command: command(' <branch-or-tag>'),
		});
	} else if (layout.scope === 'system' && !helperReady) {
		unavailable = Object.freeze({
			reason:
				'This server needs one manual upgrade before it can be upgraded from here. Run this command once on the machine it is installed on; it installs the helper that lets the server upgrade itself.',
			command: command(''),
		});
	}
	// Installing the latest release may move backwards, which a system-scope
	// server asks for through its second, fixed trigger (ADR-0117).
	let installLatestUnavailable: Described['installLatestUnavailable'] =
		unavailable === null
			? null
			: Object.freeze({
					reason: unavailable.reason,
					command: command(' --allow-downgrade'),
				});
	if (
		installLatestUnavailable === null &&
		layout.scope === 'system' &&
		!latestReady
	) {
		installLatestUnavailable = Object.freeze({
			reason:
				'This server was installed before it could install an older release itself. Run this command once on the machine it is installed on; it installs the release and the helper that lets the server do this itself next time.',
			command: command(' --allow-downgrade'),
		});
	}
	return Object.freeze({
		environment: layout.scope,
		installed,
		architecture,
		trigger,
		unavailable,
		resultPath: layout.resultPath,
		installLatestUnavailable,
	});
}

async function describeContainer(
	env: Readonly<Record<string, string | undefined>>,
): Promise<Described> {
	const layout = containerLayout(env);
	const running = await runningRelease(layout);
	// A container has no install record. What it runs is in the manifest of the
	// release the entrypoint started, and when that build was published is
	// known only for one this container staged itself.
	const staged =
		running.staged === undefined
			? undefined
			: await readStagedRecord(layout, running.staged);
	const installed: InstalledRelease = Object.freeze({
		channel: running.manifest.channel,
		version: running.manifest.version,
		revision: running.manifest.revision,
		...(staged?.publishedAt === undefined
			? {}
			: { publishedAt: staged.publishedAt }),
	});

	let unavailable: Described['unavailable'] = null;
	if (installed.channel === 'source') {
		unavailable = Object.freeze({
			reason:
				'This image was built locally, so it has no release channel to follow. Build or pull a newer image and recreate the container.',
			command: 'docker pull <image>',
		});
	} else if (
		!running.supervised ||
		(await supervisedServerPid(layout)) === undefined
	) {
		unavailable = Object.freeze({
			reason:
				'This container was not started by an entrypoint that can restart the server on a new release. Pull a newer image and recreate the container.',
			command: 'docker pull <image>',
		});
	}
	const image = await readArchiveManifest(layout.imageRelease).catch(
		() => undefined,
	);
	return Object.freeze({
		environment: 'container',
		installed,
		architecture: running.manifest.architecture,
		trigger: Object.freeze({ kind: 'spawn' }),
		unavailable,
		resultPath: layout.resultPath,
		installLatestUnavailable: unavailable,
		...(image === undefined
			? {}
			: {
					floor: Object.freeze({
						channel: image.channel,
						version: image.version,
					}),
				}),
	});
}

/** One line for the server to log, never a page of it. */
function message(error: unknown): string {
	const text = error instanceof Error ? error.message : String(error);
	return text.replace(/\s+/gu, ' ').slice(0, 1024);
}

/**
 * Ask the channel whether it has something newer than what is installed.
 *
 * The ordering is the one `daemon upgrade` itself applies. Where that ordering
 * cannot say — a rolling build whose publication time nothing recorded — the
 * commit the published archive was built from is read instead, and an upgrade
 * is offered only when it is positively a different commit.
 */
export async function findAvailable(
	installed: InstalledRelease,
	source: ReleaseSource,
): Promise<Pick<UpgradeCheckReport, 'available' | 'latest' | 'checkError'>> {
	if (installed.channel === 'source') return { available: null, latest: null };
	try {
		const resolved = await resolveUpgradeTarget(undefined, installed, source);
		const published =
			resolved.publishedAt === undefined
				? {}
				: { publishedAt: resolved.publishedAt };
		// A rolling channel resolves to its asset name ("canary", "main"), not
		// a version; the build's own manifest says which version it is.
		const rolling = resolved.channel !== 'tag' && resolved.assets !== undefined;
		let identity: Awaited<ReturnType<typeof peekPublishedIdentity>>;
		let peeked = false;
		const peek = async () => {
			if (!peeked && resolved.assets !== undefined) {
				peeked = true;
				identity = await peekPublishedIdentity(resolved.assets.archive);
			}
			return identity;
		};
		// A rolling build is named by its revision as well: every build on the
		// channel can share one version string (ADR-0125).
		const nameOf = async (): Promise<{
			readonly version: string;
			readonly revision?: string;
		}> => {
			if (!rolling) return { version: resolved.version };
			const peekedIdentity = await peek().catch(() => undefined);
			return {
				version: peekedIdentity?.version ?? resolved.version,
				...(peekedIdentity?.revision === undefined
					? {}
					: { revision: peekedIdentity.revision }),
			};
		};
		const order = orderAgainstInstalled(resolved, installed);
		if (order === 'newer') {
			const name = await nameOf();
			return {
				available: Object.freeze({ ...name, ...published }),
				latest: Object.freeze({
					...name,
					...published,
					order: 'newer',
				}),
			};
		}
		if (order !== 'unknown')
			return {
				available: null,
				latest: Object.freeze({
					...(order === 'same'
						? { version: installed.version, revision: installed.revision }
						: await nameOf()),
					...published,
					order,
				}),
			};
		if (resolved.assets === undefined) return { available: null, latest: null };
		identity = await peek();
		if (identity === undefined) {
			return {
				available: null,
				latest: null,
				checkError: `the published ${resolved.channel} build does not say which commit it was built from`,
			};
		}
		if (identity.revision === installed.revision)
			return {
				available: null,
				latest: Object.freeze({
					version: installed.version,
					revision: identity.revision,
					...published,
					order: 'same',
				}),
			};
		const different = Object.freeze({
			version: identity.version ?? resolved.version,
			revision: identity.revision,
			...published,
		});
		return {
			available: different,
			latest: Object.freeze({ ...different, order: 'newer' }),
		};
	} catch (error) {
		return { available: null, latest: null, checkError: message(error) };
	}
}

/**
 * Whether a container whose image carries `floor` would pass over a staged
 * `version` on `channel`. Only a tagged release has an order to compare: a
 * rolling build is accepted for as long as the image is the one it was staged
 * over (see `selectRelease`).
 */
export function belowImageFloor(
	floor: { readonly channel: string; readonly version: string },
	channel: string,
	version: string,
): boolean {
	return (
		floor.channel === 'tag' &&
		channel === 'tag' &&
		compareVersions(version, floor.version) < 0
	);
}

/**
 * Why the channel's latest release cannot be installed here, after ordering
 * it. Only a release that is not the installed one is ever installable, and a
 * container cannot run a tagged release older than the one its image carries:
 * its entrypoint would pass the staged release over.
 */
function installLatestBlocked(
	described: Described,
	latest: UpgradeCheckReport['latest'],
): UpgradeCheckReport['installLatestUnavailable'] {
	if (described.installLatestUnavailable !== null)
		return described.installLatestUnavailable;
	if (latest === null || latest.order !== 'older') return null;
	const floor = described.floor;
	if (
		floor !== undefined &&
		belowImageFloor(floor, described.installed.channel, latest.version)
	)
		return Object.freeze({
			reason: `This container's image carries ${floor.version}, and a container never runs a release older than its image. Its image tag decides its version: pull the tag you want and recreate the container.`,
			command: 'docker pull <image>',
		});
	return null;
}

export async function runUpgradeCheck(
	options: DaemonOptions,
	dependencies: CheckDependencies = {},
): Promise<UpgradeCheckReport> {
	const env = dependencies.env ?? process.env;
	let described: Described;
	if (isContainerManaged(env)) {
		described = await describeContainer(env);
	} else {
		const { layout, record } = await resolveContext({
			options,
			...(dependencies.home === undefined ? {} : { home: dependencies.home }),
			...(dependencies.env === undefined ? {} : { env: dependencies.env }),
			...(dependencies.systemRoot === undefined
				? {}
				: { systemRoot: dependencies.systemRoot }),
		});
		described = await describeService(
			layout,
			record,
			dependencies.architecture ?? hostArchitecture(),
		);
	}

	const { available, latest, checkError } = await findAvailable(
		described.installed,
		{
			architecture: dependencies.architecture ?? described.architecture,
			...(dependencies.repository === undefined
				? {}
				: { repository: dependencies.repository }),
			...(dependencies.apiBase === undefined
				? {}
				: { apiBase: dependencies.apiBase }),
			...(dependencies.webBase === undefined
				? {}
				: { webBase: dependencies.webBase }),
		},
	);
	const last = await readUpgradeOutcome(described.resultPath);
	const modes = await upgradeModes(
		described.environment,
		env,
		dependencies.recreate,
	);

	// Key order is the order the contract is written in; `checkError` is the
	// one optional member and comes last.
	return Object.freeze({
		schemaVersion: 1,
		environment: described.environment,
		installed: Object.freeze({
			channel: described.installed.channel,
			version: described.installed.version,
			revision: described.installed.revision,
		}),
		available,
		canUpgrade: described.unavailable === null,
		modes,
		trigger: described.trigger,
		unavailable: described.unavailable,
		latest,
		installLatestUnavailable: installLatestBlocked(described, latest),
		recordPath: described.resultPath,
		lastResult:
			last === undefined
				? null
				: Object.freeze({
						...(last.run === undefined ? {} : { run: last.run }),
						...(last.runStartedAt === undefined
							? {}
							: { runStartedAt: last.runStartedAt }),
						from: last.from,
						to: last.to,
						...(last.fromRelease === undefined
							? {}
							: { fromRelease: last.fromRelease }),
						...(last.toRelease === undefined
							? {}
							: { toRelease: last.toRelease }),
						outcome: last.outcome,
						...(last.reason === undefined ? {} : { reason: last.reason }),
						at: last.at,
					}),
		...(checkError === undefined ? {} : { checkError }),
	});
}
