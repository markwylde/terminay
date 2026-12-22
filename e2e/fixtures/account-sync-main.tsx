import { ConfirmProvider, DesignRoot } from '@terminay/design-system';
import '@terminay/design-system/styles.css';
import type { TerminayHostAccountState } from '@terminay/protocol';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AccountSyncPanel } from '../../src/components/settings/AccountSyncPanel';
import type { AccountHost } from '../../src/shared/connections/hostAccount';
import { RemoteExposurePanel } from '../../src/shared/RemoteExposurePanel';
import { SharedSettingsRouteBody } from '../../src/shared/SharedSettingsRouteBody';
import type { RemoteAccessStatusClient } from '../../src/services/remoteAccessStatusClient';
import type { RemoteAccessStatus } from '../../src/types/terminay';
import '../../src/settings.css';

/**
 * Settings › Sync and the joined-device notice, as they are drawn in the app.
 * The host is played here by local state, so both pages can be driven without
 * Electron, an account or a second device.
 */
const query = new URLSearchParams(window.location.search);
const hostActions: string[] = [];
Object.assign(window, { __hostActions: hostActions });

const profiles = [
	{ id: 'local:a', label: 'Local', status: 'connected' as const, isLocal: true },
	{ id: 'remote:build', label: 'Build box', status: 'offline' as const },
	{ id: 'remote:lan', label: 'LAN box', status: 'offline' as const },
];

function fakeAccount(): AccountHost {
	let state: TerminayHostAccountState = {
		enabled: true,
		status: (query.get('status') ?? 'signed-out') as TerminayHostAccountState['status'],
		unreadable: 0,
		servers: [],
	};
	const listeners = new Set<(next: TerminayHostAccountState) => void>();
	const become = (next: Partial<TerminayHostAccountState>) => {
		state = { ...state, ...next };
		for (const listener of listeners) listener(state);
	};
	const signedIn: Partial<TerminayHostAccountState> = {
		status: 'signed-in',
		displayName: 'Sam Example',
		servers: [
			{ profileId: 'local:a', sync: 'off' },
			{
				profileId: 'remote:build',
				sync: 'ended',
				detail:
					'Sync stopped because a device was removed from this server. If that device was lost, sign it out of your account before you turn sync on again.',
			},
			{
				profileId: 'remote:lan',
				sync: 'unavailable',
				detail:
					'This server is reached directly, not through app.terminay.com, so it cannot be synced.',
			},
		],
	};
	if (state.status === 'signed-in') state = { ...state, ...signedIn };
	const act = (name: string, next: Partial<TerminayHostAccountState>) => async () => {
		hostActions.push(name);
		become(next);
	};
	return {
		read: async () => state,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		signIn: async () => {
			hostActions.push('sign-in');
			become({ status: 'signing-in' });
			setTimeout(() => become(signedIn), 300);
		},
		cancelSignIn: act('sign-in-cancel', { status: 'signed-out' }),
		signOut: act('sign-out', { status: 'signed-out', servers: [] }),
		confirmKey: act('key-confirm', signedIn),
		declineKey: act('key-decline', { status: 'signed-out', servers: [] }),
		deleteRecords: act('records-delete', {}),
		setSync: async (profileId, enabled) => {
			hostActions.push(`sync:${profileId}:${enabled}`);
			if (profileId === 'remote:build') throw new Error('Build box is offline.');
			become({
				servers: state.servers.map((server) =>
					server.profileId === profileId
						? { profileId, sync: enabled ? 'on' : 'off' }
						: server,
				),
			});
		},
	};
}

function fakeStatusClient(): RemoteAccessStatusClient {
	const seen = new Date(Date.now() - 120_000).toISOString();
	const device = { deviceId: 'device-1', name: 'Terminay Desktop' };
	let status = {
		activeConnectionCount: 0,
		pendingApprovals: [],
		joinedDevices: [{ ...device, joinedAt: seen }],
		pendingWebRtcConnectionCount: 0,
		auditEvents: [],
		connections: [],
		configurationIssue: null,
		configurationPath: '',
		errorMessage: null,
		isRunning: true,
		pairedDeviceCount: 1,
		pairedDevices: [{ ...device, addedAt: seen, lastSeenAt: seen }],
		webRtcPairingExpiresAt: null,
		webRtcPairingQrCodeDataUrl: null,
		webRtcPairingUrl: null,
		webRtcRoomId: null,
		webRtcStatus: 'connected',
		webRtcStatusMessage: null,
	} as unknown as RemoteAccessStatus;
	const getStatus = async () => status;
	const answer = (name: string, paired: boolean) => async (deviceId: string) => {
		hostActions.push(`${name}:${deviceId}`);
		status = {
			...status,
			joinedDevices: [],
			...(paired ? {} : { pairedDevices: [], pairedDeviceCount: 0 }),
		};
		return status;
	};
	return {
		approveDevice: getStatus,
		closeConnection: getStatus,
		createPairingLink: getStatus,
		denyDevice: getStatus,
		getStatus,
		keepDevice: answer('keep', true),
		resetIdentity: getStatus,
		revokeDevice: answer('revoke', false),
		subscribe: () => () => undefined,
		toggleServer: getStatus,
	};
}

function Fixture() {
	const exposure = query.get('page') === 'exposure';
	const account = useMemo(fakeAccount, []);
	const statusClient = useMemo(fakeStatusClient, []);
	const [category, setCategory] = useState(exposure ? 'remote' : 'sync');
	return (
		<SharedSettingsRouteBody
			query=""
			categories={[
				exposure
					? { id: 'remote', label: 'Remote access' }
					: { id: 'sync', label: 'Sync' },
			]}
			activeCategoryId={category}
			status="Saved"
			onQueryChange={() => undefined}
			onCategorySelect={setCategory}
			ownEdge
		>
			{exposure ? (
				<RemoteExposurePanel
					openSettings={async () => undefined}
					statusClient={statusClient}
				/>
			) : (
				<AccountSyncPanel account={account} profiles={profiles} />
			)}
		</SharedSettingsRouteBody>
	);
}

const root = document.getElementById('root');
if (root !== null)
	createRoot(root).render(
		<DesignRoot>
			<ConfirmProvider>
				<Fixture />
			</ConfirmProvider>
		</DesignRoot>,
	);
