/**
 * Follows the diagnostics switch of every server this window is connected to
 * (ADR-0224). A browser client reports its layout to its session server while
 * that server's switch is on; Terminay Desktop is told one boolean for them all.
 */

import { SettingsClient, TerminayClientFacade } from '@terminay/client-core';
import {
	FEATURE_CAPABILITIES,
	type JsonValue,
	SERVER_DIAGNOSTICS_OPERATIONS,
} from '@terminay/protocol';
import { useEffect, useRef, useState } from 'react';
import { reportConnectedDiagnostics } from '../host/nativeActions';
import { useConnections } from '../shared/connections/ConnectionsContext';
import { readManagerLayoutHost, startLayoutReporter } from './layoutReporter';
import { diagnosticsEnabledIn, withDiagnostics } from './serverDiagnosticsState';

export function ServerDiagnosticsBinding() {
	const { connections, primary } = useConnections();
	const [on, setOn] = useState<ReadonlySet<string>>(() => new Set());
	const followed = connections.filter(
		(connection) =>
			connection.context?.applicationClient !== undefined &&
			connection.context.serverCapabilities?.includes(
				FEATURE_CAPABILITIES.serverDiagnostics,
			) === true,
	);
	return (
		<>
			{followed.map((connection) => (
				<FollowServer
					key={connection.profileId}
					client={connection.context?.applicationClient as Client}
					onChange={(enabled) =>
						setOn((current) =>
							withDiagnostics(current, connection.profileId, enabled),
						)
					}
				/>
			))}
			<DesktopReport enabled={on.size > 0} />
			{primary !== undefined &&
			on.has(primary.profileId) &&
			primary.context?.applicationClient !== undefined &&
			window.terminayHost === undefined ? (
				<LayoutReports client={primary.context.applicationClient} />
			) : null}
		</>
	);
}

type Client = ConstructorParameters<typeof TerminayClientFacade>[0];

function FollowServer({
	client,
	onChange,
}: Readonly<{ client: Client; onChange: (enabled: boolean) => void }>) {
	const changed = useRef(onChange);
	changed.current = onChange;
	useEffect(() => {
		let stopped = false;
		let latest = 0;
		const settings = new SettingsClient(new TerminayClientFacade(client));
		const read = () => {
			latest += 1;
			const turn = latest;
			void settings
				.get<JsonValue>()
				.then((state) => {
					if (!stopped && turn === latest)
						changed.current(diagnosticsEnabledIn(state));
				})
				// A server that cannot be asked has not said yes.
				.catch(() => undefined);
		};
		const unsubscribe = settings.onChanged(read);
		read();
		return () => {
			stopped = true;
			unsubscribe();
			changed.current(false);
		};
	}, [client]);
	return null;
}

function DesktopReport({ enabled }: Readonly<{ enabled: boolean }>) {
	const told = useRef(false);
	useEffect(() => {
		if (window.terminayHost === undefined) return;
		// Off is what Desktop already assumes of a window that has said nothing.
		if (!enabled && !told.current) return;
		told.current = enabled;
		void reportConnectedDiagnostics(enabled).catch(() => undefined);
	}, [enabled]);
	return null;
}

let reportedBefore = false;

function LayoutReports({ client }: Readonly<{ client: Client }>) {
	useEffect(() => {
		const facade = new TerminayClientFacade(client);
		const manager = readManagerLayoutHost();
		const reason = reportedBefore ? 'reconnected' : 'start';
		reportedBefore = true;
		return startLayoutReporter({
			window,
			reason,
			...(manager === undefined ? {} : { manager }),
			send: (report) => {
				// Best effort: a report lost with its connection is not retried.
				void facade
					.command(
						SERVER_DIAGNOSTICS_OPERATIONS.report,
						report as unknown as JsonValue,
					)
					.catch(() => undefined);
			},
		});
	}, [client]);
	return null;
}
