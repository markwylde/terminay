/**
 * The host's optional account, as a window may use it (ADR-0230).
 *
 * The host holds every secret and does every request. This names actions and
 * reads display state: whether someone is signed in, which servers are
 * synced, and why one is not.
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
	setSync(profileId: string, enabled: boolean): Promise<void>;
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
		setSync: (profileId: string, enabled: boolean) =>
			act({ type: 'account.sync-set', profileId, enabled }),
		deleteRecords: () => act({ type: 'account.records-delete' }),
	});
}
