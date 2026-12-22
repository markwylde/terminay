import { generateKeyPairSync, randomBytes } from 'node:crypto';
import {
	INVITE_LIFETIME_MS,
	INVITE_REFRESH_BEFORE_MS,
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

export interface ServerInviteState {
	readonly version: 1;
	readonly chains: readonly StoredChain[];
	/** Invites that no longer enrol. Kept so a holder can be told so. */
	readonly retired: readonly StoredInvite[];
	readonly joined: readonly InvitedDeviceNotice[];
	/** Why no chain is live, when a removed device is the reason. */
	readonly endedByRevocation: boolean;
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

export const EMPTY_SERVER_INVITE_STATE: ServerInviteState = Object.freeze({
	version: 1,
	chains: Object.freeze([]),
	retired: Object.freeze([]),
	joined: Object.freeze([]),
	endedByRevocation: false,
});

export class ServerInviteError extends Error {
	readonly code: 'invite-unavailable' | 'chain-ended' | 'forbidden';
	constructor(code: ServerInviteError['code'], message: string) {
		super(message);
		this.name = 'ServerInviteError';
		this.code = code;
	}
}

/**
 * The server's own record of who it has invited (ADR-0230). It belongs to the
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

	/** Start a chain. After a device was removed only a person's request may:
	 * that device could still be signed in and would follow the new invite. */
	start(options: Readonly<{ again?: boolean }> = {}): ServerInvite {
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
	refresh(chainId: string): ServerInvite {
		const chain = this.liveChain(chainId);
		const minted = this.mint();
		this.commit(this.withMinted(this.state, chain, minted.stored));
		return { ...minted.secret, chainId };
	}

	/** Whether a chain still holds this invite with plenty of time left, so a
	 * client that keeps it stored need not replace it. */
	holds(chainId: string, inviteId: string): boolean {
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
					state: invite.expiresAt > this.now() ? 'live' : 'refused',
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
		if (joined.length === this.state.joined.length) {
			if (this.unsaved) this.save(this.state);
			return;
		}
		this.withdraw({ ...this.state, joined });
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
	const input = value as ServerInviteState;
	if (
		typeof input !== 'object' ||
		input === null ||
		input.version !== 1 ||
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
	return {
		version: 1,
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

function invalid(): TypeError {
	return new TypeError('saved server invites are invalid');
}
