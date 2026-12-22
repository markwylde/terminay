import { createHash } from 'node:crypto';
import {
	type AccountKeys,
	type AccountProvider,
	type AccountProviderEndpoints,
	accountRecordId,
	AccountSignInError,
	type AccountSignInResult,
	type AccountTokens,
	beginAccountSignIn,
	deriveAccountKeys,
	discoverAccountProvider,
	exactSessionOrigin,
	finishAccountSignIn,
	type HostedEndpoints,
	isLoopbackHostname,
	openAccountRecord,
	parseAccountProvider,
	PRODUCTION_HOSTED_ENDPOINTS,
	readBoundedText,
	refreshAccountTokens,
	revokeAccountToken,
	sealAccountRecord,
	type ServerInvite,
	type ServerInviteSuccessor,
	type SyncedServerRecord,
	type TerminayHostAccountServer,
	type TerminayHostAccountState,
} from '@terminay/protocol';
import type {
	DesktopInviteAnswer,
	DesktopInviteRequest,
} from '../remote/desktopHostedConnection';
import {
	AccountRecordsClient,
	AccountRecordsError,
	type StoredAccountRecord,
} from './accountRecordsClient';
import {
	AccountSignInCancelledError,
	listenForAccountSignIn,
} from './accountSignInListener';
import {
	type AccountState,
	type AccountStateStore,
	EMPTY_ACCOUNT_STATE,
	type SyncedServerEntry,
} from './accountStateStore';

/** With the production endpoints these are constants, so the hosted service
 * cannot send Desktop to another provider (ADR-0230). */
export const PRODUCTION_ACCOUNT_PROVIDER: AccountProvider = Object.freeze({
	issuer: 'https://auth.puzed.com',
	clientId: 'terminay',
});

const REMOVED_DETAIL =
	'Sync stopped because a device was removed from this server. If that device was lost, sign it out of your account before you turn sync on again.';
const PENDING_END_DETAIL =
	'This server could not be reached. Devices already invited can still join until Terminay reaches it again or their invites expire, within 30 days.';
/** How long a device that lost a race waits for the winner's successor. */
const SUCCESSOR_WAIT_MS: readonly number[] = [0, 1_000, 2_000, 4_000];
const LIST_AGAIN_AFTER_MS = 5_000;
/** How soon a record that could not be read is looked at again by itself: a
 * keychain may ask the user each time. */
const LOAD_AGAIN_AFTER_MS = 5_000;
const UNREADABLE_RECORD =
	'This computer’s account record could not be read. Unlock this computer’s password storage and check that Terminay can read its data folder, then try again.';

/** A server this Desktop holds: its own, or one it has paired with. */
export type AccountServer = Readonly<{
	profileId: string;
	label: string;
	/** What other devices call it, where the label only makes sense here. */
	recordName?: string;
	embedded: boolean;
	serverId?: string;
	origin?: string;
}>;

/** A synced server this Desktop has never paired with. */
export type SyncedServerProfile = Readonly<{
	id: string;
	label: string;
	serverId: string;
}>;

export type AccountInviteAnswer = Readonly<{
	answer: DesktopInviteAnswer;
	serverId: string;
	sessionOrigin: string;
	hostPublicKey: string;
}>;

export type AccountSyncOptions = Readonly<{
	store: AccountStateStore;
	/** The device setting. While it is off nothing here makes a request. */
	enabled: () => boolean;
	endpoints: () => HostedEndpoints;
	servers: () => readonly AccountServer[];
	openBrowser: (url: string) => Promise<void>;
	/** Asked by the host itself, never by a renderer. */
	confirmKeyChange: (displayName: string) => Promise<boolean>;
	confirmDeleteRecords: () => Promise<boolean>;
	/** Ask one server about its invites, as a device it knows or as its host. */
	invites: (
		server: AccountServer,
		request: DesktopInviteRequest,
	) => Promise<AccountInviteAnswer>;
	/** Whether this device already has an identity at that server. */
	hasCredential: (sessionOrigin: string) => Promise<boolean>;
	/** Enrol with the invite, and store this device's identity. */
	enrol: (record: SyncedServerRecord) => Promise<ServerInviteSuccessor>;
	/** Save an ordinary connection and give its profile id. */
	remember: (
		server: Readonly<{ label: string; origin: string; serverId: string }>,
	) => string;
	onChanged: () => void;
	/** What went wrong in work nobody is waiting for. */
	onBackgroundError?: (error: unknown) => void;
	fetch?: typeof fetch;
	now?: () => number;
	delay?: (ms: number) => Promise<void>;
	signInTimeoutMs?: number;
}>;

type Ready = Readonly<{
	keys: AccountKeys;
	records: AccountRecordsClient;
	endpoints: HostedEndpoints;
	/** Throws once the user has signed out or switched account. */
	check: () => void;
}>;

/**
 * Optional sign-in that lets a user's devices find and reach their servers
 * (ADR-0230). It lives in the main process, owns every secret, and answers
 * renderers with display state only.
 */
export class AccountSync {
	private state: AccountState = EMPTY_ACCOUNT_STATE;
	private loaded = false;
	private loadFailedAt: number | undefined;
	/** Moves on whenever the signed-in account changes, so late work stops. */
	private generation = 0;
	private signingIn: AbortController | undefined;
	private problem: string | undefined;
	private unreadable = 0;
	private available = new Map<
		string,
		Readonly<{ recordId: string; record: SyncedServerRecord }>
	>();
	private tokens: AccountTokens | undefined;
	private refreshing: Promise<string> | undefined;
	private keys: Promise<AccountKeys> | undefined;
	private listing: Promise<void> | undefined;
	private listedAt = Number.NEGATIVE_INFINITY;
	private readonly perServer = new Map<string, Promise<unknown>>();
	private readonly opening = new Map<string, Promise<string>>();
	/** Every record being deleted, which later changes wait for. */
	private clearing: Promise<void> | undefined;
	/** Counts those deletions, so work begun before one stops. */
	private clears = 0;
	private published = '';
	/** Counts changes to `state.servers`, so a slower list never undoes one. */
	private edits = 0;

	constructor(private readonly options: AccountSyncOptions) {}

	// What a renderer may see -------------------------------------------------

	/** What a page that was just opened, or a user who asked again, is shown. */
	look(): TerminayHostAccountState {
		if (this.options.enabled()) this.load(true);
		return this.snapshot();
	}

	snapshot(): TerminayHostAccountState {
		if (!this.options.enabled())
			return Object.freeze({
				enabled: false,
				status: 'signed-out',
				unreadable: 0,
				servers: Object.freeze([]),
			});
		const session = this.session();
		const status = this.status();
		return Object.freeze({
			enabled: true,
			status,
			...(session === undefined ? {} : { displayName: session.displayName }),
			...(this.problem === undefined ? {} : { problem: this.problem }),
			unreadable: status === 'signed-in' ? this.unreadable : 0,
			servers: Object.freeze(
				status === 'signed-in'
					? this.options.servers().map((server) => this.describe(server))
					: [],
			),
		});
	}

	/** Synced servers to list beside the saved ones. Listing reaches none. */
	syncedProfiles(): readonly SyncedServerProfile[] {
		if (!this.options.enabled() || this.status() !== 'signed-in') return [];
		const held = this.options.servers();
		return [...this.available]
			.filter(([, { record }]) => !held.some((server) => names(server, record)))
			.map(([id, { record }]) =>
				Object.freeze({
					id,
					label: record.displayName,
					serverId: record.serverId,
				}),
			)
			.sort((left, right) => left.label.localeCompare(right.label));
	}

	isSyncedProfile(profileId: string): boolean {
		return this.syncedProfiles().some((profile) => profile.id === profileId);
	}

	private status(): TerminayHostAccountState['status'] {
		if (this.signingIn !== undefined) return 'signing-in';
		const session = this.session();
		if (!this.loaded) return 'unavailable';
		if (session === undefined) return 'signed-out';
		if (this.keyChanged()) return 'key-changed';
		return session.refreshToken === undefined ? 'sign-in-needed' : 'signed-in';
	}

	private describe(server: AccountServer): TerminayHostAccountServer {
		const unavailable = this.whyNot(server);
		if (unavailable !== undefined)
			return Object.freeze({
				profileId: server.profileId,
				sync: 'unavailable',
				detail: unavailable,
			});
		const entry = this.entry(server.serverId);
		if (entry?.ended === 'device-removed')
			return Object.freeze({
				profileId: server.profileId,
				sync: 'ended',
				detail: REMOVED_DETAIL,
			});
		if (entry !== undefined && entry.ended === undefined)
			return Object.freeze({ profileId: server.profileId, sync: 'on' });
		return Object.freeze({
			profileId: server.profileId,
			sync: 'off',
			...(this.state.pendingEnds.some(
				(pending) => pending.serverId === server.serverId,
			)
				? { detail: PENDING_END_DETAIL }
				: {}),
		});
	}

	private whyNot(server: AccountServer): string | undefined {
		if (server.embedded) return undefined;
		const endpoints = this.options.endpoints();
		if (
			server.origin === undefined ||
			!exactSessionOrigin(server.origin, endpoints)
		)
			return `This server is reached directly, not through ${new URL(endpoints.appServer).host}, so it cannot be synced.`;
		if (server.serverId === undefined)
			return 'Open this server once, then turn sync on.';
		return undefined;
	}

	// Signing in and out ------------------------------------------------------

	/** Never rejects: what went wrong is part of the state. */
	async signIn(): Promise<void> {
		if (!this.options.enabled()) return;
		this.load(true);
		this.signingIn?.abort();
		const attempt = new AbortController();
		this.signingIn = attempt;
		this.problem = undefined;
		this.publish();
		let listener:
			| Awaited<ReturnType<typeof listenForAccountSignIn>>
			| undefined;
		try {
			if (!this.loaded) throw new Error(UNREADABLE_RECORD);
			this.options.store.assertAvailable();
			const { appServer } = this.options.endpoints();
			const provider = await this.chooseProvider();
			const endpoints = await this.discover(provider);
			listener = await listenForAccountSignIn({
				signal: attempt.signal,
				...(this.options.signInTimeoutMs === undefined
					? {}
					: { timeoutMs: this.options.signInTimeoutMs }),
			});
			const pending = await beginAccountSignIn({
				provider,
				endpoints,
				redirectUri: listener.redirectUri,
			});
			listener.expect(pending.state);
			attempt.signal.throwIfAborted();
			await this.options.openBrowser(pending.url);
			const result = await finishAccountSignIn(
				{
					pending,
					endpoints,
					returned: await listener.returned,
					...(this.options.now === undefined ? {} : { now: this.options.now }),
				},
				this.options.fetch,
			);
			attempt.signal.throwIfAborted();
			await this.adopt(appServer, provider, result, attempt.signal);
		} catch (error) {
			if (
				this.signingIn === attempt &&
				!attempt.signal.aborted &&
				!(
					error instanceof AccountSignInCancelledError &&
					error.reason === 'cancelled'
				)
			)
				this.problem = describe(error, 'Sign-in did not finish. Try again.');
		} finally {
			listener?.close();
			if (this.signingIn === attempt) this.signingIn = undefined;
			this.publish();
		}
		if (this.status() === 'signed-in') await this.refreshList(true);
	}

	cancelSignIn(): void {
		const attempt = this.signingIn;
		if (attempt === undefined) return;
		this.signingIn = undefined;
		attempt.abort();
		this.publish();
	}

	/** Finished on this device before the provider hears of it. */
	signOut(): void {
		this.load(true);
		this.cancelSignIn();
		const { session, ...rest } = this.state;
		this.forgetSession();
		try {
			this.save(rest);
		} catch {
			// It cannot be rewritten, so all of it goes: no key may stay behind.
			// Chains it promised to end are still ended while Terminay runs.
			this.options.store.clear();
			this.state = rest;
			this.loaded = true;
			this.loadFailedAt = undefined;
		}
		this.problem = undefined;
		this.publish();
		if (session?.refreshToken === undefined) return;
		const { refreshToken, clientId, issuer } = session;
		void this.discover({ issuer, clientId })
			.then((endpoints) =>
				revokeAccountToken(
					{ endpoints, clientId, refreshToken },
					this.options.fetch,
				),
			)
			.catch(() => undefined);
	}

	private async adopt(
		appServer: string,
		provider: AccountProvider,
		result: AccountSignInResult,
		signal: AbortSignal,
	): Promise<void> {
		const { subject, displayName, tokens } = result;
		const { checkValue } = await deriveAccountKeys(result.accountKey, subject);
		const accountKey = Buffer.from(result.accountKey).toString('base64url');
		result.accountKey.fill(0);
		signal.throwIfAborted();
		const { known } = this.state;
		const sameAccount =
			known?.appServer === appServer &&
			known.issuer === provider.issuer &&
			known.subject === subject;
		this.forgetSession();
		this.save({
			...this.state,
			session: {
				appServer,
				...provider,
				subject,
				displayName,
				accountKey,
				checkValue,
				refreshToken: tokens.refreshToken,
			},
			// A key this device has not seen for this account stays unaccepted.
			...(sameAccount
				? {}
				: {
						known: {
							appServer,
							issuer: provider.issuer,
							subject,
							checkValue,
						},
						servers: [],
					}),
		});
		this.tokens = tokens;
	}

	async confirmKeyChange(): Promise<void> {
		const session = this.session();
		if (session === undefined || !this.keyChanged()) return;
		const generation = this.generation;
		const accepted = await this.options.confirmKeyChange(session.displayName);
		if (!accepted || generation !== this.generation || !this.keyChanged())
			return;
		const { known, servers } = this.state;
		this.save({
			...this.state,
			known: { ...known!, checkValue: session.checkValue },
			// Only an invite minted from here on is written under the new key. The
			// earlier record stays until then: it is how this and the user's other
			// Desktops tell a server still to be written from one turned off.
			servers: servers.map(({ recordId, earlierRecordId, ...entry }) => ({
				...entry,
				...earlier(recordId ?? earlierRecordId),
			})),
		});
		this.publish();
		await this.refreshList(true);
		// Servers that are away are written when Desktop next reaches them.
		for (const server of this.options.servers())
			void this.connected(server.profileId);
	}

	declineKeyChange(): void {
		if (this.keyChanged()) this.signOut();
	}

	// Per server ---------------------------------------------------------------

	async setSync(profileId: string, enabled: boolean): Promise<void> {
		const ready = await this.ready();
		const server = this.server(profileId);
		const unavailable = this.whyNot(server);
		if (unavailable !== undefined || server.serverId === undefined)
			throw new Error(unavailable ?? 'This server cannot be synced.');
		const { serverId } = server;
		await this.serially(serverId, () =>
			enabled
				? this.turnOn(ready, server, serverId)
				: this.turnOff(ready, server, serverId),
		);
	}

	private async turnOn(
		ready: Ready,
		server: AccountServer,
		serverId: string,
	): Promise<void> {
		const recordId = await accountRecordId(ready.keys, serverId);
		for (let attempt = 0; ; attempt += 1) {
			try {
				const stored = await ready.records.get(recordId);
				// Another device may already keep this server synced: join it there.
				const chainId =
					(await this.joinChain(ready, server, stored)) ??
					(await this.startChain(ready, server, serverId, stored));
				this.setEntry({ serverId, chainId, recordId });
				break;
			} catch (error) {
				// Another device stored or deleted one first, so look again.
				if (!isConflict(error) || attempt === 2) throw error;
			}
		}
		await this.deleteEarlier(ready, serverId);
	}

	/** The chain a stored record belongs to, once its invite is usable. */
	private async joinChain(
		ready: Ready,
		server: AccountServer,
		stored: StoredAccountRecord | null,
	): Promise<string | undefined> {
		const held = await this.read(ready, stored);
		if (held === undefined || stored === null) return undefined;
		const { chainId } = held.invite;
		const { answer, ...identity } = await this.askForInvite(
			server,
			chainId,
			held,
		);
		ready.check();
		if (answer.status !== 'live') return undefined;
		if (answer.invite !== undefined)
			await this.write(ready, server, identity, answer.invite, stored.revision);
		return chainId;
	}

	private async startChain(
		ready: Ready,
		server: AccountServer,
		serverId: string,
		stored: StoredAccountRecord | null,
	): Promise<string> {
		const { answer, ...identity } = await this.ask(server, { action: 'start' });
		if (answer.status !== 'live' || answer.invite === undefined)
			throw new Error('The server did not start syncing. Try again.');
		const { invite } = answer;
		try {
			ready.check();
			if (identity.serverId !== serverId)
				throw new Error('The server answered with another identity.');
			await this.write(
				ready,
				server,
				identity,
				invite,
				stored?.revision ?? null,
			);
			return invite.chainId;
		} catch (error) {
			// Nobody can be told about this chain, so it must not outlive this.
			this.promiseEnd(serverId, [invite.chainId]);
			await this.endPromised(server, serverId).catch(() => undefined);
			this.publish();
			throw error;
		}
	}

	private async turnOff(
		ready: Ready,
		server: AccountServer,
		serverId: string,
	): Promise<void> {
		const recordId = await accountRecordId(ready.keys, serverId);
		const chains = new Set<string>();
		const entry = this.entry(serverId);
		if (entry !== undefined) chains.add(entry.chainId);
		for (let attempt = 0; ; attempt += 1) {
			const stored = await ready.records.get(recordId);
			const held = await this.read(ready, stored);
			if (held !== undefined) chains.add(held.invite.chainId);
			if (stored === null) break;
			try {
				await ready.records.remove(recordId, stored.revision);
				break;
			} catch (error) {
				if (!isConflict(error) || attempt === 2) throw error;
			}
		}
		if (entry?.earlierRecordId !== undefined)
			await this.remove(ready, entry.earlierRecordId);
		ready.check();
		this.save({
			...this.state,
			servers: this.state.servers.filter((item) => item.serverId !== serverId),
			pendingEnds: withEnds(this.state.pendingEnds, serverId, [...chains]),
		});
		await this.endPromised(server, serverId).catch((error: unknown) =>
			this.options.onBackgroundError?.(error),
		);
		this.publish();
	}

	/**
	 * Desktop reached this server. Ends chains it was told to end while the
	 * server was away, and replaces a stored invite that was used or is ageing.
	 * It never starts a chain.
	 */
	async connected(profileId: string): Promise<void> {
		try {
			this.load();
			const server = this.options
				.servers()
				.find((candidate) => candidate.profileId === profileId);
			const serverId = server?.serverId;
			if (server === undefined || serverId === undefined) return;
			await this.serially(serverId, async () => {
				await this.endPromised(server, serverId);
				if (
					this.options.enabled() &&
					this.status() === 'signed-in' &&
					this.whyNot(server) === undefined
				)
					await this.keepUsable(await this.ready(), server, serverId);
			});
		} catch (error) {
			this.options.onBackgroundError?.(error);
		} finally {
			this.publish();
		}
	}

	private async keepUsable(
		ready: Ready,
		server: AccountServer,
		serverId: string,
	): Promise<void> {
		const entry = this.entry(serverId);
		if (entry === undefined || entry.ended !== undefined) return;
		const recordId = await accountRecordId(ready.keys, serverId);
		let stored = await ready.records.get(recordId);
		if (stored === null && entry.recordId !== undefined) {
			// Deleted by another device: sync was turned off there. Only a server
			// not yet written under a newly accepted key gets a record here.
			this.dropEntry(serverId);
			return;
		}
		if (stored === null) {
			const { earlierRecordId } = entry;
			const waiting =
				earlierRecordId !== undefined &&
				(await ready.records.get(earlierRecordId)) !== null;
			// Another Desktop writes the new record before it deletes the earlier
			// one, so with the earlier one gone the new one is there or never was.
			if (!waiting) stored = await ready.records.get(recordId);
			if (!waiting && stored === null) {
				ready.check();
				this.promiseEnd(serverId, [entry.chainId]);
				this.dropEntry(serverId);
				await this.endPromised(server, serverId);
				return;
			}
		}
		const held = await this.read(ready, stored);
		const chainId = held?.invite.chainId ?? entry.chainId;
		const { answer, ...identity } = await this.askForInvite(
			server,
			chainId,
			held,
		);
		ready.check();
		if (answer.status === 'ended') {
			this.setEntry({
				serverId,
				chainId,
				...(stored === null ? {} : { recordId }),
				ended: answer.deviceRemoved ? 'device-removed' : 'turned-off',
			});
			return;
		}
		if (answer.invite !== undefined)
			try {
				await this.write(
					ready,
					held === undefined ? server : { ...server, recordName: held.displayName },
					identity,
					answer.invite,
					stored?.revision ?? null,
				);
			} catch (error) {
				// Another device stored one first. Theirs is as good as this.
				if (!isConflict(error)) throw error;
				if ((await ready.records.get(recordId)) === null) {
					this.dropEntry(serverId);
					return;
				}
			}
		ready.check();
		this.setEntry({ serverId, chainId, recordId });
		await this.deleteEarlier(ready, serverId);
	}

	/** Once a server is written under the current key, what the earlier key
	 * wrote goes. A failure is tried again with the next list. */
	private async deleteEarlier(ready: Ready, serverId: string): Promise<void> {
		const entry = this.entry(serverId);
		if (entry?.recordId === undefined || entry.earlierRecordId === undefined)
			return;
		try {
			await this.remove(ready, entry.earlierRecordId);
			ready.check();
		} catch (error) {
			this.options.onBackgroundError?.(error);
			return;
		}
		this.save({
			...this.state,
			servers: this.state.servers.map((item) => {
				if (item.serverId !== serverId) return item;
				const { earlierRecordId: _deleted, ...rest } = item;
				return rest;
			}),
		});
	}

	private async remove(ready: Ready, recordId: string): Promise<void> {
		const stored = await ready.records.get(recordId);
		if (stored !== null) await ready.records.remove(recordId, stored.revision);
	}

	// Listing and opening -----------------------------------------------------

	/** At sign-in, at start, and when a server list opens. Never on a timer. */
	async refreshList(force = false): Promise<void> {
		this.load(true);
		if (!this.options.enabled() || this.status() !== 'signed-in') return;
		if (
			!force &&
			(this.listing !== undefined ||
				this.now() - this.listedAt < LIST_AGAIN_AFTER_MS)
		)
			return this.listing;
		this.listedAt = this.now();
		const { clears } = this;
		const listing = this.list()
			.catch((error: unknown) => {
				// Everything was deleted while it was read, so there is nothing to say.
				if (clears !== this.clears) return;
				this.problem = describe(error, 'Synced servers could not be loaded.');
				this.options.onBackgroundError?.(error);
			})
			.finally(() => {
				if (this.listing === listing) this.listing = undefined;
				this.publish();
			});
		this.listing = listing;
		await listing;
	}

	private async list(): Promise<void> {
		const ready = await this.ready();
		for (let attempt = 0; attempt < 3; attempt += 1) {
			const { edits } = this;
			const listed = await ready.records.list();
			const waiting = new Set(
				this.state.servers.map((entry) => entry.earlierRecordId),
			);
			const records = await Promise.all(
				listed
					.filter((stored) => !waiting.has(stored.id))
					.map(async (stored) => ({
						recordId: stored.id,
						record: await this.read(ready, stored),
					})),
			);
			ready.check();
			if (edits !== this.edits) continue;
			this.merge(records, new Set(listed.map((stored) => stored.id)));
			for (const { serverId } of this.state.servers)
				await this.deleteEarlier(ready, serverId);
			break;
		}
		// Desktop is always connected to its own server.
		const own = this.options.servers().find((server) => server.embedded);
		if (own !== undefined) void this.connected(own.profileId);
	}

	private merge(
		records: readonly Readonly<{
			recordId: string;
			record: SyncedServerRecord | undefined;
		}>[],
		present: ReadonlySet<string>,
	): void {
		const held = this.options.servers();
		let { pendingEnds } = this.state;
		const entries = new Map<string, SyncedServerEntry>();
		const turnedOff: SyncedServerEntry[] = [];
		for (const entry of this.state.servers) {
			if (!held.some((server) => server.serverId === entry.serverId)) continue;
			// Its record is gone, so another device turned sync off. One still to be
			// written under a new key has its earlier record instead. A notice the
			// user should still see stays.
			const recordId = entry.recordId ?? entry.earlierRecordId;
			if (
				(recordId !== undefined && present.has(recordId)) ||
				entry.ended === 'device-removed'
			)
				entries.set(entry.serverId, entry);
			else if (entry.recordId === undefined && entry.ended === undefined)
				turnedOff.push(entry);
		}
		this.available = new Map();
		this.unreadable = 0;
		for (const { recordId, record } of records) {
			if (record === undefined) {
				this.unreadable += 1;
				continue;
			}
			const { serverId, invite } = record;
			if (!held.some((server) => names(server, record)))
				this.available.set(syncedProfileId(serverId), { recordId, record });
			if (!held.some((server) => server.serverId === serverId)) continue;
			const entry = entries.get(serverId);
			entries.set(serverId, {
				serverId,
				chainId: invite.chainId,
				recordId,
				...earlier(entry?.earlierRecordId),
				...(entry?.ended !== undefined && entry.chainId === invite.chainId
					? { ended: entry.ended }
					: {}),
			});
		}
		// The device that turned it off may not have the key to say so again.
		for (const { serverId, chainId } of turnedOff)
			if (!entries.has(serverId))
				pendingEnds = withEnds(pendingEnds, serverId, [chainId]);
		this.problem = undefined;
		this.save({
			...this.state,
			servers: [...entries.values()],
			pendingEnds,
		});
	}

	/** Pair with a synced server and give the ordinary connection it became.
	 * Two windows opening it at once share one enrolment. */
	open(profileId: string): Promise<string> {
		const running = this.opening.get(profileId);
		if (running !== undefined) return running;
		const opening = this.enrol(profileId).finally(() => {
			this.opening.delete(profileId);
			this.publish();
		});
		this.opening.set(profileId, opening);
		return opening;
	}

	private async enrol(profileId: string): Promise<string> {
		const found = this.available.get(profileId);
		if (found === undefined)
			throw new Error('That server is no longer synced to your account.');
		const ready = await this.ready();
		const { recordId } = found;
		let { record } = found;
		const remember = () =>
			this.options.remember({
				label: record.displayName,
				origin: record.sessionOrigin,
				serverId: record.serverId,
			});
		// An identity this device already has, even a revoked one, is what the
		// server must judge. An invite never replaces it.
		if (await this.options.hasCredential(record.sessionOrigin))
			return remember();
		let successor: ServerInviteSuccessor;
		try {
			successor = await this.options.enrol(record);
		} catch (error) {
			if (isIdentityMismatch(error)) throw error;
			const newer = await this.newerRecord(
				ready,
				recordId,
				record.invite.inviteId,
				isRefusal(error),
			).catch(() => undefined);
			if (newer === undefined) throw needsLink(record.displayName, error);
			record = newer;
			try {
				successor = await this.options.enrol(record);
			} catch (again) {
				if (isIdentityMismatch(again)) throw again;
				throw needsLink(record.displayName, again);
			}
		}
		const profile = remember();
		await this.storeSuccessor(ready, recordId, record, successor).catch(
			// The next Desktop that connects to it repairs the record.
			(error: unknown) => this.options.onBackgroundError?.(error),
		);
		return profile;
	}

	/** The record once it holds another invite, or nothing. */
	private async newerRecord(
		ready: Ready,
		recordId: string,
		usedInviteId: string,
		wait: boolean,
	): Promise<SyncedServerRecord | undefined> {
		for (const ms of wait ? SUCCESSOR_WAIT_MS : [0]) {
			if (ms > 0) await (this.options.delay ?? pause)(ms);
			ready.check();
			const stored = await ready.records.get(recordId);
			if (stored === null) return undefined;
			const record = await this.read(ready, stored);
			if (record !== undefined && record.invite.inviteId !== usedInviteId)
				return record;
		}
		return undefined;
	}

	/** Replace exactly the invite that was used. A record that was deleted or
	 * already holds another one is left as it is. */
	private async storeSuccessor(
		ready: Ready,
		recordId: string,
		used: SyncedServerRecord,
		successor: ServerInviteSuccessor,
	): Promise<void> {
		const { inviteId } = used.invite;
		for (let attempt = 0; attempt < 3; attempt += 1) {
			ready.check();
			const stored = await ready.records.get(recordId);
			const held = await this.read(ready, stored);
			if (stored === null || held?.invite.inviteId !== inviteId) return;
			const { chainId } = held.invite;
			// Whatever else the record says now stays as it is.
			const sealed = await sealAccountRecord(ready.keys, {
				...held,
				invite: { ...successor, chainId },
			});
			ready.check();
			try {
				await ready.records.put(recordId, sealed.ciphertext, stored.revision);
				this.setEntry({ serverId: used.serverId, chainId, recordId });
				return;
			} catch (error) {
				if (!isConflict(error)) throw error;
			}
		}
	}

	/** Every record goes, and every chain this device knows with it. */
	async deleteRecords(): Promise<void> {
		const asked = await this.ready();
		if (!(await this.options.confirmDeleteRecords())) return;
		asked.check();
		// What is under way stops at its next step. A write already sent has to
		// arrive first, or it would put a record back.
		this.clears += 1;
		const underWay = [...this.perServer.values(), ...this.opening.values()];
		const clearing = this.clear(underWay).finally(() => {
			if (this.clearing === clearing) this.clearing = undefined;
		});
		this.clearing = clearing;
		await clearing;
		for (const server of this.options.servers())
			if (
				this.state.pendingEnds.some(
					(pending) => pending.serverId === server.serverId,
				)
			)
				void this.connected(server.profileId);
	}

	private async clear(underWay: readonly Promise<unknown>[]): Promise<void> {
		await Promise.allSettled(underWay);
		const ready = await this.ready();
		await ready.records.removeAll();
		ready.check();
		let { pendingEnds } = this.state;
		for (const entry of this.state.servers)
			pendingEnds = withEnds(pendingEnds, entry.serverId, [entry.chainId]);
		this.available = new Map();
		this.unreadable = 0;
		this.save({ ...this.state, servers: [], pendingEnds });
		this.publish();
	}

	/** The device setting changed. Off stops everything that is under way. */
	settingChanged(): void {
		if (!this.options.enabled()) this.cancelSignIn();
		this.publish();
		void this.refreshList(true);
	}

	// Pieces ---------------------------------------------------------------------

	private async ready(): Promise<Ready> {
		if (!this.options.enabled())
			throw new Error('Turn on Sync servers between devices first.');
		const session = this.session();
		if (session === undefined || this.signingIn !== undefined)
			throw new Error('Sign in first.');
		if (this.keyChanged())
			throw new Error(
				'Your account’s key changed. Confirm the change before you sync.',
			);
		const { generation, clears } = this;
		this.keys ??= deriveAccountKeys(
			Buffer.from(session.accountKey, 'base64url'),
			session.subject,
		);
		const check = () => {
			if (generation !== this.generation || !this.options.enabled())
				throw new Error('Sync stopped because you signed out.');
			if (clears !== this.clears)
				throw new Error(
					'Every synced server was deleted meanwhile. Turn sync on again.',
				);
		};
		const keys = await this.keys;
		check();
		return Object.freeze({
			keys,
			check,
			endpoints: this.options.endpoints(),
			records: new AccountRecordsClient({
				appServer: session.appServer,
				accessToken: async (renew) => {
					check();
					const token = await this.accessToken(renew);
					check();
					return token;
				},
				...(this.options.fetch === undefined
					? {}
					: { fetch: this.options.fetch }),
			}),
		});
	}

	private async accessToken(renew: boolean): Promise<string> {
		if (
			!renew &&
			this.tokens !== undefined &&
			this.tokens.accessTokenExpiresAt - this.now() > 30_000
		)
			return this.tokens.accessToken;
		// Refresh tokens rotate, so two at once would spend the same one.
		this.refreshing ??= this.renewTokens().finally(() => {
			this.refreshing = undefined;
		});
		return this.refreshing;
	}

	private async renewTokens(): Promise<string> {
		const { generation } = this;
		const session = this.session();
		if (session?.refreshToken === undefined)
			throw new AccountSignInError(
				'interaction-required',
				'Sign in again to continue.',
			);
		try {
			const tokens = await refreshAccountTokens(
				{
					endpoints: await this.discover(session),
					clientId: session.clientId,
					refreshToken: session.refreshToken,
					...(this.options.now === undefined ? {} : { now: this.options.now }),
				},
				this.options.fetch,
			);
			if (generation !== this.generation)
				throw new Error('Sync stopped because you signed out.');
			this.save({
				...this.state,
				session: { ...session, refreshToken: tokens.refreshToken },
			});
			this.tokens = tokens;
			return tokens.accessToken;
		} catch (error) {
			if (
				generation === this.generation &&
				error instanceof AccountSignInError &&
				error.code === 'interaction-required'
			) {
				const { refreshToken: _ended, ...rest } = session;
				this.tokens = undefined;
				this.save({ ...this.state, session: rest });
				this.publish();
			}
			throw error;
		}
	}

	private async chooseProvider(): Promise<AccountProvider> {
		const { appServer } = this.options.endpoints();
		if (appServer === PRODUCTION_HOSTED_ENDPOINTS.appServer)
			return PRODUCTION_ACCOUNT_PROVIDER;
		const unavailable = () =>
			new AccountSignInError(
				'unavailable',
				`${new URL(appServer).host} does not offer sign-in.`,
			);
		let value: unknown;
		try {
			const response = await (this.options.fetch ?? fetch)(
				`${appServer}/api/account/config`,
				{
					credentials: 'omit',
					redirect: 'error',
					signal: AbortSignal.timeout(15_000),
				},
			);
			if (!response.ok) throw unavailable();
			const text = await readBoundedText(response, 16 * 1024);
			if (text === undefined) throw unavailable();
			value = JSON.parse(text);
		} catch {
			throw unavailable();
		}
		return parseAccountProvider(value, isLoopback(appServer));
	}

	private discover(
		provider: Readonly<{ issuer: string; clientId: string }>,
	): Promise<AccountProviderEndpoints> {
		return discoverAccountProvider(
			provider,
			isLoopback(this.options.endpoints().appServer),
			this.options.fetch,
		);
	}

	private async read(
		ready: Ready,
		stored: StoredAccountRecord | null,
	): Promise<SyncedServerRecord | undefined> {
		if (stored === null) return undefined;
		try {
			return await openAccountRecord(
				ready.keys,
				stored,
				ready.endpoints,
				this.now(),
			);
		} catch {
			return undefined;
		}
	}

	private async write(
		ready: Ready,
		server: AccountServer,
		identity: Omit<AccountInviteAnswer, 'answer'>,
		invite: ServerInvite,
		replaces: string | null,
	): Promise<void> {
		if (!exactSessionOrigin(identity.sessionOrigin, ready.endpoints))
			throw new Error(
				`This server is not reached through ${new URL(ready.endpoints.appServer).host}, so it cannot be synced.`,
			);
		const sealed = await sealAccountRecord(ready.keys, {
			serverId: identity.serverId,
			sessionOrigin: identity.sessionOrigin,
			hostPublicKey: identity.hostPublicKey,
			displayName: server.recordName || server.label,
			invite,
		});
		ready.check();
		await ready.records.put(sealed.id, sealed.ciphertext, replaces);
		ready.check();
	}

	private async ask(
		server: AccountServer,
		request: DesktopInviteRequest,
	): Promise<AccountInviteAnswer> {
		try {
			return await this.options.invites(server, request);
		} catch (error) {
			if (error instanceof Error && /^not found\.?$/iu.test(error.message))
				throw new Error(
					'This server needs a newer version of Terminay before it can be synced.',
				);
			throw error;
		}
	}

	/** Another invite in this chain, unless the one held is still good. */
	private async askForInvite(
		server: AccountServer,
		chainId: string,
		held: SyncedServerRecord | undefined,
	): Promise<AccountInviteAnswer> {
		const request = { action: 'refresh', chainId } as const;
		if (held === undefined) return this.ask(server, request);
		const asked = await this.ask(server, {
			...request,
			inviteId: held.invite.inviteId,
		});
		// A record that names an address or identity the server has since left
		// is written again, however good its invite is.
		return asked.answer.status === 'live' &&
			asked.answer.invite === undefined &&
			(asked.sessionOrigin !== held.sessionOrigin ||
				asked.hostPublicKey !== held.hostPublicKey)
			? this.ask(server, request)
			: asked;
	}

	private promiseEnd(serverId: string, chains: readonly string[]): void {
		this.save({
			...this.state,
			pendingEnds: withEnds(this.state.pendingEnds, serverId, chains),
		});
	}

	private async endPromised(
		server: AccountServer,
		serverId: string,
	): Promise<void> {
		for (const pending of this.state.pendingEnds) {
			if (pending.serverId !== serverId) continue;
			await this.ask(server, { action: 'end', chainId: pending.chainId });
			this.save({
				...this.state,
				pendingEnds: this.state.pendingEnds.filter(
					(item) =>
						item.serverId !== serverId || item.chainId !== pending.chainId,
				),
			});
		}
	}

	private server(profileId: string): AccountServer {
		const server = this.options
			.servers()
			.find((candidate) => candidate.profileId === profileId);
		if (server === undefined)
			throw new Error('That server is no longer saved on this computer.');
		return server;
	}

	private entry(serverId: string | undefined): SyncedServerEntry | undefined {
		return this.state.servers.find((entry) => entry.serverId === serverId);
	}

	/** Keeps the id of an earlier record until that record is deleted. */
	private setEntry(entry: SyncedServerEntry): void {
		const { earlierRecordId } = this.entry(entry.serverId) ?? {};
		this.save({
			...this.state,
			servers: [
				...this.state.servers.filter(
					(item) => item.serverId !== entry.serverId,
				),
				{ ...entry, ...earlier(earlierRecordId) },
			],
		});
		this.publish();
	}

	private dropEntry(serverId: string): void {
		this.save({
			...this.state,
			servers: this.state.servers.filter((item) => item.serverId !== serverId),
		});
		this.publish();
	}

	/** One change at a time for each server. */
	private serially<T>(serverId: string, run: () => Promise<T>): Promise<T> {
		const before = Promise.allSettled([
			this.perServer.get(serverId),
			this.clearing,
		]);
		const next = before.then(run);
		const settled = next.then(
			() => undefined,
			() => undefined,
		);
		this.perServer.set(serverId, settled);
		void settled.then(() => {
			if (this.perServer.get(serverId) === settled)
				this.perServer.delete(serverId);
		});
		return next;
	}

	/** The session, unless it belongs to another App Server than the one now
	 * configured: its token must never be sent there. */
	private session(): AccountState['session'] {
		this.load();
		const { session } = this.state;
		return session?.appServer === this.options.endpoints().appServer
			? session
			: undefined;
	}

	private keyChanged(): boolean {
		const session = this.session();
		return (
			session !== undefined &&
			session.checkValue !== this.state.known?.checkValue
		);
	}

	private forgetSession(): void {
		this.generation += 1;
		this.tokens = undefined;
		this.refreshing = undefined;
		this.keys = undefined;
		this.available = new Map();
		this.unreadable = 0;
	}

	/** `now` looks again at once at a record that could not be read. */
	private load(now = false): void {
		if (this.loaded) return;
		const failedAt = this.loadFailedAt;
		if (
			!now &&
			failedAt !== undefined &&
			this.now() - failedAt < LOAD_AGAIN_AFTER_MS
		)
			return;
		try {
			this.state = this.options.store.load();
			this.loaded = true;
		} catch (error) {
			// Windows list their servers whatever this file does, and it is never
			// replaced while it cannot be read.
			this.problem = UNREADABLE_RECORD;
			this.loadFailedAt = this.now();
			if (failedAt === undefined) this.options.onBackgroundError?.(error);
			return;
		}
		if (failedAt === undefined) return;
		// It was locked until now: go on as at a start.
		this.loadFailedAt = undefined;
		this.problem = undefined;
		queueMicrotask(() => {
			this.publish();
			void this.refreshList(true);
		});
	}

	/** Durable first: nothing is held in memory that a restart would lose. */
	private save(state: AccountState): void {
		if (!this.loaded) throw new Error(UNREADABLE_RECORD);
		this.options.store.save(state);
		if (state.servers !== this.state.servers) this.edits += 1;
		this.state = state;
	}

	private publish(): void {
		const next = JSON.stringify([this.snapshot(), this.syncedProfiles()]);
		if (next === this.published) return;
		this.published = next;
		this.options.onChanged();
	}

	private now(): number {
		return (this.options.now ?? Date.now)();
	}
}

function earlier(
	recordId: string | undefined,
): Pick<SyncedServerEntry, 'earlierRecordId'> {
	return recordId === undefined ? {} : { earlierRecordId: recordId };
}

/** Stable while the server stays synced, and says nothing about it. */
function syncedProfileId(serverId: string): string {
	return `synced:${createHash('sha256').update(`synced-server\0${serverId}`).digest('base64url')}`;
}

function names(server: AccountServer, record: SyncedServerRecord): boolean {
	return (
		server.serverId === record.serverId ||
		server.origin === record.sessionOrigin
	);
}

function withEnds(
	pending: AccountState['pendingEnds'],
	serverId: string,
	chains: readonly string[],
): AccountState['pendingEnds'] {
	return [
		...pending.filter(
			(item) => item.serverId !== serverId || !chains.includes(item.chainId),
		),
		...chains.map((chainId) => ({ serverId, chainId })),
	].slice(-256);
}

function isLoopback(origin: string): boolean {
	return isLoopbackHostname(new URL(origin).hostname);
}

function isConflict(error: unknown): boolean {
	return error instanceof AccountRecordsError && error.code === 'conflict';
}

/** By code, because the dialler is a separate module graph in tests. */
function isRefusal(error: unknown): boolean {
	return (error as { code?: unknown } | null)?.code === 'invite-refused';
}

function isIdentityMismatch(error: unknown): boolean {
	return (error as { code?: unknown } | null)?.code === 'pairing-required';
}

function needsLink(label: string, cause: unknown): Error {
	return new Error(
		isRefusal(cause)
			? `${label} no longer accepts the synced invite. Add it with a pairing link from that server.`
			: `${label} could not be opened. Check that it is running, or add it with a pairing link from that server.`,
		{ cause },
	);
}

function describe(error: unknown, fallback: string): string {
	return error instanceof Error && error.message.length <= 300 && error.message
		? error.message
		: fallback;
}

function pause(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
