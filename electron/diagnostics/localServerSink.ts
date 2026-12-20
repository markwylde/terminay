import type { ServerDiagnosticsSink } from '../../packages/server-core/src/serverDiagnostics/service';
import type { DiagnosticEventName } from './core';
import type { DesktopDiagnostics } from './service';

/** The server's record names, as Desktop's history names them. */
const EVENT_NAMES: Readonly<Record<string, DiagnosticEventName>> = {
	'diagnostics.started': 'local-server.diagnostics.started',
	'diagnostics.stopped': 'local-server.diagnostics.stopped',
	'server.performance': 'local-server.diagnostics.performance',
	'client.connected': 'local-server.diagnostics.client-connected',
	'client.disconnected': 'local-server.diagnostics.client-disconnected',
	'client.layout': 'local-server.diagnostics.client-layout',
	'client.layout-dropped': 'local-server.diagnostics.client-layout-dropped',
};

/**
 * Local's diagnostics go into Desktop's own history, so its rotation, its 24
 * hours and Clear diagnostics cover them (ADR-0224).
 */
export function createLocalServerDiagnosticsSink(
	diagnostics: Pick<DesktopDiagnostics, 'directory' | 'record'>,
): ServerDiagnosticsSink {
	return {
		directory: diagnostics.directory,
		write(event, fields) {
			const name = EVENT_NAMES[event];
			if (name === undefined) return;
			void diagnostics
				.record({
					component: 'local-server',
					event: name,
					fields,
					severity: 'info',
					source: 'server-diagnostics',
				})
				.catch(() => undefined);
		},
	};
}
