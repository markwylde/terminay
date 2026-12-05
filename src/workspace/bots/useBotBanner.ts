/**
 * A bot's banner as React state, followed live (bot-banner). It runs its own
 * events loop beside Chat's, so Chat is unchanged by it.
 */

import { BotMessagesClient } from '@terminay/client-core';
import type { BotBannerState } from '@terminay/protocol';
import { useEffect, useMemo, useState } from 'react';
import { followBotBanner } from './botBannerModel';
import type { ServerBots } from './useServerBots';

export function useBotBanner(
	server: Pick<ServerBots, 'transport'>,
	botId: string,
): Readonly<{ client: BotMessagesClient; state: BotBannerState | undefined }> {
	const client = useMemo(
		() => new BotMessagesClient(server.transport as never),
		[server.transport],
	);
	const [state, setState] = useState<BotBannerState>();
	useEffect(() => {
		setState(undefined);
		return followBotBanner(client, botId, {
			state: setState,
			// The banner already shown stays until a read succeeds (rule 44).
			error: () => {},
		});
	}, [client, botId]);
	return { client, state };
}
