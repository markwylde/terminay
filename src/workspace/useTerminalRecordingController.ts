import { useCallback } from 'react';
import type {
	TerminalRecordingStartMetadata,
	TerminalRecordingState,
} from '../types/terminay';

type RecordingClient = {
	reveal: (recordingId: string) => Promise<unknown>;
	start: (
		sessionId: string,
		metadata: TerminalRecordingStartMetadata,
	) => Promise<TerminalRecordingState>;
	stop: (
		sessionId: string,
		options?: { projectId: string },
	) => Promise<TerminalRecordingState>;
};

type TerminalRecordingControllerOptions = {
	applyLegacyState: ((state: TerminalRecordingState) => void) | undefined;
	getStartMetadata: (sessionId: string) => TerminalRecordingStartMetadata;
	projectId: string;
	serverClient?: RecordingClient;
	setErrorText: (message: string | null) => void;
};

export class RecordingCapabilityUnavailableError extends Error {
	readonly code = 'unavailable';

	constructor() {
		super('The selected server recording capability is unavailable');
		this.name = 'RecordingCapabilityUnavailableError';
	}
}

export function requireRecordingClient(
	client: RecordingClient | undefined,
): RecordingClient {
	if (client === undefined) throw new RecordingCapabilityUnavailableError();
	return client;
}

export function useTerminalRecordingController({
	applyLegacyState,
	getStartMetadata,
	projectId,
	serverClient,
	setErrorText,
}: TerminalRecordingControllerOptions) {
	const startRecordingForSession = useCallback(
		async (sessionId: string) => {
			try {
				const client = requireRecordingClient(serverClient);
				const state = await client.start(
					sessionId,
					getStartMetadata(sessionId),
				);
				applyLegacyState?.(state);
				if (state.status === 'failed')
					throw new Error(state.errorMessage ?? 'Recording failed');
			} catch (error) {
				setErrorText(
					`Unable to start recording: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		},
		[applyLegacyState, getStartMetadata, serverClient, setErrorText],
	);

	const stopRecordingForSession = useCallback(
		async (sessionId: string) => {
			try {
				const client = requireRecordingClient(serverClient);
				const state = await client.stop(sessionId, { projectId });
				applyLegacyState?.(state);
				if (state.status === 'failed')
					throw new Error(state.errorMessage ?? 'Recording failed');
			} catch (error) {
				setErrorText(
					`Unable to stop recording: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		},
		[applyLegacyState, projectId, serverClient, setErrorText],
	);

	const revealRecording = useCallback(
		async (recordingId: string) => {
			try {
				await requireRecordingClient(serverClient).reveal(recordingId);
			} catch (error) {
				setErrorText(
					`Unable to reveal recording: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		},
		[serverClient, setErrorText],
	);

	return {
		revealRecording,
		startRecordingForSession,
		stopRecordingForSession,
	};
}
