import { createHash } from 'node:crypto';
import {
	type AccountAccess,
	type AccountKeys,
	type AccountProvider,
	type AccountProviderEndpoints,
	type AccountRecord,
	accountRecordId,
	accountRecordName,
	accountServerProof,
	accountAccessCode,
	AccountSignInError,
	type AccountSignInResult,
	type AccountTokens,
	type DeletedServerRecord,
	beginAccountSignIn,
	deriveAccountKeys,
	discoverAccountProvider,
	exactSessionOrigin,
	finishAccountSignIn,
	type HostedEndpoints,
	isDeletedServerRecord,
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

const DEVICE_REMOVED_DETAIL =
	'New devices need a pairing link, because a device was removed from this server. If that device was lost, sign it out of your account before you allow new devices again.';
const NO_INVITE_DETAIL =
	'New devices need a pairing link until this computer has connected to it. The server also needs a version of Terminay that supports sync.';
const NOT_IN_ACCOUNT_DETAIL =
	'Not in your account. It still works on this computer.';
/** Deletions are kept this long, for devices that are seldom on. */
const DELETION_KEPT_MS = 90 * 24 * 60 * 60_000;
/** How long forgetting a server waits for it to end its invites. */
const END_WAIT_MS = 5_000;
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
	/** For Desktop's own server: whether the user has exposed it. */
	exposed?: boolean;
	serverId?: string;
	origin?: string;
}>;

type InvitedServerRecord = SyncedServerRecord &
	Readonly<{ invite: ServerInvite }>;

type ServerIdentity = Readonly<{
	serverId: string;
	sessionOrigin: string;
	hostPublicKey: string;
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
	endpoints: () => HostedEndpoints;
	servers: () => readonly AccountServer[];
	openBrowser: (url: string) => Promise<void>;
	/** Asked by the host itself, never by a renderer. */
	confirmKeyChange: (displayName: string) => Promise<boolean>;
	confirmDeleteRecords: () => Promise<boolean>;
	confirmRemoteAccess: (
		question: Readonly<{
			label: string;
			origin: string;
			displayName: string;
			appServer: string;
		}>,
	) => Promise<boolean>;
	/** Ask one server about its invites, as a device it knows or as its host. */
	invites: (
		server: AccountServer,
		request: DesktopInviteRequest,
	) => Promise<AccountInviteAnswer>;
	/** What this device already knows of a server, without asking it. */
	identity: (server: AccountServer) => Promise<ServerIdentity | undefined>;
	/** Whether the user allows accounts to add devices to Desktop's own
	 * server. `choice` is absent while that server is still starting. */
	consent: Readonly<{
		choice: () => 'undecided' | 'declined' | 'allowed' | undefined;
		allow: (proof: string) => void;
		decline: () => void;
	}>;
	/** Rename a saved connection on this device only. */
	rename: (profileId: string, label: string) => void;
	/** Forget a saved connection on this device only. Rejects while a window
	 * shows it. */
	forget: (profileId: string) => Promise<void>;
	/** Whether this device already has an identity at that server. */
	hasCredential: (sessionOrigin: string) => Promise<boolean>;
	/** Enrol with the invite, and store this device's identity. */
	enrol: (record: InvitedServerRecord) => Promise<ServerInviteSuccessor>;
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
 * Optional sign-in that keeps a user's connections the same on every device
 * (ADR-0230, ADR-0231). Signed out, it makes no request. It lives in the main process, owns every secret, and answers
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
	/** Set by an exposure or sign-in in this run, and cleared by an answer.
	 * Nothing asks by itself at startup. */
	private asking = false;

	constructor(private readonly options: AccountSyncOptions) {}

	// What a renderer may see -------------------------------------------------

	/** What a page that was just opened, or a user who asked again, is shown. */
	look(): TerminayHostAccountState {
		this.load(true);
		return this.snapshot();
	}

	snapshot(): TerminayHostAccountState {
		const session = this.session();
		const status = this.status();
		return Object.freeze({
			status,
			...(session === undefined ? {} : { displayName: session.displayName }),
			...(this.problem === undefined ? {} : { problem: this.problem }),
			appServerHost: new URL(this.options.endpoints().appServer).host,
			...this.ownServer(status),
			unreadable: status === 'signed-in' ? this.unreadable : 0,
			servers: Object.freeze(
				status === 'signed-in'
					? this.options.servers().map((server) => this.describe(server))
					: [],
			),
		});
	}

	/** What this computer's own server allows, signed in or not. */
	private ownServer(
		status: TerminayHostAccountState['status'],
	): Pick<TerminayHostAccountState, 'ownServer'> {
		const server = this.options.servers().find((item) => item.embedded);
		const consent = this.options.consent.choice();
		if (server === undefined || consent === undefined) return {};
		const access = this.entry(server.serverId)?.access;
		return {
			ownServer: Object.freeze({
				name: server.recordName || server.label,
				consent,
				otherAccount: status === 'signed-in' && access === 'other-account',
				ask:
					this.asking &&
					status === 'signed-in' &&
					consent === 'undecided' &&
					server.exposed === true,
			}),
		};
	}

	/** Synced servers to list beside the saved ones. Listing reaches none. */
	syncedProfiles(): readonly SyncedServerProfile[] {
		if (this.status() !== 'signed-in') return [];
		const held = this.options.servers();
		return [...this.available]
			.filter(
				([, { record }]) =>
					!held.some((server) => names(server, record)) &&
					!this.removing(record.serverId),
			)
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
		const say = (
			sync: TerminayHostAccountServer['sync'],
			detail?: string,
		): TerminayHostAccountServer =>
			Object.freeze({
				profileId: server.profileId,
				sync,
				...(detail === undefined ? {} : { detail }),
			});
		if (entry?.access !== undefined && entry.access !== 'allowed')
			return say(
				entry.code === undefined ? 'off' : 'pending',
				notAllowedDetail(server, entry),
			);
		if (entry?.recordId === undefined)
			return say('off', 'Not in your account yet.');
		if (entry.ended === 'removed') return say('off', NOT_IN_ACCOUNT_DETAIL);
		if (entry.ended === 'device-removed')
			return say('ended', DEVICE_REMOVED_DETAIL);
		if (renamedHere(server, entry))
			return say(
				'on',
				'Its new name is on this computer, and is saved to your account when that can be reached.',
			);
		return entry.chainId === undefined
			? say('on', NO_INVITE_DETAIL)
			: say('on');
	}

	private whyNot(server: AccountServer): string | undefined {
		if (server.embedded)
			return server.exposed === true ||
				this.entry(server.serverId)?.recordId !== undefined
				? undefined
				: 'Expose this server to add it to your account.';
		const endpoints = this.options.endpoints();
		if (
			server.origin === undefined ||
			!exactSessionOrigin(server.origin, endpoints)
		)
			return `This server is reached directly, not through ${new URL(endpoints.appServer).host}, so it cannot be in your account.`;
		if (server.serverId === undefined)
			return 'Open this server once to add it to your account.';
		return undefined;
	}

	// Signing in and out ------------------------------------------------------

	/** Never rejects: what went wrong is part of the state. */
	async signIn(): Promise<void> {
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
		if (this.status() !== 'signed-in') return;
		this.asking = true;
		this.publish();
		await this.refreshList(true);
		this.reachServers();
	}

	// Consent for this computer's own server ------------------------------------

	/** The user chose **Enable account access** (ADR-0238). */
	async allowAccess(): Promise<void> {
		const ready = await this.ready();
		const server = this.options.servers().find((item) => item.embedded);
		const serverId = server?.serverId;
		if (server === undefined || serverId === undefined)
			throw new Error('The Local server is still starting. Try again.');
		await this.serially(serverId, async () => {
			const identity = await this.options.identity(server);
			if (identity === undefined)
				throw new Error('The Local server is still starting. Try again.');
			const proof = await accountServerProof(ready.keys, identity);
			ready.check();
			this.options.consent.allow(proof);
			this.asking = false;
			this.publish();
			if (this.entry(serverId)?.ended === 'removed') this.dropEntry(serverId);
			if (this.whyNot(server) === undefined)
				await this.settle(ready, server, serverId, { reach: true });
		});
		this.publish();
	}

	/** Manual pairing only. The server is told first, so it holds offline and
	 * signed out; the account's record goes when it can be reached. */
	async stopAccess(): Promise<void> {
		this.load(true);
		this.options.consent.decline();
		this.asking = false;
		this.publish();
		const server = this.options.servers().find((item) => item.embedded);
		if (server !== undefined) await this.connected(server.profileId);
	}

	/** The question was closed without an answer. */
	askLater(): void {
		this.asking = false;
		this.publish();
	}

	/** Ask every server this device holds for an invite its record may lack. */
	private reachServers(): void {
		for (const server of this.options.servers())
			if (this.whyNot(server) === undefined)
				void this.connected(server.profileId);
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
				? {
						// Signing in adds what the user or another device took out.
						servers: this.state.servers.filter(
							(entry) => entry.ended !== 'removed',
						),
					}
				: {
						known: {
							appServer,
							issuer: provider.issuer,
							subject,
							checkValue,
						},
						servers: [],
						removals: [],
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
			// Every server is written again under the new key. What the earlier key
			// wrote goes once its replacement is stored.
			servers: servers.map(({ serverId, chainId, ...entry }) => ({
				serverId,
				...(chainId === undefined ? {} : { chainId }),
				...(entry.ended === undefined ? {} : { ended: entry.ended }),
				...earlier(entry.recordId ?? entry.earlierRecordId),
			})),
		});
		this.asking = true;
		this.publish();
		await this.refreshList(true);
		this.reachServers();
	}

	declineKeyChange(): void {
		if (this.keyChanged()) this.signOut();
	}

	// Per server ---------------------------------------------------------------

	/** The user asks for a server that is not in the account, or lets new
	 * devices join one again after a device was removed from it. */
	async addServer(profileId: string): Promise<void> {
		const ready = await this.ready();
		const server = this.server(profileId);
		const { serverId } = server;
		const unavailable = this.whyNot(server);
		if (unavailable !== undefined || serverId === undefined)
			throw new Error(unavailable ?? 'This server cannot be added.');
		await this.serially(serverId, async () => {
			const entry = this.entry(serverId);
			const again = entry?.ended === 'device-removed';
			if (entry?.ended === 'removed') this.dropEntry(serverId);
			await this.settle(ready, server, serverId, {
				reach: true,
				again,
				asked: true,
				offer: !server.embedded,
			});
		});
		this.publish();
	}

	/** The host owns the question. A renderer cannot answer on the user's behalf. */
	private async confirmRemoteAccess(
		ready: Ready,
		server: AccountServer,
		eligible: Eligibility,
	): Promise<Eligibility> {
		const { identity, proof } = eligible;
		const session = this.session();
		if (!session || !identity || server.embedded || !server.origin)
			throw new Error('Open the server and try again.');
		const check = (hostPublicKey: string) => {
			ready.check();
			const current = this.server(server.profileId);
			if (
				this.status() !== 'signed-in' ||
				current.serverId !== identity.serverId ||
				current.origin !== identity.sessionOrigin ||
				current.label !== server.label ||
				hostPublicKey !== identity.hostPublicKey ||
				this.removing(identity.serverId)
			)
				throw new Error('The account or server changed. Try again.');
		};
		check(identity.hostPublicKey);
		const confirmed = await this.options.confirmRemoteAccess({
			label: server.label,
			origin: server.origin,
			displayName: session.displayName,
			appServer: new URL(session.appServer).host,
		});
		check(identity.hostPublicKey);
		if (!confirmed) return eligible;
		const { answer } = await this.ask(server, {
			action: 'enable',
			accountProof: proof,
			check,
		});
		ready.check();
		if (answer.status !== 'access' || answer.access !== 'allowed')
			throw new Error(
				'The server did not allow account access. Check its settings.',
			);
		return { access: 'allowed', identity, proof };
	}

	/** A refused start is what an administrator sees and allows by its code. */
	private async requestAccess(
		ready: Ready,
		server: AccountServer,
		serverId: string,
	): Promise<void> {
		const entry = this.entry(serverId);
		if (
			entry?.access !== 'manual-only' &&
			entry?.access !== 'other-account'
		)
			return;
		const identity = await this.options.identity(server);
		if (identity === undefined) return;
		const accountProof = await accountServerProof(ready.keys, identity);
		ready.check();
		const { answer } = await this.ask(server, {
			action: 'start',
			accountProof,
		});
		ready.check();
		if (answer.status !== 'consent-required') return;
		this.setEntry({ ...entry, code: codeFor(accountProof) });
	}

	/** The user paired with this server just now, so whatever the account says
	 * of an earlier connection to it no longer holds. */
	paired(profileId: string): (() => Promise<void>) | undefined {
		this.load();
		const serverId = this.find(profileId)?.serverId;
		if (serverId === undefined || !this.loaded) return;
		if (this.removing(serverId))
			this.save({
				...this.state,
				removals: this.state.removals.filter(
					(removal) => removal.serverId !== serverId,
				),
			});
		if (this.entry(serverId) !== undefined) this.dropEntry(serverId);
		void this.connected(profileId);
		// Saving the profile precedes reconnect. Only a successful mount can
		// show this offer, and only for the account signed in at pairing.
		if (this.status() !== 'signed-in') return;
		const generation = this.generation;
		return () =>
			this.inBackground(profileId, async (server, id) => {
				if (
					id !== serverId ||
					generation !== this.generation ||
					this.status() !== 'signed-in' ||
					server.embedded ||
					this.whyNot(server) !== undefined ||
					this.entry(id)?.access === 'allowed'
				)
					return;
				try {
					await this.settle(await this.ready(), server, id, {
						reach: true,
						offer: true,
					});
				} catch (error) {
					if (generation === this.generation)
						this.problem =
							'Account sync could not finish after pairing. Try Add in Settings › Sync.';
					throw error;
				}
			});
	}

	/** The user exposed Desktop's own server. */
	exposed(profileId: string): void {
		this.load();
		const serverId = this.find(profileId)?.serverId;
		if (this.entry(serverId)?.ended === 'removed') this.dropEntry(serverId!);
		this.asking = true;
		this.publish();
		void this.connected(profileId);
	}

	/** A saved connection was added or renamed here. */
	changed(profileId: string): void {
		void this.inBackground(profileId, (server, serverId) =>
			this.settleIfSignedIn(server, serverId, false),
		);
	}

	/** Desktop reached this server, so its invite can be looked after too. */
	connected(profileId: string): Promise<void> {
		return this.inBackground(profileId, async (server, serverId) => {
			await this.endPromised(server, serverId);
			await this.settleIfSignedIn(server, serverId, true);
		});
	}

	private async inBackground(
		profileId: string,
		run: (server: AccountServer, serverId: string) => Promise<void>,
	): Promise<void> {
		try {
			this.load();
			const server = this.find(profileId);
			const serverId = server?.serverId;
			if (server === undefined || serverId === undefined) return;
			await this.serially(serverId, () =>
				// It may have been renamed or forgotten while this waited.
				run(this.server(profileId), serverId),
			);
		} catch (error) {
			if (error instanceof AccountRecordsError) this.problem = error.message;
			this.options.onBackgroundError?.(error);
		} finally {
			this.publish();
		}
	}

	private async settleIfSignedIn(
		server: AccountServer,
		serverId: string,
		reach: boolean,
	): Promise<void> {
		if (this.status() !== 'signed-in' || this.whyNot(server) !== undefined)
			return;
		await this.settle(await this.ready(), server, serverId, { reach });
	}

	/**
	 * Make the account and this device agree about one server the device holds.
	 * Everything that can change either of them ends here, so what is written
	 * depends on what is there and not on what happened (ADR-0231).
	 */
	private async settle(
		ready: Ready,
		server: AccountServer,
		serverId: string,
		how: Readonly<{
			/** The server can be asked about its invites. */
			reach?: boolean;
			/** A person pressed for this, so not reaching the server is said. */
			asked?: boolean;
			/** Only Add or the first successful mount after manual pairing. */
			offer?: boolean;
			/** A person let new devices join after one was removed. */
			again?: boolean;
			/** A record listed moments ago. */
			listed?: StoredAccountRecord;
		}>,
	): Promise<void> {
		const recordId = await accountRecordId(ready.keys, serverId);
		let offered = false;
		for (let attempt = 0; ; attempt += 1) {
			const entry = this.entry(serverId);
			if (entry?.ended === 'removed' || this.removing(serverId)) return;
			const recorded = entry?.recordId === recordId;
			let stored =
				attempt === 0 && how.listed !== undefined
					? how.listed
					: await ready.records.get(recordId);
			let held = await this.read(ready, stored);
			if (stored === how.listed && held !== undefined && isDeletedServerRecord(held)) {
				// Something is about to be forgotten: be sure it still says so.
				stored = await ready.records.get(recordId);
				held = await this.read(ready, stored);
			}
			ready.check();
			if (
				held !== undefined &&
				isDeletedServerRecord(held) &&
				recorded &&
				held.deletedAt >= (entry?.addedAt ?? 0)
			) {
				await this.applyDeletion(server, serverId, held);
				return;
			}
			const record =
				held !== undefined && isDeletedServerRecord(held) ? undefined : held;
			const missing = stored === null && recorded;
			// Asked before anything is written, and before a record that is gone
			// is taken to mean more than the owner turning access off.
			let eligible =
				how.reach === true || (recorded && record === undefined)
					? await this.eligibility(ready, server, serverId, record)
					: undefined;
			ready.check();
			if (how.offer && !offered && eligible?.canEnable) {
				offered = true;
				eligible = await this.confirmRemoteAccess(ready, server, eligible);
			}
			// A deletion still owed is made even while the server is away.
			const refused =
				eligible !== undefined
					? eligible.access
					: entry?.recordId !== undefined
						? entry.access
						: undefined;
			if (refused !== undefined && refused !== 'allowed') {
				try {
					await this.withdraw(ready, server, serverId, refused, {
						recordId,
						stored: record === undefined ? null : stored,
						chainId: record?.invite?.chainId ?? entry?.chainId,
						clearCode: eligible?.canEnable === true,
					});
				} catch (error) {
					if (!isConflict(error) || attempt === 2) throw error;
					continue;
				}
				if (how.asked && !server.embedded && !offered && eligible !== undefined)
					await this.requestAccess(ready, server, serverId);
				return;
			}
			if (missing) {
				// Gone without a deletion. The store is not trusted to mean one.
				this.setEntry({ ...entry!, ended: 'removed' });
				return;
			}
			// Nothing new is written without the server's word that it may be.
			if (record === undefined && eligible === undefined) {
				if (how.asked === true) throw new Error(NOT_REACHED);
				return;
			}
			const name = agreedName(server, entry, record);
			let asked: Asked | undefined;
			if (eligible !== undefined)
				try {
					asked = await this.askInvite(
						server,
						record,
						record?.invite?.chainId ?? entry?.chainId,
						how.again === true,
						eligible.proof,
					);
				} catch (error) {
					if (how.again === true || error instanceof AccessChangedError)
						throw error;
					// Away, or busy. It is allowed, so it still belongs in the account.
					this.options.onBackgroundError?.(error);
				}
			ready.check();
			const identity =
				asked?.identity ??
				record ??
				eligible?.identity ??
				(await this.options.identity(server));
			if (identity === undefined)
				throw new Error('Open this server once to add it to your account.');
			if (identity.serverId !== serverId)
				throw new Error('The server answered with another identity.');
			const ended =
				asked === undefined
					? entry?.ended
					: asked.deviceRemoved
						? ('device-removed' as const)
						: undefined;
			const invite = asked === undefined ? record?.invite : asked.invite;
			const next: SyncedServerRecord = {
				serverId,
				sessionOrigin: identity.sessionOrigin,
				hostPublicKey: identity.hostPublicKey,
				displayName: name,
				...(invite === undefined ? {} : { invite }),
			};
			if (record === undefined || !sameRecord(record, next))
				try {
					await this.write(ready, next, stored?.revision ?? null);
				} catch (error) {
					if (asked?.started !== undefined) {
						// Nobody can be told about this chain, so it must not outlive this.
						this.promiseEnd(serverId, [asked.started]);
						await this.endPromised(server, serverId).catch(() => undefined);
					}
					// Another device wrote first, so look again.
					if (!isConflict(error) || attempt === 2) throw error;
					continue;
				}
			const chainId = invite?.chainId ?? (ended === undefined ? undefined : entry?.chainId);
			this.setEntry({
				serverId,
				recordId,
				name,
				addedAt: recorded ? (entry?.addedAt ?? this.now()) : this.now(),
				...(chainId === undefined ? {} : { chainId }),
				...(ended === undefined ? {} : { ended }),
				...(eligible !== undefined
					? { access: 'allowed' as const }
					: entry?.access === undefined
						? {}
						: { access: entry.access }),
			});
			// A rename made while this ran is the newer one, and settles next.
			if (
				!server.embedded &&
				accountRecordName(server.label) !== name &&
				this.find(server.profileId)?.label === server.label
			)
				this.options.rename(server.profileId, name);
			await this.deleteEarlier(ready, serverId);
			return;
		}
	}

	/** What the server says of this account, or nothing while it cannot be
	 * asked. A server that does not answer the question does not allow it. */
	private async eligibility(
		ready: Ready,
		server: AccountServer,
		serverId: string,
		record: SyncedServerRecord | undefined,
	): Promise<Eligibility | undefined> {
		try {
			const identity = (await this.options.identity(server)) ?? record;
			if (identity === undefined || identity.serverId !== serverId)
				return undefined;
			const proof = await accountServerProof(ready.keys, identity);
			const { answer } = await this.options.invites(server, {
				action: 'access',
				accountProof: proof,
			});
			return answer.status === 'access'
				? {
						access: answer.access,
						proof,
						identity,
						canEnable:
							answer.canEnable === true &&
							answer.access === 'manual-only' &&
							!server.embedded,
					}
				: undefined;
		} catch (error) {
			if (isNotFound(error))
				return { access: 'unsupported', proof: '', identity: undefined };
			this.options.onBackgroundError?.(error);
			return undefined;
		}
	}

	/** The owner does not allow this account: its invites end and its record
	 * goes. The saved connection and its credential stay. */
	private async withdraw(
		ready: Ready,
		server: AccountServer,
		serverId: string,
		access: NonNullable<SyncedServerEntry['access']>,
		held: Readonly<{
			recordId: string;
			stored: StoredAccountRecord | null;
			chainId: string | undefined;
			clearCode?: boolean;
		}>,
	): Promise<void> {
		const before = this.entry(serverId);
		const out: SyncedServerEntry = {
			serverId,
			access,
			...(held.clearCode ||
			before?.code === undefined ||
			access === 'unsupported'
				? {}
				: { code: before.code }),
		};
		// Kept with the record's id until the record is gone, so a failure to
		// delete it is tried again.
		if (held.stored !== null || before?.recordId !== undefined)
			this.setEntry({
				...out,
				recordId: before?.recordId ?? held.recordId,
				...(held.chainId === undefined ? {} : { chainId: held.chainId }),
			});
		else this.setEntry(out);
		if (held.chainId !== undefined) {
			this.promiseEnd(serverId, [held.chainId]);
			await this.endPromised(server, serverId).catch((error: unknown) =>
				this.options.onBackgroundError?.(error),
			);
		}
		if (held.stored !== null) {
			await ready.records.remove(held.recordId, held.stored.revision);
			ready.check();
		}
		this.setEntry(out);
		const { earlierRecordId } = this.entry(serverId) ?? {};
		if (earlierRecordId === undefined) return;
		await this.remove(ready, earlierRecordId);
		ready.check();
		this.forgetEarlier(serverId);
	}

	/** An invite for this server: the one held, a newer one, or the first of a
	 * chain. None when a device was removed and nobody has allowed more. */
	private async askInvite(
		server: AccountServer,
		held: SyncedServerRecord | undefined,
		chainId: string | undefined,
		again: boolean,
		accountProof: string,
	): Promise<Asked> {
		if (chainId !== undefined) {
			const { answer, ...identity } = await this.askForInvite(
				server,
				chainId,
				held,
				accountProof,
			);
			if (answer.status === 'live')
				return { identity, invite: answer.invite ?? held?.invite };
			if (answer.status !== 'ended') throw new AccessChangedError();
			if (answer.deviceRemoved && !again)
				return { identity, deviceRemoved: true };
		}
		const { answer, ...identity } = await this.ask(server, {
			action: 'start',
			accountProof,
			...(again ? { again: true as const } : {}),
		});
		if (answer.status === 'ended')
			return { identity, deviceRemoved: answer.deviceRemoved };
		if (answer.status !== 'live') throw new AccessChangedError();
		if (answer.invite === undefined)
			throw new Error('The server did not make an invite. Try again.');
		return { identity, invite: answer.invite, started: answer.invite.chainId };
	}

	/** Another of the user's devices deleted this server. */
	private async applyDeletion(
		server: AccountServer,
		serverId: string,
		deletion: DeletedServerRecord,
	): Promise<void> {
		const entry = this.entry(serverId);
		const chains = [deletion.chainId, entry?.chainId].filter(
			(chainId): chainId is string => chainId !== undefined,
		);
		if (server.embedded) {
			// Desktop's own server stays. It is out until the user exposes it again.
			const { chainId: _ended, ...rest } = entry!;
			this.setEntry({ ...rest, ended: 'removed' });
			this.promiseEnd(serverId, chains);
			await this.endPromised(server, serverId);
			return;
		}
		await this.endNow(server, chains);
		try {
			await this.options.forget(server.profileId);
		} catch (error) {
			// A window is showing it. The next look at the account tries again.
			this.options.onBackgroundError?.(error);
			return;
		}
		this.dropEntry(serverId);
	}

	/** Best effort: the server may be away, and its invites expire. */
	private async endNow(
		server: AccountServer,
		chains: readonly string[],
	): Promise<void> {
		await Promise.race([
			Promise.allSettled(
				[...new Set(chains)].map((chainId) =>
					this.ask(server, { action: 'end', chainId }),
				),
			),
			(this.options.delay ?? pause)(END_WAIT_MS),
		]);
	}

	/** Whether deleting this connection would delete it on every device. */
	inAccount(profileId: string): boolean {
		this.load();
		if (this.session() === undefined) return false;
		if (this.available.has(profileId)) return true;
		const entry = this.entry(this.find(profileId)?.serverId);
		return entry?.recordId !== undefined && entry.ended !== 'removed';
	}

	/**
	 * Delete a server from the account, before this device forgets it. The
	 * deletion is promised durably first, so being offline only delays it.
	 */
	async removeServer(profileId: string): Promise<void> {
		if (!this.inAccount(profileId)) return;
		const server = this.find(profileId);
		const serverId =
			server?.serverId ?? this.available.get(profileId)!.record.serverId;
		const chainId =
			this.entry(serverId)?.chainId ??
			this.available.get(profileId)?.record.invite?.chainId;
		this.save({
			...this.state,
			servers: this.state.servers.filter((item) => item.serverId !== serverId),
			removals: [
				...this.state.removals.filter((item) => item.serverId !== serverId),
				{
					serverId,
					deletedAt: this.now(),
					...(chainId === undefined ? {} : { chainId }),
				},
			],
		});
		this.available.delete(profileId);
		this.publish();
		await Promise.all([
			this.serially(serverId, async () =>
				this.writeRemoval(await this.ready(), serverId),
			).catch((error: unknown) => {
				this.problem =
					'A server you forgot is still on your other devices. Terminay deletes it there when your account can be reached.';
				this.options.onBackgroundError?.(error);
			}),
			server === undefined || chainId === undefined
				? undefined
				: this.endNow(server, [chainId]),
		]);
		this.publish();
	}

	private async writeRemoval(ready: Ready, serverId: string): Promise<void> {
		const recordId = await accountRecordId(ready.keys, serverId);
		for (let attempt = 0; ; attempt += 1) {
			const removal = this.removal(serverId);
			if (removal === undefined) return;
			const stored = await ready.records.get(recordId);
			const held = await this.read(ready, stored);
			if (
				stored !== null &&
				!(held !== undefined && isDeletedServerRecord(held))
			)
				try {
					const chainId = held?.invite?.chainId ?? removal.chainId;
					await this.write(
						ready,
						{
							serverId,
							deletedAt: removal.deletedAt,
							...(chainId === undefined ? {} : { chainId }),
						},
						stored.revision,
					);
				} catch (error) {
					if (!isConflict(error) || attempt === 2) throw error;
					continue;
				}
			ready.check();
			this.save({
				...this.state,
				removals: this.state.removals.filter(
					(item) => item.serverId !== serverId,
				),
			});
			return;
		}
	}

	/** Rename a server in the account that this device has not paired with. */
	async renameServer(profileId: string, label: string): Promise<void> {
		const found = this.available.get(profileId);
		if (found === undefined)
			throw new Error('That server is no longer in your account.');
		const { serverId } = found.record;
		const ready = await this.ready();
		await this.serially(serverId, async () => {
			for (let attempt = 0; ; attempt += 1) {
				const stored = await ready.records.get(found.recordId);
				const held = await this.read(ready, stored);
				if (stored === null || held === undefined || isDeletedServerRecord(held))
					throw new Error('That server is no longer in your account.');
				const record = { ...held, displayName: accountRecordName(label) };
				try {
					await this.write(ready, record, stored.revision);
				} catch (error) {
					if (!isConflict(error) || attempt === 2) throw error;
					continue;
				}
				this.available.set(profileId, { recordId: found.recordId, record });
				return;
			}
		});
		this.publish();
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
		this.forgetEarlier(serverId);
	}

	private forgetEarlier(serverId: string): void {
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
		if (this.status() !== 'signed-in') return;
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
				this.problem = describe(error, 'Your account could not be read.');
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
		for (const { serverId } of this.state.removals)
			await this.serially(serverId, () => this.writeRemoval(ready, serverId));
		// What an earlier key wrote goes, whether or not its server still allows
		// the account.
		for (const { serverId, earlierRecordId } of this.state.servers) {
			if (earlierRecordId === undefined) continue;
			await this.serially(serverId, async () => {
				await this.remove(ready, earlierRecordId);
				ready.check();
				this.forgetEarlier(serverId);
			}).catch((error: unknown) => this.options.onBackgroundError?.(error));
		}
		const listed = await ready.records.list();
		const earlierIds = new Set(
			this.state.servers.map((entry) => entry.earlierRecordId),
		);
		const read = await Promise.all(
			listed
				.filter((stored) => !earlierIds.has(stored.id))
				.map(async (stored) => ({
					stored,
					record: await this.read(ready, stored),
				})),
		);
		ready.check();
		this.problem = undefined;
		this.available = new Map();
		this.unreadable = 0;
		const held = this.options.servers();
		const found = new Map<string, StoredAccountRecord>();
		for (const { stored, record } of read) {
			if (record === undefined) {
				this.unreadable += 1;
				continue;
			}
			found.set(record.serverId, stored);
			if (isDeletedServerRecord(record)) {
				if (this.now() - record.deletedAt > DELETION_KEPT_MS)
					await ready.records
						.remove(stored.id, stored.revision)
						.catch((error: unknown) => this.options.onBackgroundError?.(error));
			} else if (!held.some((server) => names(server, record)))
				this.available.set(syncedProfileId(record.serverId), {
					recordId: stored.id,
					record,
				});
		}
		this.publish();
		for (const { profileId, serverId } of held) {
			if (serverId === undefined) continue;
			const listedRecord = found.get(serverId);
			await this.serially(serverId, async () => {
				const server = this.find(profileId);
				if (server === undefined || this.whyNot(server) !== undefined) return;
				// What is, or was about to be, in the account without the server's
				// word for it is checked once by reaching the server.
				const entry = this.entry(serverId);
				const unconfirmed =
					(listedRecord !== undefined || entry?.recordId !== undefined) &&
					entry?.access !== 'allowed';
				await this.settle(ready, server, serverId, {
					reach: unconfirmed && !server.embedded,
					...(listedRecord === undefined ? {} : { listed: listedRecord }),
				});
			});
		}
		// Desktop is always connected to its own server.
		const own = held.find((server) => server.embedded);
		if (own !== undefined) await this.checkOwn(ready, own);
		if (own !== undefined) void this.connected(own.profileId);
	}

	/** Unexposed, this computer's server is not in the account, but Settings
	 * still says whether it is allowed for this account or another. */
	private async checkOwn(ready: Ready, own: AccountServer): Promise<void> {
		const { serverId } = own;
		if (serverId === undefined || this.options.consent.choice() !== 'allowed')
			return;
		await this.serially(serverId, async () => {
			if (this.whyNot(own) === undefined) return;
			const eligible = await this.eligibility(
				ready,
				own,
				serverId,
				undefined,
			);
			ready.check();
			if (eligible !== undefined)
				this.setEntry({ serverId, access: eligible.access });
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
			throw new Error('That server is no longer in your account.');
		const ready = await this.ready();
		const { recordId } = found;
		let { record } = found;
		const addedAt = this.now();
		const remember = () => {
			// Recorded as of now, so a deletion made while this ran still counts.
			this.setEntry({
				serverId: record.serverId,
				recordId,
				name: record.displayName,
				addedAt,
				access: 'allowed',
			});
			return this.options.remember({
				label: record.displayName,
				origin: record.sessionOrigin,
				serverId: record.serverId,
			});
		};
		// An identity this device already has, even a revoked one, is what the
		// server must judge. An invite never replaces it.
		if (await this.options.hasCredential(record.sessionOrigin))
			return remember();
		if (record.invite === undefined) {
			// Another device may have given it one since the list was read.
			const stored = await ready.records.get(recordId);
			const newer = await this.read(ready, stored);
			if (newer === undefined || isDeletedServerRecord(newer))
				throw new Error('That server is no longer in your account.');
			record = newer;
		}
		if (record.invite === undefined)
			throw new Error(
				`${record.displayName} needs a pairing link the first time it is opened on this computer. Add it with a link from that server.`,
			);
		let invited: InvitedServerRecord = { ...record, invite: record.invite };
		let successor: ServerInviteSuccessor;
		try {
			successor = await this.options.enrol(invited);
		} catch (error) {
			if (isIdentityMismatch(error)) throw error;
			const newer = await this.newerRecord(
				ready,
				recordId,
				invited.invite.inviteId,
				isRefusal(error),
			).catch(() => undefined);
			if (newer === undefined) throw needsLink(record.displayName, error);
			record = newer;
			invited = newer;
			try {
				successor = await this.options.enrol(invited);
			} catch (again) {
				if (isIdentityMismatch(again)) throw again;
				throw needsLink(record.displayName, again);
			}
		}
		const profile = remember();
		await this.storeSuccessor(ready, recordId, invited, successor).catch(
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
	): Promise<InvitedServerRecord | undefined> {
		for (const ms of wait ? SUCCESSOR_WAIT_MS : [0]) {
			if (ms > 0) await (this.options.delay ?? pause)(ms);
			ready.check();
			const stored = await ready.records.get(recordId);
			if (stored === null) return undefined;
			const record = await this.read(ready, stored);
			if (record === undefined || isDeletedServerRecord(record)) continue;
			if (record.invite !== undefined && record.invite.inviteId !== usedInviteId)
				return { ...record, invite: record.invite };
		}
		return undefined;
	}

	/** Replace exactly the invite that was used. A record that was deleted or
	 * already holds another one is left as it is. */
	private async storeSuccessor(
		ready: Ready,
		recordId: string,
		used: InvitedServerRecord,
		successor: ServerInviteSuccessor,
	): Promise<void> {
		const { inviteId } = used.invite;
		for (let attempt = 0; attempt < 3; attempt += 1) {
			ready.check();
			const stored = await ready.records.get(recordId);
			const held = await this.read(ready, stored);
			if (
				stored === null ||
				held === undefined ||
				isDeletedServerRecord(held) ||
				held.invite?.inviteId !== inviteId
			)
				return;
			const { chainId } = held.invite;
			// Whatever else the record says now stays as it is.
			const sealed = await sealAccountRecord(ready.keys, {
				...held,
				invite: { ...successor, chainId },
			});
			ready.check();
			try {
				await ready.records.put(recordId, sealed.ciphertext, stored.revision);
				this.setEntry({
					serverId: used.serverId,
					chainId,
					recordId,
					name: held.displayName,
					addedAt: this.now(),
					access: 'allowed',
				});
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
			if (entry.chainId !== undefined)
				pendingEnds = withEnds(pendingEnds, entry.serverId, [entry.chainId]);
		this.available = new Map();
		this.unreadable = 0;
		// They stay on this device and are not added again by themselves.
		this.save({
			...this.state,
			servers: this.state.servers.map(
				({ chainId: _ended, ...entry }): SyncedServerEntry => ({
					...entry,
					ended: 'removed',
				}),
			),
			removals: [],
			pendingEnds,
		});
		this.publish();
	}

	/** Another App Server is configured, which has accounts of its own. */
	endpointsChanged(): void {
		this.cancelSignIn();
		this.publish();
		void this.refreshList(true);
	}

	// Pieces ---------------------------------------------------------------------

	private async ready(): Promise<Ready> {
		const session = this.session();
		if (session === undefined || this.signingIn !== undefined)
			throw new Error('Sign in first.');
		if (this.keyChanged())
			throw new Error(
				'Your account’s key changed. Confirm the change first.',
			);
		const { generation, clears } = this;
		this.keys ??= deriveAccountKeys(
			Buffer.from(session.accountKey, 'base64url'),
			session.subject,
		);
		const check = () => {
			if (generation !== this.generation)
				throw new Error('Sync stopped because you signed out.');
			if (clears !== this.clears)
				throw new Error(
					'Every server was deleted from your account meanwhile. Try again.',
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
	): Promise<AccountRecord | undefined> {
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
		record: AccountRecord,
		replaces: string | null,
	): Promise<void> {
		if (
			!isDeletedServerRecord(record) &&
			!exactSessionOrigin(record.sessionOrigin, ready.endpoints)
		)
			throw new Error(
				`This server is not reached through ${new URL(ready.endpoints.appServer).host}, so it cannot be in your account.`,
			);
		const sealed = await sealAccountRecord(ready.keys, record);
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
			if (isNotFound(error))
				throw new Error(
					'This server needs a newer version of Terminay before new devices can join it through your account.',
				);
			throw error;
		}
	}

	/** Another invite in this chain, unless the one held is still good. */
	private async askForInvite(
		server: AccountServer,
		chainId: string,
		held: SyncedServerRecord | undefined,
		accountProof: string,
	): Promise<AccountInviteAnswer> {
		const request = { action: 'refresh', chainId, accountProof } as const;
		if (held?.invite === undefined) return this.ask(server, request);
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

	private find(profileId: string): AccountServer | undefined {
		return this.options
			.servers()
			.find((candidate) => candidate.profileId === profileId);
	}

	private removal(serverId: string): AccountState['removals'][number] | undefined {
		return this.state.removals.find((item) => item.serverId === serverId);
	}

	private removing(serverId: string): boolean {
		return this.removal(serverId) !== undefined;
	}

	private server(profileId: string): AccountServer {
		const server = this.find(profileId);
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

type Eligibility = Readonly<{
	canEnable?: boolean;
	access: AccountAccess | 'unsupported';
	proof: string;
	identity: ServerIdentity | undefined;
}>;

const NOT_REACHED =
	'The server could not be reached. Check that it is running and exposed, then try again.';
class AccessChangedError extends Error {
	constructor() {
		super('The server no longer allows your account.');
	}
}

function isNotFound(error: unknown): boolean {
	return error instanceof Error && /^not found\.?$/iu.test(error.message);
}

/** The server's own digest of the proof, so both show one code. */
function codeFor(proof: string): string {
	return accountAccessCode(
		createHash('sha256').update(proof).digest('base64url'),
	);
}

function notAllowedDetail(
	server: AccountServer,
	entry: SyncedServerEntry,
): string {
	if (entry.access === 'unsupported')
		return 'This server needs a newer version of Terminay before it can be in your account. It still works on this computer.';
	if (server.embedded)
		return entry.access === 'other-account'
			? 'Allowed for another account. Change this in Settings.'
			: 'Manual pairing only. Turn on account access in Settings.';
	const reason =
		entry.access === 'other-account'
			? 'This server allows another account.'
			: 'Manual pairing only.';
	if (entry.code === undefined)
		return `${reason} Choose Add to review account access.`;
	return `${reason} Waiting for approval on the server. Enable account access in its Settings or run terminay-server account-access allow ${entry.code} (or terminay daemon account-access allow ${entry.code}).`;
}

/** What a server said about its invites. */
type Asked = Readonly<{
	identity: ServerIdentity;
	invite?: ServerInvite | undefined;
	/** The chain this very request started. */
	started?: string;
	deviceRemoved?: boolean;
}>;

/** The last name both sides had tells which of them changed it. The account's
 * stands when both did, or when this device has no earlier one to go by. */
function agreedName(
	server: AccountServer,
	entry: SyncedServerEntry | undefined,
	record: SyncedServerRecord | undefined,
): string {
	const here = accountRecordName(server.recordName || server.label);
	if (record === undefined) return here;
	return renamedHere(server, entry) && record.displayName === entry?.name
		? here
		: record.displayName;
}

function renamedHere(
	server: AccountServer,
	entry: SyncedServerEntry | undefined,
): boolean {
	return (
		!server.embedded &&
		entry?.name !== undefined &&
		accountRecordName(server.label) !== entry.name
	);
}

function sameRecord(
	left: SyncedServerRecord,
	right: SyncedServerRecord,
): boolean {
	return (
		left.sessionOrigin === right.sessionOrigin &&
		left.hostPublicKey === right.hostPublicKey &&
		left.displayName === right.displayName &&
		left.invite?.inviteId === right.invite?.inviteId
	);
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
			? `${label} needs a pairing link to be added on this computer. Get one from that server.`
			: `${label} is offline or could not be reached. Check that it is running and exposed, then try again.`,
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
