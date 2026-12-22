import type {
	ConnectionProfile,
	ConnectionProfileStore,
} from '@terminay/client-core';
import {
	Actions,
	Banner,
	Button,
	EmptyState,
	Field,
	Form,
	Row,
	Section,
	Status,
	type StatusName,
	useToast,
} from '@terminay/design-system';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
	PAIRING_CONNECTION_LOST_COPY,
	PairingAttemptStatus,
} from './PairingAttemptStatus';
import { useConnections } from './connections/ConnectionsContext';
import { useAccountState } from './connections/useAccountState';
import { friendlyPairingActionError } from './pairingActionError';
import type { PairingAttemptProgress } from './pairingAttemptState';
import { ServerInstallGuide } from './ServerInstallGuide';
import {
	useSettingsShellNavigation,
	SettingsListColumn,
	type SettingsListSection,
	SettingsListSections,
} from './SharedSettingsRouteBody';
import './SharedProductionRoutes.css';

interface ConnectionSummary {
	readonly id: string;
	readonly label: string;
	readonly status: 'connected' | 'disconnected' | 'reconnecting';
}

/** A remembered server as the host lists it: display metadata only. */
export interface SavedServerSummary {
	readonly id: string;
	readonly label: string;
	readonly isLocal?: boolean;
	/** True while this window holds a connection to the server. */
	readonly attached?: boolean;
	/** The held connection's state; meaningful only while attached. */
	readonly status?: string;
	/** In the user's account; this device has not opened it yet. */
	readonly synced?: boolean;
}

/** One row of the saved-server list, whichever source it came from. */
type ServerRow = Readonly<{
	id: string;
	label: string;
	/** Absent where the listing host cannot speak for the server: what it
	 * knows is whether this window holds a connection, not whether the server
	 * is up. */
	status?: string;
	origin?: string;
	isLocal: boolean;
	/** This window holds a connection to it: `status` then says how it is. */
	attached?: boolean;
	synced?: boolean;
	profile?: ConnectionProfile;
}>;

/** "connected" → "Connected": statuses arrive as protocol words. */
function statusLabel(status: string): string {
	return status.length === 0
		? status
		: `${status[0]?.toUpperCase()}${status.slice(1)}`;
}

function statusTone(status: string | undefined): 'ok' | 'warn' | 'off' {
	return status === undefined
		? 'off'
		: status === 'connected'
			? 'ok'
			: 'warn';
}

/** A server's protocol status as one of the eight status words. */
function statusWord(status: string): StatusName {
	return status === 'connected'
		? 'idle'
		: status === 'reconnecting'
			? 'working'
			: 'offline';
}

let pairingAttemptSequence = 0;

function nextPairingAttemptId(): string {
	pairingAttemptSequence += 1;
	return `pair-${Date.now().toString(36)}-${pairingAttemptSequence.toString(36)}`;
}

export interface SharedConnectionsRouteBodyProps {
	readonly state: 'loading' | 'ready' | 'empty' | 'unavailable' | 'failed';
	readonly connections?: readonly ConnectionSummary[];
	readonly activeConnectionId?: string;
	readonly error?: string;
	readonly onRetry?: () => void;
	readonly profileStore?: ConnectionProfileStore;
	readonly canPair?: boolean;
	readonly canRevoke?: boolean;
	readonly canExpose?: boolean;
	readonly onSelect?: (profile: ConnectionProfile) => Promise<void> | void;
	readonly onRevoke?: (profile: ConnectionProfile) => Promise<void> | void;
	readonly onExpose?: (profile: ConnectionProfile) => Promise<void> | void;
	readonly onPairingHandoff?: (
		input: Readonly<{
			attemptId: string;
			pairingUrl: string;
		}>,
	) => Promise<void> | void;
	/** Abandon an in-flight pairing attempt. Its handoff then rejects. */
	readonly onPairingCancel?: (attemptId: string) => void;
	readonly onPairingProgressDismiss?: () => void;
	/** Desktop is waiting for the exposing computer to approve this code. */
	readonly pairingApproval?: Readonly<{
		deviceName: string;
		matchCode: string;
		expiresAt: string;
	}> | null;
	readonly pairingProgress?: PairingAttemptProgress | null;
	readonly onRename?: (
		profile: ConnectionProfile,
		label: string,
	) => Promise<void> | void;
	readonly onForget?: (profile: ConnectionProfile) => Promise<void> | void;
	/** The host's remembered servers, where the host owns that list and no
	 * profile store exists in this document. */
	readonly servers?: readonly SavedServerSummary[];
	readonly onRenameServer?: (id: string, label: string) => Promise<void> | void;
	/** Remove this device's credential and metadata for a server. It revokes
	 * nothing on the server. */
	readonly onForgetServer?: (id: string) => Promise<void> | void;
	/** The remembered list may have changed; ask the host for it again. */
	readonly onServersChanged?: () => void;
	/** The version of the client, when its host supplies one. It only chooses
	 * which image the install commands name. */
	readonly appVersion?: string;
	readonly embedded?: boolean;
	readonly presentation?: 'page' | 'settings' | 'pairing';
	readonly onPairingPanelClose?: () => void;
	readonly exposurePanel?: ReactNode;
	/** The Remote Access category of Settings: list column and detail. */
	readonly settings?: ConnectionsSettingsPresentation;
}

export type ConnectionsSettingsParts = Readonly<{
	/** Absent for the exposure page, which has no list column. */
	list?: ReactNode;
	/** Add server…, in the page header while the list is shown. */
	listActions?: ReactNode;
	/** One empty state for the whole section, when there are no saved servers. */
	empty?: ReactNode;
	detail: ReactNode;
	detailTitle: ReactNode;
}>;

export type ConnectionsSettingsPresentation = Readonly<{
	/**
	 * Which Settings category this is (ADR-0115): a server's Remote Access
	 * page, which is its exposure alone, or this device's Servers list, which
	 * is the saved servers. Both, as one list, when absent.
	 */
	part?: 'exposure' | 'servers';
	/** Each new value opens the Add server form. */
	addRequest?: number;
	/** The selected server's name; its exposure item is named after it. */
	exposureLabel: string;
	exposureStatus?: string;
	exposureActive?: boolean;
	/** Exposure options drawn under the exposure panel. */
	exposureDetail?: ReactNode;
	selectedId?: string;
	onSelect: (id: string) => void;
	render: (parts: ConnectionsSettingsParts) => ReactNode;
}>;

/** The id of the This server item in the Remote Access list column. */
export const REMOTE_ACCESS_EXPOSURE_ID = '__exposure__';

/** Host-neutral profile management; pairing credentials are handed off and never retained. */
export function SharedConnectionsRouteBody({
	state,
	connections = [],
	activeConnectionId,
	error,
	onRetry,
	profileStore,
	canPair = false,
	canRevoke = false,
	canExpose = false,
	onSelect,
	onRevoke,
	onExpose,
	onPairingHandoff,
	onPairingCancel,
	onPairingProgressDismiss,
	pairingApproval = null,
	pairingProgress = null,
	onRename,
	onForget,
	servers,
	onRenameServer,
	onForgetServer,
	onServersChanged,
	appVersion,
	embedded = false,
	presentation = 'page',
	onPairingPanelClose,
	exposurePanel,
	settings,
}: SharedConnectionsRouteBodyProps) {
	const [, setRevision] = useState(0);
	const { account, selectServer } = useConnections();
	const { state: accountState } = useAccountState(account);
	/** What is done to it here is done on the user's other devices too. */
	const inAccount = (row: ServerRow) =>
		row.synced === true ||
		accountState?.servers.some(
			(server) =>
				server.profileId === row.id &&
				(server.sync === 'on' || server.sync === 'ended'),
		) === true;
	const forgetText = (row: ServerRow) =>
		inAccount(row)
			? `${row.label} is in your account, so it is removed from every device signed in to it. The server still lets in devices that already opened it, until you revoke them there.`
			: `${row.label} and this device's key for it are removed from this computer. Forgetting does not revoke server access.`;
	const [busy, setBusy] = useState<string>();
	const [actionError, setActionError] = useState<string>();
	const [message, setMessage] = useState<string>();
	const [confirm, setConfirm] = useState<{
		action: 'forget' | 'revoke';
		row: ServerRow;
	}>();
	const [rename, setRename] = useState<ServerRow>();
	const [renameLabel, setRenameLabel] = useState('');
	/** Save name was pressed with no name: the field says so (rule 34). */
	const [renameAsked, setRenameAsked] = useState(false);
	const renameMissing =
		renameAsked && renameLabel.trim().length === 0
			? 'Give the connection a name.'
			: undefined;
	const [showPair, setShowPair] = useState(presentation === 'pairing');
	// In Settings, the open server or the Add server page is gone: show the list again.
	const [returnToList, setReturnToList] = useState(false);
	const showingPair = useRef(showPair);
	showingPair.current = showPair;
	const [pairingUrl, setPairingUrl] = useState('');
	const activePairingAttempt = useRef<string | null>(null);
	const cancelledPairingAttempts = useRef(new Set<string>());
	// Notices draw above the list and above an open server; the message they
	// announce is said once, whichever is shown when it arrives.
	const announced = useRef<string | undefined>(undefined);
	const pairingInput = useRef<
		(HTMLInputElement & HTMLTextAreaElement) | null
	>(null);
	const exposureId = REMOTE_ACCESS_EXPOSURE_ID;
	// A server opened from outside the list (search, a link) is what shows,
	// even if Add server was left by its back link rather than Cancel.
	const requestedId = settings?.selectedId;
	useEffect(() => {
		if (requestedId !== undefined) setShowPair(false);
	}, [requestedId]);
	// Connect a server, or an Add server command, asks for the form.
	const addRequest = settings?.addRequest;
	useEffect(() => {
		if (addRequest === undefined || addRequest === 0) return;
		setShowPair(true);
		setRename(undefined);
		setConfirm(undefined);
	}, [addRequest]);
	const snapshot = profileStore?.snapshot();
	const visibleConnections: readonly ServerRow[] =
		snapshot !== undefined
			? snapshot.profiles
					.filter((profile) => profile.archived !== true)
					.map((profile) => ({
						id: profile.id,
						label: profile.label,
						status: profile.status,
						origin: profile.origin,
						isLocal: profile.isLocal === true,
						profile,
					}))
			: servers !== undefined
				? // Local is this computer, not a saved server: Exposure covers it.
					servers
						.filter((server) => server.isLocal !== true)
						.map((server) => ({
							id: server.id,
							label: server.label,
							isLocal: false,
							...(server.synced === true ? { synced: true } : {}),
							// Only a held connection has a state worth showing.
							...(server.attached === true
								? {
										attached: true,
										status: server.status ?? 'connected',
									}
								: {}),
						}))
				: connections.map((connection) => ({ ...connection, isLocal: false }));
	const canRename = (row: ServerRow) =>
		!row.isLocal && (row.profile !== undefined || onRenameServer !== undefined);
	const canForget = (row: ServerRow) =>
		!row.isLocal && (row.profile !== undefined || onForgetServer !== undefined);
	const currentId = snapshot?.currentProfileId ?? activeConnectionId;
	const canShowPair = canPair && onPairingHandoff !== undefined;
	const profileActions =
		canShowPair && !showPair ? (
			<nav
				className="shared-connections__profile-actions"
				aria-label="Connection profile actions"
			>
				<button type="button" onClick={() => setShowPair(true)}>
					Add connection…
				</button>
			</nav>
		) : null;

	const mutate = async (
		key: string,
		// Returning `false` means the user withdrew the action: nothing is
		// announced, neither success nor failure.
		operation: () => unknown,
		success: string,
	) => {
		setBusy(key);
		setActionError(undefined);
		setMessage(undefined);
		announced.current = undefined;
		try {
			if ((await operation()) !== false) setMessage(success);
			setRevision((value) => value + 1);
		} catch (cause) {
			setActionError(friendlyPairingActionError(cause));
		} finally {
			setBusy(undefined);
		}
	};

	const confirmDestructiveAction = () => {
		if (confirm === undefined) return;
		const selected = confirm;
		const profile = selected.row.profile;
		setConfirm(undefined);
		void mutate(
			selected.action,
			async () => {
				if (profile === undefined) {
					if (selected.action !== 'forget') return false;
					await onForgetServer?.(selected.row.id);
					setReturnToList(true);
					return undefined;
				} else if (selected.action === 'revoke') {
					await onRevoke?.(profile);
					profileStore?.revoke(profile.id, true);
				} else {
					await onForget?.(profile);
					profileStore?.forget(profile.id, true);
				}
				// Forgotten, the open server is gone: show the list.
				if (selected.action === 'forget') setReturnToList(true);
			},
			selected.action === 'revoke'
				? 'Server access revoked.'
				: 'Connection profile forgotten.',
		);
	};

	const renderConnectionCard = (connection: ServerRow) => {
		const profile = connection.profile;
		const local = connection.isLocal;
		const isCurrent = connection.id === currentId;
		const status = connection.status ?? 'saved';
		return (
			<div
				key={connection.id}
				className={`shared-production-route__card shared-connection-card${isCurrent ? ' shared-connection-card--current' : ''}`}
				role="option"
				aria-label={`${connection.label} ${status}`}
				aria-selected={isCurrent}
				tabIndex={isCurrent ? 0 : -1}
			>
				<div className="shared-connection-card__identity">
					<div className="shared-connection-card__title">
						<strong>{connection.label}</strong>
						{isCurrent && (
							<span className="shared-connection-card__current">Current</span>
						)}
					</div>
					{profile?.origin && (
						<span className="shared-connection-card__origin">
							{profile.origin}
						</span>
					)}
				</div>
				<span
					className={`shared-connection-card__status shared-connection-card__status--${status}`}
				>
					{status}
				</span>
				<div className="shared-connection-card__actions">
					<button
						className="shared-connection-card__switch"
						disabled={
							busy !== undefined ||
							profile === undefined ||
							onSelect === undefined
						}
						type="button"
						onClick={() =>
							profile === undefined
								? undefined
								: void mutate(
										`select:${profile.id}`,
										async () => {
											await onSelect?.(profile);
											profileStore?.select(profile.id);
										},
										`Switched to ${connection.label}.`,
									)
						}
					>
						{isCurrent ? 'Reconnect' : `Switch to ${connection.label}`}
					</button>
					{profile !== undefined && !local && (
						<button
							className="shared-connection-card__secondary-action"
							disabled={busy !== undefined}
							type="button"
							onClick={() => {
								setRename(connection);
								setRenameLabel(connection.label);
							}}
						>
							Rename
						</button>
					)}
					{profile !== undefined && !local && (
						<button
							className="shared-connection-card__secondary-action"
							disabled={busy !== undefined}
							type="button"
							onClick={() =>
								setConfirm({ action: 'forget', row: connection })
							}
						>
							Forget
						</button>
					)}
					{profile !== undefined &&
						!local &&
						canRevoke &&
						onRevoke !== undefined && (
							<button
								className="shared-connection-card__danger-action"
								disabled={busy !== undefined}
								type="button"
								onClick={() =>
									setConfirm({ action: 'revoke', row: connection })
								}
							>
								Revoke access
							</button>
						)}
					{profile !== undefined &&
						canExpose &&
						onExpose !== undefined &&
						profile.id === currentId &&
						profile.status === 'connected' && (
							<button
								className="shared-connection-card__secondary-action"
								disabled={busy !== undefined}
								type="button"
								onClick={() =>
									void mutate(
										`expose:${profile.id}`,
										() => onExpose(profile),
										'Server exposure enabled.',
									)
								}
							>
								Expose server
							</button>
						)}
				</div>
			</div>
		);
	};

	const emptyCopy =
		visibleConnections.length === 0 && !showPair ? (
			<div className="shared-connections__empty">
				<p className="shared-connections__empty-title">
					No saved servers yet
				</p>
				<p>
					Add a server with its pairing link. You can return here to open it
					whenever you need it.
				</p>
			</div>
		) : null;

	const statusBlocks = (
		<>
			{state === 'loading' && (
				<p role="status" aria-busy="true">
					Loading connections…
				</p>
			)}
			{state === 'empty' && (
				<p role="status">No saved servers are available.</p>
			)}
			{state === 'unavailable' && (
				<p role="status">Connection management is unavailable in this host.</p>
			)}
			{state === 'failed' && (
				<div role="alert">
					<p>{error ?? 'Terminay could not load connections.'}</p>
					{onRetry === undefined ? null : (
						<button type="button" onClick={onRetry}>
							Retry connections
						</button>
					)}
				</div>
			)}
			{busy !== undefined && (
				<p role="status" aria-busy="true">
					Applying connection action…
				</p>
			)}
			{message !== undefined && <p role="status">{message}</p>}
			{actionError !== undefined && <p role="alert">{actionError}</p>}
			{pairingProgress === 'connection-lost' && !showPair ? (
				<div role="alert" className="shared-connections__pairing-recovery">
					<p>{PAIRING_CONNECTION_LOST_COPY}</p>
					<button type="button" onClick={onPairingProgressDismiss}>
						Dismiss
					</button>
				</div>
			) : null}
		</>
	);

	const renameForm = rename !== undefined && (
		<form
			aria-label="Rename connection"
			className="shared-connections__action-panel"
			onSubmit={(event) => {
				event.preventDefault();
				const row = rename;
				const label = renameLabel.trim();
				if (label.length === 0) {
					setRenameAsked(true);
					event.currentTarget.querySelector('input')?.focus();
					return;
				}
				setRenameAsked(false);
				void mutate(
					'rename',
					async () => {
						if (row.profile === undefined)
							await onRenameServer?.(row.id, label);
						else {
							await onRename?.(row.profile, label);
							profileStore?.rename(row.id, label);
						}
						setRename(undefined);
					},
					'Connection renamed.',
				);
			}}
		>
			<div className="shared-connections__action-panel-fields">
				<label>
					Connection name
					<input
						value={renameLabel}
						maxLength={256}
						aria-invalid={renameMissing === undefined ? undefined : true}
						onChange={(event) => setRenameLabel(event.target.value)}
					/>
				</label>
				{renameMissing === undefined ? null : (
					<span role="alert">{renameMissing}</span>
				)}
			</div>
			<div className="shared-connections__action-panel-actions">
				<button type="submit">
					Save name
				</button>
				<button type="button" onClick={() => setRename(undefined)}>
					Cancel
				</button>
			</div>
		</form>
	);

	const confirmPanel = confirm !== undefined && (
		<section
			aria-label={`Confirm ${confirm.action}`}
			className="shared-production-route__card shared-connections__action-panel"
		>
			<strong>
				{confirm.action === 'revoke'
					? 'Revoke server access?'
					: `Forget ${confirm.row.label}?`}
			</strong>
			<p>
				{confirm.action === 'revoke'
					? 'This invalidates this device on the server.'
					: forgetText(confirm.row)}
			</p>
			<div className="shared-connections__action-panel-actions">
				<button
					type="button"
					className="shared-connections__confirm-action"
					onClick={confirmDestructiveAction}
				>
					Confirm {confirm.action}
				</button>
				<button type="button" onClick={() => setConfirm(undefined)}>
					Cancel
				</button>
			</div>
		</section>
	);

	const submitPairing = () => {
		const value = pairingUrl;
		const attemptId = nextPairingAttemptId();
		activePairingAttempt.current = attemptId;
		void mutate(
			'pair',
			async () => {
				try {
					await onPairingHandoff?.({
						attemptId,
						pairingUrl: value,
					});
				} catch (cause) {
					// A cancelled attempt rejects by design; that is the
					// user's own decision, not an error to report.
					if (cancelledPairingAttempts.current.delete(attemptId))
						return false;
					throw cause;
				} finally {
					if (activePairingAttempt.current === attemptId)
						activePairingAttempt.current = null;
				}
				if (cancelledPairingAttempts.current.delete(attemptId))
					return false;
				setPairingUrl('');
				// Back to the list only if the person is still on Add server.
				if (showingPair.current) setReturnToList(true);
				setShowPair(false);
				onServersChanged?.();
			},
			'Server added.',
		);
	};
	const cancelPairing = () => {
		const attemptId = activePairingAttempt.current;
		if (attemptId !== null && onPairingCancel !== undefined) {
			cancelledPairingAttempts.current.add(attemptId);
			onPairingCancel(attemptId);
		}
		setShowPair(false);
		setReturnToList(true);
		onPairingPanelClose?.();
	};

	const pairPanel = showPair && (
		<>
			<form
				aria-label="Add connection"
				className="shared-connections__action-panel shared-connections__pair"
				onSubmit={(event) => {
					event.preventDefault();
					submitPairing();
				}}
			>
				<div className="shared-connections__action-panel-fields">
					<label>
						Pairing URL
						<input
							type="url"
							value={pairingUrl}
							onChange={(event) => setPairingUrl(event.target.value)}
							placeholder="https://"
							required
						/>
					</label>
				</div>
				<PairingAttemptStatus
					approval={pairingApproval}
					busy={busy === 'pair'}
					progress={pairingProgress}
				/>
				<div className="shared-connections__action-panel-actions">
					<button type="submit" disabled={busy === 'pair'}>
						{busy === 'pair' ? 'Pairing…' : 'Continue pairing'}
					</button>
					<button type="button" onClick={cancelPairing}>
						Cancel
					</button>
				</div>
			</form>
			{presentation !== 'pairing' && (
				<ServerInstallGuide version={appVersion} />
			)}
		</>
	);

	/** What Settings shows above a detail: a problem, never a success. */
	const settingsNotices = (
		<>
			{state === 'failed' ? (
				<Banner
					role="alert"
					title={error ?? 'Terminay could not load connections.'}
					{...(onRetry === undefined
						? {}
						: { action: { label: 'Retry connections', onPress: onRetry } })}
				/>
			) : null}
			{state === 'unavailable' ? (
				<Banner title="Connection management is unavailable in this host." />
			) : null}
			{actionError !== undefined ? (
				<Banner role="alert" title={actionError} />
			) : null}
			{pairingProgress === 'connection-lost' && !showPair ? (
				<Banner
					role="alert"
					title={PAIRING_CONNECTION_LOST_COPY}
					{...(onPairingProgressDismiss === undefined
						? {}
						: {
								action: {
									label: 'Dismiss',
									onPress: onPairingProgressDismiss,
								},
							})}
				/>
			) : null}
			{message === undefined ? null : <Happened text={message} announced={announced} />}
		</>
	);
	const pairingStatusShown =
		pairingApproval !== null || busy === 'pair' || pairingProgress !== null;

	/** Add server, as Settings draws it: the link in a card, then how to get one. */
	const settingsPairPanel = (
		<>
			<Section title="Pairing link">
				<Form
					card
					label="Add connection"
					onSubmit={() => {
						// The browser's own check of the link, as before this was a card.
						const input = pairingInput.current;
						if (input !== null && !input.checkValidity()) {
							input.reportValidity();
							return 'pairingUrl';
						}
						submitPairing();
						return undefined;
					}}
				>
					<Field
						label="Pairing URL"
						name="pairingUrl"
						type="url"
						inputRef={pairingInput}
						value={pairingUrl}
						onChange={setPairingUrl}
						placeholder="https://"
						required
						help="Paste the pairing link from a Terminay server."
					/>
					{pairingStatusShown ? (
						<div className="tds-card-part settings-pairing-status">
							<PairingAttemptStatus
								approval={pairingApproval}
								busy={busy === 'pair'}
								progress={pairingProgress}
							/>
						</div>
					) : null}
					<Actions>
						<Button kind="primary" type="submit" busy={busy === 'pair'}>
							Continue pairing
						</Button>
						<Button onClick={cancelPairing}>Cancel</Button>
					</Actions>
				</Form>
			</Section>
			<ServerInstallGuide card version={appVersion} />
		</>
	);

	if (presentation === 'pairing') {
		return (
			<div className="shared-connections" data-shared-route-body="connections">
				{statusBlocks}
				{pairPanel}
			</div>
		);
	}

	if (presentation === 'settings' && settings?.part === 'exposure') {
		return settings.render({
			detail: (
				<div data-shared-route-body="connections">
					{settingsNotices}
					{exposurePanel}
					{settings.exposureDetail}
				</div>
			),
			detailTitle: settings.exposureLabel,
		});
	}

	if (presentation === 'settings' && settings !== undefined) {
		const exposureAvailable =
			exposurePanel !== undefined && settings.part !== 'servers';
		const requested = settings.selectedId;
		const selectedId = showPair
			? undefined
			: requested === exposureId && exposureAvailable
				? exposureId
				: requested !== undefined &&
						visibleConnections.some((connection) => connection.id === requested)
					? requested
					: exposureAvailable
						? exposureId
						: visibleConnections[0]?.id;
		const inspected = visibleConnections.find(
			(connection) => connection.id === selectedId,
		);
		const select = (id: string) => {
			settings.onSelect(id);
			setShowPair(false);
			setRename(undefined);
			setConfirm(undefined);
		};
		const sections: SettingsListSection[] = [
			...(exposureAvailable
				? [
						{
							id: 'this-server',
							label: 'This server',
							items: [
								{
									id: exposureId,
									label: settings.exposureLabel,
									...(settings.exposureStatus === undefined
										? {}
										: { status: settings.exposureStatus }),
									tone: settings.exposureActive ? ('ok' as const) : ('off' as const),
								},
							],
						},
					]
				: []),
			{
				id: 'saved-servers',
				label: 'Saved servers',
				// Beside This server the list is never empty, so it says where
				// saved servers will appear; alone, the whole section says so.
				...(exposureAvailable
					? { emptyNote: 'Servers this computer connects to appear here.' }
					: {}),
				items: visibleConnections.map((connection) => ({
					id: connection.id,
					label: connection.label,
					status:
						connection.synced
							? 'In your account · not opened here'
							: connection.status === undefined
							? 'Saved · not attached'
							: connection.attached === true
								? `${statusLabel(connection.status)} · attached`
								: statusLabel(connection.status),
					tone: statusTone(connection.status),
				})),
			},
		];
		const list = (
			<SettingsListColumn
				title={settings.part === 'servers' ? 'Servers' : 'Remote access'}
			>
				{returnToList ? <ReturnToList onReturned={() => setReturnToList(false)} /> : null}
				{settingsNotices}
				<SettingsListSections
					label={settings.part === 'servers' ? 'Servers' : 'Remote access'}
					sections={sections}
					selectedId={selectedId}
					onSelect={select}
				/>
			</SettingsListColumn>
		);
		const renderServerDetail = (row: ServerRow) => {
			const profile = row.profile;
			const isCurrent = row.id === currentId;
			const renaming = rename?.id === row.id;
			const confirming = confirm?.row.id === row.id ? confirm.action : undefined;
			const forgettable = canForget(row);
			const revocable =
				profile !== undefined &&
				!row.isLocal &&
				canRevoke &&
				onRevoke !== undefined;
			const statusDescription = row.synced
				? 'In your account and not opened on this computer yet. Opening it connects this computer, with no pairing link.'
				: row.status === undefined
					? 'Saved on this computer and not attached to this window. Attach it from the connection menu.'
					: row.attached === true
						? 'Attached to this window.'
						: isCurrent
							? 'The server this window is connected to.'
							: 'Attach it to a window from the connection menu.';
			const dangerRow = (
				action: 'forget' | 'revoke',
				label: string,
				description: string,
			) =>
				confirming === action ? (
					<section
						key={action}
						aria-label={`Confirm ${action}`}
						className="tds-card-part settings-danger-confirm"
					>
						<h4 className="settings-danger-confirm-title">
							{action === 'revoke'
								? `Revoke this device's access to ${row.label}?`
								: `Forget ${row.label}?`}
						</h4>
						<p>
							{action === 'revoke'
								? 'This invalidates this device on the server and closes its connections. Connecting again needs a new pairing link.'
								: forgetText(row)}
						</p>
						<div className="settings-danger-confirm-actions">
							<Button
								// The confirmation replaces the button that opened it;
								// Cancel is the safe place for keyboard focus to land.
								autoFocus
								onClick={() => setConfirm(undefined)}
							>
								Cancel
							</Button>
							<Button
								kind="danger-filled"
								off={busy !== undefined}
								onClick={confirmDestructiveAction}
							>
								{action === 'revoke' ? 'Revoke access' : 'Forget server'}
							</Button>
						</div>
					</section>
				) : (
					<Row
						key={action}
						title={label}
						detail={description}
						wrap
						action={
							<Button
								kind="danger"
								off={busy !== undefined}
								onClick={() => {
									setRename(undefined);
									setConfirm({ action, row });
								}}
							>
								{action === 'revoke' ? 'Revoke access…' : 'Forget…'}
							</Button>
						}
					/>
				);
			const actions = [
				profile !== undefined && onSelect !== undefined && (
					<Button
						key="select"
						off={busy !== undefined}
						onClick={() =>
							void mutate(
								`select:${profile.id}`,
								async () => {
									await onSelect(profile);
									profileStore?.select(profile.id);
								},
								`Switched to ${row.label}.`,
							)
						}
					>
						{isCurrent ? 'Reconnect' : `Switch to ${row.label}`}
					</Button>
				),
				profile !== undefined &&
					canExpose &&
					onExpose !== undefined &&
					isCurrent &&
					profile.status === 'connected' && (
						<Button
							key="expose"
							off={busy !== undefined}
							onClick={() =>
								void mutate(
									`expose:${profile.id}`,
									() => onExpose(profile),
									'Server exposure enabled.',
								)
							}
						>
							Expose server
						</Button>
					),
				row.synced === true && selectServer !== undefined && (
					<Button
						key="open"
						kind="primary"
						off={busy !== undefined}
						onClick={() =>
							void mutate(
								`open:${row.id}`,
								() => selectServer(row.id),
								`Opened ${row.label}.`,
							)
						}
					>
						{busy === `open:${row.id}` ? 'Opening…' : 'Open'}
					</Button>
				),
				canRename(row) && (
					<Button
						key="rename"
						off={busy !== undefined}
						onClick={() => {
							setConfirm(undefined);
							setRename(row);
							setRenameLabel(row.label);
						}}
					>
						Rename
					</Button>
				),
			].filter(Boolean);
			const saveName = () => {
				const label = renameLabel.trim();
				if (label.length === 0) {
					setRenameAsked(true);
					return 'connection-name';
				}
				setRenameAsked(false);
				void mutate(
					'rename',
					async () => {
						if (row.profile === undefined)
							await onRenameServer?.(row.id, label);
						else {
							await onRename?.(row.profile, label);
							profileStore?.rename(row.id, label);
						}
						setRename(undefined);
					},
					'Connection renamed.',
				);
				return undefined;
			};
			return (
				<section aria-label={row.label} data-settings-server-detail="">
					<Section title="Connection">
						<Form
							card
							label={renaming ? 'Rename connection' : 'Connection'}
							{...(renaming ? { onSubmit: saveName } : {})}
						>
							<Row
								title="Status"
								detail={statusDescription}
								wrap
								value={
									<span data-settings-server-status="">
										{row.synced ? (
											'In your account'
										) : row.status === undefined ? (
											'Saved'
										) : (
											<Status
												status={statusWord(row.status)}
												{...(row.status === 'offline'
													? {}
													: { detail: row.status })}
											/>
										)}
									</span>
								}
							/>
							{row.origin !== undefined && (
								<Row
									title="Address"
									value={<code className="settings-code">{row.origin}</code>}
								/>
							)}
							{renaming ? (
								<Field
									label="Connection name"
									name="connection-name"
									value={renameLabel}
									maxLength={256}
									error={renameMissing}
									onChange={setRenameLabel}
								/>
							) : null}
							{renaming ? (
								<Actions>
									<Button kind="primary" type="submit">
										Save name
									</Button>
									<Button onClick={() => setRename(undefined)}>Cancel</Button>
								</Actions>
							) : actions.length > 0 ? (
								<Actions>{actions}</Actions>
							) : null}
						</Form>
					</Section>
					{!renaming && (forgettable || revocable) && (
						<div className="settings-danger-zone">
							<Section title="Danger zone">
								<Form card label="Danger zone">
									{forgettable &&
										dangerRow(
											'forget',
											'Forget this server',
											inAccount(row)
												? 'Remove it from your account and from every device signed in to it.'
												: "Remove it and this device's key for it from this computer. The server keeps this device's access.",
										)}
									{revocable &&
										dangerRow(
											'revoke',
											'Revoke access',
											'Invalidate this device on the server and close its connections.',
										)}
								</Form>
							</Section>
						</div>
					)}
				</section>
			);
		};
		const detail = (
			<div data-shared-route-body="connections">
				{returnToList ? <ReturnToList onReturned={() => setReturnToList(false)} /> : null}
				{settingsNotices}
				{showPair ? (
					settingsPairPanel
				) : selectedId === exposureId ? (
					<>
						{exposurePanel}
						{settings.exposureDetail}
					</>
				) : inspected !== undefined ? (
					renderServerDetail(inspected)
				) : visibleConnections.length === 0 ? (
					<Section title="Saved servers">
						<Form card label="Saved servers">
							<EmptyState
								text="No saved servers yet. Add a server with its pairing link, and return here to open it whenever you need it."
							/>
						</Form>
					</Section>
				) : null}
			</div>
		);
		const listActions = canShowPair ? (
			<AddServerButton
				onClick={() => {
					setShowPair(true);
					setRename(undefined);
					setConfirm(undefined);
				}}
			/>
		) : undefined;
		// Nothing to list: one empty state is the whole section (rule 42).
		const empty =
			// Only once the list has loaded: loading, failure and an
			// unavailable host each say so instead.
			!exposureAvailable &&
			(state === 'ready' || state === 'empty') &&
			visibleConnections.length === 0 ? (
				<div data-shared-route-body="connections">
					{settingsNotices}
					<Form card label="Saved servers">
						<EmptyState text="No saved servers yet. Add one with Add server… and its pairing link, then return here to open it whenever you need it." />
					</Form>
				</div>
			) : undefined;
		return settings.render({
			list,
			...(listActions === undefined ? {} : { listActions }),
			...(empty === undefined ? {} : { empty }),
			detail,
			detailTitle: showPair
				? 'Add server'
				: selectedId === exposureId
					? settings.exposureLabel
					: (inspected?.label ??
							(settings.part === 'servers' ? 'Servers' : 'Remote access')),
		});
	}

	const actionPanels = (
		<>
			{renameForm}
			{confirmPanel}
			{pairPanel}
		</>
	);

	const pageInner: ReactNode = (
		<>
			{!embedded && (
				<header>
					<p className="shared-connections__eyebrow">Workspace</p>
					<h1>Connections</h1>
					<p>Choose and manage the Terminay server for this workspace.</p>
				</header>
			)}
			{statusBlocks}
			{state === 'empty' && profileActions}
			{state === 'ready' && (
				<>
					<div role="listbox" aria-label="Saved Terminay servers">
						{emptyCopy}
						{visibleConnections.map((connection) =>
							renderConnectionCard(connection),
						)}
					</div>
					{profileActions}
				</>
			)}
			{actionPanels}
		</>
	);

	return (
		<main
			className={`shared-production-route shared-connections${embedded ? ' shared-connections--embedded' : ''}`}
			data-shared-route-body="connections"
		>
			{pageInner}
		</main>
	);
}

/** Shows the list again once the open server or the Add server page is gone. */
function ReturnToList({ onReturned }: Readonly<{ onReturned: () => void }>) {
	const { showList } = useSettingsShellNavigation();
	useEffect(() => {
		showList();
		onReturned();
	}, [showList, onReturned]);
	return null;
}

/** In the page header: opens the pair form in place of the list. */
function AddServerButton({ onClick }: Readonly<{ onClick: () => void }>) {
	const { showDetail } = useSettingsShellNavigation();
	return (
		<Button
			onClick={() => {
				onClick();
				showDetail();
			}}
		>
			Add server…
		</Button>
	);
}

/** Says what was done as a toast on the Settings page it is drawn in. */
function Happened({
	text,
	announced,
}: Readonly<{ text: string; announced: { current: string | undefined } }>) {
	const toast = useToast();
	useEffect(() => {
		if (announced.current === text) return;
		announced.current = text;
		toast({ text });
	}, [announced, toast, text]);
	return null;
}
