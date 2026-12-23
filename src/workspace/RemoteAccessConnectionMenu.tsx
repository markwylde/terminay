import { ChevronDown, Settings2, TriangleAlert } from 'lucide-react';
import {
	groupLiveConnectionsByDevice,
	liveWindowsLabel,
} from '../shared/liveConnectionsByDevice';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import {
	JoinedDevicesMenuSection,
	type JoinedDevicesProps,
} from '../shared/JoinedDevices';
import { friendlyPairingActionError } from '../shared/pairingActionError';
import { useConnections } from '../shared/connections/ConnectionsContext';
import type { RemoteAccessStatus } from '../types/terminay';
import { ConnectionsControl } from './ConnectionsControl';
import { HeaderPopup } from './HeaderPopup';
import { useServerUpgradeProgress } from './ServerUpgradeBoardHost.tsx';
import { upgradeAvailableSuffix } from './serverUpgradeModel.ts';

/** The title of the warning the header badge stands for. The menu shows it
 * beside the same mark, and the button's name says it (rules 7 and 9). */
export const REMOTE_ACCESS_WARNING_TITLE = 'Remote access unavailable';

export type ConnectionSwitcherEntry = {
	id: string;
	isLocal: boolean;
	label: string;
	selected: boolean;
	status: string;
};

export function RemoteAccessConnectionMenu(props: {
	connectionSwitcherEntries?: readonly ConnectionSwitcherEntry[];
	currentServerLabel: string;
	errorMessage?: string | null;
	/** Whether the window's server is this machine's own (Desktop Local). Only
	 * it can be "not exposed", as in the status bar. Absent, it is assumed. */
	isDesktopLocal?: boolean;
	isOpen: boolean;
	isToggling: boolean;
	menuRef: RefObject<HTMLDivElement | null>;
	/** Answer for a device that joined through sync. */
	onKeepDevice?: JoinedDevicesProps['onKeep'];
	onRevokeDevice?: JoinedDevicesProps['onRevoke'];
	onOpenConnection: () => void;
	onOpenPairingQr: () => void;
	onSelectConnection?: (profileId: string) => void;
	/** Go to a server the window already holds: the same act as activating one
	 * of its tabs. Absent hosts fall back to publishing the active server. */
	onSelectServer?: (serverId: string) => void;
	onSwitchConnections?: () => void;
	onToggleExposure: () => void;
	onToggleMenu: () => void;
	/** Escape or a press outside it. */
	onCloseMenu: () => void;
	/** Why the last exposure or pairing action failed. It tints the button,
	 * so the badge and the menu explain it too. */
	remoteActionError?: string | null;
	/** The version the active tab's server reports available. It describes that
	 * server only, and is never set for Local. */
	serverUpgradeVersion?: string;
	/** A row for each attached server that has an upgrade to show. */
	serverUpgrades?: ReactNode;
	status: RemoteAccessStatus | null;
	tone: string;
}) {
	const { status } = props;
	const {
		connections,
		currentProfileId,
		openServerWindow,
		profiles,
		refreshProfiles,
		selectServer,
	} = useConnections();
	const windowUpgrade = useServerUpgradeProgress(connections[0]?.profileId);
	const [switchingProfileId, setSwitchingProfileId] = useState<string>();
	const [switchError, setSwitchError] =
		useState<Readonly<{ profileId: string; message: string }>>();
	// A successful switch replaces this document, so only a failure, or opening
	// another window, ever comes back here.
	const act = (profileId: string, action: (id: string) => Promise<void>) => {
		setSwitchError(undefined);
		setSwitchingProfileId(profileId);
		void action(profileId)
			.catch((cause: unknown) =>
				setSwitchError({
					profileId,
					message: friendlyPairingActionError(cause),
				}),
			)
			.finally(() => setSwitchingProfileId(undefined));
	};
	// Remembered connections change outside this window: pairing runs in the
	// Remote Control window. Ask the host again whenever the menu opens so a
	// server saved since the last look is listed.
	const { isOpen } = props;
	useEffect(() => {
		if (isOpen) refreshProfiles();
	}, [isOpen, refreshProfiles]);
	// Connecting can outlast the menu. A failure nobody has seen yet stays, and
	// marks the button, until the menu has shown it.
	const errorSeen = useRef(false);
	useEffect(() => {
		if (isOpen) errorSeen.current = switchError !== undefined;
		else if (errorSeen.current) {
			errorSeen.current = false;
			setSwitchError(undefined);
		}
	}, [isOpen, switchError]);
	const unseenSwitchError = !isOpen && switchError !== undefined;
	const switcherEntries = props.connectionSwitcherEntries ?? [];
	const connectionCount = status?.connections.length ?? 0;
	const webRtcUnavailable =
		!status?.isRunning && status?.webRtcStatus === 'error';
	// What stops this server being exposed, while it is not. The header badge
	// stands for it and the menu says it in words.
	// The same condition tints the button (useRemoteAccessController).
	const warningReason = status?.isRunning
		? null
		: status?.configurationIssue ||
			status?.errorMessage ||
			props.remoteActionError ||
			null;
	// Exposed while remote access runs. Only the Desktop Local server is ever
	// "not exposed", as the status bar says; another server is reachable by
	// definition, so its name gives no exposure word while it is stopped.
	// Before the status arrives nothing is known.
	const exposureWord =
		status === null
			? null
			: status.isRunning
				? 'exposed'
				: props.isDesktopLocal === false
					? null
					: 'not exposed';
	const joinedDevices = status?.joinedDevices ?? [];
	const nameParts = [
		'Open connection menu',
		props.currentServerLabel,
		...(exposureWord === null ? [] : [exposureWord]),
		...(connectionCount > 0
			? [
					`${connectionCount} active connection${connectionCount === 1 ? '' : 's'}`,
				]
			: []),
		...(warningReason === null ? [] : [REMOTE_ACCESS_WARNING_TITLE]),
		...(unseenSwitchError ? ['Could not open a server'] : []),
		...(joinedDevices.length === 0
			? []
			: [
					`${joinedDevices.length} ${joinedDevices.length === 1 ? 'device' : 'devices'} joined through sync`,
				]),
	];
	const buttonState = `${nameParts.join(', ')}${upgradeAvailableSuffix(props.serverUpgradeVersion)}`;
	// The untitled diagnostics say only what the warning does not already say,
	// each once: an error while running (no badge then, but it still matters)
	// and the route's own message, or the build requirement in its place.
	const routeMessage =
		status?.webRtcStatusMessage ??
		(warningReason === null && webRtcUnavailable
			? 'The required WebRTC runtime or authenticated signaling registrar is missing.'
			: null);
	const diagnostics = [
		...new Set([status?.isRunning ? status.errorMessage : null, routeMessage]),
	].filter(
		(message): message is string => Boolean(message) && message !== warningReason,
	);
	return (
		<div
			ref={props.menuRef}
			className={`remote-access-status${status?.isRunning ? ' remote-access-status--active' : ''}${props.isOpen ? ' remote-access-status--open' : ''}`}
		>
			<button
				type="button"
				className={`remote-access-button ${props.tone}`.trim()}
				onClick={props.onToggleMenu}
				title={buttonState}
				aria-label={buttonState}
				aria-haspopup="menu"
				aria-expanded={props.isOpen}
			>
				{/* Exposure state and the connection count live in the workspace
				    status bar; the header only names the server. */}
				<span className="remote-access-button__label">
					{props.currentServerLabel}
				</span>
				{/* Not an exposure indicator: it appears only while the server the
				    active tab belongs to has a newer release to move to. */}
				{props.serverUpgradeVersion === undefined ? null : (
					<TriangleAlert
						className="remote-access-button__upgrade"
						size={12}
						aria-hidden="true"
						data-server-upgrade-indicator={props.serverUpgradeVersion}
					/>
				)}
				{warningReason !== null ||
				unseenSwitchError ||
				joinedDevices.length > 0 ? (
					<span
						className="remote-access-button__badge remote-access-button__badge--warning"
						aria-hidden="true"
					>
						!
					</span>
				) : null}
				<ChevronDown
					className="remote-access-button__chevron"
					size={12}
					aria-hidden="true"
				/>
			</button>
			<HeaderPopup
				anchor={props.menuRef}
				open={props.isOpen}
				onClose={props.onCloseMenu}
				title="Connection menu"
				width={300}
			>
				<div
					className="remote-access-menu"
					role="menu"
					aria-label="Connection menu"
				>
					{props.onKeepDevice === undefined ||
					props.onRevokeDevice === undefined ? null : (
						<JoinedDevicesMenuSection
							devices={joinedDevices}
							onKeep={props.onKeepDevice}
							onRevoke={props.onRevokeDevice}
						/>
					)}
					<div className="remote-access-menu__section">
						<div className="remote-access-menu__section-header">
							<div className="remote-access-menu__section-label">
								Connections
							</div>
							<button
								type="button"
								className="remote-access-menu__manage"
								onClick={props.onOpenConnection}
								aria-label="Manage connections"
								title="Remote control"
							>
								<Settings2 size={14} aria-hidden="true" />
							</button>
						</div>
						{connections.length > 0 ? (
							// A window shows one server: this lists the servers it could
							// show and switches between them.
							<ConnectionsControl
								{...(connections[0] === undefined
									? {}
									: { connection: connections[0] })}
								{...(currentProfileId === undefined ? {} : { currentProfileId })}
								currentServerLabel={props.currentServerLabel}
								upgradeRestarting={windowUpgrade?.restarting === true}
								{...(selectServer === undefined
									? {}
									: {
											onSwitch: (profileId: string) =>
												act(profileId, selectServer),
										})}
								{...(openServerWindow === undefined
									? {}
									: {
											onOpenWindow: (profileId: string) =>
												act(profileId, openServerWindow),
										})}
								servers={profiles}
								{...(switchError === undefined ? {} : { switchError })}
								{...(switchingProfileId === undefined
									? {}
									: { switchingProfileId })}
							/>
						) : switcherEntries.length ? (
							switcherEntries.map((entry) => (
								<button
									key={entry.id}
									type="button"
									className={`remote-access-menu__connection remote-access-menu__connection--button remote-access-menu__connection--compact${entry.selected ? ' remote-access-menu__connection--selected' : ''}`}
									disabled={
										entry.selected || props.onSelectConnection === undefined
									}
									onClick={() => props.onSelectConnection?.(entry.id)}
									role="menuitemradio"
									aria-checked={entry.selected}
								>
									<span className="remote-access-menu__connection-device">
										{entry.label}
									</span>
								</button>
							))
						) : (
							<div className="remote-access-menu__connection remote-access-menu__connection--compact">
								<span className="remote-access-menu__connection-device">
									{props.currentServerLabel}
								</span>
							</div>
						)}
						{props.onSwitchConnections ? (
							<button
								type="button"
								className="remote-access-menu__item"
								onClick={props.onSwitchConnections}
							>
								<span>Switch connections</span>
							</button>
						) : null}
					</div>
					{props.serverUpgrades ? (
						<div className="remote-access-menu__section">
							<div className="remote-access-menu__section-label">
								Server updates
							</div>
							{props.serverUpgrades}
						</div>
					) : null}
					{props.errorMessage ? (
						<div
							className="remote-access-menu__section remote-access-menu__section--error"
							role="alert"
						>
							<div className="remote-access-menu__section-label">
								Connection error
							</div>
							<div className="remote-access-menu__error">
								{props.errorMessage}
							</div>
						</div>
					) : null}
					<div className="remote-access-menu__section">
						{warningReason === null ? null : (
							<div
								className="remote-access-menu__warning"
								role="note"
								data-connection-warning=""
							>
								<span
									className="remote-access-button__badge remote-access-button__badge--warning"
									aria-hidden="true"
								>
									!
								</span>
								<div className="remote-access-menu__warning-body">
									<div
										className="remote-access-menu__warning-title"
										data-connection-warning-title=""
									>
										{REMOTE_ACCESS_WARNING_TITLE}
									</div>
									<p className="remote-access-menu__warning-reason">
										{warningReason}
									</p>
								</div>
							</div>
						)}
						<button
							type="button"
							className="remote-access-menu__item"
							onClick={props.onToggleExposure}
							disabled={props.isToggling || webRtcUnavailable}
						>
							<span>
								{props.isToggling
									? 'Working…'
									: status?.isRunning
										? 'Stop exposing this server'
										: 'Expose this server…'}
							</span>
							<span
								className={`remote-access-menu__meta${status?.isRunning ? ' remote-access-menu__meta--live' : ''}`}
							>
								{status?.isRunning
									? 'Exposed'
									: webRtcUnavailable
										? 'Unavailable in this build'
										: 'Ready'}
							</span>
						</button>
						<button
							type="button"
							className="remote-access-menu__item"
							onClick={props.onOpenPairingQr}
							disabled={
								props.isToggling || webRtcUnavailable || !status?.isRunning
							}
						>
							<span>Create pairing link</span>
						</button>
						{diagnostics.map((message) => (
							<p key={message} className="remote-access-menu__diagnostic">
								{message}
							</p>
						))}
					</div>
					<div className="remote-access-menu__section">
						<div className="remote-access-menu__section-label">
							Active connections
						</div>
						{status?.connections.length ? (
							groupLiveConnectionsByDevice(status.connections).map((connection) => (
								<div
									key={connection.deviceId}
									className="remote-access-menu__connection remote-access-menu__connection--compact"
								>
									<span className="remote-access-menu__connection-device">
										{connection.deviceName}
										{connection.windowCount > 1
											? ` · ${liveWindowsLabel(connection.windowCount)}`
											: ''}
									</span>
								</div>
							))
						) : (
							<div className="remote-access-menu__empty">
								No active browser connections.
							</div>
						)}
					</div>
				</div>
			</HeaderPopup>
		</div>
	);
}
