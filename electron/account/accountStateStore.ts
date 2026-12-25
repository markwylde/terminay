import { lstatSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import {
	isAccountAccessCode,
	isServerInviteChainId,
} from '@terminay/protocol';
import {
	loadSecretStateSync,
	writeFileDurablySync,
} from '../../packages/server-core/src/durableFile.ts';
import type { ProtectedValueCodec } from '../remote/deviceCredentialStore';

/** What this device last knew of one of its servers in the account. */
export type SyncedServerEntry = Readonly<{
	serverId: string;
	/** Absent while its record holds no invite. */
	chainId?: string;
	/** The name last agreed with the account, which tells who renamed it. */
	name?: string;
	/** When this device first had it there. An older deletion is a replay. */
	addedAt?: number;
	/** Absent until it is written under the current account key. */
	recordId?: string;
	/** What an earlier key wrote, until the current one has replaced it. */
	earlierRecordId?: string;
	/** `device-removed`: in the account, and no new device may join.
	 * `removed`: out of the account, and not added again by itself. */
	ended?: 'device-removed' | 'removed';
	/** What the server last answered about this account (ADR-0237). */
	access?: 'allowed' | 'manual-only' | 'other-account' | 'unsupported';
	/** What its administrator compares, once asked. */
	code?: string;
}>;

export type AccountSession = Readonly<{
	appServer: string;
	issuer: string;
	clientId: string;
	subject: string;
	displayName: string;
	/** The 32-byte account key, base64url. */
	accountKey: string;
	checkValue: string;
	/** Absent once the provider stops honouring it. */
	refreshToken?: string;
}>;

/**
 * Everything Desktop keeps for an account (ADR-0230). It exists on disk only
 * as one record the operating system encrypts. Signing out removes `session`;
 * what stays holds no key: enough to notice a changed account key and to end
 * chains that were promised to end.
 */
export type AccountState = Readonly<{
	version: 1;
	session?: AccountSession;
	/** The account and key this device last accepted. */
	known?: Readonly<{
		appServer: string;
		issuer: string;
		subject: string;
		checkValue: string;
	}>;
	servers: readonly SyncedServerEntry[];
	/** Servers forgotten here whose deletion is still to be written. */
	removals: readonly Readonly<{
		serverId: string;
		deletedAt: number;
		chainId?: string;
	}>[];
	/** Chains to end when their server is next reached. */
	pendingEnds: readonly Readonly<{ serverId: string; chainId: string }>[];
}>;

export const EMPTY_ACCOUNT_STATE: AccountState = Object.freeze({
	version: 1,
	servers: Object.freeze([]),
	removals: Object.freeze([]),
	pendingEnds: Object.freeze([]),
});

export const ACCOUNT_STATE_FILE = 'account-sync.v1.json';
const MAX_ENTRIES = 256;
const KEY_32 = /^[A-Za-z0-9_-]{43}$/u;
const SERVER_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

export class AccountStorageUnavailableError extends Error {
	constructor() {
		super(
			'This computer has no protected storage for passwords and keys, so Terminay cannot sign in here. Nothing was stored.',
		);
		this.name = 'AccountStorageUnavailableError';
	}
}

export class AccountStateStore {
	constructor(
		private readonly options: Readonly<{
			file: string;
			codec: ProtectedValueCodec;
		}>,
	) {}

	assertAvailable(): void {
		const { codec } = this.options;
		if (!codec.isAvailable() || codec.backend?.() === 'basic_text')
			throw new AccountStorageUnavailableError();
	}

	/** Throws while the record is there but the operating system will not decrypt
	 * it, as with a locked keyring: that is not an empty account. A record that
	 * decrypts to nonsense is one, and the user signs in again. */
	load(): AccountState {
		this.refuseSymbolicLink();
		const envelope = loadSecretStateSync<{ schema: 1; encrypted: string }>(
			this.options.file,
			'account-sync',
			{
				validate: (value) => {
					const input = value as { schema?: unknown; encrypted?: unknown };
					return input?.schema === 1 &&
						typeof input.encrypted === 'string' &&
						/^[A-Za-z0-9+/=]+$/u.test(input.encrypted)
						? { schema: 1, encrypted: input.encrypted }
						: undefined;
				},
			},
		);
		if (envelope === undefined) return EMPTY_ACCOUNT_STATE;
		this.assertAvailable();
		const record = this.options.codec.decrypt(
			Buffer.from(envelope.encrypted, 'base64'),
		);
		try {
			return parseAccountState(JSON.parse(record));
		} catch {
			return EMPTY_ACCOUNT_STATE;
		}
	}

	save(state: AccountState): void {
		this.assertAvailable();
		this.refuseSymbolicLink();
		mkdirSync(path.dirname(this.options.file), {
			recursive: true,
			mode: 0o700,
		});
		writeFileDurablySync(
			this.options.file,
			JSON.stringify({
				schema: 1,
				encrypted: this.options.codec
					.encrypt(JSON.stringify(parseAccountState(state)))
					.toString('base64'),
			}),
			{ mode: 0o600 },
		);
	}

	clear(): void {
		rmSync(this.options.file, { force: true });
	}

	private refuseSymbolicLink(): void {
		if (
			lstatSync(this.options.file, { throwIfNoEntry: false })?.isSymbolicLink()
		)
			throw new Error('The protected account record is unsafe.');
	}
}

export function parseAccountState(value: unknown): AccountState {
	const input = closed(
		value,
		['version', 'servers', 'pendingEnds'],
		['session', 'known', 'removals'],
	);
	if (input.version !== 1) throw invalid();
	return Object.freeze({
		version: 1,
		...(input.session === undefined
			? {}
			: { session: parseSession(input.session) }),
		...(input.known === undefined ? {} : { known: parseKnown(input.known) }),
		servers: list(input.servers, (entry) => {
			const server = closed(
				entry,
				['serverId'],
				[
					'chainId',
					'name',
					'addedAt',
					'recordId',
					'earlierRecordId',
					'ended',
					'access',
					'code',
				],
			);
			const { access, code } = server;
			if (
				access !== undefined &&
				access !== 'allowed' &&
				access !== 'manual-only' &&
				access !== 'other-account' &&
				access !== 'unsupported'
			)
				throw invalid();
			if (code !== undefined && !isAccountAccessCode(code)) throw invalid();
			// Written by a version that let the user turn a server off by hand.
			const ended = server.ended === 'turned-off' ? undefined : server.ended;
			if (
				ended !== undefined &&
				ended !== 'device-removed' &&
				ended !== 'removed'
			)
				throw invalid();
			return Object.freeze({
				serverId: serverIdentity(server.serverId),
				...(server.chainId === undefined
					? {}
					: { chainId: chainIdentity(server.chainId) }),
				...(server.name === undefined ? {} : { name: text(server.name, 320) }),
				...(server.addedAt === undefined
					? {}
					: { addedAt: time(server.addedAt) }),
				...(server.recordId === undefined
					? {}
					: { recordId: key(server.recordId) }),
				...(server.earlierRecordId === undefined
					? {}
					: { earlierRecordId: key(server.earlierRecordId) }),
				...(ended === undefined ? {} : { ended }),
				...(access === undefined ? {} : { access }),
				...(code === undefined ? {} : { code }),
			});
		}),
		removals: list(input.removals ?? [], (entry) => {
			const removal = closed(entry, ['serverId', 'deletedAt'], ['chainId']);
			return Object.freeze({
				serverId: serverIdentity(removal.serverId),
				deletedAt: time(removal.deletedAt),
				...(removal.chainId === undefined
					? {}
					: { chainId: chainIdentity(removal.chainId) }),
			});
		}),
		pendingEnds: list(input.pendingEnds, (entry) =>
			Object.freeze(chain(closed(entry, ['serverId', 'chainId']))),
		),
	});
}

function parseSession(value: unknown): AccountSession {
	const input = closed(
		value,
		[
			'appServer',
			'issuer',
			'clientId',
			'subject',
			'displayName',
			'accountKey',
			'checkValue',
		],
		['refreshToken'],
	);
	return Object.freeze({
		appServer: text(input.appServer, 2048),
		issuer: text(input.issuer, 2048),
		clientId: text(input.clientId, 128),
		subject: text(input.subject, 256),
		displayName: text(input.displayName, 128),
		accountKey: key(input.accountKey),
		checkValue: key(input.checkValue),
		...(input.refreshToken === undefined
			? {}
			: { refreshToken: text(input.refreshToken, 8192) }),
	});
}

function parseKnown(value: unknown): NonNullable<AccountState['known']> {
	const input = closed(value, ['appServer', 'issuer', 'subject', 'checkValue']);
	return Object.freeze({
		appServer: text(input.appServer, 2048),
		issuer: text(input.issuer, 2048),
		subject: text(input.subject, 256),
		checkValue: key(input.checkValue),
	});
}

function chain(input: Record<string, unknown>) {
	return {
		serverId: serverIdentity(input.serverId),
		chainId: chainIdentity(input.chainId),
	};
}

function serverIdentity(value: unknown): string {
	if (typeof value !== 'string' || !SERVER_ID.test(value)) throw invalid();
	return value;
}

function chainIdentity(value: unknown): string {
	if (!isServerInviteChainId(value)) throw invalid();
	return value;
}

function time(value: unknown): number {
	if (!Number.isSafeInteger(value) || (value as number) < 0) throw invalid();
	return value as number;
}

function closed(
	value: unknown,
	required: readonly string[],
	optional: readonly string[] = [],
): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw invalid();
	const input = value as Record<string, unknown>;
	if (
		required.some((name) => input[name] === undefined) ||
		Object.keys(input).some(
			(name) => !required.includes(name) && !optional.includes(name),
		)
	)
		throw invalid();
	return input;
}

function list<T>(value: unknown, parse: (entry: unknown) => T): readonly T[] {
	if (!Array.isArray(value) || value.length > MAX_ENTRIES) throw invalid();
	return Object.freeze(value.map(parse));
}

function text(value: unknown, max: number): string {
	if (typeof value !== 'string' || value.length === 0 || value.length > max)
		throw invalid();
	return value;
}

function key(value: unknown): string {
	if (typeof value !== 'string' || !KEY_32.test(value)) throw invalid();
	return value;
}

function invalid(): TypeError {
	return new TypeError('The protected account record is invalid.');
}
