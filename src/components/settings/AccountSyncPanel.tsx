import {
	Banner,
	Button,
	Form,
	Row,
	Section,
	SwitchRow,
} from '@terminay/design-system';
import type { TerminayHostAccountState } from '@terminay/protocol';
import { useEffect, useState } from 'react';
import type { AccountHost } from '../../shared/connections/hostAccount';
import type { ConnectionProfileSummary } from '../../shared/connections/hostConnections';
import { friendlyPairingActionError } from '../../shared/pairingActionError';

/** The host's account state, and what a failed look at it said. */
export function useAccountState(account: AccountHost): Readonly<{
	state: TerminayHostAccountState | undefined;
	error: string | undefined;
}> {
	const [state, setState] = useState<TerminayHostAccountState>();
	const [error, setError] = useState<string>();
	useEffect(() => {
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

type ServerChange = Readonly<{ busy?: 'on' | 'off'; error?: string }>;

/**
 * Settings › Sync, under its switch: who is signed in, and which of this
 * computer's servers the account's other devices can find. The host asks its
 * own questions before it accepts another key or deletes anything, so nothing
 * here can answer them.
 */
export function AccountSyncPanel({
	account,
	profiles,
}: Readonly<{
	account: AccountHost;
	profiles: readonly ConnectionProfileSummary[];
}>) {
	const { state, error } = useAccountState(account);
	const [failure, setFailure] = useState<string>();
	const [changes, setChanges] = useState<Readonly<Record<string, ServerChange>>>(
		{},
	);
	const act = (action: () => Promise<void>) => {
		setFailure(undefined);
		void action().catch((cause: unknown) =>
			setFailure(friendlyPairingActionError(cause)),
		);
	};
	const setSync = (profileId: string, enabled: boolean) => {
		const change = (next: ServerChange) =>
			setChanges((current) => ({ ...current, [profileId]: next }));
		change({ busy: enabled ? 'on' : 'off' });
		account.setSync(profileId, enabled).then(
			() => change({}),
			(cause: unknown) => change({ error: friendlyPairingActionError(cause) }),
		);
	};
	if (state === undefined)
		return error === undefined ? null : <Banner role="alert" title={error} />;
	if (!state.enabled) return null;
	return (
		<AccountSyncView
			account={account}
			act={act}
			changes={changes}
			{...(failure === undefined ? {} : { failure })}
			profiles={profiles}
			setSync={setSync}
			state={state}
		/>
	);
}

const SIGN_IN_DETAIL =
	'Your browser opens to sign you in. Synced servers are encrypted before they leave this computer, so neither the account service nor Terminay’s hosting can read them.';

export function AccountSyncView({
	account,
	act,
	changes,
	failure,
	profiles,
	setSync,
	state,
}: Readonly<{
	account: AccountHost;
	act: (action: () => Promise<void>) => void;
	changes: Readonly<Record<string, ServerChange>>;
	failure?: string;
	profiles: readonly ConnectionProfileSummary[];
	setSync: (profileId: string, enabled: boolean) => void;
	state: TerminayHostAccountState;
}>) {
	const { status } = state;
	const signedIn =
		status !== 'signed-out' &&
		status !== 'signing-in' &&
		status !== 'unavailable';
	const signOut = (
		<Button onClick={() => act(account.signOut)}>Sign out</Button>
	);
	return (
		<section aria-label="Account sync" data-account-status={status}>
			{failure === undefined ? null : <Banner role="alert" title={failure} />}
			{state.problem === undefined ? null : (
				<Banner role="alert" title={state.problem} />
			)}
			{status === 'sign-in-needed' ? (
				<Banner
					role="status"
					title="Sign in again to keep syncing"
					detail="Your servers still work. Nothing is synced until you sign in."
					action={{ label: 'Sign in…', onPress: () => act(account.signIn) }}
				/>
			) : null}
			{status === 'key-changed' ? (
				<Banner
					role="alert"
					title="Your account’s key changed"
					detail="This happens when a password is reset. If that was not you, sign out. Nothing is synced until you choose."
					action={{ label: 'Review…', onPress: () => act(account.confirmKey) }}
					second={{ label: 'Sign out', onPress: () => act(account.declineKey) }}
				/>
			) : null}
			<Section title="Account">
				<Form card label="Account">
					{status === 'signed-out' ? (
						<Row
							title="Not signed in"
							detail={SIGN_IN_DETAIL}
							wrap
							action={
								<Button kind="primary" onClick={() => act(account.signIn)}>
									Sign in…
								</Button>
							}
						/>
					) : null}
					{status === 'unavailable' ? (
						<Row
							title="Account unavailable"
							detail="Your account is still saved on this computer. Nothing is synced until Terminay can read it."
							wrap
							action={
								<>
									<Button onClick={() => act(account.signOut)}>Sign out…</Button>
									<Button
										kind="primary"
										onClick={() => act(async () => void (await account.read()))}
									>
										Try again
									</Button>
								</>
							}
						/>
					) : null}
					{status === 'signing-in' ? (
						<Row
							title="Waiting for your browser"
							detail="Finish signing in there, then come back."
							wrap
							action={
								<Button onClick={() => act(account.cancelSignIn)}>Cancel</Button>
							}
						/>
					) : null}
					{signedIn ? (
						<Row
							title={state.displayName ?? 'Signed in'}
							detail="If you lose a device, revoke it on each server and sign it out of your account too."
							wrap
							action={signOut}
						/>
					) : null}
				</Form>
			</Section>
			{status === 'signed-in' ? (
				<>
					<Section title="Synced servers">
						<Form card label="Synced servers">
							{state.servers.map((server) => {
								const profile = profiles.find(
									(candidate) => candidate.id === server.profileId,
								);
								if (profile === undefined) return null;
								const change = changes[server.profileId];
								return (
									<SwitchRow
										key={server.profileId}
										label={profile.label}
										checked={
											change?.busy === undefined
												? server.sync === 'on'
												: change.busy === 'on'
										}
										detail={server.detail ?? syncDetail(server.sync, profile)}
										{...(change?.error === undefined
											? {}
											: { error: change.error })}
										{...(change?.busy !== undefined
											? {
													off:
														change.busy === 'on'
															? 'Turning on…'
															: 'Turning off…',
												}
											: server.sync === 'unavailable'
												? { off: server.detail ?? 'This server cannot be synced.' }
												: {})}
										data={{ 'data-sync-state': server.sync }}
										onChange={(next) => setSync(server.profileId, next)}
									/>
								);
							})}
							{state.unreadable === 0 ? null : (
								<Row
									title={
										state.unreadable === 1
											? '1 synced server could not be read'
											: `${state.unreadable} synced servers could not be read`
									}
									detail="Saved with an earlier account key or by a newer version of Terminay. Turn sync on again from a device that has the server."
									wrap
								/>
							)}
						</Form>
					</Section>
					<div className="settings-danger-zone">
						<Section title="Danger zone">
							<Form card label="Danger zone">
								<Row
									title="Delete synced data"
									detail="Remove every synced server from your account. Devices that already joined a server keep their access."
									wrap
									action={
										<Button
											kind="danger"
											onClick={() => act(account.deleteRecords)}
										>
											Delete…
										</Button>
									}
								/>
							</Form>
						</Section>
					</div>
				</>
			) : null}
		</section>
	);
}

function syncDetail(
	sync: TerminayHostAccountState['servers'][number]['sync'],
	profile: ConnectionProfileSummary,
): string | undefined {
	if (sync !== 'on') return undefined;
	return profile.isLocal === true
		? 'Devices signed in to your account can open it while it is exposed.'
		: 'Devices signed in to your account can open it.';
}
