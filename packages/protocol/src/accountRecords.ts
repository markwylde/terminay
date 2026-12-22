/**
 * Synced server records (ADR-0230). A record is encrypted on the device under
 * a key derived from the account key, so the store that keeps it can neither
 * read nor alter it. The hosted manager carries its own copy of this format;
 * the fixed vectors keep the two equal.
 */
import { type HostedEndpoints, sessionIdFromOrigin } from './hostedEndpoints.js';
import {
	isServerInviteChainId,
	parseServerInviteSuccessor,
	type ServerInvite,
} from './serverInvites.js';

export const ACCOUNT_RECORD_VERSION = 1 as const;
const PLAINTEXT_BYTES = 2048;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
/** Every stored record is exactly this long before base64url. */
export const ACCOUNT_RECORD_BYTES =
	1 + NONCE_BYTES + PLAINTEXT_BYTES + TAG_BYTES;
export const ACCOUNT_RECORD_NAME_MAX = 80;

const RECORD_ID = /^[A-Za-z0-9_-]{43}$/u;
const SERVER_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const KEY_32 = /^[A-Za-z0-9_-]{43}$/u;

export type SyncedServerRecord = Readonly<{
	serverId: string;
	sessionOrigin: string;
	hostPublicKey: string;
	displayName: string;
	invite: ServerInvite;
}>;

export type AccountKeys = Readonly<{
	subject: string;
	record: CryptoKey;
	id: CryptoKey;
	/** Tells a changed account key apart without revealing it. */
	checkValue: string;
}>;

export async function deriveAccountKeys(
	accountKey: Uint8Array,
	subject: string,
): Promise<AccountKeys> {
	if (accountKey.byteLength !== 32) throw invalid('Account key');
	if (typeof subject !== 'string' || !subject || subject.length > 256)
		throw invalid('Account subject');
	const material = await crypto.subtle.importKey(
		'raw',
		Uint8Array.from(accountKey).buffer,
		'HKDF',
		false,
		['deriveKey', 'deriveBits'],
	);
	const from = (use: string) => ({
		name: 'HKDF',
		hash: 'SHA-256',
		salt: new Uint8Array(0),
		info: utf8(`terminay account v1 ${use}`),
	});
	const [record, id, check] = await Promise.all([
		crypto.subtle.deriveKey(
			from('record'),
			material,
			{ name: 'AES-GCM', length: 256 },
			false,
			['encrypt', 'decrypt'],
		),
		crypto.subtle.deriveKey(
			from('record id'),
			material,
			{ name: 'HMAC', hash: 'SHA-256', length: 256 },
			false,
			['sign'],
		),
		crypto.subtle.deriveBits(from('check'), material, 256),
	]);
	return Object.freeze({
		subject,
		record,
		id,
		checkValue: encode(new Uint8Array(check)),
	});
}

export async function accountRecordId(
	keys: AccountKeys,
	serverId: string,
): Promise<string> {
	if (!SERVER_ID.test(serverId)) throw invalid('Server id');
	return encode(
		new Uint8Array(await crypto.subtle.sign('HMAC', keys.id, utf8(serverId))),
	);
}

export async function sealAccountRecord(
	keys: AccountKeys,
	record: SyncedServerRecord,
): Promise<Readonly<{ id: string; ciphertext: string }>> {
	const id = await accountRecordId(keys, record.serverId);
	const json = utf8(
		JSON.stringify({
			serverId: record.serverId,
			sessionOrigin: record.sessionOrigin,
			hostPublicKey: record.hostPublicKey,
			displayName: boundedName(record.displayName),
			inviteId: record.invite.inviteId,
			invitePrivateKey: record.invite.privateKey,
			chainId: record.invite.chainId,
			expiresAt: record.invite.expiresAt,
		}),
	);
	if (json.length > PLAINTEXT_BYTES - 2) throw invalid('Synced record');
	const plaintext = new Uint8Array(PLAINTEXT_BYTES);
	plaintext[0] = json.length >> 8;
	plaintext[1] = json.length & 0xff;
	plaintext.set(json, 2);
	const sealed = new Uint8Array(ACCOUNT_RECORD_BYTES);
	sealed[0] = ACCOUNT_RECORD_VERSION;
	const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
	sealed.set(nonce, 1);
	sealed.set(
		new Uint8Array(
			await crypto.subtle.encrypt(
				{ name: 'AES-GCM', iv: nonce, additionalData: context(keys, id) },
				keys.record,
				plaintext,
			),
		),
		1 + NONCE_BYTES,
	);
	return Object.freeze({ id, ciphertext: encode(sealed) });
}

/**
 * Open a record the store returned. Throws unless it was sealed under this
 * account key, for this subject, under this id, and names a server this
 * client's own Session Server template could have produced.
 */
export async function openAccountRecord(
	keys: AccountKeys,
	stored: Readonly<{ id: string; ciphertext: string }>,
	endpoints: HostedEndpoints,
	now = Date.now(),
): Promise<SyncedServerRecord> {
	if (!RECORD_ID.test(stored.id)) throw invalid('Synced record');
	const sealed = decode(stored.ciphertext);
	if (
		sealed.length !== ACCOUNT_RECORD_BYTES ||
		sealed[0] !== ACCOUNT_RECORD_VERSION
	)
		throw invalid('Synced record');
	const plaintext = new Uint8Array(
		await crypto.subtle.decrypt(
			{
				name: 'AES-GCM',
				iv: sealed.slice(1, 1 + NONCE_BYTES),
				additionalData: context(keys, stored.id),
			},
			keys.record,
			sealed.slice(1 + NONCE_BYTES),
		),
	);
	const length = (plaintext[0]! << 8) | plaintext[1]!;
	if (length > PLAINTEXT_BYTES - 2) throw invalid('Synced record');
	const value = JSON.parse(
		new TextDecoder('utf-8', { fatal: true }).decode(
			plaintext.subarray(2, 2 + length),
		),
	) as Record<string, unknown>;
	const fields = [
		'serverId',
		'sessionOrigin',
		'hostPublicKey',
		'displayName',
		'inviteId',
		'invitePrivateKey',
		'chainId',
		'expiresAt',
	];
	if (
		typeof value !== 'object' ||
		value === null ||
		Object.keys(value).length !== fields.length ||
		Object.keys(value).some((name) => !fields.includes(name)) ||
		typeof value.serverId !== 'string' ||
		typeof value.sessionOrigin !== 'string' ||
		typeof value.hostPublicKey !== 'string' ||
		!KEY_32.test(value.hostPublicKey) ||
		typeof value.displayName !== 'string' ||
		!isServerInviteChainId(value.chainId) ||
		(await accountRecordId(keys, value.serverId)) !== stored.id ||
		!exactSessionOrigin(value.sessionOrigin, endpoints)
	)
		throw invalid('Synced record');
	return Object.freeze({
		serverId: value.serverId,
		sessionOrigin: value.sessionOrigin,
		hostPublicKey: value.hostPublicKey,
		displayName: boundedName(value.displayName),
		invite: Object.freeze({
			...parseServerInviteSuccessor(
				{
					inviteId: value.inviteId,
					privateKey: value.invitePrivateKey,
					expiresAt: value.expiresAt,
				},
				now,
			),
			chainId: value.chainId,
		}),
	});
}

/** Whether this client's configured Session Server could serve the origin.
 * Deliberately not the looser matcher that also admits loopback. */
export function exactSessionOrigin(
	origin: string,
	endpoints: HostedEndpoints,
): boolean {
	try {
		return (
			new URL(origin).origin === origin &&
			sessionIdFromOrigin(endpoints, origin) !== undefined
		);
	} catch {
		return false;
	}
}

function context(keys: AccountKeys, id: string): Uint8Array<ArrayBuffer> {
	return utf8(`${ACCOUNT_RECORD_VERSION}|${keys.subject}|${id}`);
}

function boundedName(value: string): string {
	const name = [...value]
		.filter((character) => {
			const code = character.codePointAt(0)!;
			return code >= 0x20 && code !== 0x7f;
		})
		.slice(0, ACCOUNT_RECORD_NAME_MAX)
		.join('')
		.trim();
	return name || 'Terminay Server';
}

function utf8(value: string): Uint8Array<ArrayBuffer> {
	return new TextEncoder().encode(value);
}

function decode(value: string): Uint8Array<ArrayBuffer> {
	if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(value))
		throw invalid('Synced record');
	return Uint8Array.from(
		atob(value.replaceAll('-', '+').replaceAll('_', '/')),
		(character) => character.charCodeAt(0),
	);
}

function encode(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary)
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/u, '');
}

function invalid(what: string): TypeError {
	return new TypeError(`${what} is invalid.`);
}
