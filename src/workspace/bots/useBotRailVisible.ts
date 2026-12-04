/**
 * Whether a bot tab's Chat shows its context rail: one choice on the device,
 * shared by every bot tab.
 */

import { useCallback, useEffect, useState } from 'react';
import {
	BOT_RAIL_VISIBLE_STORAGE_KEY,
	parseBotRailVisible,
	recallBotRailVisible,
	rememberBotRailVisible,
} from '../localViewState';

/** Every reader in this window, told when one of them changes the choice. */
const readers = new Set<(visible: boolean) => void>();
/**
 * The last choice made in this window, so a tab opened later agrees with the
 * open ones even when the device could not store it.
 */
let chosen: boolean | undefined;

/**
 * The device's choice and the setter that changes it. Every bot tab in this
 * window takes a change at once; another window on the device is followed
 * through the `storage` event, which only ever reads: following never writes
 * back.
 */
export function useBotRailVisible(): readonly [
	boolean,
	(visible: boolean) => void,
] {
	const [visible, setVisible] = useState(() => chosen ?? recallBotRailVisible());

	useEffect(() => {
		const follow = (event: StorageEvent) => {
			// A cleared storage has no key: it is back to showing the rail.
			if (event.key !== null && event.key !== BOT_RAIL_VISIBLE_STORAGE_KEY)
				return;
			const next = parseBotRailVisible(event.newValue);
			chosen = next;
			setVisible(next);
		};
		readers.add(setVisible);
		globalThis.addEventListener?.('storage', follow);
		return () => {
			readers.delete(setVisible);
			globalThis.removeEventListener?.('storage', follow);
		};
	}, []);

	const choose = useCallback((next: boolean) => {
		chosen = next;
		rememberBotRailVisible(next);
		for (const reader of readers) reader(next);
	}, []);

	return [visible, choose] as const;
}
