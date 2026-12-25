import {
	Button,
	EmptyState,
	Form,
	formatAgo,
	formatFull,
	Placeholder,
	Row,
	Section,
	useConfirm,
} from '@terminay/design-system';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openExternalUrl } from '../../host/nativeActions';
import { useConnections } from '../connections/ConnectionsContext';
import { deviceDisplayName } from '../deviceDisplayName';
import { createServerAccess } from './access';
import {
	type Failure,
	type KnownServer,
	knownServers,
	type ListedDevice,
	PUZED_SESSIONS_URL,
	type Revocation,
	readServer,
	revokeOnServer,
	type ServerAccess,
	type ServerReading,
	shortDeviceId,
} from './model';

/** The entry point, in device management and in Sync. */
export function LostDevice() {
	const [open, setOpen] = useState(false);
	return (
		<div data-lost-device="">
			<Section title="Lost a device?">
				<Form card label="Lost a device?">
					<Row
						title="Lost a device?"
						detail="Signing out, forgetting a server and deleting account data revoke no server access. Work through what does."
						wrap
						action={
							<Button aria-expanded={open} onClick={() => setOpen(!open)}>
								{open ? 'Close checklist' : 'Open checklist'}
							</Button>
						}
					/>
				</Form>
			</Section>
			{open ? <ConnectedChecklist /> : null}
		</div>
	);
}

function ConnectedChecklist() {
	const { connections, primary, profiles, refreshProfiles, serverLane } =
		useConnections();
	useEffect(() => refreshProfiles(), [refreshProfiles]);
	// Read through a ref: a status tick must not re-read every server.
	const held = useRef(connections);
	held.current = connections;
	const access = useMemo(
		() =>
			createServerAccess({
				heldClient: (profileId) =>
					held.current.find((entry) => entry.profileId === profileId)?.client,
				...(serverLane === undefined ? {} : { lane: serverLane }),
			}),
		[serverLane],
	);
	const servers = knownServers(
		profiles,
		primary === undefined
			? undefined
			: {
					profileId: primary.profileId,
					label: primary.label,
					...(primary.serverId === undefined
						? {}
						: { serverId: primary.serverId }),
				},
	);
	return (
		<LostDeviceChecklist
			access={access}
			servers={servers}
			openSessions={() =>
				void openExternalUrl(PUZED_SESSIONS_URL).catch(() => undefined)
			}
		/>
	);
}

/** What the lost device can still do after each thing its owner might try. */
const REACH: readonly Readonly<{ title: string; detail: string }>[] = [
	{
		title: 'Sign out on this computer',
		detail:
			'Changes only this computer. The lost device stays signed in and keeps every server it has, online or offline.',
	},
	{
		title: 'End its account session at Puzed',
		detail:
			'Stops it getting new records from your account. Servers it already paired with still let it in, and keys and invites already on it still work.',
	},
	{
		title: 'Forget a server on this computer',
		detail:
			'Removes this computer’s key for that server. The lost device keeps its access, and you can no longer revoke it from here.',
	},
	{
		title: 'Delete account data',
		detail:
			'Removes the records. It revokes no device, and an invite already copied can work for up to 30 days.',
	},
	{
		title: 'Revoke it on a server',
		detail:
			'That server closes its connections, refuses it from then on, even if the lost device is offline now and returns later, and ends its outstanding invites. A server that is offline is not changed until you revoke on it: it lets the device in when it returns.',
	},
];

export function LostDeviceChecklist({
	access,
	openSessions,
	servers,
}: Readonly<{
	access: ServerAccess;
	openSessions: () => void;
	servers: readonly KnownServer[];
}>) {
	return (
		<div data-lost-device-checklist="">
			<Section title="What stays reachable">
				<Form card label="What stays reachable">
					{REACH.map((entry) => (
						<Row
							key={entry.title}
							title={entry.title}
							detail={entry.detail}
							wrap
						/>
					))}
				</Form>
			</Section>
			<Section title="1. End its account session">
				<Form card label="End its account session">
					<Row
						title="Puzed sessions"
						detail="Under “Where you’re signed in”, end the lost device’s session, and change your password if it could know it. Terminay cannot see your sessions, so it cannot confirm that one ended."
						wrap
						action={<Button onClick={openSessions}>Open Puzed sessions</Button>}
					/>
				</Form>
			</Section>
			<Section title="2. Revoke its server access">
				<Form card label="Revoke its server access">
					<Row
						title="Do this before you forget any server"
						detail="Check each server’s recent joins and revoke the lost device on every one that lists it. A name alone does not show that two entries are the same device."
						wrap
					/>
				</Form>
			</Section>
			{servers.map((server) => (
				<ServerDevices key={server.id} access={access} server={server} />
			))}
			{servers.length === 0 ? (
				<EmptyState text="No servers are saved here." />
			) : null}
			<Section title="3. Stop new devices joining">
				<Form card label="Stop new devices joining">
					<Row
						title="Revoking ends that server’s invites"
						detail="Its sync stays off until you choose Allow new devices. Do that only after your account is secured."
						wrap
					/>
					<Row
						title="A server that does not list it yet"
						detail="A device still signed in can join a synced server with an invite. Until your account is secured, stop exposure on that server. That also refuses your own remote connections, so do it where you can reach the server."
						wrap
					/>
				</Form>
			</Section>
			<Section title="Servers this list cannot see">
				<Form card label="Servers this list cannot see">
					<Row
						title="Use a trusted computer"
						detail="This list has only the servers this window knows, so it cannot say any other is safe. In a window on another server, servers only in your account are listed only from Local. On a computer that can open one, go to Settings › Remote access and revoke the device under Trusted devices. If none can, stop the server and run terminay reset-identity on it: every device then pairs again."
						wrap
					/>
				</Form>
			</Section>
		</div>
	);
}

type Attempt = Readonly<{ device: ListedDevice; outcome: Revocation }>;

function ServerDevices({
	access,
	server,
}: Readonly<{ access: ServerAccess; server: KnownServer }>) {
	const confirm = useConfirm();
	const [reading, setReading] = useState<ServerReading>();
	// One per device: a later revocation must not hide an earlier failure.
	const [attempts, setAttempts] = useState<Readonly<Record<string, Attempt>>>(
		{},
	);
	const [busy, setBusy] = useState(true);
	const { id, current, local, synced, label } = server;
	const latest = useRef(server);
	latest.current = server;

	const read = useCallback(async () => {
		setBusy(true);
		setReading(await readServer(access, latest.current));
		setBusy(false);
	}, [access]);
	useEffect(() => {
		void read();
	}, [read, id, current, synced]);

	const send = async (device: ListedDevice) => {
		setBusy(true);
		const outcome = await revokeOnServer(access, server, device.deviceId);
		setAttempts((all) => ({
			...all,
			[device.deviceId]: { device, outcome },
		}));
		if (outcome.state === 'revoked')
			setReading({ state: 'read', devices: outcome.devices });
		setBusy(false);
	};

	const revoke = async (device: ListedDevice, identified: boolean) => {
		const name = deviceDisplayName(device.name);
		const yes = await confirm({
			title: `Revoke ${name} on ${label}?`,
			body: `Device …${shortDeviceId(device.deviceId)}, added ${ago(device.addedAt)}. On ${label} only: its connections close, it cannot reconnect, and every outstanding invite for this server ends. Other devices stay trusted and other servers are not changed.${
				identified
					? ''
					: ' This server cannot say which device you are using: if it is this one, you lose access.'
			} This cannot be undone.`,
			verb: 'Revoke',
		});
		if (yes) await send(device);
	};

	const devices = reading?.state === 'read' ? reading.devices : [];
	const identified = local || devices.some((device) => device.thisDevice);
	const retry = (action: () => Promise<void>, about: string) => (
		<Button
			off={busy}
			aria-label={`Retry ${about}`}
			onClick={() => void action()}
		>
			Retry
		</Button>
	);

	return (
		<div data-lost-device-server={label}>
			<Section title={current ? `${label} (this window’s server)` : label}>
				<Form card label={`Devices on ${label}`}>
					{Object.values(attempts).map((attempt) => (
						<Row
							key={attempt.device.deviceId}
							role="status"
							data-outcome={attempt.outcome.state}
							title={outcomeTitle(attempt)}
							detail={outcomeDetail(attempt.outcome)}
							wrap
							{...(attempt.outcome.state === 'revoked'
								? {}
								: {
										action: retry(
											() => send(attempt.device),
											`revoking …${shortDeviceId(attempt.device.deviceId)} on ${label}`,
										),
									})}
						/>
					))}
					{reading === undefined ? (
						<Placeholder rows={2} two waitingFor={`Reading ${label}`} />
					) : reading.state !== 'read' ? (
						<Row
							role="status"
							data-outcome={reading.state}
							title={READ_TITLE[reading.state]}
							detail={
								reading.reason === undefined
									? READ_DETAIL[reading.state]
									: REASON_DETAIL[reading.reason]
							}
							wrap
							// Nothing changes by asking again from this window.
							{...(reading.reason === 'synced' || reading.reason === 'no-lane'
								? {}
								: { action: retry(read, `reading ${label}`) })}
						/>
					) : devices.length === 0 ? (
						<EmptyState text="No trusted devices on this server." />
					) : (
						devices.map((device) => {
							const name = deviceDisplayName(device.name);
							return (
								<Row
									key={device.deviceId}
									data-device={shortDeviceId(device.deviceId)}
									title={device.thisDevice ? `${name} (this device)` : name}
									detail={
										<span title={fullDates(device)}>
											{device.joined
												? 'Joined through sync, not yet reviewed. '
												: ''}
											{`Added ${ago(device.addedAt)}. Last seen ${
												device.lastSeenAt === null
													? 'never'
													: ago(device.lastSeenAt)
											}. ID …${shortDeviceId(device.deviceId)}`}
										</span>
									}
									wrap
									{...(device.thisDevice
										? {}
										: {
												action: (
													<Button
														kind="danger"
														off={busy}
														aria-label={`Revoke ${name} …${shortDeviceId(device.deviceId)} on ${label}…`}
														onClick={() => void revoke(device, identified)}
													>
														Revoke…
													</Button>
												),
											})}
								/>
							);
						})
					)}
				</Form>
			</Section>
		</div>
	);
}

function fullDates(device: ListedDevice): string {
	const full = (value: string | null) => {
		const time = value === null ? Number.NaN : new Date(value).getTime();
		return Number.isNaN(time) ? 'unknown' : formatFull(time);
	};
	return `Added ${full(device.addedAt)}. Last seen ${full(device.lastSeenAt)}.`;
}

function ago(value: string): string {
	const time = new Date(value).getTime();
	return Number.isNaN(time) ? 'at an unknown time' : formatAgo(time);
}

const READ_TITLE: Readonly<Record<Failure, string>> = {
	offline: 'Offline: nothing revoked here',
	unavailable: 'Unavailable: nothing revoked here',
	'permission-denied': 'Permission denied: nothing revoked here',
	failed: 'Could not read this server',
};

const READ_DETAIL: Readonly<Record<Failure, string>> = {
	offline:
		'The server is offline or did not answer. A lost device it trusts can use it again when it returns, so retry then.',
	unavailable:
		'This server cannot be managed from here right now. It may not be ready, or be an older version.',
	'permission-denied':
		'The server does not let this device manage it. Use a trusted computer.',
	failed: 'The server reported a failure.',
};

const REASON_DETAIL = {
	synced:
		'It is in your account and was never opened on this computer, so nothing here can revoke on it. Use a computer that has opened it.',
	'no-lane':
		'This window cannot reach it. Switch to that server and open this checklist there.',
	'window-limit':
		'This device has as many windows on this server as it allows. Close one, then retry.',
} as const;

function outcomeTitle({ device, outcome }: Attempt): string {
	const name = `${deviceDisplayName(device.name)} …${shortDeviceId(device.deviceId)}`;
	switch (outcome.state) {
		case 'revoked':
			return `Revoked ${name}`;
		case 'offline':
			return `Pending: ${name} is not confirmed revoked`;
		case 'unavailable':
			return `Unavailable: ${name} is not revoked`;
		case 'permission-denied':
			return `Permission denied: ${name} is not revoked`;
		case 'failed':
			return `Failed: treat ${name} as not revoked`;
	}
}

function outcomeDetail(outcome: Revocation): string {
	switch (outcome.state) {
		case 'revoked':
			return 'This server only. Check the others.';
		case 'offline':
			return 'The server is offline or did not answer. Retry when it can be reached; nothing is sent by itself.';
		case 'failed':
			return 'The server could not complete or save the revocation. Retry before closing this checklist: the device may be off the list now and trusted again after the server restarts.';
		default:
			return outcome.reason === undefined
				? READ_DETAIL[outcome.state]
				: REASON_DETAIL[outcome.reason];
	}
}
