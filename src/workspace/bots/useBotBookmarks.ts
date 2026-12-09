import {
	BotBookmarksClient,
	type TerminayClientFacade,
} from '@terminay/client-core';
import { useEffect, useRef, useState } from 'react';
import type { BookmarkConnection } from './bookmarksModel';
import type { ServerBots } from './useServerBots';
import { refusalText } from './useServerBots';

/**
 * The bookmarks of every connection that keeps them (bot-bookmarks). Each
 * connection's list is read once, then again whenever the server says its
 * bookmarks changed or the connection resyncs; never by polling (ADR-0028).
 * One read is in flight per connection, with one more queued behind it.
 */
export function useBotBookmarks(
	servers: ReadonlyMap<string, ServerBots>,
): ReadonlyMap<string, BookmarkConnection> {
	const [state, setState] = useState<ReadonlyMap<string, BookmarkConnection>>(
		() => new Map(),
	);
	const watched = useRef(
		new Map<string, { transport: TerminayClientFacade; stop: () => void }>(),
	);
	useEffect(() => {
		const publish = (serverId: string, next: BookmarkConnection | undefined) =>
			setState((previous) => {
				const map = new Map(previous);
				if (next === undefined) map.delete(serverId);
				else map.set(serverId, next);
				return map;
			});
		const wanted = new Set<string>();
		for (const server of servers.values()) {
			if (!server.bookmarksSupported) continue;
			wanted.add(server.serverId);
			const existing = watched.current.get(server.serverId);
			if (existing?.transport === server.transport) continue;
			existing?.stop();
			const client = new BotBookmarksClient(server.transport as never);
			let live = true,
				busy = false,
				again = false,
				items: BookmarkConnection['items'] = [];
			const read = async () => {
				if (busy) {
					again = true;
					return;
				}
				busy = true;
				try {
					do {
						again = false;
						try {
							const list = await client.list();
							if (!live) return;
							items = list.items;
							publish(server.serverId, {
								status: 'ready',
								items,
								truncated: list.truncated,
							});
						} catch (cause) {
							if (!live) return;
							publish(server.serverId, {
								status: 'unavailable',
								items,
								error: refusalText(cause),
							});
						}
					} while (again && live);
				} finally {
					busy = false;
				}
			};
			publish(server.serverId, { status: 'loading', items });
			const unwatch = client.watch(() => void read());
			void read();
			watched.current.set(server.serverId, {
				transport: server.transport,
				stop: () => {
					live = false;
					unwatch();
				},
			});
		}
		for (const [serverId, entry] of watched.current) {
			if (wanted.has(serverId)) continue;
			entry.stop();
			watched.current.delete(serverId);
			publish(serverId, undefined);
		}
	}, [servers]);
	useEffect(() => {
		const owned = watched.current;
		return () => {
			for (const entry of owned.values()) entry.stop();
			owned.clear();
		};
	}, []);
	return state;
}

/**
 * One bot's bookmarks, read for that bot alone so the cross-bot list's cap
 * never hides any (a bot keeps at most 500). Read again whenever the server
 * says this bot's bookmarks changed, or on a resync. Undefined when the
 * server keeps no bookmarks.
 */
export function useBotBookmarkList(
	server: ServerBots | undefined,
	botId: string,
): BookmarkConnection | undefined {
	const transport = server?.bookmarksSupported ? server.transport : undefined;
	const [state, setState] = useState<{
		transport: unknown;
		botId: string;
		value: BookmarkConnection;
	}>();
	useEffect(() => {
		if (transport === undefined) return;
		const client = new BotBookmarksClient(transport as never);
		let live = true,
			busy = false,
			again = false,
			items: BookmarkConnection['items'] = [];
		const publish = (value: BookmarkConnection) =>
			setState({ transport, botId, value });
		const read = async () => {
			if (busy) {
				again = true;
				return;
			}
			busy = true;
			try {
				do {
					again = false;
					try {
						const list = await client.list(botId);
						if (!live) return;
						items = list.items;
						publish({ status: 'ready', items, truncated: list.truncated });
					} catch (cause) {
						if (!live) return;
						publish({ status: 'unavailable', items, error: refusalText(cause) });
					}
				} while (again && live);
			} finally {
				busy = false;
			}
		};
		const unwatch = client.watch((changed) => {
			if (changed === undefined || changed === botId) void read();
		});
		void read();
		return () => {
			live = false;
			unwatch();
		};
	}, [transport, botId]);
	if (transport === undefined) return undefined;
	return state?.transport === transport && state.botId === botId
		? state.value
		: { status: 'loading', items: [] };
}
