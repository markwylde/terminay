import type { ConnectionMilestone } from '../connectionMilestones';
import type { DiagnosticEventInput } from './core';

/** Where one connection of the embedded server got to, as metadata only. */
export type LocalConnectionObservation = Readonly<{
	stage: 'accepted' | 'hello-received' | 'opened' | 'closed';
	/** Numbers the connections one authority accepted, from 1. */
	connection: number;
	/** The window's own connection, or one attached beside it. */
	lane: 'primary' | 'attached';
	webContentsId?: number;
	/** On `accepted`: whether the window's previous connection was still live. */
	replaced?: boolean;
}>;

/** Report one accepted connection's stages in order. `closed` is final. */
export function observeLocalConnection(
	identity: Pick<
		LocalConnectionObservation,
		'connection' | 'lane' | 'webContentsId'
	>,
	report: ((observation: LocalConnectionObservation) => void) | undefined,
): (stage: LocalConnectionObservation['stage'], replaced?: boolean) => void {
	let closed = false;
	return (stage, replaced) => {
		if (closed) return;
		closed = stage === 'closed';
		try {
			report?.({
				stage,
				...identity,
				...(replaced === undefined ? {} : { replaced }),
			});
		} catch {
			// An observer cannot affect the connection it observes.
		}
	};
}

export function localConnectionEvent(
	observation: LocalConnectionObservation,
): DiagnosticEventInput {
	const { stage, ...fields } = observation;
	return {
		component: 'local-server',
		event: `local-server.connection.${stage}`,
		fields,
		severity: 'info',
		source: 'local-server-connection',
	};
}

export function windowConnectionEvent(
	milestone: ConnectionMilestone,
	webContentsId: number,
): DiagnosticEventInput {
	return {
		component: 'renderer',
		event: `renderer.connection.${milestone}`,
		fields: { webContentsId },
		severity: milestone === 'attempt-failed' ? 'warning' : 'info',
		source: 'window-connection',
	};
}
