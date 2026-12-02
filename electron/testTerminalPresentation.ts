import type {
	TerminalOperationRegistry,
	TerminalService,
} from '../packages/server-core/src/terminalService/index';

/**
 * E2E-only stand-in for another device. Nothing in a single Desktop run can
 * give a terminal a second live attachment from another client, so a test
 * uses this to have one take the terminal's presentation lease and later let
 * it go. The panel hears both as the same presentation events a real phone
 * or browser taking control would cause.
 */
export interface TestTerminalPresentation {
	/** Another device takes control of this terminal. */
	takeOver(sessionId: string): void;
	/** That device lets go, leaving the terminal with no holder. */
	release(sessionId: string): void;
}

const OTHER_DEVICE = {
	clientId: 'e2e-other-device',
	attachmentId: 'e2e-other-device-attachment',
} as const;

/** Install only under TERMINAY_TEST. */
export function installTestTerminalPresentation(
	service: TerminalService,
	operations: TerminalOperationRegistry,
): TestTerminalPresentation {
	const identity = (sessionId: string) => {
		const session = service.getSession(sessionId);
		if (session === undefined)
			throw new Error(`No terminal session ${sessionId}.`);
		return { projectId: session.projectId, sessionId };
	};
	return {
		takeOver: (sessionId) =>
			operations.changePresentationForTest(
				identity(sessionId),
				'takeover',
				OTHER_DEVICE,
			),
		release: (sessionId) =>
			operations.changePresentationForTest(
				identity(sessionId),
				'release',
				OTHER_DEVICE,
			),
	};
}
