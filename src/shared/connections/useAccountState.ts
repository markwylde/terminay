import type { TerminayHostAccountState } from '@terminay/protocol';
import { useEffect, useState } from 'react';
import { friendlyPairingActionError } from '../pairingActionError';
import type { AccountHost } from './hostAccount';

/** The host's account state, and what a failed look at it said. Neither where
 * the host offers no account. */
export function useAccountState(account: AccountHost | undefined): Readonly<{
	state: TerminayHostAccountState | undefined;
	error: string | undefined;
}> {
	const [state, setState] = useState<TerminayHostAccountState>();
	const [error, setError] = useState<string>();
	useEffect(() => {
		if (account === undefined) return undefined;
		let current = true;
		// An event is newer than a reading that was asked for before it.
		let told = false;
		const stop = account.subscribe((next) => {
			told = true;
			setState(next);
		});
		account.read().then(
			(next) => {
				if (current && !told) setState(next);
			},
			(cause: unknown) => {
				if (current && !told) setError(friendlyPairingActionError(cause));
			},
		);
		return () => {
			current = false;
			stop();
		};
	}, [account]);
	return { state, error };
}
