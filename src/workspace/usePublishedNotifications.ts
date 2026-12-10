/**
 * The notifications the window's server has published, or `undefined` when
 * that server does not publish them and the window falls back to reading
 * terminal activity itself.
 */

import type {
	NotificationClient,
	NotificationSnapshot,
} from '@terminay/client-core';
import { useEffect, useState } from 'react';

export function usePublishedNotifications(
	client: NotificationClient | undefined,
): NotificationSnapshot | undefined {
	// The snapshot is kept with the client it was read from. When the window
	// changes server the client changes in the same render, and the previous
	// server's list must not be read as the new one's for even one render.
	const [read, setRead] = useState(() => ({
		client,
		snapshot: client?.store.snapshot,
	}));
	useEffect(() => {
		// A reconnect replaces the client behind the same server, so the
		// projection is re-read from the new one rather than carried over.
		setRead({ client, snapshot: client?.store.snapshot });
		if (client === undefined) return;
		return client.store.subscribe((next) =>
			setRead({ client, snapshot: next }),
		);
	}, [client]);
	return read.client === client ? read.snapshot : client?.store.snapshot;
}
