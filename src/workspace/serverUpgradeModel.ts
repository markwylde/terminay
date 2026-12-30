/**
 * What the window knows about each attached server's own upgrade (ADR-0062).
 *
 * The server decides what is installed and publishes its status; this only
 * arranges that status for the header, the connection menu, and the
 * confirmation. Everything is kept per connection, keyed by its profile, so
 * one server's status never describes another, and Local is left out before
 * anything is read: it is updated with Terminay Desktop.
 *
 * An upgrade restarts the server, which replaces the connection's client. What
 * this window was following therefore lives here rather than beside a client,
 * so the outcome that arrives on the new connection is recognised as the end
 * of the upgrade the old one watched begin, and is told once.
 *
 * A server that publishes its attempts (ADR-0125) is followed by the attempt
 * it owns: found by the request id this device sent, then by its id, with its
 * steps and its ending read from the attempt. Nothing about how it ended is
 * inferred from versions or times. A server that does not is followed by the
 * rules in `receiveStatus`, which exist only for it.
 */

import { describeIncompatibility } from './featureNames.ts';
import type {
	ServerUpgradeAttempt,
	ServerUpgradeMode,
	ServerUpgradeStatus,
} from '@terminay/client-core';
import type { ConnectionPhase } from '../shared/connections/connectionRegistry';

/**
 * How long a followed upgrade may wait for the server to return and report
 * its attempt or status. This is a one-shot deadline, armed when the
 * connection drops, or on return for an unconfirmed request restored from
 * memory (ADR-0028).
 */
export const SERVER_UPGRADE_RETURN_DEADLINE_MS = 5 * 60_000;

type UpgradeStatusStore = Readonly<{
	status: ServerUpgradeStatus | undefined;
	subscribe: (
		listener: (status: ServerUpgradeStatus | undefined) => void,
	) => () => void;
}>;

type UpgradeAttemptStore = Readonly<{
	attempt: ServerUpgradeAttempt | null | undefined;
	subscribe: (
		listener: (attempt: ServerUpgradeAttempt | null | undefined) => void,
	) => () => void;
}>;

/** What the board reads from a connection's upgrade client. `attempts` is
 * present only for a server that publishes them. */
type UpgradeClient = Readonly<{
	store: UpgradeStatusStore;
	attempts?: UpgradeAttemptStore | undefined;
}>;

/** One attached server the window may show an upgrade for. */
export type ServerUpgradeSource = Readonly<{
	profileId: string;
	/** Known once the server has said hello; what its memory is kept under. */
	serverId?: string;
	label: string;
	phase: ConnectionPhase;
	/** Absent while the connection is down, or when the server publishes no
	 * upgrade status at all. */
	client?: UpgradeClient;
	/** The connection's own words for why it cannot be used, when it says. */
	error?: string;
}>;

type LocalCandidate = Readonly<{
	profileId: string;
	serverId?: string;
	/** Desktop's description of the window's own connection. */
	hostContext?: Readonly<{
		profile?: Readonly<{ isLocal?: boolean }>;
		profiles?: readonly Readonly<{
			id: string;
			isLocal?: boolean;
			serverId?: string;
		}>[];
	}>;
}>;

/**
 * Whether a connection is this machine's own embedded server. Decided from
 * what the host says about its profiles, never from the status the server
 * reports, so Local shows no server upgrade whatever it publishes.
 */
export function isLocalConnection(
	connection: LocalCandidate,
	profiles: readonly Readonly<{
		id: string;
		isLocal?: boolean;
		serverId?: string;
	}>[],
): boolean {
	// Desktop says which profile its window is showing; a Desktop window that
	// is told of none is showing Local, as its label is.
	const host = connection.hostContext;
	if (host !== undefined && host.profile?.isLocal !== false) return true;
	return [...profiles, ...(host?.profiles ?? [])].some(
		(profile) =>
			profile.isLocal === true &&
			(profile.id === connection.profileId ||
				(profile.serverId !== undefined &&
					profile.serverId === connection.serverId)),
	);
}

/** The attached servers an upgrade may be shown for: every one but Local. */
export function serverUpgradeSources(
	connections: readonly (LocalCandidate &
		Readonly<{
			label: string;
			role?: string;
			phase: ConnectionPhase;
			error?: string;
			compatibility?: Readonly<{ state: string; message?: string }>;
			context?: Readonly<{
				serverUpgradeClient?: UpgradeClient;
			}>;
		}>)[],
	profiles: readonly (Parameters<typeof isLocalConnection>[1][number] &
		Readonly<{ label?: string }>)[],
	/** The profile the host says this window shows: its primary connection's. */
	currentProfileId?: string,
): readonly ServerUpgradeSource[] {
	return connections
		.filter((connection) => !isLocalConnection(connection, profiles))
		.map((connection) => {
			// The remembered profile carries the name the person last gave it;
			// the open connection keeps the one it was opened under.
			const named = profiles.find(
				(profile) =>
					profile.id === connection.profileId ||
					(connection.role === 'primary' &&
						profile.id === currentProfileId) ||
					(profile.serverId !== undefined &&
						profile.serverId === connection.serverId),
			)?.label;
			const error =
				connection.compatibility?.state === 'incompatible' &&
				connection.compatibility.message !== undefined
					? describeIncompatibility(connection.compatibility)
					: connection.error;
			return {
				profileId: connection.profileId,
				label: named ?? connection.label,
				phase: connection.phase,
				...(error === undefined ? {} : { error }),
				...(connection.serverId === undefined
					? {}
					: { serverId: connection.serverId }),
				...(connection.context?.serverUpgradeClient === undefined
					? {}
					: { client: connection.context.serverUpgradeClient }),
			};
		});
}

/** A server's latest status, and whether it can be asked for anything now. */
export type ServerUpgradeEntry = Readonly<{
	profileId: string;
	label: string;
	status: ServerUpgradeStatus;
	/** False while the connection is down: nothing can be sent. */
	reachable: boolean;
}>;

/** The end of an upgrade this window watched, told once in the Notifications
 * list and kept there until dismissed. */
export type ServerUpgradeNotice = Readonly<{
	id: string;
	profileId: string;
	tone: 'success' | 'failure';
	/** It ended well with nothing installed: the server was already there. */
	unchanged?: true;
	text: string;
	/** When this window learned the outcome, in epoch milliseconds. */
	raisedAt: number;
}>;

/** One step of a followed upgrade's ticklist. */
export type ServerUpgradeStepState = 'waiting' | 'running' | 'done' | 'failed';
export type ServerUpgradeStepId = 'start' | 'install' | 'restart' | 'running';
export type ServerUpgradeStep = Readonly<{
	id: ServerUpgradeStepId;
	label: string;
	state: ServerUpgradeStepState;
	/** Why it failed, when it did. */
	detail?: string;
}>;

/**
 * A followed upgrade as a ticklist. The steps are what this window has seen:
 * the server accepting, its published status, and the connection dropping and
 * returning. Nothing is asked for to fill them in.
 */
export type ServerUpgradeProgressView = Readonly<{
	profileId: string;
	label: string;
	mode?: ServerUpgradeMode;
	/** The version it was running when the upgrade began. */
	from?: string;
	/** The version it is moving to. */
	to?: string;
	/** This device asked for the upgrade. */
	initiatedHere: boolean;
	/** The connection is down because the server is restarting for it. */
	restarting: boolean;
	/** How it ended, once it has; the ticklist then has no running step. */
	outcome?: 'success' | 'failure';
	steps: readonly ServerUpgradeStep[];
}>;

export type ServerUpgradeBoardSnapshot = Readonly<{
	/** In connection order; only servers that have published a status. */
	entries: readonly ServerUpgradeEntry[];
	notices: readonly ServerUpgradeNotice[];
	/** In connection order; only servers whose upgrade is followed, or whose
	 * upgrade this device started and has not closed. */
	progress: readonly ServerUpgradeProgressView[];
}>;

export function upgradeSucceededText(label: string, version: string): string {
	return `${label} is now on ${version}.`;
}

export function upgradeFailedText(
	label: string,
	from: string,
	reason: string | undefined,
): string {
	const why =
		reason === undefined ? '' : `: ${reason.trim().replace(/[.\s]+$/, '')}`;
	return `Upgrading ${label} failed${why}. ${from} is running again.`;
}

export function upgradeLostText(label: string): string {
	return `${label} did not come back after the upgrade.`;
}

export function upgradeStillOnText(label: string, version: string): string {
	return `${label} is still on ${version}.`;
}

export function upgradeSilentText(label: string): string {
	return `${label} came back but did not say how the upgrade ended.`;
}

export function upgradeUnchangedText(label: string, version: string): string {
	return `${label} was already on ${version}. Nothing was installed.`;
}

export function upgradeNotDoneText(
	label: string,
	reason: string | undefined,
): string {
	const why =
		reason === undefined ? '' : `: ${reason.trim().replace(/[.\s]+$/, '')}`;
	return `Upgrading ${label} failed${why}.`;
}

/** The labels of a followed upgrade's steps, in order. */
export function upgradeStepLabels(
	to: string | undefined,
	mode: ServerUpgradeMode | undefined,
): Readonly<Record<ServerUpgradeStepId, string>> {
	const target = to ?? 'the new release';
	return Object.freeze({
		start: 'Starting the upgrade',
		install: `Installing ${target}`,
		restart:
			mode === 'recreate'
				? 'Recreating the container'
				: 'Restarting the server',
		running: `Running ${target}`,
	});
}

/**
 * What this device remembers of one server's upgrade between documents.
 *
 * A server that restarts takes the workspace away with it: the window shows
 * its reconnecting screen in the workspace's place, and a browser may load
 * the document afresh. Whatever was following the upgrade is gone by the time
 * the outcome arrives, so the fact that it was followed is kept here.
 */
export type RememberedServerUpgrade = Readonly<{
	/** An upgrade this device saw begin, or began, and has not seen end. */
	following?: Readonly<{
		/** The server's own time for the start, when its status gave one. */
		startedAt?: number;
		/** The version it was running. */
		from?: string;
		/** The version it was moving to. */
		to?: string;
		mode?: ServerUpgradeMode;
		/** This device asked for it. */
		initiated?: true;
		/** The id this device sent with its request (ADR-0125). */
		requestId?: string;
		/** The server's id for the attempt, once read. */
		attemptId?: string;
	}>;
	/** The times of the outcomes this device has already been shown. */
	seen: readonly number[];
}>;

export type ServerUpgradeMemory = Readonly<{
	read: (serverId: string) => RememberedServerUpgrade;
	write: (serverId: string, remembered: RememberedServerUpgrade) => void;
}>;

const MEMORY_STORAGE_KEY = 'terminay.view.server-upgrades.v1';
/** Bounded so a long-lived profile cannot accumulate servers it has left. */
const MAX_REMEMBERED_SERVERS = 32;
const MAX_REMEMBERED_OUTCOMES = 8;
/** An upgrade is over, one way or the other, long before this. A marker left
 * behind by one whose end was never seen must not claim a later outcome. */
export const SERVER_UPGRADE_MEMORY_MAX_AGE_MS = 24 * 60 * 60_000;

const NOTHING_REMEMBERED: RememberedServerUpgrade = Object.freeze({
	seen: Object.freeze([]),
});

/**
 * Per-device memory in this origin's storage, keyed by server. Best-effort, as
 * all view state is: storage that is missing, full, or disabled is a normal
 * condition, and a device that cannot remember only misses being told.
 */
export function createServerUpgradeMemory(
	storage:
		| Pick<Storage, 'getItem' | 'setItem'>
		| undefined = readLocalStorage(),
	now: () => number = Date.now,
): ServerUpgradeMemory {
	const readAll = (): Record<string, unknown> => {
		try {
			const raw = storage?.getItem(MEMORY_STORAGE_KEY);
			if (raw === null || raw === undefined) return {};
			const parsed: unknown = JSON.parse(raw);
			return typeof parsed === 'object' &&
				parsed !== null &&
				!Array.isArray(parsed)
				? { ...(parsed as Record<string, unknown>) }
				: {};
		} catch {
			return {};
		}
	};
	return Object.freeze({
		read: (serverId) => {
			const entry = readAll()[serverId];
			if (typeof entry !== 'object' || entry === null)
				return NOTHING_REMEMBERED;
			const { following, seen } = entry as {
				following?: unknown;
				seen?: unknown;
			};
			const marker =
				typeof following === 'object' && following !== null
					? (following as {
							notedAt?: unknown;
							startedAt?: unknown;
							from?: unknown;
							to?: unknown;
							mode?: unknown;
							initiated?: unknown;
							requestId?: unknown;
							attemptId?: unknown;
						})
					: undefined;
			const live =
				marker !== undefined &&
				typeof marker.notedAt === 'number' &&
				now() - marker.notedAt >= 0 &&
				now() - marker.notedAt < SERVER_UPGRADE_MEMORY_MAX_AGE_MS;
			return {
				seen: Array.isArray(seen)
					? seen.filter((at): at is number => typeof at === 'number' && at >= 0)
					: [],
				...(live
					? {
							following: {
								...(typeof marker.startedAt === 'number'
									? { startedAt: marker.startedAt }
									: {}),
								...(typeof marker.from === 'string'
									? { from: marker.from }
									: {}),
								...(typeof marker.to === 'string' ? { to: marker.to } : {}),
								...(marker.mode === 'in-place' || marker.mode === 'recreate'
									? { mode: marker.mode }
									: {}),
								...(marker.initiated === true
									? { initiated: true as const }
									: {}),
								...(typeof marker.requestId === 'string'
									? { requestId: marker.requestId }
									: {}),
								...(typeof marker.attemptId === 'string'
									? { attemptId: marker.attemptId }
									: {}),
							},
						}
					: {}),
			};
		},
		write: (serverId, remembered) => {
			try {
				const all = readAll();
				// Re-inserting moves this server to the end, so the bound evicts
				// the one least recently written rather than an arbitrary one.
				delete all[serverId];
				if (remembered.following !== undefined || remembered.seen.length > 0)
					all[serverId] = {
						seen: remembered.seen.slice(-MAX_REMEMBERED_OUTCOMES),
						...(remembered.following === undefined
							? {}
							: { following: { ...remembered.following, notedAt: now() } }),
					};
				storage?.setItem(
					MEMORY_STORAGE_KEY,
					JSON.stringify(
						Object.fromEntries(
							Object.entries(all).slice(-MAX_REMEMBERED_SERVERS),
						),
					),
				);
			} catch {
				/* A device that cannot remember still works. */
			}
		},
	});
}

function readLocalStorage(): Pick<Storage, 'getItem' | 'setItem'> | undefined {
	try {
		return globalThis.localStorage;
	} catch {
		return undefined;
	}
}

type Tracked = {
	source: ServerUpgradeSource;
	/** The server this record's state, and its memory, belong to. */
	serverId: string | undefined;
	client: ServerUpgradeSource['client'];
	unsubscribe: (() => void) | undefined;
	status: ServerUpgradeStatus | undefined;
	/** The request id this device sent for the attempt it follows. */
	requestId: string | undefined;
	/** The server's id for the attempt followed, once read. */
	attemptId: string | undefined;
	/** This window saw the upgrade begin, or began it. */
	following: boolean;
	followedFrom: string | undefined;
	/** The server's time for the start; an outcome older than it is not its. */
	startedAt: number | undefined;
	/** The server is expected to restart. False once it says, still running,
	 * that no upgrade is: an ordinary disconnect is then not a lost server. */
	expectsRestart: boolean;
	/** The connection went away while following; set to the client it had. */
	dropped: boolean;
	droppedClient: ServerUpgradeSource['client'];
	deadline: unknown;
	/** Every outcome this window has been shown, by its time, so a status that
	 * is published again, or read again after a reconnect, is not news. */
	seenOutcomes: Set<number>;
	/** The ticklist of the upgrade followed, or the last one started here. */
	attempt: Attempt | undefined;
};

type Attempt = {
	mode: ServerUpgradeMode | undefined;
	from: string | undefined;
	to: string | undefined;
	initiatedHere: boolean;
	/** A status arrived on the connection that replaced the dropped one. */
	returned: boolean;
	/** Where the server says its attempt stands, on a server that publishes
	 * attempts. */
	stage: ServerUpgradeAttempt['stage'];
	end:
		| Readonly<{
				failed?: 'start' | 'install' | 'restart' | 'running';
				detail?: string;
		  }>
		| undefined;
};

/** What a start is sent through: a connection's upgrade client. */
export type StartClient = Readonly<{
	attempts?: unknown;
	startServerUpgrade: (
		mode: ServerUpgradeMode,
		options?: { readonly allowOlder?: boolean; readonly requestId?: string },
	) => Promise<unknown>;
}>;

const EMPTY_BOARD: ServerUpgradeBoardSnapshot = Object.freeze({
	entries: Object.freeze([]),
	notices: Object.freeze([]),
	progress: Object.freeze([]),
});

export class ServerUpgradeBoard {
	private readonly tracked = new Map<string, Tracked>();
	private readonly listeners = new Set<() => void>();
	private notices: readonly ServerUpgradeNotice[] = EMPTY_BOARD.notices;
	private order: readonly string[] = [];
	private current: ServerUpgradeBoardSnapshot = EMPTY_BOARD;
	private progressKey = '[]';
	private lostCount = 0;
	private readonly deadlineMs: number;
	private readonly setTimer: (run: () => void, delayMs: number) => unknown;
	private readonly clearTimer: (handle: unknown) => void;
	private readonly memory: ServerUpgradeMemory | undefined;
	private readonly now: () => number;
	private readonly randomId: () => string;

	constructor(
		options: Readonly<{
			deadlineMs?: number;
			/** Where a followed upgrade is remembered between documents. Without
			 * one the board remembers only for as long as it lives. */
			memory?: ServerUpgradeMemory;
			setTimer?: (run: () => void, delayMs: number) => unknown;
			clearTimer?: (handle: unknown) => void;
			now?: () => number;
			/** Makes the request id sent with a start. */
			randomId?: () => string;
		}> = {},
	) {
		this.now = options.now ?? Date.now;
		this.randomId =
			options.randomId ?? (() => globalThis.crypto.randomUUID());
		this.deadlineMs = options.deadlineMs ?? SERVER_UPGRADE_RETURN_DEADLINE_MS;
		this.memory = options.memory;
		this.setTimer =
			options.setTimer ??
			((run, delayMs) => globalThis.setTimeout(run, delayMs));
		this.clearTimer =
			options.clearTimer ??
			((handle) =>
				globalThis.clearTimeout(
					handle as ReturnType<typeof globalThis.setTimeout>,
				));
	}

	get snapshot(): ServerUpgradeBoardSnapshot {
		return this.current;
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** Bring the board in step with the connections the window holds now. */
	sync(sources: readonly ServerUpgradeSource[]): void {
		const present = new Set(sources.map((source) => source.profileId));
		for (const [profileId, record] of this.tracked) {
			if (present.has(profileId)) continue;
			// Detached for good: its status is no longer this window's to show.
			this.release(record);
			this.tracked.delete(profileId);
		}
		this.order = sources.map((source) => source.profileId);
		for (const source of sources) {
			let record = this.tracked.get(source.profileId);
			if (record === undefined) {
				record = {
					source,
					serverId: undefined,
					client: undefined,
					unsubscribe: undefined,
					status: undefined,
					requestId: undefined,
					attemptId: undefined,
					following: false,
					followedFrom: undefined,
					startedAt: undefined,
					expectsRestart: false,
					dropped: false,
					droppedClient: undefined,
					deadline: undefined,
					seenOutcomes: new Set(),
					attempt: undefined,
				};
				this.tracked.set(source.profileId, record);
			}
			record.source = source;
			if (source.serverId !== undefined && source.serverId !== record.serverId)
				this.recall(record, source.serverId);
			if (source.client !== record.client) this.bind(record, source.client);
			this.noteConnection(record);
		}
		this.publish();
	}

	/** This window asked the server to begin. Said separately from the status
	 * because a server can restart before its in-progress status arrives. */
	markStarted(
		profileId: string,
		details: Readonly<{ mode?: ServerUpgradeMode; to?: string }> = {},
	): void {
		const record = this.tracked.get(profileId);
		if (record === undefined) return;
		// A finished ticklist still on screen belongs to the last attempt.
		if (record.attempt?.end !== undefined) record.attempt = undefined;
		this.follow(record);
		const attempt = record.attempt;
		if (attempt !== undefined) {
			// The status may have said it began before the reply did: the
			// ticklist is now this device's own.
			attempt.initiatedHere = true;
			if (details.mode !== undefined) attempt.mode = details.mode;
			if (details.to !== undefined) attempt.to = details.to;
			this.remember(record);
		}
		this.noteConnection(record);
		this.publish();
	}

	/**
	 * Ask a server to begin, from any place a person can: the menu's
	 * confirmation, Settings, or Install latest. On a server that publishes
	 * attempts, what is followed is recorded before the request is sent, under
	 * a request id the attempt will carry, so a reply lost to the restart loses
	 * nothing (ADR-0125). Resolves with the words for a refusal, or
	 * `undefined` once the upgrade is under way.
	 */
	async startUpgrade(
		profileId: string,
		client: StartClient | undefined,
		mode: ServerUpgradeMode,
		details: Readonly<{ to?: string; allowOlder?: boolean }> = {},
	): Promise<string | undefined> {
		const record = this.tracked.get(profileId);
		const attempts = client?.attempts !== undefined;
		const requestId = attempts ? this.randomId() : undefined;
		if (record !== undefined && requestId !== undefined) {
			this.expect(record, requestId, mode, details.to);
			this.publish();
		}
		const refusal = await requestServerUpgrade(client, mode, {
			...(details.allowOlder === true ? { allowOlder: true } : {}),
			...(requestId === undefined ? {} : { requestId }),
		});
		if (refusal !== undefined) {
			// Refused: nothing began under this request.
			if (
				record !== undefined &&
				requestId !== undefined &&
				record.requestId === requestId &&
				record.attemptId === undefined
			) {
				record.attempt = undefined;
				this.unfollow(record);
				// Whatever the server is doing instead is still worth showing.
				this.receiveAttempt(record, record.client?.attempts?.attempt);
				this.publish();
			}
			return refusal;
		}
		// A server without attempts is followed from its reply, as before.
		if (!attempts)
			this.markStarted(profileId, {
				mode,
				...(details.to === undefined ? {} : { to: details.to }),
			});
		return undefined;
	}

	/** Close a ticklist whose upgrade has ended. */
	closeProgress(profileId: string): void {
		const record = this.tracked.get(profileId);
		if (record?.attempt?.end === undefined) return;
		record.attempt = undefined;
		this.publish();
	}

	dismiss(noticeId: string): void {
		const remaining = this.notices.filter((notice) => notice.id !== noticeId);
		if (remaining.length === this.notices.length) return;
		this.notices = Object.freeze(remaining);
		this.publish();
	}

	dispose(): void {
		for (const record of this.tracked.values()) this.release(record);
		this.tracked.clear();
		this.listeners.clear();
	}

	/**
	 * Take up what this device remembers of a server, now that the connection
	 * says which server it is. An upgrade remembered as followed began in a
	 * document that is gone, so whatever this connection says first is the
	 * server's return from it.
	 */
	private recall(record: Tracked, serverId: string): void {
		if (record.serverId !== undefined) {
			// The same connection now reaches a different server. Nothing held
			// about the last one describes it.
			this.settleConnection(record);
			record.status = undefined;
			record.requestId = undefined;
			record.attemptId = undefined;
			record.following = false;
			record.followedFrom = undefined;
			record.startedAt = undefined;
			record.expectsRestart = false;
			record.attempt = undefined;
		}
		record.serverId = serverId;
		const remembered = this.memory?.read(serverId);
		record.seenOutcomes = new Set(remembered?.seen ?? []);
		if (remembered?.following === undefined || record.following) return;
		record.following = true;
		record.expectsRestart = true;
		record.followedFrom = remembered.following.from;
		record.startedAt = remembered.following.startedAt;
		record.dropped = true;
		record.droppedClient = undefined;
		record.requestId = remembered.following.requestId;
		record.attemptId = remembered.following.attemptId;
		record.attempt = {
			mode: remembered.following.mode,
			from: remembered.following.from,
			to: remembered.following.to,
			initiatedHere: remembered.following.initiated === true,
			returned: false,
			stage: undefined,
			end: undefined,
		};
	}

	private remember(record: Tracked): void {
		if (record.serverId === undefined) return;
		this.memory?.write(record.serverId, {
			seen: [...record.seenOutcomes].sort((left, right) => left - right),
			...(record.following
				? {
						following: {
							...(record.startedAt === undefined
								? {}
								: { startedAt: record.startedAt }),
							...(record.followedFrom === undefined
								? {}
								: { from: record.followedFrom }),
							...(record.attempt?.to === undefined
								? {}
								: { to: record.attempt.to }),
							...(record.attempt?.mode === undefined
								? {}
								: { mode: record.attempt.mode }),
							...(record.attempt?.initiatedHere === true
								? { initiated: true as const }
								: {}),
							...(record.requestId === undefined
								? {}
								: { requestId: record.requestId }),
							...(record.attemptId === undefined
								? {}
								: { attemptId: record.attemptId }),
						},
					}
				: {}),
		});
	}

	private bind(record: Tracked, client: ServerUpgradeSource['client']): void {
		record.unsubscribe?.();
		record.unsubscribe = undefined;
		record.client = client;
		if (client === undefined) {
			// A reconnect replaces the client behind the same server. While an
			// upgrade is being followed the row keeps saying so through the gap;
			// otherwise a status nothing is publishing any more is not shown.
			if (!record.following) record.status = undefined;
			return;
		}
		const offStatus = client.store.subscribe((status) => {
			if (record.client !== client) return;
			this.receive(record, status);
			this.publish();
		});
		const offAttempt = client.attempts?.subscribe((attempt) => {
			if (record.client !== client) return;
			this.receiveAttempt(record, attempt);
			this.publish();
		});
		record.unsubscribe = () => {
			offStatus();
			offAttempt?.();
		};
		if (client.store.status === undefined) {
			if (!record.following) record.status = undefined;
		} else this.receive(record, client.store.status);
		if (client.attempts !== undefined)
			this.receiveAttempt(record, client.attempts.attempt);
	}

	/**
	 * Any word from the connection that replaced the dropped one means the
	 * server came back, whatever it goes on to say.
	 */
	private noteReturn(record: Tracked): boolean {
		const returned = record.dropped && record.client !== record.droppedClient;
		if (returned) {
			const waitingForAttempt = unconfirmedUpgradeRequest(record) !== undefined;
			this.settleConnection(record, waitingForAttempt);
			if (waitingForAttempt) this.awaitOutcome(record);
			if (record.attempt !== undefined && record.following)
				record.attempt.returned = true;
		}
		return returned;
	}

	/**
	 * The attempt a server publishes (ADR-0125). The one followed is found by
	 * the request id this device sent, or by its id; a pending attempt this
	 * device did not ask for is followed as one it watches. Its ending is how
	 * the upgrade ended, and nothing else is.
	 */
	private receiveAttempt(
		record: Tracked,
		attempt: ServerUpgradeAttempt | null | undefined,
	): void {
		if (record.client?.attempts === undefined) return;
		this.noteReturn(record);
		if (attempt === undefined || attempt === null) return;
		// An upgrade followed from a server without attempts is not one of
		// them, even once the server it restarted into publishes attempts.
		if (!followsByAttempt(record)) return;
		if (record.following) {
			const ours =
				attempt.id === record.attemptId ||
				(record.attemptId === undefined &&
					attempt.requestId === record.requestId);
			if (!ours) return;
			if (record.attemptId === undefined) {
				record.attemptId = attempt.id;
				record.startedAt = attempt.startedAt;
				if (!record.dropped) this.settleConnection(record);
				this.remember(record);
			}
		} else {
			// An ending this device was not following opens nothing.
			if (attempt.ending !== undefined) return;
			this.follow(record, attempt.startedAt);
			record.attemptId = attempt.id;
			if (record.attempt !== undefined) record.attempt.mode = attempt.mode;
			this.remember(record);
		}
		if (attempt.ending === undefined) {
			if (record.attempt !== undefined) record.attempt.stage = attempt.stage;
			return;
		}
		this.endAttempt(record, attempt.ending);
	}

	private endAttempt(
		record: Tracked,
		ending: NonNullable<ServerUpgradeAttempt['ending']>,
	): void {
		const label = record.source.label;
		const stage = record.attempt?.stage;
		const key = `attempt:${record.attemptId ?? ending.at}`;
		switch (ending.kind) {
			case 'succeeded':
				this.unfollow(record, {});
				this.tell(record, key, 'success', upgradeSucceededText(label, ending.to));
				return;
			case 'unchanged':
				this.unfollow(record, {});
				this.tell(record, key, 'success', upgradeUnchangedText(label, ending.to), true);
				return;
			case 'rolled-back': {
				const text = upgradeFailedText(label, ending.from, ending.reason);
				this.unfollow(record, { failed: 'running', detail: text });
				this.tell(record, key, 'failure', text);
				return;
			}
			case 'failed': {
				const text = upgradeNotDoneText(label, ending.reason);
				this.unfollow(record, {
					failed:
						stage === undefined || stage === 'requested'
							? 'start'
							: stage === 'installing'
								? 'install'
								: 'running',
					detail: text,
				});
				this.tell(record, key, 'failure', text);
				return;
			}
		}
	}

	private receive(
		record: Tracked,
		status: ServerUpgradeStatus | undefined,
	): void {
		if (status === undefined) {
			if (!record.following) record.status = undefined;
			return;
		}
		record.status = status;
		// A server that publishes attempts is followed by them alone, unless
		// what is followed began on a server that did not.
		if (followsByAttempt(record)) {
			this.noteReturn(record);
			return;
		}
		this.receiveStatus(record, status, this.noteReturn(record));
	}

	/**
	 * How a server that publishes no attempts is followed: by its status, the
	 * versions it reports, and the times of its outcomes. These rules exist
	 * only for such a server, including one that came back without attempts.
	 */
	private receiveStatus(
		record: Tracked,
		status: ServerUpgradeStatus,
		returned: boolean,
	): void {
		const progress = status.upgrade;
		const cameBack = returned || record.attempt?.returned === true;
		if (progress.state === 'in-progress') {
			// A server that has already restarted under this upgrade does not
			// move its start: an outcome stamped before it is still this one's.
			this.follow(record, cameBack ? undefined : progress.startedAt);
			// Back, and still busy: it is held to the same deadline as a silent
			// one, so the ticklist can never wait on it for ever.
			if (cameBack) this.awaitOutcome(record);
			return;
		}
		if (progress.state !== 'none') {
			const unseen = !record.seenOutcomes.has(progress.at);
			// An outcome from before the followed upgrade began is an earlier one's.
			const fresh =
				unseen &&
				(record.startedAt === undefined || progress.at >= record.startedAt);
			record.seenOutcomes.add(progress.at);
			// An outcome that arrives unfollowed ended an upgrade this window
			// never watched: the menu row says how it stands, and nothing is
			// announced.
			if (!record.following) {
				if (unseen) this.remember(record);
				return;
			}
			if (fresh) {
				this.end(record, progress);
				return;
			}
			if (unseen) this.remember(record);
		}
		if (!record.following) return;
		// No outcome of its own: the version the server runs says how it ended.
		const from = record.followedFrom;
		const to = record.attempt?.to;
		const moved =
			(from !== undefined && from !== status.version) ||
			(to !== undefined && to === status.version);
		if (moved) {
			this.unfollow(record, {});
			this.tell(
				record,
				`moved:${status.version}`,
				'success',
				upgradeSucceededText(record.source.label, status.version),
			);
			return;
		}
		if (cameBack) {
			this.unfollow(record, {
				failed: 'running',
				detail: upgradeStillOnText(record.source.label, status.version),
			});
			return;
		}
		// Said by the server that was to restart, without restarting: its
		// upgrader has finished, or an earlier outcome is still on record. How
		// this one ended follows, within the deadline.
		if (progress.state === 'none') record.expectsRestart = false;
		if (!record.expectsRestart) this.awaitOutcome(record);
	}

	private end(
		record: Tracked,
		progress: Extract<ServerUpgradeStatus['upgrade'], { at: number }>,
	): void {
		this.unfollow(
			record,
			progress.state === 'succeeded'
				? {}
				: {
						failed: 'running',
						detail: upgradeFailedText(
							record.source.label,
							progress.from,
							progress.reason,
						),
					},
		);
		if (progress.state === 'succeeded')
			this.tell(
				record,
				String(progress.at),
				'success',
				upgradeSucceededText(record.source.label, progress.to),
			);
		else
			this.tell(
				record,
				String(progress.at),
				'failure',
				upgradeFailedText(record.source.label, progress.from, progress.reason),
			);
	}

	private follow(record: Tracked, startedAt?: number): void {
		if (record.following) {
			// Begun here before the server said when: now it has.
			if (startedAt === undefined || record.startedAt !== undefined) return;
			record.startedAt = startedAt;
			this.remember(record);
			return;
		}
		record.following = true;
		record.expectsRestart = true;
		record.followedFrom = record.status?.version;
		record.startedAt = startedAt;
		const progress = record.status?.upgrade;
		record.attempt = {
			mode: progress?.state === 'in-progress' ? progress.mode : undefined,
			from: record.status?.version,
			to: record.status?.available?.version,
			initiatedHere: false,
			returned: false,
			stage: undefined,
			end: undefined,
		};
		this.remember(record);
	}

	/**
	 * This device is about to ask for an upgrade on a server that publishes
	 * attempts: follow it now, by the request id the attempt will carry.
	 */
	private expect(
		record: Tracked,
		requestId: string,
		mode: ServerUpgradeMode,
		to: string | undefined,
	): void {
		if (record.following) this.unfollow(record);
		// A finished ticklist still on screen belongs to the last attempt.
		record.attempt = undefined;
		this.follow(record);
		record.requestId = requestId;
		record.attemptId = undefined;
		const attempt = record.attempt as Attempt | undefined;
		if (attempt !== undefined) {
			attempt.initiatedHere = true;
			attempt.mode = mode;
			attempt.stage = 'requested';
			if (to !== undefined) attempt.to = to;
		}
		this.remember(record);
	}

	/**
	 * Stop following. With an ending, the ticklist shows it, on the device
	 * that asked for the upgrade; a device that only watched keeps nothing.
	 */
	private unfollow(record: Tracked, end?: Attempt['end']): void {
		const attempt = record.attempt;
		if (attempt !== undefined && attempt.end === undefined) {
			if (end === undefined || !attempt.initiatedHere)
				record.attempt = undefined;
			else attempt.end = end;
		}
		record.following = false;
		record.expectsRestart = false;
		record.followedFrom = undefined;
		record.startedAt = undefined;
		record.requestId = undefined;
		record.attemptId = undefined;
		this.settleConnection(record);
		this.remember(record);
	}

	private settleConnection(record: Tracked, keepDeadline = false): void {
		record.dropped = false;
		record.droppedClient = undefined;
		if (keepDeadline) return;
		if (record.deadline !== undefined) this.clearTimer(record.deadline);
		record.deadline = undefined;
	}

	/** Notice the connection going away under a followed upgrade, and hold its
	 * return to one deadline. */
	private noteConnection(record: Tracked): void {
		if (!record.following) return;
		const { phase } = record.source;
		if (phase === 'ready' && record.client !== undefined) {
			// The server id can arrive after the client was bound and restore a
			// request without another publication from that client.
			if (unconfirmedUpgradeRequest(record) !== undefined) this.noteReturn(record);
			return;
		}
		if (!record.dropped) {
			record.dropped = true;
			record.droppedClient = record.client;
		}
		// Reached, and refused: it came back, as a server this bundle cannot
		// speak to. The connection's own presentation says which side to update.
		if (phase === 'incompatible') {
			this.unfollow(record, {
				failed: 'running',
				...(record.source.error === undefined
					? {}
					: { detail: record.source.error }),
			});
			return;
		}
		if (!record.expectsRestart) return;
		// The connection layer has stopped trying: that is its own verdict.
		if (phase === 'unreachable') {
			this.lose(record);
			return;
		}
		this.awaitOutcome(record);
	}

	/**
	 * Hold a followed upgrade to one deadline. Every wait the ticklist can be
	 * in ends by it: a server that never returns is lost, and one that is
	 * connected but has not said how the upgrade ended is reported silent.
	 */
	private awaitOutcome(record: Tracked): void {
		if (record.deadline !== undefined) return;
		record.deadline = this.setTimer(() => {
			record.deadline = undefined;
			if (!record.following) return;
			const connected =
				record.source.phase === 'ready' && record.client !== undefined;
			if (connected && followsByAttempt(record)) {
				// Once a matching attempt is known, the server owns its ending.
				const requestId = unconfirmedUpgradeRequest(record);
				if (requestId === undefined) return;
				const text = upgradeNotDoneText(
					record.source.label,
					'the server did not report an upgrade attempt',
				);
				this.unfollow(record, { failed: 'start', detail: text });
				this.tell(record, `request:${requestId}`, 'failure', text);
			} else if (connected || !record.expectsRestart) {
				this.unfollow(record, {
					failed: 'running',
					detail: upgradeSilentText(record.source.label),
				});
			} else {
				this.lose(record);
			}
			this.publish();
		}, this.deadlineMs);
	}

	private lose(record: Tracked): void {
		this.unfollow(record, {
			failed: 'restart',
			detail: upgradeLostText(record.source.label),
		});
		// Whatever it last said is no longer known to be true.
		record.status = undefined;
		this.lostCount += 1;
		this.tell(
			record,
			`lost:${this.lostCount}`,
			'failure',
			upgradeLostText(record.source.label),
		);
	}

	private tell(
		record: Tracked,
		key: string,
		tone: ServerUpgradeNotice['tone'],
		text: string,
		unchanged = false,
	): void {
		const id = `${record.source.profileId}:${key}`;
		if (this.notices.some((notice) => notice.id === id)) return;
		this.notices = Object.freeze([
			...this.notices,
			Object.freeze({
				id,
				profileId: record.source.profileId,
				tone,
				...(unchanged ? { unchanged: true as const } : {}),
				text,
				raisedAt: this.now(),
			}),
		]);
	}

	private release(record: Tracked): void {
		record.unsubscribe?.();
		record.unsubscribe = undefined;
		if (record.deadline !== undefined) this.clearTimer(record.deadline);
		record.deadline = undefined;
	}

	private publish(): void {
		const entries: ServerUpgradeEntry[] = [];
		for (const profileId of this.order) {
			const record = this.tracked.get(profileId);
			if (record?.status === undefined) continue;
			entries.push(
				Object.freeze({
					profileId,
					label: record.source.label,
					status: record.status,
					reachable:
						record.source.phase === 'ready' && record.client !== undefined,
				}),
			);
		}
		const progress: ServerUpgradeProgressView[] = [];
		for (const profileId of this.order) {
			const record = this.tracked.get(profileId);
			if (record?.attempt === undefined) continue;
			progress.push(progressView(record, record.attempt));
		}
		const progressKey = JSON.stringify(progress);
		const previous = this.current;
		const unchanged =
			progressKey === this.progressKey &&
			previous.notices === this.notices &&
			previous.entries.length === entries.length &&
			entries.every((entry, index) => {
				const before = previous.entries[index];
				return (
					before !== undefined &&
					before.profileId === entry.profileId &&
					before.label === entry.label &&
					before.status === entry.status &&
					before.reachable === entry.reachable
				);
			});
		if (unchanged) return;
		this.progressKey = progressKey;
		this.current = Object.freeze({
			entries: Object.freeze(entries),
			notices: this.notices,
			progress: Object.freeze(progress),
		});
		for (const listener of [...this.listeners]) listener();
	}
}

/**
 * Whether this record is followed by the attempts its server publishes. An
 * upgrade this device began following on a server without attempts carries
 * neither a request id nor an attempt id, and is followed by the rules for
 * such a server to its end, even when the release it installs publishes
 * attempts (ADR-0125).
 */
function followsByAttempt(record: Tracked): boolean {
	return (
		record.client?.attempts !== undefined &&
		(!record.following ||
			record.requestId !== undefined ||
			record.attemptId !== undefined)
	);
}

/** A local start that the current server can still confirm by request id. */
function unconfirmedUpgradeRequest(record: Tracked): string | undefined {
	return record.client?.attempts !== undefined && record.attemptId === undefined
		? record.requestId
		: undefined;
}

function progressView(
	record: Tracked,
	attempt: Attempt,
): ServerUpgradeProgressView {
	const labels = upgradeStepLabels(attempt.to, attempt.mode);
	const { end } = attempt;
	const restarting =
		end === undefined &&
		record.following &&
		record.dropped &&
		record.source.phase !== 'ready';
	let states: Record<ServerUpgradeStepId, ServerUpgradeStepState>;
	if (end !== undefined) {
		states =
			end.failed === 'start'
				? {
						start: 'failed',
						install: 'waiting',
						restart: 'waiting',
						running: 'waiting',
					}
				: end.failed === 'install'
				? {
						start: 'done',
						install: 'failed',
						restart: 'waiting',
						running: 'waiting',
					}
				: end.failed === 'restart'
				? {
						start: 'done',
						install: 'done',
						restart: 'failed',
						running: 'waiting',
					}
				: end.failed === 'running'
					? {
							start: 'done',
							install: 'done',
							restart: 'done',
							running: 'failed',
						}
					: {
							start: 'done',
							install: 'done',
							restart: 'done',
							running: 'done',
						};
	} else if (record.dropped) {
		states = {
			start: 'done',
			install: 'done',
			restart: 'running',
			running: 'waiting',
		};
	} else if (attempt.stage === 'requested') {
		// Accepted, and waiting for the upgrader to pick it up.
		states = {
			start: 'running',
			install: 'waiting',
			restart: 'waiting',
			running: 'waiting',
		};
	} else if (attempt.stage === 'installing') {
		states = {
			start: 'done',
			install: 'running',
			restart: 'waiting',
			running: 'waiting',
		};
	} else if (
		attempt.stage === 'finishing' ||
		attempt.returned ||
		!record.expectsRestart
	) {
		states = {
			start: 'done',
			install: 'done',
			restart: 'done',
			running: 'running',
		};
	} else {
		states = {
			start: 'done',
			install: 'running',
			restart: 'waiting',
			running: 'waiting',
		};
	}
	const order: readonly ServerUpgradeStepId[] = [
		'start',
		'install',
		'restart',
		'running',
	];
	const steps = order.map((id) =>
		Object.freeze({
			id,
			label: labels[id],
			state: states[id],
			...(states[id] === 'failed' && end?.detail !== undefined
				? { detail: end.detail }
				: {}),
		}),
	);
	return Object.freeze({
		profileId: record.source.profileId,
		label: record.source.label,
		...(attempt.mode === undefined ? {} : { mode: attempt.mode }),
		...(attempt.from === undefined ? {} : { from: attempt.from }),
		...(attempt.to === undefined ? {} : { to: attempt.to }),
		initiatedHere: attempt.initiatedHere,
		restarting,
		...(end === undefined
			? {}
			: { outcome: end.failed === undefined ? 'success' : 'failure' }),
		steps: Object.freeze(steps),
	} satisfies ServerUpgradeProgressView);
}

/** The step a followed upgrade is on, while it has one. */
export function runningUpgradeStep(
	progress: ServerUpgradeProgressView | undefined,
): ServerUpgradeStep | undefined {
	return progress?.steps.find((step) => step.state === 'running');
}

/** What a server's row in the connection menu says and offers. */
export type ServerUpgradeRow = Readonly<{
	profileId: string;
	label: string;
	/** The release the server is running. */
	version: string;
	available?: string;
	/**
	 * `upgrade` offers the action; `upgrading` says one is running and offers
	 * nothing, on every client; `manual` gives the reason and the command an
	 * operator runs on the host; `none` only states what is known.
	 */
	action: 'upgrade' | 'upgrading' | 'manual' | 'none';
	/** False while the connection is down: the action is shown but not live. */
	reachable: boolean;
	reason?: string;
	command?: string;
	/** How the last attempt ended, when it failed and was rolled back. */
	failure?: string;
	/** The step a followed upgrade is on, said in place of "Upgrading…". */
	step?: string;
	/** The server has an upgrader, so it can be asked to check now. */
	checkable: boolean;
}>;

/** The row for one server, or `undefined` when it has nothing to say. */
export function serverUpgradeRow(
	entry: ServerUpgradeEntry,
	followed?: ServerUpgradeProgressView,
): ServerUpgradeRow | undefined {
	const { status } = entry;
	const available = status.available?.version;
	const progress = status.upgrade;
	// A server with an upgrader always has a row, so it can be asked to check.
	const checkable = status.channel !== undefined;
	if (
		!checkable &&
		available === undefined &&
		progress.state !== 'in-progress' &&
		progress.state !== 'failed'
	)
		return undefined;
	const manual =
		available !== undefined && !status.canUpgrade
			? status.unavailable
			: undefined;
	const action: ServerUpgradeRow['action'] =
		progress.state === 'in-progress'
			? 'upgrading'
			: available !== undefined && status.canUpgrade && status.modes.length > 0
				? 'upgrade'
				: manual !== undefined
					? 'manual'
					: 'none';
	const step =
		action === 'upgrading' ? runningUpgradeStep(followed)?.label : undefined;
	return Object.freeze({
		profileId: entry.profileId,
		label: entry.label,
		version: status.version,
		action,
		...(step === undefined ? {} : { step }),
		reachable: entry.reachable,
		checkable,
		...(available === undefined ? {} : { available }),
		...(action === 'manual' && manual !== undefined
			? { reason: manual.reason, command: manual.command }
			: {}),
		...(progress.state === 'failed'
			? {
					failure: upgradeFailedText(
						entry.label,
						progress.from,
						progress.reason,
					),
				}
			: {}),
	});
}

export function serverUpgradeRows(
	entries: readonly ServerUpgradeEntry[],
	progress: readonly ServerUpgradeProgressView[] = [],
): readonly ServerUpgradeRow[] {
	return entries.flatMap(
		(entry) =>
			serverUpgradeRow(
				entry,
				progress.find((candidate) => candidate.profileId === entry.profileId),
			) ?? [],
	);
}

/** The version the header's warning names: the active tab's server's, and no
 * other attached server's. */
export function activeServerUpgradeVersion(
	entries: readonly ServerUpgradeEntry[],
	activeProfileId: string | undefined,
): string | undefined {
	if (activeProfileId === undefined) return undefined;
	return entries.find((entry) => entry.profileId === activeProfileId)?.status
		.available?.version;
}

/** Added to the header control's accessible name while its server has one. */
export function upgradeAvailableSuffix(version: string | undefined): string {
	return version === undefined ? '' : `, upgrade to ${version} available`;
}

/** The mode the confirmation opens on: in place whenever it is offered. */
export function preselectedUpgradeMode(
	modes: readonly ServerUpgradeMode[],
): ServerUpgradeMode {
	return modes.includes('in-place') ? 'in-place' : (modes[0] ?? 'in-place');
}

/** What the confirmation says happens to the connection and the terminals. */
export function upgradeConsequenceText(mode: ServerUpgradeMode): string {
	return mode === 'recreate'
		? 'The connection to this server drops while its container is recreated. Every terminal on this server ends.'
		: 'The connection to this server drops briefly while it restarts. Its terminals keep running.';
}

function errorField(cause: unknown, field: 'code' | 'details'): unknown {
	if (typeof cause !== 'object' || cause === null) return undefined;
	const own = (cause as Record<string, unknown>)[field];
	if (own !== undefined) return own;
	// A feature client wraps the protocol error; the refusal is on its cause.
	const inner = (cause as { cause?: unknown }).cause;
	return typeof inner === 'object' && inner !== null
		? (inner as Record<string, unknown>)[field]
		: undefined;
}

/**
 * Whether a failed start may nonetheless have begun: the transport went away
 * after the request was sent, which is what a server restarting to upgrade
 * looks like from here.
 */
export function upgradeStartOutcomeUnknown(cause: unknown): boolean {
	const code = errorField(cause, 'code');
	return code === 'unknown_command_outcome' || code === 'disconnected';
}

/** Why the server refused to begin, in words. */
export function upgradeStartErrorText(cause: unknown): string {
	const details = errorField(cause, 'details');
	const reason =
		typeof details === 'object' && details !== null
			? (details as { reason?: unknown }).reason
			: undefined;
	switch (reason) {
		case 'in-progress':
			return 'An upgrade is already running.';
		case 'none-available':
			return 'This server is already up to date.';
		case 'cannot-upgrade':
			return 'This server cannot upgrade itself. Upgrade it from its host instead.';
		case 'mode-not-offered':
			return 'This server no longer offers that way of upgrading.';
		case 'trigger-failed':
			return 'The server could not start the upgrade.';
		case 'already-latest':
			return 'This server already runs the latest release on its channel.';
		case 'cannot-install-latest':
			return 'This server cannot install that release itself. Install it from its host instead.';
		default:
			return 'The upgrade could not be started.';
	}
}

/** What a check the person asked for came to, in words. */
export function upgradeCheckErrorText(cause: unknown): string {
	const code = errorField(cause, 'code');
	const details = errorField(cause, 'details');
	const reason =
		typeof details === 'object' && details !== null
			? (details as { reason?: unknown }).reason
			: undefined;
	if (reason === 'check-failed')
		return 'The server could not reach its release channel. Try again shortly.';
	if (reason === 'cannot-check')
		return 'This server has no upgrader to check with.';
	if (code === 'not_found' || code === 'incompatible')
		return 'This server is too old to check on request. It checks by itself every hour.';
	if (upgradeStartOutcomeUnknown(cause))
		return 'The connection to this server dropped. Try again once it is back.';
	return 'The check could not be made.';
}

/** The outcome of asking a server to look for a newer release now. */
export type ServerUpgradeCheckResult =
	| Readonly<{ ok: true; status: ServerUpgradeStatus }>
	| Readonly<{ ok: false; error: string }>;

/** Ask a server to read its release channel now. */
export async function requestServerUpgradeCheck(
	client:
		| Readonly<{
				checkForServerUpgrade: () => Promise<ServerUpgradeStatus>;
		  }>
		| undefined,
): Promise<ServerUpgradeCheckResult> {
	if (client === undefined)
		return { ok: false, error: 'This server is not connected.' };
	try {
		return { ok: true, status: await client.checkForServerUpgrade() };
	} catch (cause) {
		return { ok: false, error: upgradeCheckErrorText(cause) };
	}
}

/** The one line a finished check leaves beside its action. */
export function upgradeCheckResultText(
	result: ServerUpgradeCheckResult,
): string {
	if (!result.ok) return result.error;
	const { status } = result;
	if (status.available !== undefined)
		return `Update available · ${status.available.version}`;
	return `Up to date · ${status.version}`;
}

/**
 * Ask a server to begin, and say what came of asking. Resolves with the words
 * for a refusal, or `undefined` once the upgrade is under way — including when
 * the reply was lost to the restart it caused.
 */
export async function requestServerUpgrade(
	client:
		| Readonly<{
				startServerUpgrade: (
					mode: ServerUpgradeMode,
					options?: {
						readonly allowOlder?: boolean;
						readonly requestId?: string;
					},
				) => Promise<unknown>;
		  }>
	| undefined,
mode: ServerUpgradeMode,
options: { readonly allowOlder?: boolean; readonly requestId?: string } = {},
): Promise<string | undefined> {
if (client === undefined) return 'This server is not connected.';
try {
	const sent = {
		...(options.allowOlder === true ? { allowOlder: true } : {}),
		...(options.requestId === undefined
			? {}
			: { requestId: options.requestId }),
	};
	if (Object.keys(sent).length > 0)
		await client.startServerUpgrade(mode, sent);
	else await client.startServerUpgrade(mode);
} catch (cause) {
		if (!upgradeStartOutcomeUnknown(cause)) return upgradeStartErrorText(cause);
	}
	return undefined;
}
