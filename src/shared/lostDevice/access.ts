/**
 * How the checklist reaches a server: the window's own live client where it has
 * one, and otherwise a byte lane the host lends for one operation. The host
 * keeps every credential, and the server authorises with this device's trust.
 */

import { TerminayClient } from '@terminay/client-core';
import type { ByteTransport } from '@terminay/protocol';
import { createServerRemoteAccessClients } from '../../services/serverApplicationFeatureClients';
import {
	type KnownServer,
	NoServerLaneError,
	type ServerAccess,
	type ServerManagement,
} from './model';

/** A short-lived byte endpoint for a saved server this window does not show. */
export type ServerLane = Readonly<{
	open(profileId: string): Promise<ByteTransport>;
	close(profileId: string): Promise<void>;
}>;

/** Who last opened a lane to each profile. A lane given up on may answer late,
 * and must not close the one that replaced it. */
const holder = new Map<string, symbol>();

export function createServerAccess(
	options: Readonly<{
		/** Clients this window already holds, by profile. */
		heldClient(profileId: string): TerminayClient | undefined;
		lane?: ServerLane;
		createClient?: (transport: ByteTransport) => TerminayClient;
	}>,
): ServerAccess {
	const createClient =
		options.createClient ??
		((transport: ByteTransport) =>
			new TerminayClient({
				transport,
				clientId: `lost-device:${crypto.randomUUID()}`,
				reconnect: false,
			}));
	const operations = (client: TerminayClient) => {
		const { status } = createServerRemoteAccessClients(client);
		return {
			status: () => status.getStatus(),
			revokeDevice: (deviceId: string) => status.revokeDevice(deviceId),
		};
	};
	return {
		async open(server: KnownServer): Promise<ServerManagement> {
			const held = options.heldClient(server.id);
			if (held !== undefined)
				return { ...operations(held), close: async () => undefined };
			// The window's own server with no client is a server that is away.
			if (server.current) throw new Error('The server is not connected.');
			const { lane } = options;
			if (lane === undefined) throw new NoServerLaneError();
			const mine = Symbol();
			holder.set(server.id, mine);
			const transport = await lane.open(server.id);
			const client = createClient(transport);
			const close = async () => {
				await client.close().catch(() => undefined);
				if (holder.get(server.id) !== mine) return;
				holder.delete(server.id);
				await lane.close(server.id);
			};
			try {
				await client.connect();
			} catch (cause) {
				await close().catch(() => undefined);
				throw cause;
			}
			return { ...operations(client), close };
		},
		abandon(server: KnownServer) {
			if (!server.current && options.heldClient(server.id) === undefined)
				void options.lane?.close(server.id).catch(() => undefined);
		},
	};
}
