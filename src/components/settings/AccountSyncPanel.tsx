import { Banner, Button, Form, Row, Section } from '@terminay/design-system';
import type { TerminayHostAccountState } from '@terminay/protocol';
import { type ReactNode, useState } from 'react';
import type { AccountHost } from '../../shared/connections/hostAccount';
import type { ConnectionProfileSummary } from '../../shared/connections/hostConnections';
import { useAccountState } from '../../shared/connections/useAccountState';
import { LostDevice } from '../../shared/lostDevice/LostDeviceChecklist';
import { friendlyPairingActionError } from '../../shared/pairingActionError';
import { AccountAccessDialog } from './AccountAccess';

type ServerChange = Readonly<{ busy?: boolean; error?: string }>;

/**
 * Settings › Sync: who is signed in, and which servers their account holds.
 * The host asks its own questions before it accepts another key or deletes
 * anything, so nothing here can answer them.
 */
export function AccountSyncPanel({
	account,
	openServer,
	profiles,
}: Readonly<{
	account: AccountHost;
	/** Show a server in this window's workspace. */
	openServer?: (profileId: string) => Promise<void>;
	profiles: readonly ConnectionProfileSummary[];
}>) {
	const { state, error } = useAccountState(account);
	const [failure, setFailure] = useState<string>();
	const [changes, setChanges] = useState<
		Readonly<Record<string, ServerChange>>
	>({});
	const act = (action: () => Promise<void>) => {
		setFailure(undefined);
		void action().catch((cause: unknown) =>
			setFailure(friendlyPairingActionError(cause)),
		);
	};
	const change = (
		profileId: string,
		action: (profileId: string) => Promise<void>,
	) => {
		const say = (next: ServerChange) =>
			setChanges((current) => ({ ...current, [profileId]: next }));
		say({ busy: true });
		action(profileId).then(
			() => say({}),
			(cause: unknown) => say({ error: friendlyPairingActionError(cause) }),
		);
	};
	if (state === undefined)
		return error === undefined ? null : (
			<>
				<Banner role="alert" title={error} />
				<LostDevice />
			</>
		);
	return (
		<>
			<AccountSyncView
				account={account}
				act={act}
				change={change}
				changes={changes}
				{...(failure === undefined ? {} : { failure })}
				{...(openServer === undefined ? {} : { openServer })}
				profiles={profiles}
				state={state}
			/>
			<LostDevice />
		</>
	);
}

/** In a window on another server, whose code may not see the account. */
export function AccountElsewherePanel({
	open,
}: Readonly<{ open: () => Promise<void> }>) {
	const [failure, setFailure] = useState<string>();
	return (
		<>
			<Section title="Account">
				<Form card label="Account">
					<Row
						title="Your account opens in its own window"
						detail={
							failure === undefined ? (
								'This window shows another server, which cannot see your account.'
							) : (
								<RowError>{failure}</RowError>
							)
						}
						wrap
						action={
							<Button
								kind="primary"
								onClick={() => {
									setFailure(undefined);
									void open().catch((cause: unknown) =>
										setFailure(friendlyPairingActionError(cause)),
									);
								}}
							>
								Open account
							</Button>
						}
					/>
				</Form>
			</Section>
			<LostDevice />
		</>
	);
}

function RowError({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<span className="tds-error" role="alert">
			{children}
		</span>
	);
}

const SIGN_IN_DETAIL =
	'Your browser opens to sign you in. Servers whose owners allow your account are then on every device you sign in to. The list is encrypted before it leaves this computer, so neither the account service nor Terminay’s hosting can read it. Terminay works the same without an account.';

export function AccountSyncView({
	account,
	act,
	change,
	changes,
	failure,
	openServer,
	profiles,
	state,
}: Readonly<{
	account: AccountHost;
	act: (action: () => Promise<void>) => void;
	change: (
		profileId: string,
		action: (profileId: string) => Promise<void>,
	) => void;
	changes: Readonly<Record<string, ServerChange>>;
	failure?: string;
	openServer?: (profileId: string) => Promise<void>;
	profiles: readonly ConnectionProfileSummary[];
	state: TerminayHostAccountState;
}>) {
	const [asking, setAsking] = useState(false);
	const { status } = state;
	const signedIn =
		status !== 'signed-out' &&
		status !== 'signing-in' &&
		status !== 'unavailable';
	const signOut = (
		<Button onClick={() => act(account.signOut)}>Sign out</Button>
	);
	return (
		<section aria-label="Account" data-account-status={status}>
			<AccountAccessDialog
				open={asking}
				state={state}
				onEnable={() => {
					setAsking(false);
					act(account.allowAccess);
				}}
				onKeep={() => {
					setAsking(false);
					act(account.stopAccess);
				}}
				onDismiss={() => setAsking(false)}
			/>
			{failure === undefined ? null : <Banner role="alert" title={failure} />}
			{state.problem === undefined ? null : (
				<Banner role="alert" title={state.problem} />
			)}
			{status === 'sign-in-needed' ? (
				<Banner
					role="status"
					title="Sign in again"
					detail="Your servers still work. Changes stay on this computer until you sign in. Signing out revokes no server access."
					action={{ label: 'Sign in…', onPress: () => act(account.signIn) }}
				/>
			) : null}
			{status === 'key-changed' ? (
				<Banner
					role="alert"
					title="Your account’s key changed"
					detail="This happens when a password is reset. If that was not you, sign out, which revokes no server access. Your account stays as it is until you choose."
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
							detail="Your account is still saved on this computer. Changes stay here until Terminay can read it. Signing out revokes no server access."
							wrap
							action={
								<>
									<Button onClick={() => act(account.signOut)}>
										Sign out…
									</Button>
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
								<Button onClick={() => act(account.cancelSignIn)}>
									Cancel
								</Button>
							}
						/>
					) : null}
					{signedIn ? (
						<Row
							title={state.displayName ?? 'Your account'}
							detail={
								status === 'sign-in-needed'
									? 'Your sign-in has ended. Signing out revokes no server access.'
									: 'Signing out affects only this computer and revokes no server access. If you lose a device, revoke it on each server and sign it out of your account too.'
							}
							wrap
							action={signOut}
						/>
					) : null}
				</Form>
			</Section>
			{status === 'signed-in' ? (
				<>
					<Section title="Servers in your account">
						<Form card label="Servers in your account">
							{state.servers.map((server) => {
								const profile = profiles.find(
									(candidate) => candidate.id === server.profileId,
								);
								if (profile === undefined) return null;
								// This computer's own server is allowed by its user, here.
								const allow =
									profile.isLocal === true &&
									server.sync !== 'unavailable' &&
									state.ownServer !== undefined &&
									(state.ownServer.consent !== 'allowed' ||
										state.ownServer.otherAccount);
								const wanted = allow ? ALLOW : WANTED[server.sync];
								return (
									<ServerRow
										key={server.profileId}
										label={profile.label}
										state={server.sync}
										detail={server.detail ?? syncDetail(server.sync, profile)}
										change={changes[server.profileId]}
										{...(wanted === undefined
											? {}
											: {
													...wanted,
													onAction: () =>
														allow
															? setAsking(true)
															: change(server.profileId, account.addServer),
												})}
									/>
								);
							})}
							{profiles
								.filter((profile) => profile.synced === true)
								.map((profile) => (
									<ServerRow
										key={profile.id}
										label={profile.label}
										state="available"
										detail="Not opened on this computer yet."
										change={changes[profile.id]}
										{...(openServer === undefined
											? {}
											: {
													action: 'Open',
													busyAction: 'Opening…',
													onAction: () => change(profile.id, openServer),
												})}
									/>
								))}
							{state.unreadable === 0 ? null : (
								<Row
									title={
										state.unreadable === 1
											? '1 server could not be read'
											: `${state.unreadable} servers could not be read`
									}
									detail="Saved with an earlier account key or by a newer version of Terminay. A device that has the server saves it again when it signs in."
									wrap
								/>
							)}
						</Form>
					</Section>
					<div className="settings-danger-zone">
						<Section title="Danger zone">
							<Form card label="Danger zone">
								<Row
									title="Delete account data"
									detail="Remove every server from your account. They stay on this computer and on every device that has opened them. This does not revoke any device’s access to a server."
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

const ALLOW = { action: 'Allow…', busyAction: 'Allowing…' };

/** What a server that is not simply in the account offers to do about it. */
const WANTED: Readonly<
	Partial<
		Record<
			TerminayHostAccountState['servers'][number]['sync'],
			Readonly<{ action: string; busyAction: string }>
		>
	>
> = {
	off: { action: 'Add', busyAction: 'Adding…' },
	pending: { action: 'Check approval', busyAction: 'Checking…' },
	ended: { action: 'Allow new devices', busyAction: 'Allowing…' },
};

function ServerRow({
	action,
	busyAction,
	change,
	detail,
	label,
	onAction,
	state,
}: Readonly<{
	action?: string;
	busyAction?: string;
	change: ServerChange | undefined;
	detail: string | undefined;
	label: string;
	onAction?: () => void;
	state: string;
}>) {
	return (
		<Row
			title={label}
			detail={
				change?.error === undefined ? (
					detail
				) : (
					<RowError>{change.error}</RowError>
				)
			}
			wrap
			data-sync-state={state}
			{...(onAction === undefined
				? {}
				: {
						action: (
							<Button
								off={change?.busy === true}
								aria-label={`${action} ${label}`}
								onClick={onAction}
							>
								{change?.busy === true ? busyAction : action}
							</Button>
						),
					})}
		/>
	);
}

function syncDetail(
	sync: TerminayHostAccountState['servers'][number]['sync'],
	profile: ConnectionProfileSummary,
): string | undefined {
	if (sync !== 'on') return undefined;
	return profile.isLocal === true
		? 'On every device you sign in to. They can open it while it is exposed.'
		: 'On every device you sign in to.';
}
