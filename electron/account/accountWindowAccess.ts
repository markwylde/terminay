import type { TerminayHostAction } from '@terminay/protocol';

/**
 * What a window may do with the account (ADR-0230). Only the bundle Desktop
 * ships for its own Local server may use it. Any other window runs code that a
 * server supplied, and that server must not be able to name the user, change
 * the account, or act on a server that is only in the account. It may ask for
 * the account page, which opens in a window of its own.
 */

const REFUSED = 'Your account is only available from the Local server.';

/** Throws for an action such a window may not ask for. */
export function refuseAccountUse(
	action: TerminayHostAction,
	isSyncedProfile: (profileId: string) => boolean,
): void {
	if (
		action.type.startsWith('account.') ||
		((action.type === 'connections.select' ||
			action.type === 'connections.open-window' ||
			action.type === 'connections.rename' ||
			action.type === 'connections.forget') &&
			isSyncedProfile(action.profileId))
	)
		throw new Error(REFUSED);
}
