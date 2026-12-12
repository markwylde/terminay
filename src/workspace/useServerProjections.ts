/**
 * One read-through projection per attached server, kept across reconnects.
 *
 * Each server's projection is run by a controller bound to its connection's
 * `applicationClient`. A reconnect hands over a new client, so the controller
 * restarts; it starts from what the last one published rather than from
 * nothing, so tabs reading the projection keep their place and their unsaved
 * state while the new connection reads (issue #1063). Between a drop and the
 * reconnect, a server that stays attached keeps its last projection on show,
 * marked as loading. A server is dropped only when it leaves the list or its
 * connection says it does not serve the feature.
 *
 * `supports` and `start` must be stable (module-level) functions: a new one
 * on each render would restart every controller.
 */

import type { TerminayClient } from '@terminay/client-core';
import { useEffect, useRef, useState } from 'react';

export type ProjectionEntry = Readonly<{
	serverId: string;
	applicationClient?: TerminayClient;
	capabilities?: readonly string[];
}>;

export type ProjectionController = Readonly<{
	applicationClient: TerminayClient;
	dispose: () => void;
}>;

export type PublishProjection<P> = (
	serverId: string,
	next: P | undefined,
) => void;

export function useServerProjections<
	E extends ProjectionEntry,
	P extends Readonly<{ status: 'loading' | 'ready' | 'error' }>,
>(
	entries: readonly E[],
	supports: (capabilities: readonly string[] | undefined) => boolean,
	start: (
		entry: E & { applicationClient: TerminayClient },
		publish: PublishProjection<P>,
		previous: P | undefined,
	) => ProjectionController,
): ReadonlyMap<string, P> {
	const [projections, setProjections] = useState<ReadonlyMap<string, P>>(
		() => new Map(),
	);
	const controllers = useRef(new Map<string, ProjectionController>());
	// What was last published for each server, carried into the next controller.
	const latest = useRef(new Map<string, P>());
	const publish = useRef<PublishProjection<P>>((serverId, next) => {
		if (next === undefined) latest.current.delete(serverId);
		else latest.current.set(serverId, next);
		setProjections((previous) => {
			const map = new Map(previous);
			if (next === undefined) map.delete(serverId);
			else map.set(serverId, next);
			return map;
		});
	}).current;

	useEffect(() => {
		// One entry per server: a connected one wins over one between
		// connections, so a stale duplicate never stops a live controller.
		const byServer = new Map<string, E>();
		for (const entry of entries) {
			const held = byServer.get(entry.serverId);
			if (
				held === undefined ||
				(held.applicationClient === undefined &&
					entry.applicationClient !== undefined)
			)
				byServer.set(entry.serverId, entry);
		}
		const wanted = new Set<string>();
		for (const entry of byServer.values()) {
			const { applicationClient, serverId } = entry;
			if (applicationClient === undefined) {
				// Attached, but between connections: keep what was read on show.
				const held = latest.current.get(serverId);
				if (held === undefined) continue;
				wanted.add(serverId);
				const controller = controllers.current.get(serverId);
				if (controller !== undefined) {
					controller.dispose();
					controllers.current.delete(serverId);
				}
				if (held.status !== 'loading')
					publish(serverId, Object.freeze({ ...held, status: 'loading' }));
				continue;
			}
			if (!supports(entry.capabilities)) continue;
			wanted.add(serverId);
			const existing = controllers.current.get(serverId);
			if (existing?.applicationClient === applicationClient) continue;
			existing?.dispose();
			controllers.current.set(
				serverId,
				start(
					{ ...entry, applicationClient },
					publish,
					latest.current.get(serverId),
				),
			);
		}
		for (const [serverId, controller] of controllers.current) {
			if (wanted.has(serverId)) continue;
			controller.dispose();
			controllers.current.delete(serverId);
		}
		for (const serverId of [...latest.current.keys()])
			if (!wanted.has(serverId)) publish(serverId, undefined);
	}, [entries, publish, start, supports]);

	useEffect(() => {
		const owned = controllers.current;
		return () => {
			for (const controller of owned.values()) controller.dispose();
			owned.clear();
		};
	}, []);

	return projections;
}
