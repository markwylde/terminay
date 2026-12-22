import { lstatSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { isServerInviteChainId } from '@terminay/protocol';
import {
	loadSecretStateSync,
	writeFileDurablySync,
} from '../../packages/server-core/src/durableFile.ts';
import type { ProtectedValueCodec } from '../remote/deviceCredentialStore';

/** One server this device keeps synced. */
export type SyncedServerEntry = Readonly<{
	serverId: string;
	chainId: string;
	/** Absent until it is written under the current account key. */
	recordId?: string;
	/** What an earlier key wrote, until the current one has replaced it. */
	earlierRecordId?: string;
	/** Why it is off although the user turned it on. */
	ended?: 'device-removed' | 'turned-off';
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
	/** Chains to end when their server is next reached. */
	pendingEnds: readonly Readonly<{ serverId: string; chainId: string }>[];
}>;

export const EMPTY_ACCOUNT_STATE: AccountState = Object.freeze({
	version: 1,
	servers: Object.freeze([]),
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
		['session', 'known'],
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
				['serverId', 'chainId'],
				['recordId', 'earlierRecordId', 'ended'],
			);
			if (
				server.ended !== undefined &&
				server.ended !== 'device-removed' &&
				server.ended !== 'turned-off'
			)
				throw invalid();
			return Object.freeze({
				...chain(server),
				...(server.recordId === undefined
					? {}
					: { recordId: key(server.recordId) }),
				...(server.earlierRecordId === undefined
					? {}
					: { earlierRecordId: key(server.earlierRecordId) }),
				...(server.ended === undefined ? {} : { ended: server.ended }),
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
	if (
		typeof input.serverId !== 'string' ||
		!SERVER_ID.test(input.serverId) ||
		!isServerInviteChainId(input.chainId)
	)
		throw invalid();
	return { serverId: input.serverId, chainId: input.chainId };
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
