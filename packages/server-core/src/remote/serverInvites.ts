import {
	createHash,
	generateKeyPairSync,
	randomBytes,
	timingSafeEqual,
} from 'node:crypto';
import {
	type AccountAccess,
	accountAccessCode,
	INVITE_LIFETIME_MS,
	INVITE_REFRESH_BEFORE_MS,
	isAccountProof,
	isServerInviteChainId,
	isServerInviteId,
	type ProtocolId,
	type ServerInvite,
} from '@terminay/protocol';

/** A live invite as the server keeps it: never the private key. */
interface StoredInvite {
	readonly inviteId: string;
	readonly publicKey: string;
	readonly expiresAt: number;
}

interface StoredChain {
	readonly chainId: string;
	readonly invites: readonly StoredInvite[];
	readonly usedAt: number;
}

/** A device admitted by invite that nobody has answered for yet. */
export interface InvitedDeviceNotice {
	readonly deviceId: ProtocolId;
	readonly deviceName: string;
	readonly joinedAt: number;
}

/** What the server's owner chose about account access (ADR-0238). Only a
 * digest of the approved account's proof is kept. */
export type ServerAccountAccess = Readonly<
	| { choice: 'undecided' | 'declined' }
	| { choice: 'allowed'; proofDigest: string }
>;

/** A refused account an administrator may still allow. */
export interface AccountAccessRequest {
	readonly proofDigest: string;
	readonly deviceName: string;
	readonly requestedAt: number;
	/** One request is kept for each asking device. */
	readonly deviceId: string;
}

export interface ServerInviteState {
	readonly version: 2;
	readonly chains: readonly StoredChain[];
	/** Invites that no longer enrol. Kept so a holder can be told so. */
	readonly retired: readonly StoredInvite[];
	readonly joined: readonly InvitedDeviceNotice[];
	/** Why no chain is live, when a removed device is the reason. */
	readonly endedByRevocation: boolean;
	/** Every live chain was started under this. */
	readonly access: ServerAccountAccess;
	readonly requests: readonly AccountAccessRequest[];
}

export interface ServerInviteAuthorityOptions {
	readonly initial?: ServerInviteState;
	/** Must return only once the state is durable, and throw if it is not. */
	readonly persist?: (state: ServerInviteState) => void;
	readonly now?: () => number;
}

export type ServerInviteLookup = Readonly<{
	publicKey: string;
	state: 'live' | 'refused';
}>;

export const MAX_INVITE_CHAINS = 8;
export const MAX_LIVE_INVITES_PER_CHAIN = 2;
const MAX_RETIRED = 64;
const MAX_JOINED = 64;
export const MAX_ACCOUNT_ACCESS_REQUESTS = 8;

export const EMPTY_SERVER_INVITE_STATE: ServerInviteState = Object.freeze({
	version: 2,
	chains: Object.freeze([]),
	retired: Object.freeze([]),
	joined: Object.freeze([]),
	endedByRevocation: false,
	access: Object.freeze({ choice: 'undecided' }),
	requests: Object.freeze([]),
});

export class ServerInviteError extends Error {
	readonly code:
		| 'invite-unavailable'
		| 'chain-ended'
		| 'consent-required'
		| 'forbidden';
	constructor(code: ServerInviteError['code'], message: string) {
		super(message);
		this.name = 'ServerInviteError';
		this.code = code;
	}
}

/**
 * The server's own record of who it has invited (ADR-0230), and of the one
 * account its owner lets be invited (ADR-0238). Every mint and redemption is
 * checked against that consent here, so no caller can skip it. It belongs to the
 * server rather than to one exposure, because rotating an exposure replaces
 * it. Every method is synchronous, so checking and spending an invite is one
 * step that nothing else can interleave with.
 */
export class ServerInviteAuthority {
	private state: ServerInviteState;
	/** A withdrawal took effect here but its write failed. */
	private unsaved = false;
	private readonly now: () => number;
	private readonly persist: (state: ServerInviteState) => void;
	private readonly endedListeners = new Set<() => void>();
	private readonly changeListeners = new Set<() => void>();

	constructor(options: ServerInviteAuthorityOptions = {}) {
		this.state = parseServerInviteState(
			options.initial ?? EMPTY_SERVER_INVITE_STATE,
		);
		this.now = options.now ?? Date.now;
		this.persist = options.persist ?? (() => undefined);
	}

	get endedByRevocation(): boolean {
		return this.state.endedByRevocation;
	}

	get hasLiveChain(): boolean {
		return this.state.chains.length > 0;
	}

	get accessChoice(): ServerAccountAccess['choice'] {
		return this.state.access.choice;
	}

	/** What a client that proves this account, or none, may be told. */
	accessFor(proof?: string): AccountAccess {
		const { access } = this.state;
		if (access.choice !== 'allowed') return 'manual-only';
		return isAccountProof(proof) && same(access.proofDigest, digest(proof))
			? 'allowed'
			: 'other-account';
	}

	/** An explicit local decision may also change an existing policy. */
	allow(proof: string): void {
		if (!isAccountProof(proof)) throw new TypeError('Account proof is invalid.');
		this.allowDigest(digest(proof));
	}

	/** Remote approval is a first decision only (ADR-0243). */
	get canEnableRemotely(): boolean {
		return (
			this.state.access.choice === 'undecided' && !this.state.endedByRevocation
		);
	}

	allowFirstAccount(proof: string): void {
		// Recheck here, synchronously with persistence, even after a recent offer.
		if (!this.canEnableRemotely)
			throw new ServerInviteError(
				'forbidden',
				'Account access must be changed on the server.',
			);
		this.allow(proof);
	}

	/** An administrator allows one of the accounts that asked. */
	allowRequest(code: string): Readonly<{ deviceName: string }> {
		const request = this.state.requests.find(
			(entry) => accountAccessCode(entry.proofDigest) === code,
		);
		if (request === undefined)
			throw new ServerInviteError(
				'forbidden',
				'No request has that code. Ask again from the device, then list the requests.',
			);
		this.allowDigest(request.proofDigest);
		return { deviceName: request.deviceName };
	}

	accessRequests(): readonly Readonly<{
		code: string;
		deviceName: string;
		requestedAt: number;
	}>[] {
		return this.state.requests.map(
			({ proofDigest, deviceName, requestedAt }) => ({
				code: accountAccessCode(proofDigest),
				deviceName,
				requestedAt,
			}),
		);
	}

	/**
	 * Manual pairing only, from now on. Like `endAll` it takes effect here even
	 * when it cannot be saved, and then throws. `undecided` is for a server
	 * whose identity was reset, so its owner is asked again.
	 */
	withdrawAccess(choice: 'declined' | 'undecided' = 'declined'): void {
		this.finish({
			...this.state,
			chains: [],
			retired: retire(
				this.state.retired,
				this.state.chains.flatMap((chain) => chain.invites),
			),
			access: { choice },
			requests: [],
		});
	}

	/** Start a chain. After a device was removed only a person's request may:
	 * that device could still be signed in and would follow the new invite. */
	start(
		options: Readonly<{
			proof?: string;
			again?: boolean;
			/** Who asked, kept for an administrator when the account is refused. */
			device?: Readonly<{ deviceId: string; deviceName: string }>;
		}> = {},
	): ServerInvite {
		if (this.accessFor(options.proof) !== 'allowed') {
			if (options.proof !== undefined && options.device !== undefined)
				this.remember(options.proof, options.device);
			throw consentRequired();
		}
		if (this.state.endedByRevocation && options.again !== true)
			throw new ServerInviteError(
				'chain-ended',
				'A device was removed from this server, so new devices need a pairing link.',
			);
		const chainId = `chain-${token()}`;
		const minted = this.mint();
		const chains = [...this.state.chains]
			.sort((left, right) => right.usedAt - left.usedAt)
			.slice(0, MAX_INVITE_CHAINS - 1);
		const dropped = this.state.chains.filter(
			(chain) => !chains.includes(chain),
		);
		this.commit({
			...this.state,
			chains: [
				...chains,
				{ chainId, invites: [minted.stored], usedAt: this.now() },
			],
			retired: retire(
				this.state.retired,
				dropped.flatMap((chain) => chain.invites),
			),
			endedByRevocation: false,
		});
		return { ...minted.secret, chainId };
	}

	/** Mint into a live chain, retiring the oldest beyond the bound. */
	refresh(chainId: string, proof: string | undefined): ServerInvite {
		if (this.accessFor(proof) !== 'allowed') throw consentRequired();
		const chain = this.liveChain(chainId);
		const minted = this.mint();
		this.commit(this.withMinted(this.state, chain, minted.stored));
		return { ...minted.secret, chainId };
	}

	/** Whether a chain still holds this invite with plenty of time left, so a
	 * client that keeps it stored need not replace it. */
	holds(
		chainId: string,
		inviteId: string,
		proof: string | undefined,
	): boolean {
		if (this.accessFor(proof) !== 'allowed') throw consentRequired();
		return this.liveChain(chainId).invites.some(
			(invite) =>
				invite.inviteId === inviteId &&
				invite.expiresAt - this.now() >= INVITE_REFRESH_BEFORE_MS,
		);
	}

	/** End one chain. Ending one that is already gone is not an error. */
	end(chainId: string): boolean {
		const chain = this.state.chains.find((entry) => entry.chainId === chainId);
		if (chain === undefined) return false;
		this.finish({
			...this.state,
			chains: this.state.chains.filter((entry) => entry !== chain),
			retired: retire(this.state.retired, chain.invites),
		});
		return true;
	}

	/**
	 * End every chain because trust was withdrawn. It takes effect in memory
	 * even when it cannot be saved, and then throws so nobody reports it done.
	 */
	endAll(): void {
		// With no chain it still counts: the removed device may be signed in to
		// the account that the next chain would be written to.
		if (this.state.chains.length === 0 && this.state.endedByRevocation) {
			if (this.unsaved) this.save(this.state);
			return;
		}
		this.finish({
			...this.state,
			chains: [],
			retired: retire(
				this.state.retired,
				this.state.chains.flatMap((chain) => chain.invites),
			),
			endedByRevocation: true,
		});
	}

	/** What a join naming this id may be told, once its proof verifies. */
	lookup(inviteId: string): ServerInviteLookup | undefined {
		for (const chain of this.state.chains) {
			const invite = chain.invites.find((entry) => entry.inviteId === inviteId);
			if (invite !== undefined)
				return {
					publicKey: invite.publicKey,
					state:
						this.state.access.choice === 'allowed' &&
						invite.expiresAt > this.now()
							? 'live'
							: 'refused',
				};
		}
		const retired = this.state.retired.find(
			(entry) => entry.inviteId === inviteId,
		);
		return retired && { publicKey: retired.publicKey, state: 'refused' };
	}

	/**
	 * Spend an invite for one device and mint its successor. The device's
	 * notice is saved in the same write, so an admitted device can never be
	 * missing from what the user is shown.
	 */
	redeem(
		inviteId: string,
		device: Readonly<{ deviceId: ProtocolId; deviceName: string }>,
	): ServerInvite {
		const chain = this.state.chains.find((entry) =>
			entry.invites.some((invite) => invite.inviteId === inviteId),
		);
		const invite = chain?.invites.find((entry) => entry.inviteId === inviteId);
		if (
			this.state.access.choice !== 'allowed' ||
			chain === undefined ||
			invite === undefined ||
			invite.expiresAt <= this.now()
		)
			throw new ServerInviteError(
				'invite-unavailable',
				'This invite can no longer be used.',
			);
		if (this.state.joined.length >= MAX_JOINED)
			throw new ServerInviteError(
				'invite-unavailable',
				'Too many devices that joined through sync are waiting to be reviewed.',
			);
		const minted = this.mint();
		const spent: StoredChain = {
			...chain,
			invites: chain.invites.filter((entry) => entry !== invite),
		};
		const next = this.withMinted(
			{
				...this.state,
				chains: this.state.chains.map((entry) =>
					entry === chain ? spent : entry,
				),
				retired: retire(this.state.retired, [invite]),
				joined: [
					...this.state.joined,
					{
						deviceId: device.deviceId,
						deviceName: device.deviceName,
						joinedAt: this.now(),
					},
				],
			},
			spent,
			minted.stored,
		);
		this.commit(next);
		return { ...minted.secret, chainId: chain.chainId };
	}

	/** Notices for one reader: never the reader's own. */
	joinedDevices(readerDeviceId?: string): readonly InvitedDeviceNotice[] {
		return this.state.joined.filter(
			(notice) => notice.deviceId !== readerDeviceId,
		);
	}

	/** A person chose to keep a device. A device nobody has answered for may
	 * not answer for itself or for another. */
	keep(deviceId: string, readerDeviceId?: string): void {
		if (
			this.state.joined.some((notice) => notice.deviceId === readerDeviceId)
		)
			throw new ServerInviteError(
				'forbidden',
				'Another of your devices has to answer this.',
			);
		const joined = this.joinedDevices(deviceId);
		if (joined.length < this.state.joined.length)
			this.commit({ ...this.state, joined });
	}

	/** The device is gone, or every device is, so there is nothing left to
	 * answer. Like `endAll` it takes effect here even when it cannot be saved,
	 * and then throws. */
	forgetJoined(deviceId?: string): void {
		const joined =
			deviceId === undefined ? [] : this.joinedDevices(deviceId);
		// Nor does a removed device's request stay for someone to allow.
		const requests =
			deviceId === undefined
				? []
				: this.state.requests.filter((entry) => entry.deviceId !== deviceId);
		if (
			joined.length === this.state.joined.length &&
			requests.length === this.state.requests.length
		) {
			if (this.unsaved) this.save(this.state);
			return;
		}
		this.withdraw({ ...this.state, joined, requests });
	}

	/** Told whenever a chain ends, so invited handshakes can be closed. */
	onEnded(listener: () => void): () => void {
		this.endedListeners.add(listener);
		return () => this.endedListeners.delete(listener);
	}

	onChange(listener: () => void): () => void {
		this.changeListeners.add(listener);
		return () => this.changeListeners.delete(listener);
	}

	/** A different account ends every chain of the one before it. */
	private allowDigest(proofDigest: string): void {
		const { access } = this.state;
		if (access.choice === 'allowed' && same(access.proofDigest, proofDigest))
			return;
		const ended = this.state.chains.length > 0;
		this.commit({
			...this.state,
			chains: [],
			retired: retire(
				this.state.retired,
				this.state.chains.flatMap((chain) => chain.invites),
			),
			// The owner's own choice, made now, also lifts an earlier removal.
			endedByRevocation: false,
			access: { choice: 'allowed', proofDigest },
			requests: [],
		});
		if (ended) this.notify(this.endedListeners);
	}

	private remember(
		proof: string,
		device: Readonly<{ deviceId: string; deviceName: string }>,
	): void {
		if (!isAccountProof(proof)) return;
		const proofDigest = digest(proof);
		const { requests } = this.state;
		if (
			requests.some(
				(entry) =>
					entry.proofDigest === proofDigest &&
					entry.deviceId === device.deviceId,
			)
		)
			return;
		this.commit({
			...this.state,
			requests: [
				...requests.filter((entry) => entry.deviceId !== device.deviceId),
				{
					proofDigest,
					deviceId: device.deviceId,
					deviceName: device.deviceName.replace(/\p{Cc}/gu, '').slice(0, 128),
					requestedAt: this.now(),
				},
			].slice(-MAX_ACCOUNT_ACCESS_REQUESTS),
		});
	}

	private liveChain(chainId: string): StoredChain {
		const chain = this.state.chains.find((entry) => entry.chainId === chainId);
		if (chain === undefined)
			throw new ServerInviteError(
				'chain-ended',
				'Syncing was turned off for this server.',
			);
		return chain;
	}

	private withMinted(
		state: ServerInviteState,
		chain: StoredChain,
		minted: StoredInvite,
	): ServerInviteState {
		const kept = chain.invites.slice(-(MAX_LIVE_INVITES_PER_CHAIN - 1));
		return {
			...state,
			chains: state.chains.map((entry) =>
				entry.chainId === chain.chainId
					? {
							...chain,
							invites: [...kept, minted],
							usedAt: this.now(),
						}
					: entry,
			),
			retired: retire(
				state.retired,
				chain.invites.filter((invite) => !kept.includes(invite)),
			),
		};
	}

	private mint(): {
		stored: StoredInvite;
		secret: Omit<ServerInvite, 'chainId'>;
	} {
		const pair = generateKeyPairSync('ed25519');
		const { x, d } = pair.privateKey.export({ format: 'jwk' });
		const inviteId = `invite-${token()}`;
		const expiresAt = this.now() + INVITE_LIFETIME_MS;
		return {
			stored: { inviteId, publicKey: x!, expiresAt },
			secret: { inviteId, privateKey: d!, expiresAt },
		};
	}

	/** Nothing is granted unless it was saved. */
	private commit(next: ServerInviteState): void {
		this.save(next);
		this.state = next;
		this.notify(this.changeListeners);
	}

	/** Trust is withdrawn even when saving fails. */
	private finish(next: ServerInviteState): void {
		this.state = next;
		this.notify(this.endedListeners);
		this.withdraw(next);
	}

	private withdraw(next: ServerInviteState): void {
		this.state = next;
		this.notify(this.changeListeners);
		this.unsaved = true;
		this.save(next);
	}

	private save(state: ServerInviteState): void {
		this.persist(state);
		this.unsaved = false;
	}

	private notify(listeners: ReadonlySet<() => void>): void {
		for (const listener of [...listeners]) {
			try {
				listener();
			} catch {
				// An observer never undoes or masks a change of trust.
			}
		}
	}
}

/** Refuse anything but a complete state this server could have written. */
export function parseServerInviteState(value: unknown): ServerInviteState {
	// A state saved before consent existed loads with every invite ended.
	const early = (value as { version?: unknown } | null)?.version === 1;
	const input = (
		early
			? {
					...(value as object),
					version: 2,
					access: { choice: 'undecided' },
					requests: [],
				}
			: value
	) as ServerInviteState;
	if (
		typeof input !== 'object' ||
		input === null ||
		input.version !== 2 ||
		!Array.isArray(input.requests) ||
		input.requests.length > MAX_ACCOUNT_ACCESS_REQUESTS ||
		!Array.isArray(input.chains) ||
		!Array.isArray(input.retired) ||
		!Array.isArray(input.joined) ||
		typeof input.endedByRevocation !== 'boolean' ||
		input.chains.length > MAX_INVITE_CHAINS ||
		input.retired.length > MAX_RETIRED ||
		input.joined.length > MAX_JOINED
	)
		throw invalid();
	const seen = new Set<string>();
	const invite = (entry: StoredInvite): StoredInvite => {
		if (
			!isServerInviteId(entry?.inviteId) ||
			seen.has(entry.inviteId) ||
			!/^[A-Za-z0-9_-]{43}$/u.test(entry.publicKey) ||
			!timestamp(entry.expiresAt)
		)
			throw invalid();
		seen.add(entry.inviteId);
		return {
			inviteId: entry.inviteId,
			publicKey: entry.publicKey,
			expiresAt: entry.expiresAt,
		};
	};
	const parsed: ServerInviteState = {
		version: 2,
		access: parseAccess(input.access),
		requests: input.requests.map((request) => {
			if (
				!isDigest(request?.proofDigest) ||
				typeof request.deviceName !== 'string' ||
				request.deviceName.length > 128 ||
				typeof request.deviceId !== 'string' ||
				!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(request.deviceId) ||
				!timestamp(request.requestedAt)
			)
				throw invalid();
			return {
				proofDigest: request.proofDigest,
				deviceName: request.deviceName,
				requestedAt: request.requestedAt,
				deviceId: request.deviceId,
			};
		}),
		chains: input.chains.map((chain) => {
			if (
				!isServerInviteChainId(chain?.chainId) ||
				seen.has(chain.chainId) ||
				!Array.isArray(chain.invites) ||
				chain.invites.length > MAX_LIVE_INVITES_PER_CHAIN ||
				!timestamp(chain.usedAt)
			)
				throw invalid();
			seen.add(chain.chainId);
			return {
				chainId: chain.chainId,
				invites: chain.invites.map(invite),
				usedAt: chain.usedAt,
			};
		}),
		retired: input.retired.map(invite),
		joined: input.joined.map((notice) => {
			if (
				typeof notice?.deviceId !== 'string' ||
				!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(notice.deviceId) ||
				typeof notice.deviceName !== 'string' ||
				notice.deviceName.length > 128 ||
				!timestamp(notice.joinedAt)
			)
				throw invalid();
			return {
				deviceId: notice.deviceId,
				deviceName: notice.deviceName,
				joinedAt: notice.joinedAt,
			};
		}),
		endedByRevocation: input.endedByRevocation,
	};
	if (!early) {
		// Chains exist only under consent; anything else was not written here.
		if (parsed.access.choice !== 'allowed' && parsed.chains.length > 0)
			throw invalid();
		return parsed;
	}
	return {
		...parsed,
		chains: [],
		retired: retire(
			parsed.retired,
			parsed.chains.flatMap((chain) => chain.invites),
		),
	};
}

function parseAccess(value: ServerAccountAccess): ServerAccountAccess {
	if (value?.choice === 'undecided' || value?.choice === 'declined')
		return { choice: value.choice };
	if (value?.choice === 'allowed' && isDigest(value.proofDigest))
		return { choice: 'allowed', proofDigest: value.proofDigest };
	throw invalid();
}

function retire(
	retired: readonly StoredInvite[],
	more: readonly StoredInvite[],
): readonly StoredInvite[] {
	return [...retired, ...more].slice(-MAX_RETIRED);
}

function token(): string {
	return randomBytes(16).toString('base64url');
}

function timestamp(value: unknown): boolean {
	return Number.isSafeInteger(value) && (value as number) >= 0;
}

function digest(proof: string): string {
	return createHash('sha256').update(proof).digest('base64url');
}

function isDigest(value: unknown): value is string {
	return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/u.test(value);
}

function same(left: string, right: string): boolean {
	const a = Buffer.from(left);
	const b = Buffer.from(right);
	return a.length === b.length && timingSafeEqual(a, b);
}

function consentRequired(): ServerInviteError {
	return new ServerInviteError(
		'consent-required',
		'This server allows manual pairing only.',
	);
}

function invalid(): TypeError {
	return new TypeError('saved server invites are invalid');
}
