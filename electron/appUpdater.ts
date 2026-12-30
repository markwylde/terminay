import { win32 } from 'node:path';
import type { AutoUpdater } from 'electron';
import type { AppUpdater as ElectronAppUpdater } from 'electron-updater';
import type {
	AppChannelLatest,
	AppReleaseNote,
	AppUpdateChannel,
	AppUpdateState,
	AppUpdateStatus,
} from '../src/types/terminay';

const REPOSITORY_OWNER = 'markwylde';
const REPOSITORY_NAME = 'terminay';
const RELEASES_URL = `https://github.com/${REPOSITORY_OWNER}/${REPOSITORY_NAME}/releases`;
const RELEASES_API_URL = `https://api.github.com/repos/${REPOSITORY_OWNER}/${REPOSITORY_NAME}/releases?per_page=100`;
const STABLE_FEED_URL = `${RELEASES_URL}/latest/download/`;

/** A channel that reads a rolling prerelease as well as the stable release. */
export type PrereleaseChannel = Exclude<AppUpdateChannel, 'stable'>;

/**
 * Each prerelease channel's own rolling release (ADR-0110): the Nightly is
 * `main-latest`, the Canary `canary-latest`. Each publishes metadata named
 * for its channel, so electron-updater reads `nightly-mac.yml` or
 * `canary-mac.yml` from its feed.
 */
export const PRERELEASE_RELEASE_TAGS: Readonly<
	Record<PrereleaseChannel, string>
> = Object.freeze({ nightly: 'main-latest', canary: 'canary-latest' });

function prereleaseFeedUrl(channel: PrereleaseChannel): string {
	return `${RELEASES_URL}/download/${PRERELEASE_RELEASE_TAGS[channel]}/`;
}

const CHANNEL_NAMES: Readonly<Record<AppUpdateChannel, string>> =
	Object.freeze({ stable: 'Stable', nightly: 'Nightly', canary: 'Canary' });

export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** A forced check (the hourly timer, a retry after failure) still waits this long between network checks. */
const MIN_RECHECK_MS = 10 * 60 * 1000;
export const UPDATE_QUIT_DEADLINE_MS = 5_000;
const MAX_RELEASE_NOTE_BYTES = 64 * 1024;
const MAX_RELEASE_NOTES = 50;

/** The slice of electron-updater's `AppUpdater` this module drives. */
export type UpdaterLike = Pick<
	ElectronAppUpdater,
	| 'autoDownload'
	| 'autoInstallOnAppQuit'
	| 'allowDowngrade'
	| 'allowPrerelease'
	| 'fullChangelog'
	| 'disableDifferentialDownload'
	| 'setFeedURL'
	| 'checkForUpdates'
	| 'quitAndInstall'
	| 'on'
>;

type UpdateInfoLike = {
	version?: unknown;
	releaseNotes?: unknown;
};

export type FetchLike = (
	url: string,
	init?: { headers?: Record<string, string> },
) => Promise<{
	ok: boolean;
	status: number;
	json(): Promise<unknown>;
	text(): Promise<string>;
}>;

export interface AppUpdaterOptions {
	currentVersion: string;
	isPackaged: boolean;
	platform: NodeJS.Platform;
	/** `process.env.APPIMAGE` on Linux. */
	appImagePath?: string | undefined;
	/** `process.execPath`, which on Windows says where the installer put it. */
	executablePath?: string | undefined;
	/** `process.env.LOCALAPPDATA` on Windows. */
	localAppData?: string | undefined;
	isWritable: (path: string) => boolean;
	channel: AppUpdateChannel;
	loadUpdater: () => Promise<UpdaterLike>;
	/** On macOS, the ZIP still needs native preparation before it can install. */
	nativeMacUpdater?: Pick<AutoUpdater, 'on'> | undefined;
	fetch: FetchLike;
	now?: () => number;
	log?: (message: string, error?: unknown) => void;
	/** Called when a download starts, finishes, or fails outside a check's own result. */
	onStatusChanged?: () => void;
	/**
	 * Called once an Install latest download is verified and a restart to it
	 * has been requested; the host then quits gracefully, and `finishQuit`
	 * installs it.
	 */
	onRestartRequested?: () => void;
	/**
	 * A test-only feed in place of the channel's rolling prerelease. With it
	 * the stable source is not read, so a probe sees only the build it serves.
	 */
	testFeedUrl?: string | undefined;
}

export interface AppUpdater {
	/**
	 * Current status. Checks the network first when the last check is over an
	 * hour old, or over ten minutes old when forced or after a failure. A
	 * manual check (Help > Check for Updates…) always checks the network.
	 */
	check(options?: {
		force?: boolean;
		manual?: boolean;
	}): Promise<AppUpdateStatus>;
	getStatus(): AppUpdateStatus;
	setChannel(channel: AppUpdateChannel): Promise<AppUpdateStatus>;
	/**
	 * Download the latest build the selected channel publishes, even when it is
	 * older than the running one, then request a restart into it (ADR-0117).
	 * `expectedVersion` is the version the user confirmed; the updater resolves
	 * the build itself and refuses when that resolution differs, or when it is
	 * the running build.
	 */
	installLatest(expectedVersion: string): Promise<AppUpdateStatus>;
	/** Records that the next graceful quit should install and relaunch. */
	requestRestartToUpdate(): boolean;
	cancelRestartToUpdate(): void;
	/** Whether the quit now in progress is a Restart to update. */
	isRestartToUpdateRequested(): boolean;
	/**
	 * The final quit of a graceful shutdown: installs and relaunches when a
	 * restart to update was requested, and otherwise (or on failure) calls `quit`.
	 */
	finishQuit(quit: () => void): void;
	/** Electron has accepted the final quit. */
	notifyWillQuit(): void;
}

// ---------------------------------------------------------------------------
// Versions

type ParsedVersion = {
	core: [number, number, number];
	prerelease: Array<string | number>;
};

export function parseVersion(value: string): ParsedVersion | null {
	const match =
		/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
			value.trim(),
		);
	if (!match) return null;
	return {
		core: [Number(match[1]), Number(match[2]), Number(match[3])],
		prerelease:
			match[4] === undefined
				? []
				: match[4]
						.split('.')
						.map((part) => (/^\d+$/.test(part) ? Number(part) : part)),
	};
}

/** Semantic-version precedence; unparseable versions sort lowest. */
export function compareVersions(left: string, right: string): number {
	const a = parseVersion(left);
	const b = parseVersion(right);
	if (!a || !b) return a ? 1 : b ? -1 : 0;
	for (let index = 0; index < 3; index += 1) {
		if (a.core[index] !== b.core[index]) return a.core[index] - b.core[index];
	}
	if (a.prerelease.length === 0 || b.prerelease.length === 0)
		return b.prerelease.length - a.prerelease.length;
	for (
		let index = 0;
		index < Math.max(a.prerelease.length, b.prerelease.length);
		index += 1
	) {
		const x = a.prerelease[index];
		const y = b.prerelease[index];
		if (x === undefined) return -1;
		if (y === undefined) return 1;
		if (x === y) continue;
		if (typeof x === 'number' && typeof y === 'number') return x - y;
		if (typeof x === 'number') return -1;
		if (typeof y === 'number') return 1;
		return x < y ? -1 : 1;
	}
	return 0;
}

function versionString(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	return parseVersion(value) ? value.trim().replace(/^v/, '') : null;
}

// ---------------------------------------------------------------------------
// Release notes

function capNote(markdown: string): string {
	if (Buffer.byteLength(markdown, 'utf8') <= MAX_RELEASE_NOTE_BYTES)
		return markdown;
	return `${Buffer.from(markdown, 'utf8')
		.subarray(0, MAX_RELEASE_NOTE_BYTES)
		.toString('utf8')
		.replace(/\uFFFD+$/u, '')}\n\n…`;
}

/**
 * Stable notes: every published, non-prerelease `vX.Y.Z` release with
 * `installed < version <= available`, newest first.
 */
export async function fetchStableReleaseNotes(
	fetchImpl: FetchLike,
	installedVersion: string,
	availableVersion: string,
): Promise<AppReleaseNote[]> {
	const response = await fetchImpl(RELEASES_API_URL, {
		headers: {
			Accept: 'application/vnd.github+json',
			'User-Agent': `Terminay/${installedVersion}`,
			'X-GitHub-Api-Version': '2022-11-28',
		},
	});
	if (!response.ok)
		throw new Error(`GitHub responded with ${response.status}`);
	const releases = await response.json();
	if (!Array.isArray(releases))
		throw new Error('GitHub returned an unexpected release list.');
	const notes: AppReleaseNote[] = [];
	for (const release of releases) {
		if (typeof release !== 'object' || release === null) continue;
		const record = release as Record<string, unknown>;
		if (record.draft === true || record.prerelease === true) continue;
		if (
			typeof record.tag_name !== 'string' ||
			!/^v\d+\.\d+\.\d+$/.test(record.tag_name)
		)
			continue;
		const version = record.tag_name.slice(1);
		if (
			compareVersions(version, installedVersion) <= 0 ||
			compareVersions(version, availableVersion) > 0
		)
			continue;
		notes.push({
			version,
			url: `${RELEASES_URL}/tag/${record.tag_name}`,
			markdown: capNote(typeof record.body === 'string' ? record.body : ''),
		});
	}
	notes.sort((left, right) => compareVersions(right.version, left.version));
	return notes.slice(0, MAX_RELEASE_NOTES);
}

/** Notes electron-updater read from a prerelease channel's own metadata. */
export function releaseNotesFromUpdateInfo(
	info: UpdateInfoLike,
	version: string,
	channel: PrereleaseChannel,
): AppReleaseNote[] | null {
	const notes = info.releaseNotes;
	if (typeof notes === 'string' && notes.trim() !== '')
		return [
			{
				version,
				url: `${RELEASES_URL}/tag/${PRERELEASE_RELEASE_TAGS[channel]}`,
				markdown: capNote(notes),
			},
		];
	if (Array.isArray(notes)) {
		const entries: AppReleaseNote[] = [];
		for (const entry of notes) {
			if (typeof entry !== 'object' || entry === null) continue;
			const record = entry as Record<string, unknown>;
			const entryVersion = versionString(record.version);
			if (!entryVersion || typeof record.note !== 'string') continue;
			entries.push({
				version: entryVersion,
				url: null,
				markdown: capNote(record.note),
			});
		}
		return entries.length > 0 ? entries : null;
	}
	return null;
}

// ---------------------------------------------------------------------------
// Capability

export function canInstallInPlace(options: {
	isPackaged: boolean;
	platform: NodeJS.Platform;
	appImagePath?: string | undefined;
	executablePath?: string | undefined;
	localAppData?: string | undefined;
	isWritable: (path: string) => boolean;
}): boolean {
	if (!options.isPackaged) return false;
	if (options.platform === 'darwin') return true;
	if (options.platform === 'win32') return canInstallInPlaceOnWindows(options);
	if (options.platform !== 'linux') return false;
	const appImage = options.appImagePath;
	if (!appImage?.startsWith('/')) return false;
	const directory = appImage.slice(0, appImage.lastIndexOf('/')) || '/';
	return options.isWritable(appImage) && options.isWritable(directory);
}

/**
 * The per-user installer puts Terminay in `%LOCALAPPDATA%\Programs\Terminay`,
 * which the user owns, so an update runs without elevation into the directory
 * it replaces. A build that runs from anywhere else was not put there by the
 * installer and is only told about updates.
 */
function canInstallInPlaceOnWindows(options: {
	executablePath?: string | undefined;
	localAppData?: string | undefined;
	isWritable: (path: string) => boolean;
}): boolean {
	const { executablePath, localAppData } = options;
	if (executablePath === undefined || localAppData === undefined) return false;
	const installDirectory = win32.join(localAppData, 'Programs', 'Terminay');
	const directory = win32.dirname(win32.resolve(executablePath));
	if (directory.toLowerCase() !== win32.resolve(installDirectory).toLowerCase())
		return false;
	return options.isWritable(directory);
}

/**
 * Where an offered version comes from. The Stable channel only ever reads the
 * stable source; a Nightly or Canary channel reads its own rolling prerelease
 * and the stable source, and takes the higher version. Neither reads the
 * other's prerelease.
 */
type UpdateSource = AppUpdateChannel;

function sourceMetadataUrl(
	source: UpdateSource,
	platform: NodeJS.Platform,
	feedUrl: (channel: PrereleaseChannel) => string = prereleaseFeedUrl,
): string | null {
	// electron-updater's Windows metadata carries no platform suffix.
	const suffix =
		platform === 'darwin'
			? '-mac'
			: platform === 'linux'
				? '-linux'
				: platform === 'win32'
					? ''
					: null;
	if (suffix === null) return null;
	return source === 'stable'
		? `${STABLE_FEED_URL}latest${suffix}.yml`
		: `${feedUrl(source)}${source}${suffix}.yml`;
}

function releasePageUrl(source: UpdateSource, version: string): string {
	return source === 'stable'
		? `${RELEASES_URL}/tag/v${version}`
		: `${RELEASES_URL}/tag/${PRERELEASE_RELEASE_TAGS[source]}`;
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : 'Unable to check for updates.';
}

/** What Help > Check for Updates… tells the user once its check settles. */
export function describeManualCheck(status: AppUpdateStatus): {
	message: string;
	detail: string;
} {
	const version = status.latestVersion;
	if (status.state === 'ready' && version !== null)
		return {
			message: `Terminay ${version} is ready to install.`,
			detail:
				'Choose Restart to Update in the title bar, or quit Terminay to install it.',
		};
	if (status.state === 'downloading' && version !== null)
		return {
			message: `Terminay ${version} is downloading.`,
			detail:
				'Restart to Update appears in the title bar once the download has been verified.',
		};
	if (status.hasUpdate && version !== null)
		return {
			message: `Terminay ${version} is available.`,
			detail: `${
				status.canInstallInPlace === true
					? 'The update could not be downloaded.'
					: 'This build cannot install updates in place.'
			} Open the release page from the title bar.`,
		};
	if (status.errorMessage !== null)
		return {
			message: 'Terminay could not check for updates.',
			detail: status.errorMessage,
		};
	return {
		message: 'Terminay is up to date.',
		detail: `Version ${status.currentVersion} is the newest release on the ${
			CHANNEL_NAMES[status.channel ?? 'stable'] ?? CHANNEL_NAMES.stable
		} channel.`,
	};
}

// ---------------------------------------------------------------------------
// Updater

export function createAppUpdater(options: AppUpdaterOptions): AppUpdater {
	const now = options.now ?? Date.now;
	const log = options.log ?? (() => {});
	const currentVersion = versionString(options.currentVersion) ?? '0.0.0';
	const installable = canInstallInPlace(options);
	const nativeMacUpdater = options.nativeMacUpdater;
	const feedUrl = (prerelease: PrereleaseChannel): string =>
		options.testFeedUrl ?? prereleaseFeedUrl(prerelease);

	let channel = options.channel;
	let generation = 0;
	let state: AppUpdateState = 'idle';
	let checkedAt: string | null = null;
	let lastCheckStartedAt = Number.NEGATIVE_INFINITY;
	let latestVersion: string | null = null;
	let offeredSource: UpdateSource | null = null;
	let downloadedVersion: string | null = null;
	let downloadedSource: UpdateSource | null = null;
	type FeedCheck = {
		generation: number;
		source: UpdateSource;
		version: string | null;
		expectedVersion: string | null;
		payloadReceived: boolean;
	};
	let feedCheck: FeedCheck | null = null;
	let activeDownload: {
		settled: Promise<void>;
		cancel: () => void;
		generation: number;
	} | null = null;
	let downloadPercent: number | null = null;
	let failure: string | null = null;
	let notesVersion: string | null = null;
	let releaseNotes: AppReleaseNote[] | null = null;
	let releaseNotesError: string | null = null;
	let restartRequested = false;
	/** The latest version on the channel, as the last check resolved it. */
	let channelLatest: AppChannelLatest | null = null;
	/** The version an Install latest is downloading, to restart into once verified. */
	let installingLatest: string | null = null;
	let inFlight: Promise<AppUpdateStatus> | null = null;
	let updaterPromise: Promise<UpdaterLike> | null = null;
	let notesPromise: Promise<void> | null = null;
	let preparingMacUpdate: {
		version: string;
		source: UpdateSource;
		info: UpdateInfoLike;
	} | null = null;
	let deferredChannelCheck = false;
	let settleUpdateQuit: ((failure?: { error: unknown }) => void) | null = null;
	let callingInstaller = false;

	function status(): AppUpdateStatus {
		const showDownloaded = state !== 'downloading' && downloadedVersion !== null;
		const shownVersion = showDownloaded ? downloadedVersion : (latestVersion ?? downloadedVersion);
		const shownSource = showDownloaded ? downloadedSource : offeredSource;
		const hasUpdate =
			downloadedVersion !== null ||
			(state === 'available' && latestVersion !== null);
		return {
			state,
			channel,
			checkedAt,
			currentVersion,
			canInstallInPlace: installable,
			downloadPercent,
			errorMessage: failure,
			hasUpdate,
			latestVersion: shownVersion,
			releaseUrl: shownVersion === null ? null : releasePageUrl(shownSource ?? channel, shownVersion),
			releaseNotes,
			releaseNotesError,
			channelLatest: installable ? channelLatest : null,
			installingLatest,
		};
	}

	function noteChannelLatest(version: string, source: UpdateSource): void {
		const compared = compareVersions(version, currentVersion);
		channelLatest = {
			version,
			source,
			order: compared > 0 ? 'newer' : compared < 0 ? 'older' : 'same',
		};
	}

	function loadNotes(
		version: string,
		source: UpdateSource,
		info: UpdateInfoLike | null,
	): void {
		if (notesVersion === version) return;
		notesVersion = version;
		releaseNotes = null;
		releaseNotesError = null;
		if (source !== 'stable') {
			releaseNotes = info
				? releaseNotesFromUpdateInfo(info, version, source)
				: null;
			if (releaseNotes === null)
				releaseNotesError = 'No release notes were published with this build.';
			return;
		}
		const requested = version;
		notesPromise = fetchStableReleaseNotes(
			options.fetch,
			currentVersion,
			version,
		)
			.then((notes) => {
				if (notesVersion !== requested) return;
				releaseNotes = notes;
				if (notes.length === 0)
					releaseNotesError = 'No release notes were found for this update.';
			})
			.catch((error) => {
				if (notesVersion !== requested) return;
				// Allow the next check to try again.
				notesVersion = null;
				releaseNotesError = `Release notes could not be loaded: ${errorMessage(error)}`;
				log('[updater] release notes failed', error);
			});
	}

	function markUpdateReady(
		version: string,
		source: UpdateSource,
		info: UpdateInfoLike,
	): void {
		downloadedVersion = version;
		downloadedSource = source;
		latestVersion = version;
		offeredSource = source;
		downloadPercent = 100;
		failure = null;
		state = 'ready';
		loadNotes(version, source, info);
		const restart = installingLatest === version;
		installingLatest = null;
		if (restart) restartRequested = true;
		options.onStatusChanged?.();
		if (restart) options.onRestartRequested?.();
	}

	async function refreshChannel(requestedGeneration: number): Promise<AppUpdateStatus> {
		if (inFlight) await inFlight.catch(() => {});
		if (requestedGeneration !== generation) return status();
		if (preparingMacUpdate !== null) {
			deferredChannelCheck = true;
			return status();
		}
		if (activeDownload !== null && activeDownload.generation !== requestedGeneration)
			await activeDownload.settled;
		// An Install latest request can join the drain while we wait. Its
		// rejection must stay with its caller instead of aborting this check.
		while (inFlight !== null && requestedGeneration === generation)
			await inFlight.catch(() => {});
		if (requestedGeneration !== generation) return status();
		const refreshed = await check({ force: true });
		options.onStatusChanged?.();
		return refreshed;
	}

	function resumeChannelCheck(): void {
		if (!deferredChannelCheck) return;
		deferredChannelCheck = false;
		void refreshChannel(generation).catch((error) => log('[updater] channel check failed', error));
	}

	function forgetDownloadedUpdate(): void {
		downloadedVersion = null;
		downloadedSource = null;
		restartRequested = false;
	}

	function updateFailed(error: unknown): void {
		if (settleUpdateQuit !== null) {
			// BaseUpdater reports install errors inside quitAndInstall. A later
			// wrapper error may belong to an unrelated background download.
			if (callingInstaller) settleUpdateQuit({ error });
			return;
		}
		if (feedCheck?.generation !== generation) {
			preparingMacUpdate = null;
			resumeChannelCheck();
			return;
		}
		log('[updater] update failed', error);
		failure = errorMessage(error);
		installingLatest = null;
		if (preparingMacUpdate !== null) {
			// Squirrel refused the ZIP. A wrapper error may follow for the same
			// failure, so remove the candidate from both update states.
			preparingMacUpdate = null;
			forgetDownloadedUpdate();
			latestVersion = null;
			offeredSource = null;
			notesVersion = null;
			releaseNotes = null;
			releaseNotesError = null;
		}
		if (downloadedVersion !== null) {
			// A feed or download failure leaves the waiting update installable.
			state = 'ready';
			latestVersion = downloadedVersion;
			downloadPercent = 100;
		} else {
			downloadPercent = null;
			// A newer release whose download failed can still link its release page.
			state = latestVersion !== null ? 'available' : 'error';
		}
		options.onStatusChanged?.();
		resumeChannelCheck();
	}

	function quitAfterFailedUpdate(quit: () => void, error: unknown): void {
		log('[updater] restart to update failed', error);
		try {
			quit();
		} catch (quitError) {
			log('[updater] fallback quit failed', quitError);
		}
	}

	async function getUpdater(): Promise<UpdaterLike> {
		if (!updaterPromise) {
			updaterPromise = options.loadUpdater().then((updater) => {
				updater.autoDownload = true;
				updater.autoInstallOnAppQuit = true;
				updater.fullChangelog = false;
				nativeMacUpdater?.on('update-downloaded', () => {
					const prepared = preparingMacUpdate;
					if (prepared === null) return;
					preparingMacUpdate = null;
					if (feedCheck?.generation === generation)
						markUpdateReady(prepared.version, prepared.source, prepared.info);
					resumeChannelCheck();
				});
				nativeMacUpdater?.on('error', (error) => {
					settleUpdateQuit?.({ error });
				});
				nativeMacUpdater?.on('update-not-available', () => {
					if (preparingMacUpdate !== null)
						updateFailed(new Error('macOS could not prepare the downloaded update.'));
				});
				updater.on('checking-for-update', () => {
					// A downloaded update stays ready while the feed is re-read.
					if (feedCheck?.generation === generation && downloadedVersion === null)
						state = 'checking';
				});
				updater.on('update-available', (info: UpdateInfoLike) => {
					if (feedCheck?.generation !== generation) {
						// electron-updater starts its download after notifying listeners.
						updater.autoDownload = false;
						return;
					}
					const version = versionString(info.version);
					if (!version) {
						updater.autoDownload = false;
						updateFailed(new Error('The update feed did not name a valid version.'));
						return;
					}
					noteChannelLatest(version, feedCheck.source);
					if (
						feedCheck.expectedVersion !== null &&
						version !== feedCheck.expectedVersion &&
						compareVersions(version, currentVersion) <= 0
					) {
						// Only the confirmed build may move backwards.
						updater.autoDownload = false;
						state = downloadedVersion === null ? 'idle' : 'ready';
						return;
					}
					feedCheck.version = version;
					latestVersion = version;
					offeredSource = feedCheck.source;
					failure = null;
					if (downloadedVersion !== version) {
						state = 'downloading';
						downloadPercent = 0;
					}
					loadNotes(version, feedCheck.source, info);
					options.onStatusChanged?.();
				});
				updater.on('update-not-available', (info?: UpdateInfoLike) => {
					if (feedCheck?.generation !== generation) return;
					const version = versionString(info?.version);
					if (version) noteChannelLatest(version, feedCheck.source);
					if (downloadedVersion === null) {
						state = 'idle';
						latestVersion = null;
						offeredSource = null;
					}
				});
				updater.on('download-progress', (progress: { percent?: unknown }) => {
					if (
						feedCheck?.generation === generation &&
						state === 'downloading' &&
						typeof progress.percent === 'number'
					)
						downloadPercent = Math.max(0, Math.min(100, progress.percent));
				});
				updater.on('update-downloaded', (info: UpdateInfoLike) => {
					const version = versionString(info.version);
					if (feedCheck?.generation !== generation || !version || feedCheck.version !== version) {
						// The updater can finish cache work despite cancellation.
						// This also prevents MacUpdater from handing the ZIP to Squirrel.
						updater.autoInstallOnAppQuit = false;
						if (nativeMacUpdater === undefined) forgetDownloadedUpdate();
						if (feedCheck?.generation === generation) {
							updateFailed(new Error('The downloaded update did not match the offered version.'));
						} else if (state === 'ready' && downloadedVersion === null) {
							state = 'idle';
							offeredSource = null;
							downloadPercent = null;
							options.onStatusChanged?.();
						}
						return;
					}
					feedCheck.payloadReceived = true;
					updater.autoInstallOnAppQuit = true;
					if (nativeMacUpdater === undefined) {
						markUpdateReady(version, feedCheck.source, info);
						return;
					}
					// The wrapper is about to serve the ZIP to Squirrel. Only its
					// native completion event can make this payload installable.
					preparingMacUpdate = { version, source: feedCheck.source, info };
					latestVersion = version;
					downloadPercent = 100;
					if (downloadedVersion !== version) {
						downloadedVersion = null;
						downloadedSource = null;
						state = 'downloading';
					}
					options.onStatusChanged?.();
				});
				updater.on('error', updateFailed);
				return updater;
			});
		}
		return updaterPromise;
	}

	function configureFeed(updater: UpdaterLike, source: UpdateSource): void {
		if (source !== 'stable') {
			updater.setFeedURL({
				provider: 'generic',
				url: feedUrl(source),
				channel: source,
			});
			// The rolling release replaces its payloads, so the previous
			// build's blockmap is never there to diff against.
			updater.disableDifferentialDownload = true;
			updater.allowPrerelease = true;
		} else {
			updater.setFeedURL({
				provider: 'github',
				owner: REPOSITORY_OWNER,
				repo: REPOSITORY_NAME,
				releaseType: 'release',
			});
			updater.disableDifferentialDownload = false;
			updater.allowPrerelease = false;
		}
		// Changing channel never installs something older than what runs.
		updater.allowDowngrade = false;
	}

	async function probeVersion(source: UpdateSource): Promise<string> {
		if (source === 'stable' && options.testFeedUrl !== undefined)
			throw new Error('A test feed serves no stable source.');
		const url = sourceMetadataUrl(source, options.platform, feedUrl);
		if (url === null)
			throw new Error('This platform publishes no update metadata.');
		const response = await options.fetch(url, {
			headers: { 'User-Agent': `Terminay/${currentVersion}` },
		});
		if (!response.ok)
			throw new Error(`GitHub responded with ${response.status}`);
		const metadata = await response.text();
		const version = versionString(
			/^version:\s*['"]?([^'"\s]+)['"]?\s*$/m.exec(metadata)?.[1],
		);
		if (!version)
			throw new Error('The update metadata did not name a valid version.');
		return version;
	}

	/**
	 * The source to check and the version it publishes. A prerelease channel is
	 * stable plus its own prerelease: it takes whichever source is higher, so a
	 * stable release is not held back until `main` next publishes a build on
	 * that track. One unreadable source leaves the other; a tie keeps the
	 * rolling prerelease. Canary never reads the nightly prerelease: every
	 * nightly commit was pushed first, so canary already offered it or
	 * something newer.
	 */
	async function selectSource(): Promise<{
		source: UpdateSource;
		version: string;
	}> {
		const prereleaseChannel = channel;
		if (prereleaseChannel === 'stable')
			return { source: 'stable', version: await probeVersion('stable') };
		const [prerelease, stable] = await Promise.allSettled([
			probeVersion(prereleaseChannel),
			probeVersion('stable'),
		]);
		if (prerelease.status === 'rejected') {
			if (stable.status === 'rejected') throw prerelease.reason;
			return { source: 'stable', version: stable.value };
		}
		if (
			stable.status === 'fulfilled' &&
			compareVersions(stable.value, prerelease.value) > 0
		)
			return { source: 'stable', version: stable.value };
		return { source: prereleaseChannel, version: prerelease.value };
	}

	async function checkFeed(
		updater: UpdaterLike,
		source: UpdateSource,
		startedGeneration: number,
		expectedVersion: string | null,
	): ReturnType<UpdaterLike['checkForUpdates']> {
		const operation: FeedCheck = {
			generation: startedGeneration,
			source,
			version: null,
			expectedVersion,
			payloadReceived: false,
		};
		feedCheck = operation;
		configureFeed(updater, source);
		updater.autoDownload = true;
		updater.allowDowngrade = expectedVersion !== null;
		let result: Awaited<ReturnType<UpdaterLike['checkForUpdates']>>;
		try {
			result = await updater.checkForUpdates();
		} finally {
			updater.allowDowngrade = false;
		}
		if (result?.downloadPromise) {
			const clear = () => {
				if (activeDownload === download) activeDownload = null;
			};
			let cancelled = false;
			const download = {
				generation: operation.generation,
				settled: result.downloadPromise.then(clear, clear),
				cancel() {
					if (operation.payloadReceived || cancelled) return;
					cancelled = true;
					updater.autoInstallOnAppQuit = false;
					// BaseUpdater can clear or replace the shared pending cache.
					if (nativeMacUpdater === undefined) {
						forgetDownloadedUpdate();
						state = 'idle';
						offeredSource = null;
						downloadPercent = null;
					}
					result.cancellationToken?.cancel();
				},
			};
			activeDownload = download;
			if (operation.generation !== generation) {
				download.cancel();
				options.onStatusChanged?.();
			}
		}
		return result;
	}

	async function checkInPlace(startedGeneration: number): Promise<void> {
		const updater = await getUpdater();
		if (startedGeneration !== generation) return;
		// Stable has one source. If neither prerelease source can be probed,
		// let the updater check the rolling feed and report its own failure.
		const checking = channel;
		const selected = checking === 'stable' ? null : await selectSource().catch(() => null);
		if (startedGeneration !== generation) return;
		if (selected) noteChannelLatest(selected.version, selected.source);
		await checkFeed(updater, selected?.source ?? checking, startedGeneration, null);
	}

	async function checkForNotice(startedGeneration: number): Promise<void> {
		if (sourceMetadataUrl(channel, options.platform, feedUrl) === null) {
			state = 'idle';
			return;
		}
		const { source, version } = await selectSource();
		if (startedGeneration !== generation) return;
		noteChannelLatest(version, source);
		if (compareVersions(version, currentVersion) > 0) {
			latestVersion = version;
			offeredSource = source;
			state = 'available';
			loadNotes(version, source, null);
		} else {
			latestVersion = null;
			offeredSource = null;
			state = 'idle';
		}
	}

	async function runCheck(): Promise<AppUpdateStatus> {
		const startedGeneration = generation;
		lastCheckStartedAt = now();
		if (currentVersion === '0.0.0') {
			// Development builds carry no release version to compare.
			checkedAt = new Date(now()).toISOString();
			return status();
		}
		if (state !== 'downloading' && state !== 'ready') state = 'checking';
		failure = null;
		try {
			if (installable) await checkInPlace(startedGeneration);
			else await checkForNotice(startedGeneration);
		} catch (error) {
			if (startedGeneration === generation) {
				log('[updater] check failed', error);
				failure = errorMessage(error);
				if (downloadedVersion !== null) state = 'ready';
				else state = latestVersion !== null ? 'available' : 'error';
			}
		}
		if (startedGeneration !== generation) return status();
		if (state === 'checking') state = latestVersion !== null ? 'available' : 'idle';
		checkedAt = new Date(now()).toISOString();
		if (notesPromise) await notesPromise.catch(() => {});
		return status();
	}

	async function runInstallLatest(
		expectedVersion: string,
		startedGeneration: number,
	): Promise<AppUpdateStatus> {
		if (preparingMacUpdate !== null)
			throw new Error('macOS is preparing an update. Try again when it finishes.');
		if (activeDownload !== null)
			throw new Error('An update is downloading. Try again when it finishes.');
		const updater = await getUpdater();
		if (startedGeneration !== generation) return status();
		const selected = await selectSource();
		if (startedGeneration !== generation) return status();
		noteChannelLatest(selected.version, selected.source);
		if (compareVersions(selected.version, currentVersion) === 0)
			throw new Error(
				`Terminay ${currentVersion} is already the latest on the ${CHANNEL_NAMES[channel]} channel.`,
			);
		if (selected.version !== expectedVersion)
			throw new Error(
				`The ${CHANNEL_NAMES[channel]} channel now publishes ${selected.version}, not ${expectedVersion}. Review it and try again.`,
			);
		installingLatest = selected.version;
		failure = null;
		const result = await checkFeed(updater, selected.source, startedGeneration, selected.version).catch(
			(error: unknown) => {
				if (startedGeneration !== generation) return null;
				installingLatest = null;
				throw error;
			},
		);
		if (startedGeneration !== generation) return status();
		if (installingLatest !== null && !result?.downloadPromise) {
			installingLatest = null;
			options.onStatusChanged?.();
			throw new Error(
				`Terminay ${selected.version} could not be fetched from the ${CHANNEL_NAMES[channel]} channel.`,
			);
		}
		return status();
	}

	function installLatest(expectedVersion: string): Promise<AppUpdateStatus> {
		if (!installable)
			return Promise.reject(
				new Error('This build cannot install updates in place.'),
			);
		if (currentVersion === '0.0.0')
			return Promise.reject(
				new Error('A development build has no release version to replace.'),
			);
		const startedGeneration = generation;
		const run = (async () => {
			if (inFlight) await inFlight.catch(() => {});
			if (activeDownload !== null && activeDownload.generation !== startedGeneration)
				await activeDownload.settled;
			if (startedGeneration !== generation) return status();
			return runInstallLatest(expectedVersion, startedGeneration);
		})();
		const tracked: Promise<AppUpdateStatus> = run.finally(() => {
			if (inFlight === tracked) inFlight = null;
		});
		inFlight = tracked;
		return tracked;
	}

	function check(checkOptions?: {
		force?: boolean;
		manual?: boolean;
	}): Promise<AppUpdateStatus> {
		if (inFlight) return inFlight;
		// The native result has no version we can match to a concurrent check.
		if (
			activeDownload !== null ||
			preparingMacUpdate !== null ||
			restartRequested ||
			settleUpdateQuit !== null
		)
			return Promise.resolve(status());
		const elapsed = now() - lastCheckStartedAt;
		const due =
			checkOptions?.manual === true ||
			elapsed >= UPDATE_CHECK_INTERVAL_MS ||
			(checkOptions?.force === true && elapsed >= MIN_RECHECK_MS) ||
			(state === 'error' && elapsed >= MIN_RECHECK_MS);
		if (!due) return Promise.resolve(status());
		const tracked = runCheck().finally(() => {
			if (inFlight === tracked) inFlight = null;
		});
		inFlight = tracked;
		return tracked;
	}

	return {
		check,
		getStatus: status,
		installLatest,
		async setChannel(next) {
			if (next === channel) return status();
			channel = next;
			const requestedGeneration = ++generation;
			installingLatest = null;
			latestVersion = null;
			channelLatest = null;
			checkedAt = null;
			lastCheckStartedAt = Number.NEGATIVE_INFINITY;
			failure = null;
			notesVersion = null;
			releaseNotes = null;
			releaseNotesError = null;
			state = downloadedVersion === null ? 'idle' : 'ready';
			downloadPercent = downloadedVersion === null ? null : 100;
			offeredSource = downloadedSource;
			activeDownload?.cancel();
			options.onStatusChanged?.();
			return refreshChannel(requestedGeneration);
		},
		requestRestartToUpdate() {
			if (!installable || downloadedVersion === null) return false;
			restartRequested = true;
			return true;
		},
		cancelRestartToUpdate() {
			restartRequested = false;
		},
		isRestartToUpdateRequested() {
			return restartRequested && downloadedVersion !== null;
		},
		finishQuit(quit) {
			if (!restartRequested || downloadedVersion === null || !updaterPromise) {
				quit();
				return;
			}
			restartRequested = false;
			void updaterPromise.then(
				(updater) => {
					const deadline = setTimeout(() => {
						settle({ error: new Error('The updater did not quit Terminay.') });
					}, UPDATE_QUIT_DEADLINE_MS);
					deadline.unref?.();

					function settle(result?: { error: unknown }): void {
						if (settleUpdateQuit !== settle) return;
						settleUpdateQuit = null;
						clearTimeout(deadline);
						if (result === undefined) return;
						updater.autoInstallOnAppQuit = false;
						quitAfterFailedUpdate(quit, result.error);
					}

					settleUpdateQuit = settle;
					// BaseUpdater can retry installation from its ordinary quit
					// handler. This quit already has one explicit install attempt.
					if (options.platform !== 'darwin') updater.autoInstallOnAppQuit = false;
					callingInstaller = true;
					try {
						updater.quitAndInstall(false, true);
					} catch (error) {
						settle({ error });
					} finally {
						callingInstaller = false;
					}
				},
				(error) => quitAfterFailedUpdate(quit, error),
			);
		},
		notifyWillQuit() {
			settleUpdateQuit?.();
		},
	};
}
