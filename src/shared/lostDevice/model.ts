/**
 * What the lost-device checklist knows about each server, and how it is learnt.
 *
 * A server alone decides who it trusts, so every answer here is that server's
 * own. Nothing is stored or logged: device and server identities live only as
 * long as the checklist is open.
 */

import type { RemoteAccessStatus } from '../../types/terminay';

/** Where Puzed lists where an account is signed in, and ends those sessions. */
export const PUZED_SESSIONS_URL = 'https://auth.puzed.com/security';

/** Long enough for a hosted handshake, short enough that a dead server is said
 * to be dead while the user is still watching. */
export const SERVER_WAIT_MS = 60_000;

export type KnownServer = Readonly<{
	id: string;
	label: string;
	/** The server this window shows. */
	current: boolean;
	/** The server running on this computer. */
	local: boolean;
	/** In the account and never opened here: opening it would enrol this device. */
	synced: boolean;
}>;

/** One server's remote access operations, for one read or one revocation. */
export type ServerManagement = Readonly<{
	status(): Promise<RemoteAccessStatus>;
	revokeDevice(deviceId: string): Promise<RemoteAccessStatus>;
	close(): Promise<void>;
}>;

export type ServerAccess = Readonly<{
	open(server: KnownServer): Promise<ServerManagement>;
	/** Give up on an open that has not answered. */
	abandon(server: KnownServer): void;
}>;

export type Failure =
	| 'offline'
	| 'unavailable'
	| 'permission-denied'
	| 'failed';

export type ListedDevice = Readonly<{
	deviceId: string;
	name: string;
	addedAt: string;
	lastSeenAt: string | null;
	/** Joined through sync and nobody has answered for it. */
	joined: boolean;
	thisDevice: boolean;
}>;

export type ServerReading =
	| Readonly<{ state: 'read'; devices: readonly ListedDevice[] }>
	| Readonly<{ state: Failure; reason?: 'synced' | 'no-lane' }>;

export type Revocation =
	| Readonly<{ state: 'revoked'; devices: readonly ListedDevice[] }>
	| Readonly<{ state: Failure; reason?: 'no-lane' }>;

/** Thrown by a host that has no way to reach a server from this window. */
export class NoServerLaneError extends Error {
	constructor() {
		super('This window cannot reach that server.');
		this.name = 'NoServerLaneError';
	}
}

/** The window's server first, then every other server this client has saved. */
export function knownServers(
	profiles: readonly Readonly<{
		id: string;
		label: string;
		serverId?: string;
		isLocal?: boolean;
		synced?: boolean;
	}>[],
	current:
		| Readonly<{ profileId: string; label: string; serverId?: string }>
		| undefined,
): readonly KnownServer[] {
	const own = profiles.find(
		(profile) =>
			profile.id === current?.profileId ||
			(current?.serverId !== undefined &&
				profile.serverId === current.serverId),
	);
	const others = profiles
		.filter(
			(profile) => profile.id !== own?.id && profile.id !== current?.profileId,
		)
		.map((profile) => ({
			id: profile.id,
			label: profile.label,
			current: false,
			local: profile.isLocal === true,
			synced: profile.synced === true,
		}));
	if (current === undefined) return others;
	return [
		{
			id: current.profileId,
			label: own?.label ?? current.label,
			current: true,
			local: own?.isLocal === true,
			synced: false,
		},
		...others,
	];
}

/** Newest first, so a recent join is at the top. */
export function listedDevices(
	status: RemoteAccessStatus,
): readonly ListedDevice[] {
	const joined = new Set(status.joinedDevices.map((device) => device.deviceId));
	return status.pairedDevices
		.map((device) => ({
			deviceId: device.deviceId,
			name: device.name,
			addedAt: device.addedAt,
			lastSeenAt: device.lastSeenAt,
			joined: joined.has(device.deviceId),
			thisDevice: device.thisDevice === true,
		}))
		.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

/** Enough of an identity to tell two devices with one name apart. */
export function shortDeviceId(deviceId: string): string {
	return deviceId.slice(-6);
}

/** What a failure to reach or ask a server means to the user. */
export function classifyFailure(cause: unknown): Failure {
	const codes = new Set<string>();
	const messages: string[] = [];
	for (
		let current = cause, depth = 0;
		current !== null && typeof current === 'object' && depth < 5;
		current = (current as { cause?: unknown }).cause, depth += 1
	) {
		const { code, message } = current as {
			code?: unknown;
			message?: unknown;
		};
		if (typeof code === 'string') codes.add(code);
		if (typeof message === 'string') messages.push(message);
	}
	const said = messages.join(' ');
	if (
		codes.has('forbidden') ||
		codes.has('unauthorized') ||
		codes.has('pairing-required') ||
		/paired again|pair(?:ing)? (?:this device )?again|re-?pair|no paired device|device is (?:revoked|not registered|not trusted)/iu.test(
			said,
		)
	)
		return 'permission-denied';
	if (
		codes.has('window-limit') ||
		/as many windows|window[- ]limit/iu.test(said) ||
		codes.has('unavailable') ||
		codes.has('unsupported') ||
		codes.has('incompatible') ||
		/incompatible|unknown (?:operation|command|query)|no longer available/iu.test(
			said,
		)
	)
		return 'unavailable';
	if (codes.has('internal') || codes.has('validation')) return 'failed';
	return 'offline';
}

/** How many servers are spoken to at once. */
const AT_ONCE = 4;
let working = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
	if (working >= AT_ONCE)
		await new Promise<void>((resolve) => waiting.push(resolve));
	else working += 1;
	try {
		return await work();
	} finally {
		const next = waiting.shift();
		if (next === undefined) working -= 1;
		else next();
	}
}

/** Run one bounded piece of work on a server, and always let go of it. */
async function withServer<T>(
	access: ServerAccess,
	server: KnownServer,
	waitMs: number,
	work: (management: ServerManagement) => Promise<T>,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let abandoned = false;
	const run = async () => {
		const management = await access.open(server);
		try {
			// Nobody is waiting any more, so nothing more is asked of it.
			if (abandoned) throw new Error('The server did not answer in time.');
			return await work(management);
		} finally {
			await management.close().catch(() => undefined);
		}
	};
	try {
		return await Promise.race([
			run(),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => {
					abandoned = true;
					access.abandon(server);
					reject(new Error('The server did not answer in time.'));
				}, waitMs);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

export async function readServer(
	access: ServerAccess,
	server: KnownServer,
	waitMs = SERVER_WAIT_MS,
): Promise<ServerReading> {
	if (server.synced) return { state: 'unavailable', reason: 'synced' };
	try {
		const status = await inTurn(() =>
			withServer(access, server, waitMs, (management) => management.status()),
		);
		return { state: 'read', devices: listedDevices(status) };
	} catch (cause) {
		return cause instanceof NoServerLaneError
			? { state: 'unavailable', reason: 'no-lane' }
			: { state: classifyFailure(cause) };
	}
}

/**
 * The server's existing revocation, on one server. It is sent even when the
 * device is no longer listed: a revocation the server could not save is taken
 * off the list and still has to be sent again.
 */
export async function revokeOnServer(
	access: ServerAccess,
	server: KnownServer,
	deviceId: string,
	waitMs = SERVER_WAIT_MS,
): Promise<Revocation> {
	try {
		const status = await inTurn(() =>
			withServer(access, server, waitMs, (management) =>
				management.revokeDevice(deviceId),
			),
		);
		const devices = listedDevices(status);
		return devices.some((device) => device.deviceId === deviceId)
			? { state: 'failed' }
			: { state: 'revoked', devices };
	} catch (cause) {
		return cause instanceof NoServerLaneError
			? { state: 'unavailable', reason: 'no-lane' }
			: { state: classifyFailure(cause) };
	}
}
