/**
 * Where attached connections come from.
 *
 * Hosts are protocol-blind. They own every credential and every transport and
 * hand this bundle one opaque byte endpoint per connection through the
 * versioned `connections` host capability. Nothing in here decodes a frame or
 * knows a device key; it asks the host to open a profile and wraps whatever
 * byte channel comes back.
 *
 * Two hosts implement it. Desktop main answers `connections.attach` with a
 * connection id whose bytes flow on its byte bridge. A browser session's
 * manager answers through the framed-host schema with a `MessagePort`. A host
 * that offers neither supports the primary connection only, which is the state
 * every host is in until its side of this change lands.
 */

import type {
	ByteTransport,
	TerminayHostConnectionStatus,
	TerminayHostContext,
	TerminayWorkspaceComposition,
} from '@terminay/protocol';
import {
	acquireDesktopAttachedTransport,
	type DesktopByteBridge,
} from '../../web/desktopByteTransport';
import type { SessionTransportHost } from '../../web/sessionTransportHost';
import { type AccountHost, createHostAccount } from './hostAccount';

/** One remembered profile, as the connections control shows it. Both hosts
 * project the same sanitized fields: no origin, credential, or workspace
 * value crosses into the bundle. */
export type ConnectionProfileSummary = Readonly<{
	id: string;
	label: string;
	status: TerminayHostConnectionStatus;
	isLocal?: boolean;
	serverId?: string;
	/** True while this window already holds a connection to the profile. */
	attached?: boolean;
	/** Known through account sync; opening it pairs this device. */
	synced?: boolean;
}>;

export type AttachedTransport = Readonly<{
	transport: ByteTransport;
	label: string;
	origin?: string;
	/** The host's own idea of which server this profile reaches, when it has
	 * one. The hello is still what decides; this only labels the wait. */
	serverId?: string;
}>;

/** What the workspace needs from a host to run more than one connection. */
export interface WorkspaceConnectionHost {
	/** False when this host has no `connections` capability: the window runs
	 * its primary connection and the connections control offers no attaching. */
	readonly supportsAttach: boolean;
	/** True where this window runs the host's own bundle, which may hold a
	 * second server's lane long enough to manage its devices (ADR-0237). */
	readonly supportsServerManagement?: boolean;
	listProfiles(): Promise<readonly ConnectionProfileSummary[]>;
	attach(profileId: string): Promise<AttachedTransport>;
	detach(profileId: string): Promise<void>;
	readComposition(): Promise<TerminayWorkspaceComposition | undefined>;
	writeComposition(composition: TerminayWorkspaceComposition): Promise<void>;
	subscribeProfiles?(
		listener: (profiles: readonly ConnectionProfileSummary[]) => void,
	): () => void;
	/** Present only where the host owns a remembered list this bundle may
	 * change. Rename is display metadata; forget removes this device's
	 * credential and metadata and revokes nothing on the server. */
	renameProfile?(profileId: string, label: string): Promise<void>;
	forgetProfile?(profileId: string): Promise<void>;
	/** The profile this window is showing, where the host says. */
	readonly currentProfileId?: string;
	/** Present where the host can show another remembered server in this
	 * window, or open one in a window of its own. The host does the work: this
	 * names a profile and nothing else. */
	selectProfile?(profileId: string): Promise<void>;
	openProfileWindow?(profileId: string): Promise<void>;
	/** Optional sign-in and sync, where the host offers it. */
	readonly account?: AccountHost;
	/** Present in a window that may not use the account but can ask the host
	 * to open its page in one that may. */
	openAccountPage?(): Promise<void>;
}

export const NO_ATTACHED_CONNECTIONS: WorkspaceConnectionHost = Object.freeze({
	supportsAttach: false,
	listProfiles: async () => Object.freeze([]),
	attach: async () => {
		throw new Error('This host cannot attach a second server.');
	},
	detach: async () => undefined,
	readComposition: async () => undefined,
	writeComposition: async () => undefined,
});

type HostActionRequester = Readonly<{
	requestAction(
		action: unknown,
		options?: Readonly<{ userGesture?: boolean }>,
	): Promise<unknown>;
	subscribeEvent?(
		listener: (message: Readonly<{ event: unknown }>) => void,
	): () => void;
}>;

/**
 * Desktop.
 *
 * Main answers `connections.attach` with a connection id, and the preload's
 * byte bridge turns that id into its own channel. The primary endpoint is
 * untouched, so a failing attached server cannot disturb the window's own
 * connection.
 */
export function createDesktopConnectionHost(
	context: TerminayHostContext,
	host: HostActionRequester,
	bytes: DesktopByteBridge | undefined,
): WorkspaceConnectionHost {
	const supportsAttach =
		context.capabilities.connections !== undefined &&
		bytes !== undefined &&
		bytes.version >= 2 &&
		typeof bytes.openConnection === 'function';
	const requestAction = async (action: unknown): Promise<unknown> =>
		host.requestAction(
			{
				bridgeVersion: context.hostBridgeVersion,
				profileId: context.profileId,
				schemaVersion: context.schemaVersion,
				serverId: context.serverId,
				sourceId: context.sourceId,
				userGesture: true,
				windowId: context.windowId,
				action,
			},
			{ userGesture: true },
		);
	// The bootstrap context lists the profiles remembered when the document
	// loaded. A server paired since then is known only from a later listing.
	let listedProfiles = readProfiles(context.profiles) ?? Object.freeze([]);
	const account = createHostAccount(
		context,
		requestAction,
		typeof host.subscribeEvent === 'function'
			? (listener) => host.subscribeEvent!(listener)
			: undefined,
	);
	const connectionHost: WorkspaceConnectionHost = {
		supportsAttach,
		supportsServerManagement: supportsAttach,
		...(account === undefined ? {} : { account }),
		...(account !== undefined || context.capabilities.accountPage === undefined
			? {}
			: {
					openAccountPage: async () => {
						await requestAction({ type: 'account-page.open' });
					},
				}),
		listProfiles: async () => {
			if (!supportsAttach) return listedProfiles;
			const result = await requestAction({ type: 'connections.list' }).catch(
				() => undefined,
			);
			listedProfiles = readProfiles(result) ?? listedProfiles;
			return listedProfiles;
		},
		attach: async (profileId) => {
			const attachment = readAttachment(
				await requestAction({ type: 'connections.attach', profileId }),
			);
			if (attachment === undefined)
				throw new Error('The host did not open a connection for that profile.');
			const transport = await acquireDesktopAttachedTransport(
				bytes,
				attachment.connectionId,
			);
			const profile = listedProfiles.find((entry) => entry.id === profileId);
			return Object.freeze({
				transport,
				label: profile?.label ?? profileId,
				...(attachment.serverId === undefined
					? {}
					: { serverId: attachment.serverId }),
			});
		},
		detach: async (profileId) => {
			if (!supportsAttach) return;
			await requestAction({ type: 'connections.detach', profileId }).catch(
				() => undefined,
			);
		},
		currentProfileId: context.profileId,
		...(supportsAttach
			? {
					selectProfile: async (profileId: string) => {
						await requestAction({ type: 'connections.select', profileId });
					},
					openProfileWindow: async (profileId: string) => {
						await requestAction({
							type: 'connections.open-window',
							profileId,
						});
					},
					renameProfile: async (profileId: string, label: string) => {
						await requestAction({
							type: 'connections.rename',
							profileId,
							label,
						});
					},
					forgetProfile: async (profileId: string) => {
						await requestAction({ type: 'connections.forget', profileId });
					},
					// The host says when its remembered set or a status changes, so
					// a server paired or forgotten in another window shows up here.
					subscribeProfiles: (
						listener: (profiles: readonly ConnectionProfileSummary[]) => void,
					) => {
						if (typeof host.subscribeEvent !== 'function')
							return () => undefined;
						return host.subscribeEvent((message) => {
							const event = message.event;
							if (
								typeof event !== 'object' ||
								event === null ||
								(event as Record<string, unknown>).type !==
									'connections.changed'
							)
								return;
							const profiles = readProfiles(event);
							if (profiles === undefined) return;
							listedProfiles = profiles;
							listener(profiles);
						});
					},
				}
			: {}),
		// A window shows one server, so there is no set of other servers to
		// restore into it.
		readComposition: async () => undefined,
		writeComposition: async (composition) => {
			if (!supportsAttach) return;
			await requestAction({
				type: 'connections.composition.write',
				composition,
			}).catch(() => undefined);
		},
	};
	return Object.freeze(connectionHost);
}

/** A browser session. The manager holds every origin's credential and opens
 * the attached transport itself, so no server's code is on another server's
 * credential path. */
export function createBrowserConnectionHost(
	host: SessionTransportHost,
): WorkspaceConnectionHost {
	const supportsAttach = typeof host.connectAttached === 'function';
	const connectionHost: WorkspaceConnectionHost = {
		supportsAttach,
		listProfiles: async () =>
			readProfiles(await host.listConnections?.().catch(() => undefined)) ??
			Object.freeze([]),
		attach: async (profileId) => {
			if (host.connectAttached === undefined)
				throw new Error('This browser session cannot attach a second server.');
			const opened = await host.connectAttached(profileId);
			return Object.freeze({
				transport: opened.transport,
				label: profileId,
				serverId: opened.serverId,
			});
		},
		detach: async (profileId) => {
			await host.detachConnection?.(profileId).catch(() => undefined);
		},
		readComposition: async () =>
			host.readComposition === undefined
				? undefined
				: await host.readComposition().catch(() => undefined),
		writeComposition: async (composition) => {
			await host.writeComposition?.(composition).catch(() => undefined);
		},
		...(host.subscribeConnections === undefined
			? {}
			: {
					subscribeProfiles: (listener) =>
						host.subscribeConnections!((profiles) => {
							listener(readProfiles(profiles) ?? Object.freeze([]));
						}),
				}),
	};
	return Object.freeze(connectionHost);
}

function readAttachment(
	value: unknown,
): Readonly<{ connectionId: string; serverId?: string }> | undefined {
	if (typeof value !== 'object' || value === null) return undefined;
	const record = value as Record<string, unknown>;
	if (typeof record.connectionId !== 'string' || record.connectionId === '')
		return undefined;
	return Object.freeze({
		connectionId: record.connectionId,
		...(typeof record.serverId === 'string'
			? { serverId: record.serverId }
			: {}),
	});
}

const CONNECTION_STATUSES: ReadonlySet<string> = new Set([
	'connected',
	'connecting',
	'offline',
	'unavailable',
	'unauthenticated',
	'incompatible',
]);

/** Both hosts answer with the same sanitized shape; anything that is not one
 * is dropped rather than half-trusted. */
function readProfiles(
	value: unknown,
): readonly ConnectionProfileSummary[] | undefined {
	const list = Array.isArray(value)
		? value
		: typeof value === 'object' && value !== null
			? (value as Record<string, unknown>).profiles
			: undefined;
	if (!Array.isArray(list)) return undefined;
	const profiles: ConnectionProfileSummary[] = [];
	for (const entry of list) {
		if (typeof entry !== 'object' || entry === null) continue;
		const record = entry as Record<string, unknown>;
		if (typeof record.id !== 'string' || typeof record.label !== 'string')
			continue;
		const status =
			typeof record.status === 'string' &&
			CONNECTION_STATUSES.has(record.status)
				? (record.status as TerminayHostConnectionStatus)
				: 'unavailable';
		profiles.push(
			Object.freeze({
				id: record.id,
				label: record.label,
				status,
				...(record.isLocal === true ? { isLocal: true } : {}),
				...(typeof record.serverId === 'string'
					? { serverId: record.serverId }
					: {}),
				...(typeof record.attached === 'boolean'
					? { attached: record.attached }
					: {}),
				...(record.synced === true ? { synced: true } : {}),
			}),
		);
	}
	return Object.freeze(profiles);
}
