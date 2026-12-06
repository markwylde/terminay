import type { DesktopDiagnostics } from './diagnostics/service';

export interface DesktopShutdownServices {
	readonly diagnostics: Pick<DesktopDiagnostics, 'record' | 'close'>;
	readonly mcpHost: {
		stopPersisting(): void;
		forgetSaved(): void;
		stop(): Promise<unknown> | unknown;
	} | null;
	readonly remoteExposure: {
		shutdown(): Promise<unknown> | unknown;
	} | null;
	/** The desktop host's own recording writer, finalized on quit so a cast
	 * still being written is not left unfinalized. */
	readonly recordings: {
		shutdown(): Promise<unknown> | unknown;
	} | null;
	readonly terminalAuthority: {
		endAllTerminalSessions(): Promise<void>;
		shutdown(): Promise<unknown> | unknown;
	} | null;
	/** Whether the person chose **Quit and End Terminals**. */
	readonly endTerminals: boolean;
	/** Releases process hooks and logs that must close last, whatever happened. */
	readonly closeLast: () => Promise<void>;
}

/**
 * The desktop's graceful shutdown: stops the local server and its MCP endpoint,
 * ending every terminal first when the person chose to.
 *
 * Every step is attempted even if an earlier one failed, and every stop
 * finishes before diagnostics close. Each failure is recorded; the first is
 * rethrown once everything has run, so the shutdown is never reported clean.
 */
export async function runDesktopShutdown(
	services: DesktopShutdownServices,
): Promise<void> {
	const { diagnostics, mcpHost, remoteExposure, terminalAuthority } = services;
	const failures: unknown[] = [];
	const attempt = async (step: () => unknown): Promise<void> => {
		try {
			await step();
		} catch (error) {
			failures.push(error);
		}
	};
	await attempt(() =>
		diagnostics.record(
			{
				component: 'local-server',
				event: 'local-server.stopping',
				severity: 'info',
				source: 'local-server',
			},
			{ channel: 'lifecycle' },
		),
	);
	// Stopping the endpoint revokes every capability. Terminals that are
	// being kept must still hold theirs when the next process starts, so
	// the saved copy stops following before that happens.
	await attempt(() => mcpHost?.stopPersisting());
	if (services.endTerminals) {
		await attempt(() => terminalAuthority?.endAllTerminalSessions());
		// The person chose to end terminals: their capabilities must not
		// outlive the quit, even if a terminal failed to end.
		await attempt(() => mcpHost?.forgetSaved());
	}
	const stops = await Promise.allSettled([
		(async () => mcpHost?.stop())(),
		(async () => remoteExposure?.shutdown())(),
		(async () => terminalAuthority?.shutdown())(),
	]);
	for (const stop of stops) {
		if (stop.status === 'rejected') failures.push(stop.reason);
	}
	// Terminals and the other services have stopped, so any exit events that
	// finalize a recording have fired. A recording still being written was cut
	// short: finalize it as interrupted and flush its tail before the quit.
	await attempt(() => services.recordings?.shutdown());
	// Recording is itself attempted, so one failure cannot hide the others.
	const recorded = [...failures].flatMap((error) =>
		error instanceof AggregateError ? error.errors : [error],
	);
	for (const error of recorded) {
		try {
			await diagnostics.record(
				{
					component: 'local-server',
					event: 'local-server.failed',
					message: error,
					severity: 'error',
					source: 'local-server',
				},
				{ channel: 'lifecycle' },
			);
		} catch {
			/* the diagnostics log is closing; the failure is still rethrown */
		}
	}
	if (failures.length === 0) {
		await attempt(() =>
			diagnostics.record(
				{
					component: 'local-server',
					event: 'local-server.stopped',
					severity: 'info',
					source: 'local-server',
				},
				{ channel: 'lifecycle' },
			),
		);
	}
	// Logs and process hooks close last, after every stop has finished.
	await attempt(() => services.closeLast());
	await attempt(() => diagnostics.close({ clean: failures.length === 0 }));
	if (failures.length > 0) throw failures[0];
}

/**
 * What must still happen when graceful shutdown is abandoned at its deadline.
 * When the person chose to end terminals, the MCP capabilities saved for them
 * are forgotten now, even if ending the terminals is still pending: they must
 * not be restored on the next start.
 */
export function abandonDesktopShutdown(
	services: Pick<DesktopShutdownServices, 'endTerminals' | 'mcpHost'>,
): void {
	if (!services.endTerminals || services.mcpHost === null) return;
	// The hang may have come before persisting stopped; a capability change
	// during teardown must not write the saved copy back.
	services.mcpHost.stopPersisting();
	services.mcpHost.forgetSaved();
}
