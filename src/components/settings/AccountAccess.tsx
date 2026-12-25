import { Banner, Button, Confirm, Form, Row, Section } from '@terminay/design-system';
import type { TerminayHostAccountState } from '@terminay/protocol';
import { useState } from 'react';
import { openExternalUrl } from '../../host/nativeActions';
import { useConnections } from '../../shared/connections/ConnectionsContext';
import type { AccountHost } from '../../shared/connections/hostAccount';
import { useAccountState } from '../../shared/connections/useAccountState';
import { friendlyPairingActionError } from '../../shared/pairingActionError';
import './AccountAccess.css';

const DARKAUTH_URL = 'https://darkauth.com';

/**
 * The one question that lets an account add devices to this computer without a
 * match code (ADR-0238). It starts on the answer that changes least, and Escape
 * records none.
 */
export function AccountAccessDialog({
	open,
	state,
	onEnable,
	onKeep,
	onDismiss,
}: Readonly<{
	open: boolean;
	state: TerminayHostAccountState;
	onEnable: () => void;
	onKeep: () => void;
	onDismiss: () => void;
}>) {
	if (state.ownServer === undefined) return null;
	// Saying no while another account is allowed must not take its access away.
	const { otherAccount } = state.ownServer;
	return (
		<Confirm
			open={open}
			danger={false}
			title={`Allow access to ${state.ownServer.name} through your Puzed account?`}
			body={`Signed in as ${state.displayName ?? 'your account'} on ${state.appServerHost ?? 'app.terminay.com'}. Devices signed in to this account are then added to this computer by themselves, without manual pairing: no link and no match code.`}
			cancel={otherAccount ? 'Cancel' : 'Keep manual pairing only'}
			verb="Enable account access"
			onAnswer={(yes) =>
				yes ? onEnable() : otherAccount ? onDismiss() : onKeep()
			}
			onDismiss={onDismiss}
			data={{ 'data-account-access': 'ask' }}
		>
			<details className="account-access-how">
				<summary>How does this work?</summary>
				<ul>
					<li>
						This computer gives your account an invitation that works once and
						is then replaced. It is encrypted before it leaves, so the account
						service cannot read it.
					</li>
					<li>
						Each device makes its own key and keeps it. Your account never holds
						a device key.
					</li>
					<li>
						Anyone who gets into your account could add a device of theirs to
						this computer.
					</li>
					<li>
						Turning access off stops new devices joining. Devices already added
						keep their access until you revoke them.
					</li>
				</ul>
				<p>
					<a
						href={DARKAUTH_URL}
						target="_blank"
						rel="noreferrer"
						onClick={(event) => {
							event.preventDefault();
							void openExternalUrl(DARKAUTH_URL);
						}}
					>
						About DarkAuth, which signs you in
					</a>
				</p>
			</details>
		</Confirm>
	);
}

/** Asks once the user has exposed this computer, or signed in while it is. */
export function ConnectedAccountAccessPrompt() {
	const { account } = useConnections();
	return account === undefined ? null : (
		<AccountAccessPrompt account={account} />
	);
}

export function AccountAccessPrompt({
	account,
}: Readonly<{ account: AccountHost }>) {
	const { state } = useAccountState(account);
	const [failed, setFailed] =
		useState<Readonly<{ why: string; action: () => Promise<void> }>>();
	if (state === undefined) return null;
	const answer = (action: () => Promise<void>) => {
		setFailed(undefined);
		void action().catch((cause: unknown) =>
			setFailed({ why: friendlyPairingActionError(cause), action }),
		);
	};
	return (
		<>
			<Confirm
				open={failed !== undefined}
				danger={false}
				title="Account access was not finished"
				body={failed?.why}
				cancel="Close"
				verb="Try again"
				onAnswer={(yes) =>
					yes && failed !== undefined
						? answer(failed.action)
						: setFailed(undefined)
				}
			/>
			<AccountAccessDialog
				open={state.ownServer?.ask === true && failed === undefined}
				state={state}
				onEnable={() => answer(account.allowAccess)}
				onKeep={() => answer(account.stopAccess)}
				onDismiss={() => answer(account.askLater)}
			/>
		</>
	);
}

/** Server Settings, for this computer's own server: on, off, or why not. */
export function AccountAccessSection({
	account,
}: Readonly<{ account: AccountHost }>) {
	const { state, error } = useAccountState(account);
	const [failure, setFailure] = useState<string>();
	const [asking, setAsking] = useState(false);
	const own = state?.ownServer;
	if (state === undefined || own === undefined)
		return error === undefined ? null : <Banner role="alert" title={error} />;
	const act = (action: () => Promise<void>) => {
		setAsking(false);
		setFailure(undefined);
		void action().catch((cause: unknown) =>
			setFailure(friendlyPairingActionError(cause)),
		);
	};
	const signedIn = state.status === 'signed-in';
	const allowed = own.consent === 'allowed';
	const canEnable = signedIn && (!allowed || own.otherAccount);
	const detail = !allowed
		? signedIn
			? 'Off. New devices need a pairing link and a match code.'
			: 'Off. Sign in under Settings › Sync to allow your account.'
		: own.otherAccount
			? 'Allowed for another account than the one signed in.'
			: 'On. Devices signed in to your account are added without a match code.';
	return (
		<Section title="Puzed account">
			{failure === undefined ? null : <Banner role="alert" title={failure} />}
			<AccountAccessDialog
				open={asking}
				state={state}
				onEnable={() => act(account.allowAccess)}
				onKeep={() => act(account.stopAccess)}
				onDismiss={() => setAsking(false)}
			/>
			<Form card label="Puzed account">
				<Row
					title="Account access"
					detail={detail}
					wrap
					data-account-consent={own.consent}
					{...(canEnable
						? {
								action: (
									<Button onClick={() => setAsking(true)}>Enable…</Button>
								),
							}
						: {})}
				/>
				{allowed ? (
					<Row
						title="Manual pairing only"
						detail="Stop adding devices through an account. Devices already added keep their access until you revoke them."
						wrap
						action={
							<Button onClick={() => act(account.stopAccess)}>Turn off</Button>
						}
					/>
				) : null}
			</Form>
		</Section>
	);
}
