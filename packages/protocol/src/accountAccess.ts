/**
 * Account access consent (ADR-0238). A server mints invites only for the one
 * account its owner allowed, which a client names with an opaque per-server
 * proof. The server, Desktop and the hosted manager share this contract
 * (docs/contracts/account-access.md); fixed vectors keep them equal.
 */
import type { AccountKeys } from './accountRecords.js';

export const ACCOUNT_ACCESS_VERSION = 1 as const;
export const ACCOUNT_ACCESS_ENABLE_PATH = '/api/account-access/enable' as const;
export const ACCOUNT_ACCESS_STATUS_PATH = '/api/account-access/status' as const;
export const ACCOUNT_ACCESS_PROOF_LABEL =
	'terminay account v1 server access' as const;

/** What a server answers about the account a request proves. */
export type AccountAccess = 'allowed' | 'other-account' | 'manual-only';

export type AccountAccessStatus = Readonly<{
	version: typeof ACCOUNT_ACCESS_VERSION;
	access: AccountAccess;
	/** Only sent on an explicit capability query for an undecided server. */
	canEnable?: true;
}>;

const SERVER_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const HOST_KEY = /^[A-Za-z0-9_-]{43}$/u;
const PROOF = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u;
const CODE = /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/u;

/**
 * What a client shows one server to say which account it holds. It is keyed
 * with the record-id key, which every client already keeps unexportable, under
 * a message no record id can be: a server id has no newline. A server id is
 * not unique, so the pinned host key is bound too, and a server that merely
 * claims the same id learns nothing it can replay.
 */
export async function accountServerProof(
	keys: AccountKeys,
	server: Readonly<{ serverId: string; hostPublicKey: string }>,
): Promise<string> {
	const { serverId, hostPublicKey } = server;
	if (!SERVER_ID.test(serverId) || !HOST_KEY.test(hostPublicKey))
		throw new TypeError('Server identity is invalid.');
	const signed = await crypto.subtle.sign(
		'HMAC',
		keys.id,
		new TextEncoder().encode(
			`${ACCOUNT_ACCESS_PROOF_LABEL}\n${serverId}\n${hostPublicKey}`,
		),
	);
	return encode(new Uint8Array(signed));
}

export function isAccountProof(value: unknown): value is string {
	return typeof value === 'string' && PROOF.test(value);
}

export function isAccountAccessCode(value: unknown): value is string {
	return typeof value === 'string' && CODE.test(value);
}

/** The code an administrator compares: the first 64 bits of the proof's
 * SHA-256, which is all a server keeps of it. */
export function accountAccessCode(proofDigest: string): string {
	const binary = atob(proofDigest.replaceAll('-', '+').replaceAll('_', '/'));
	const hex = Array.from(binary.slice(0, 8), (character) =>
		character.charCodeAt(0).toString(16).padStart(2, '0'),
	).join('');
	return hex.toUpperCase().match(/.{4}/gu)!.join('-');
}

export function parseAccountAccessStatus(value: unknown): AccountAccessStatus {
	const input = value as AccountAccessStatus | null;
	if (
		typeof input !== 'object' ||
		input === null ||
		!Object.hasOwn(input, 'version') ||
		!Object.hasOwn(input, 'access') ||
		Object.keys(input).length !== (Object.hasOwn(input, 'canEnable') ? 3 : 2) ||
		('canEnable' in input &&
			(!Object.hasOwn(input, 'canEnable') ||
				input.canEnable !== true ||
				input.access !== 'manual-only')) ||
		input.version !== ACCOUNT_ACCESS_VERSION ||
		(input.access !== 'allowed' &&
			input.access !== 'other-account' &&
			input.access !== 'manual-only')
	)
		throw new TypeError('Account access status is invalid.');
	return Object.freeze({
		version: input.version,
		access: input.access,
		...(input.canEnable === true ? { canEnable: true as const } : {}),
	});
}

function encode(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary)
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/u, '');
}
