import type { TerminayHostAction } from '@terminay/protocol';

/**
 * What a window may do with the account (ADR-0230). Only the bundle Desktop
 * ships for its own Local server may use it. Any other window runs code that a
 * server supplied, and that server must not be able to name the user, change
 * what syncs, delete it, or pair this computer with another synced server.
 */

const REFUSED = 'Account sync is only available from the Local server.';

/** Throws for an action such a window may not ask for. */
export function refuseAccountUse(
	action: TerminayHostAction,
	isSyncedProfile: (profileId: string) => boolean,
): void {
	if (
		action.type.startsWith('account.') ||
		((action.type === 'connections.select' ||
			action.type === 'connections.open-window') &&
			isSyncedProfile(action.profileId))
	)
		throw new Error(REFUSED);
}

/** The device settings such a window asked for, with account sync as it is.
 * The rest still applies: a page saves every device setting at once. */
export function keepAccountSetting(
	requested: object,
	current: Readonly<{ accountSync: boolean }>,
): object {
	return { ...requested, accountSync: current.accountSync };
}
