import { TerminayClientFacade } from '@terminay/client-core';
import { CardPart } from '@terminay/design-system';
import { type JsonValue, SERVER_DIAGNOSTICS_OPERATIONS } from '@terminay/protocol';
import { useEffect, useState } from 'react';

type Client = ConstructorParameters<typeof TerminayClientFacade>[0];

/** The selected server's diagnostics folder, or undefined while it is unknown
 * or the server offers no diagnostics. */
export function useServerDiagnosticsFolder(client: Client | undefined): string | undefined {
	const [answer, setAnswer] = useState<{ client: Client; folder: string }>();
	useEffect(() => {
		if (client === undefined) return;
		let stopped = false;
		void new TerminayClientFacade(client)
			.query<JsonValue>(SERVER_DIAGNOSTICS_OPERATIONS.status)
			.then((status) => {
				const folder = (status as { folder?: unknown } | null)?.folder;
				if (!stopped && typeof folder === 'string') setAnswer({ client, folder });
			})
			// An older server has no such page.
			.catch(() => undefined);
		return () => {
			stopped = true;
		};
	}, [client]);
	return answer !== undefined && answer.client === client ? answer.folder : undefined;
}

export function ServerDiagnosticsNote({ folder }: Readonly<{ folder: string }>) {
	return <CardPart help={`This server writes its records to ${folder}`} />;
}
