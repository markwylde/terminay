/**
 * The host's optional account, as a window may use it (ADR-0230, ADR-0231).
 *
 * The host holds every secret and does every request. This names actions and
 * reads display state: whether someone is signed in, which servers are in the
 * account, and why one is not.
 */

import {
	parseTerminayHostAccountState,
	type TerminayHostAccountState,
	type TerminayHostContext,
} from '@terminay/protocol';

export type AccountHost = Readonly<{
	read(): Promise<TerminayHostAccountState>;
	subscribe(listener: (state: TerminayHostAccountState) => void): () => void;
	signIn(): Promise<void>;
	cancelSignIn(): Promise<void>;
	signOut(): Promise<void>;
	/** The host asks the user itself before it accepts another key. */
	confirmKey(): Promise<void>;
	declineKey(): Promise<void>;
	/** Add a server that is not in the account, or let new devices join one
	 * again after a device was removed from it. */
	addServer(profileId: string): Promise<void>;
	/** Let the signed-in account add devices to this computer's server. */
	allowAccess(): Promise<void>;
	/** Manual pairing only, signed in or not. */
	stopAccess(): Promise<void>;
	/** The question was closed without an answer. */
	askLater(): Promise<void>;
	/** The host asks the user itself before it deletes anything. */
	deleteRecords(): Promise<void>;
}>;

/** Undefined where the host offers no account. */
export function createHostAccount(
	context: Pick<TerminayHostContext, 'capabilities'>,
	requestAction: (action: unknown) => Promise<unknown>,
	subscribeEvent:
		| ((listener: (message: Readonly<{ event: unknown }>) => void) => () => void)
		| undefined,
): AccountHost | undefined {
	if (context.capabilities.account === undefined) return undefined;
	const act = async (action: unknown): Promise<void> => {
		await requestAction(action);
	};
	return Object.freeze({
		read: async () =>
			parseTerminayHostAccountState(
				await requestAction({ type: 'account.read' }),
			),
		subscribe: (listener: (state: TerminayHostAccountState) => void) =>
			subscribeEvent?.(({ event }) => {
				if (
					typeof event === 'object' &&
					event !== null &&
					(event as Record<string, unknown>).type === 'account.changed'
				)
					listener(
						parseTerminayHostAccountState(
							(event as Record<string, unknown>).state,
						),
					);
			}) ?? (() => undefined),
		signIn: () => act({ type: 'account.sign-in' }),
		cancelSignIn: () => act({ type: 'account.sign-in-cancel' }),
		signOut: () => act({ type: 'account.sign-out' }),
		confirmKey: () => act({ type: 'account.key-confirm' }),
		declineKey: () => act({ type: 'account.key-decline' }),
		addServer: (profileId: string) =>
			act({ type: 'account.server-add', profileId }),
		allowAccess: () => act({ type: 'account.access-allow' }),
		stopAccess: () => act({ type: 'account.access-stop' }),
		askLater: () => act({ type: 'account.access-later' }),
		deleteRecords: () => act({ type: 'account.records-delete' }),
	});
}
