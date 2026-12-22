/**
 * Server invites (ADR-0230): a single-use key pair a server mints, which
 * admits one new device in place of a match code. The server, the browser
 * session shell and Desktop share these payloads, so they live here and are
 * covered by fixed vectors.
 */
import { pemToDer } from './pairingApproval.js';

export const INVITE_JOIN_LABEL = 'terminay remote v1 invite join' as const;
export const INVITE_ENROLMENT_LABEL =
	'terminay remote v1 invite enrolment' as const;
export const INVITE_REFUSAL_LABEL =
	'terminay remote v1 invite refusal' as const;
export const INVITE_LIFETIME_MS = 30 * 24 * 60 * 60_000;
/** Desktop replaces an invite with less time left than this. */
export const INVITE_REFRESH_BEFORE_MS = 20 * 24 * 60 * 60_000;

const INVITE_ID = /^invite-[A-Za-z0-9_-]{22}$/u;
const CHAIN_ID = /^chain-[A-Za-z0-9_-]{22}$/u;
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const TICKET = /^[A-Za-z0-9_-]{16,512}$/u;
const PKCS8_ED25519_PREFIX = Uint8Array.of(
	0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04,
	0x22, 0x04, 0x20,
);

export type ServerInvite = Readonly<{
	inviteId: string;
	/** The 32-byte Ed25519 seed, base64url. */
	privateKey: string;
	chainId: string;
	expiresAt: number;
}>;

/** What an enrolled device gives back: everything else about the server is
 * already known to whoever handed it the invite. */
export type ServerInviteSuccessor = Readonly<
	Pick<ServerInvite, 'inviteId' | 'privateKey' | 'expiresAt'>
>;

export type InvitedEnrolmentResponse = Readonly<{
	deviceId: string;
	deviceName: string;
	ticket: string;
	successor: ServerInviteSuccessor;
}>;

export function isServerInviteId(value: unknown): value is string {
	return typeof value === 'string' && INVITE_ID.test(value);
}

export function isServerInviteChainId(value: unknown): value is string {
	return typeof value === 'string' && CHAIN_ID.test(value);
}

export function parseServerInviteSuccessor(
	value: unknown,
	now = Date.now(),
): ServerInviteSuccessor {
	const input = closed(value, ['inviteId', 'privateKey', 'expiresAt']);
	return Object.freeze({
		inviteId: inviteId(input.inviteId),
		privateKey: key(input.privateKey),
		expiresAt: expiry(input.expiresAt, now),
	});
}

export function parseServerInvite(
	value: unknown,
	now = Date.now(),
): ServerInvite {
	const input = closed(value, [
		'inviteId',
		'privateKey',
		'chainId',
		'expiresAt',
	]);
	if (!isServerInviteChainId(input.chainId)) throw invalid();
	return Object.freeze({
		inviteId: inviteId(input.inviteId),
		privateKey: key(input.privateKey),
		chainId: input.chainId,
		expiresAt: expiry(input.expiresAt, now),
	});
}

export function parseInvitedEnrolmentResponse(
	value: unknown,
	now = Date.now(),
): InvitedEnrolmentResponse {
	const input = closed(value, ['deviceId', 'deviceName', 'ticket', 'successor']);
	if (
		typeof input.deviceId !== 'string' ||
		!SESSION_ID.test(input.deviceId) ||
		typeof input.deviceName !== 'string' ||
		input.deviceName.trim().length === 0 ||
		input.deviceName.length > 128 ||
		typeof input.ticket !== 'string' ||
		!TICKET.test(input.ticket)
	)
		throw invalid();
	return Object.freeze({
		deviceId: input.deviceId,
		deviceName: input.deviceName,
		ticket: input.ticket,
		successor: parseServerInviteSuccessor(input.successor, now),
	});
}

/** Bytes a device signs with the invite key to join the server's session. */
export function inviteJoinPayload(
	input: Readonly<{ sessionId: string; inviteId: string; clientNonce: string }>,
): Uint8Array<ArrayBuffer> {
	return joinPayload(INVITE_JOIN_LABEL, input);
}

/** Bytes a server signs with its host key to refuse one particular join. */
export function inviteRefusalPayload(
	input: Readonly<{ sessionId: string; inviteId: string; clientNonce: string }>,
): Uint8Array<ArrayBuffer> {
	return joinPayload(INVITE_REFUSAL_LABEL, input);
}

/** Bytes a device signs with the invite key to enrol its own new key on the
 * peer whose host key it has already verified. */
export async function inviteEnrolmentPayload(
	input: Readonly<{
		inviteId: string;
		clientNonce: string;
		serverId: string;
		hostPublicKey: string;
		devicePublicKeyPem: string;
	}>,
): Promise<Uint8Array<ArrayBuffer>> {
	inviteId(input.inviteId);
	key(input.clientNonce);
	key(input.hostPublicKey);
	if (!SESSION_ID.test(input.serverId)) throw invalid();
	const digest = new Uint8Array(
		await crypto.subtle.digest(
			'SHA-256',
			Uint8Array.from(pemToDer(input.devicePublicKeyPem)).buffer,
		),
	);
	return new TextEncoder().encode(
		[
			INVITE_ENROLMENT_LABEL,
			input.inviteId,
			input.clientNonce,
			input.serverId,
			input.hostPublicKey,
			encode(digest),
		].join('\n'),
	);
}

/** Sign as the holder of an invite. */
export async function signWithInvite(
	privateKey: string,
	payload: Uint8Array<ArrayBuffer>,
): Promise<string> {
	const seed = decode(key(privateKey), 32);
	const pkcs8 = new Uint8Array(PKCS8_ED25519_PREFIX.length + seed.length);
	pkcs8.set(PKCS8_ED25519_PREFIX);
	pkcs8.set(seed, PKCS8_ED25519_PREFIX.length);
	const signer = await crypto.subtle.importKey(
		'pkcs8',
		pkcs8.buffer,
		'Ed25519',
		false,
		['sign'],
	);
	seed.fill(0);
	pkcs8.fill(0);
	return encode(
		new Uint8Array(await crypto.subtle.sign('Ed25519', signer, payload)),
	);
}

/** True only for a signature by exactly this Ed25519 public key. */
export async function verifyInviteSignature(
	publicKey: string,
	payload: Uint8Array<ArrayBuffer>,
	signature: unknown,
): Promise<boolean> {
	try {
		if (typeof signature !== 'string') return false;
		const verifier = await crypto.subtle.importKey(
			'raw',
			decode(publicKey, 32).buffer,
			'Ed25519',
			false,
			['verify'],
		);
		return await crypto.subtle.verify(
			'Ed25519',
			verifier,
			decode(signature, 64).buffer,
			payload,
		);
	} catch {
		return false;
	}
}

function joinPayload(
	label: string,
	input: Readonly<{ sessionId: string; inviteId: string; clientNonce: string }>,
): Uint8Array<ArrayBuffer> {
	if (!SESSION_ID.test(input.sessionId)) throw invalid();
	inviteId(input.inviteId);
	key(input.clientNonce);
	return new TextEncoder().encode(
		`${label}\n${input.sessionId}\n${input.inviteId}\n${input.clientNonce}`,
	);
}

function closed(
	value: unknown,
	fields: readonly string[],
): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw invalid();
	const keys = Object.keys(value);
	if (
		keys.length !== fields.length ||
		keys.some((name) => !fields.includes(name))
	)
		throw invalid();
	return value as Record<string, unknown>;
}

function inviteId(value: unknown): string {
	if (!isServerInviteId(value)) throw invalid();
	return value;
}

function key(value: unknown): string {
	if (typeof value !== 'string') throw invalid();
	decode(value, 32);
	return value;
}

function expiry(value: unknown, now: number): number {
	// A small allowance for a server clock that runs ahead of this one.
	if (
		!Number.isSafeInteger(value) ||
		(value as number) <= 0 ||
		(value as number) > now + INVITE_LIFETIME_MS + 24 * 60 * 60_000
	)
		throw invalid();
	return value as number;
}

function decode(value: string, bytes: number): Uint8Array<ArrayBuffer> {
	if (!/^[A-Za-z0-9_-]+$/u.test(value)) throw invalid();
	const decoded = Uint8Array.from(
		atob(value.replaceAll('-', '+').replaceAll('_', '/')),
		(character) => character.charCodeAt(0),
	);
	if (decoded.length !== bytes || encode(decoded) !== value) throw invalid();
	return decoded;
}

function encode(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary)
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/u, '');
}

function invalid(): TypeError {
	return new TypeError('Server invite is invalid.');
}
