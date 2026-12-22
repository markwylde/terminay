import {
	Button,
	Form,
	formatAgo,
	Row,
	Section,
	useConfirm,
} from '@terminay/design-system';
import { useState } from 'react';
import type { RemoteAccessStatus } from '../types/terminay';
import { deviceDisplayName } from './deviceDisplayName';

export type JoinedDevicesProps = Readonly<{
	devices: RemoteAccessStatus['joinedDevices'];
	onKeep: (deviceId: string) => Promise<void>;
	onRevoke: (deviceId: string) => Promise<void>;
}>;

export const JOINED_DEVICE_DETAIL =
	'It used an invite from your account. If you do not know it, revoke it and sign it out of your account too.';

/** Devices that joined through sync and nobody has answered for (ADR-0230). */
function JoinedDeviceActions({
	device,
	onKeep,
	onRevoke,
}: Omit<JoinedDevicesProps, 'devices'> &
	Readonly<{ device: JoinedDevicesProps['devices'][number] }>) {
	const confirm = useConfirm();
	const [busy, setBusy] = useState(false);
	const name = deviceDisplayName(device.name);
	const run = async (action: () => Promise<void>) => {
		setBusy(true);
		try {
			await action();
		} finally {
			setBusy(false);
		}
	};
	const revoke = async () => {
		const yes = await confirm({
			title: `Revoke ${name}?`,
			body: 'It loses access to this server and its connections close. Sync for this server stops until you turn it on again. If the device is lost or not yours, sign it out of your account too.',
			verb: 'Revoke',
		});
		if (yes) await run(() => onRevoke(device.deviceId));
	};
	return (
		<>
			<Button
				off={busy}
				aria-label={`Keep ${name}`}
				onClick={() => void run(() => onKeep(device.deviceId))}
			>
				Keep
			</Button>
			<Button
				kind="danger"
				off={busy}
				aria-label={`Revoke ${name}…`}
				onClick={() => void revoke()}
			>
				Revoke…
			</Button>
		</>
	);
}

function joinedAgo(joinedAt: string): string {
	const time = new Date(joinedAt).getTime();
	return Number.isNaN(time) ? '' : `Joined ${formatAgo(time)}. `;
}

/** As Settings shows it, above the trusted devices. */
export function JoinedDevicesSection({ devices, ...actions }: JoinedDevicesProps) {
	if (devices.length === 0) return null;
	return (
		<Section title="Joined through sync">
			<Form card label="Joined through sync">
				{devices.map((device) => (
					<Row
						key={device.deviceId}
						title={`${deviceDisplayName(device.name)} joined`}
						detail={`${joinedAgo(device.joinedAt)}${JOINED_DEVICE_DETAIL}`}
						wrap
						action={<JoinedDeviceActions device={device} {...actions} />}
					/>
				))}
			</Form>
		</Section>
	);
}

/** As the header's connection menu shows it, so it is seen outside Settings. */
export function JoinedDevicesMenuSection({
	devices,
	...actions
}: JoinedDevicesProps) {
	if (devices.length === 0) return null;
	return (
		<div className="remote-access-menu__section">
			{devices.map((device) => (
				<div
					key={device.deviceId}
					className="remote-access-menu__warning"
					role="note"
					data-joined-device={device.deviceId}
				>
					<span
						className="remote-access-button__badge remote-access-button__badge--warning"
						aria-hidden="true"
					>
						!
					</span>
					<div className="remote-access-menu__warning-body">
						<div className="remote-access-menu__warning-title">
							{deviceDisplayName(device.name)} joined through sync
						</div>
						<p className="remote-access-menu__warning-reason">
							{JOINED_DEVICE_DETAIL}
						</p>
						<div className="remote-access-menu__warning-actions">
							<JoinedDeviceActions device={device} {...actions} />
						</div>
					</div>
				</div>
			))}
		</div>
	);
}
