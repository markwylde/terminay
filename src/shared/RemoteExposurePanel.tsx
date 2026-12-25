import {
	Actions,
	Banner,
	Button,
	EmptyState,
	Form,
	formatAgo,
	formatFull,
	formatWhen,
	Row,
	Section,
	useConfirm,
} from '@terminay/design-system';
import { useState } from 'react';
import {
	groupLiveConnectionsByDevice,
	liveWindowsLabel,
} from './liveConnectionsByDevice';
import type { RemoteAccessStatusClient } from '../services/remoteAccessStatusClient';
import { useRemoteAccessController } from '../workspace/useRemoteAccessController';
import { JoinedDevicesSection } from './JoinedDevices';
import { LostDevice } from './lostDevice/LostDeviceChecklist';
import { RemotePairingModal } from './RemotePairingModal';
import {
	deviceDisplayName,
	deviceNameIsAbbreviated,
} from './deviceDisplayName';

export function RemoteExposurePanel({
	openSettings,
	statusClient,
}: Readonly<{
	openSettings: (sectionId: string) => Promise<void>;
	statusClient?: RemoteAccessStatusClient;
}>) {
	const remote = useRemoteAccessController(statusClient, openSettings);
	const confirm = useConfirm();
	const [busyDeviceId, setBusyDeviceId] = useState<string>();
	const [busyConnectionId, setBusyConnectionId] = useState<string>();
	const [revealedDeviceId, setRevealedDeviceId] = useState<string>();
	const status = remote.status;
	const pairedDevices = status?.pairedDevices ?? [];
	const activeConnections = status?.connections ?? [];
	const pendingApprovals = remote.pendingApprovals;
	const webRtcUnavailable =
		!status?.isRunning && status?.webRtcStatus === 'error';
	const summary = status?.isRunning
		? 'This server is ready for remote connections.'
		: webRtcUnavailable
			? 'Remote access could not start.'
			: 'Remote access is ready.';
	const description = status?.isRunning
		? 'Create a pairing link for a new browser or Desktop, approve its match code here, then manage trusted devices.'
		: webRtcUnavailable
			? (status?.errorMessage ??
				'WebRTC exposure is unavailable. Check Remote access settings.')
			: 'Expose this server to create a secure WebRTC pairing link.';
	const toggleOff = remote.isToggling || webRtcUnavailable;

	const revokeDevice = async (deviceId: string, name: string) => {
		const yes = await confirm({
			title: `Revoke ${name}?`,
			body: 'It loses access to this server and its connections close. It must pair again to come back. If this server is synced, sync stops until you turn it on again; sign a lost device out of your account too. This cannot be undone.',
			verb: 'Revoke',
		});
		if (!yes) return;
		setBusyDeviceId(deviceId);
		try {
			await remote.revokeDevice(deviceId);
		} finally {
			setBusyDeviceId(undefined);
		}
	};

	const closeConnection = async (connectionId: string) => {
		setBusyConnectionId(connectionId);
		try {
			await remote.closeConnection(connectionId);
		} finally {
			setBusyConnectionId(undefined);
		}
	};

	const resetIdentity = async () => {
		const count = pairedDevices.length;
		const yes = await confirm({
			title: 'Reset the server identity?',
			body: `${count} ${count === 1 ? 'device' : 'devices'} will lose trust and must pair again. The server gets a new key. This cannot be undone.`,
			verb: 'Reset',
		});
		if (yes) void remote.resetIdentity();
	};

	return (
		<section aria-label="Server exposure" data-remote-exposure="">
			{/* The exposure card already shows an error that stopped exposure. */}
			{remote.statusMessage && remote.statusMessage !== description ? (
				<Banner title={remote.statusMessage} />
			) : null}
			<JoinedDevicesSection
				devices={status?.joinedDevices ?? []}
				onKeep={remote.keepDevice}
				onRevoke={remote.revokeDevice}
			/>
			<Section title="Exposure">
				<Form card label="Exposure">
					<Row
						title={summary}
						detail={description}
						wrap
						value={status?.isRunning ? 'Exposed' : 'Not exposed'}
					/>
					<Row
						title="WebRTC exposure"
						detail="Terminay uses an authenticated WebRTC connection. The pairing link enrolls one device; later visits use that device’s identity."
						wrap
					/>
					<Row title="Trusted devices" value={pairedDevices.length} />
					<Row title="Live connections" value={activeConnections.length} />
					<div data-remote-exposure-actions="">
						<Actions>
							<Button
								kind={status?.isRunning ? 'outlined' : 'primary'}
								busy={remote.isToggling}
								off={toggleOff}
								onClick={() => void remote.toggleExposure()}
							>
								{status?.isRunning ? 'Stop exposure' : 'Expose this server…'}
							</Button>
							{status?.isRunning ? (
								<Button
									off={toggleOff}
									onClick={() => void remote.openPairingQr()}
								>
									Create pairing link
								</Button>
							) : null}
						</Actions>
					</div>
				</Form>
			</Section>
			{pendingApprovals.length > 0 ? (
				<Section title="Waiting for approval">
					<Form card label="Devices waiting for approval">
						<Row
							title="Check the match code"
							detail="Approve only when the code on the device matches the code shown here."
							wrap
						/>
						{pendingApprovals.map((approval) => (
							<Row
								key={approval.approvalId}
								title={approval.deviceName}
								wrap
								detail={
									<>
										Match code{' '}
										<code className="settings-remote-match-code">
											{approval.matchCode}
										</code>
										, expires {formatExpiry(approval.expiresAt)}
									</>
								}
								action={
									<>
										<Button
											off={remote.busyApprovalId === approval.approvalId}
											onClick={() =>
												void remote.approveDevice(approval.approvalId)
											}
										>
											Approve
										</Button>
										<Button
											kind="danger"
											off={remote.busyApprovalId === approval.approvalId}
											onClick={() => void remote.denyDevice(approval.approvalId)}
										>
											Deny
										</Button>
									</>
								}
							/>
						))}
					</Form>
				</Section>
			) : null}
			<Section title="Trusted devices">
				<Form card label="Trusted devices">
					{pairedDevices.length === 0 ? (
						<EmptyState text="No trusted devices yet. Devices that pair with this server appear here." />
					) : (
						pairedDevices.map((device) => {
							const revealed = revealedDeviceId === device.deviceId;
							const name = deviceDisplayName(device.name);
							return (
								<Row
									key={device.deviceId}
									title={<span title={device.name}>{name}</span>}
									wrap
									detail={
										<>
											<span title={fullSeen(device.lastSeenAt)}>
												Last seen {formatSeen(device.lastSeenAt)}
											</span>
											{revealed ? (
												<span className="settings-remote-device-agent">
													{device.name}
												</span>
											) : null}
										</>
									}
									action={
										<>
											{deviceNameIsAbbreviated(device.name) ? (
												<Button
													kind="quiet"
													aria-expanded={revealed}
													aria-label={`${revealed ? 'Hide details' : 'Details'} of ${name}`}
													onClick={() =>
														setRevealedDeviceId((current) =>
															current === device.deviceId
																? undefined
																: device.deviceId,
														)
													}
												>
													{revealed ? 'Hide details' : 'Details'}
												</Button>
											) : null}
											<Button
												kind="danger"
												aria-label={`Revoke ${name}…`}
												busy={busyDeviceId === device.deviceId}
												onClick={() => void revokeDevice(device.deviceId, name)}
											>
												Revoke…
											</Button>
										</>
									}
								/>
							);
						})
					)}
				</Form>
			</Section>
			<LostDevice />
			<Section title="Active connections">
				<Form card label="Active connections">
					{activeConnections.length === 0 ? (
						<EmptyState text="No active browser connections. Live sessions streaming to remote clients appear here." />
					) : (
						groupLiveConnectionsByDevice(activeConnections).map((connection) => (
							<Row
								key={connection.deviceId}
								title={`${connection.deviceName}${
									connection.windowCount > 1
										? ` · ${liveWindowsLabel(connection.windowCount)}`
										: ''
								}`}
								wrap
								action={
									<Button
										aria-label={`Close the connection from ${connection.deviceName}`}
										busy={busyConnectionId === connection.connectionId}
										onClick={() => void closeConnection(connection.connectionId)}
									>
										Close
									</Button>
								}
							/>
						))
					)}
				</Form>
			</Section>
			<Section title="Server identity">
				<Form card label="Server identity">
					<Row
						title="Reset server identity"
						detail="Resetting creates a new server key, revokes every paired device, and requires each one to pair again."
						wrap
						action={
							<Button
								kind="danger"
								busy={remote.isResettingIdentity}
								onClick={() => void resetIdentity()}
							>
								Reset server identity…
							</Button>
						}
					/>
				</Form>
			</Section>
			{remote.isPairingModalOpen ? (
				<RemotePairingModal
					busy={remote.busyApprovalId !== null}
					expiresAt={remote.pairingExpiresAt}
					onApprove={(approvalId) => void remote.approveDevice(approvalId)}
					onClose={remote.closePairingModal}
					onDeny={(approvalId) => void remote.denyDevice(approvalId)}
					pairingUrl={remote.pairingUrl}
					pendingApproval={remote.pendingApproval}
					qrCodeDataUrl={remote.visibleQrCodeDataUrl}
					statusMessage={remote.status?.webRtcStatusMessage}
					success={remote.pairingOutcome === 'success'}
				/>
			) : null}
		</section>
	);
}

function timeOf(value: string | null): number | undefined {
	if (value === null) return undefined;
	const time = new Date(value).getTime();
	return Number.isNaN(time) ? undefined : time;
}

function formatSeen(value: string | null): string {
	if (value === null) return 'never';
	const time = timeOf(value);
	return time === undefined ? 'unknown' : formatAgo(time);
}

/** The full date and time, for the tooltip of a short one. */
function fullSeen(value: string | null): string | undefined {
	const time = timeOf(value);
	return time === undefined ? undefined : formatFull(time);
}

function formatExpiry(value: string | null): string {
	if (value === null) return 'never';
	const time = timeOf(value);
	return time === undefined ? 'unknown' : formatWhen(time);
}
