import { Button, CardPart, Form, Row, Section } from '@terminay/design-system';
import { TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { checkForAppUpdate, installLatestAppUpdate } from '../../host/nativeActions';
import { subscribeAppUpdateStatusChanged } from '../../host/nativeEvents';
import { InPageWindow } from '../../shared/inPageWindow/InPageWindow';
import type { AppUpdateStatus } from '../../types/terminay';
import {
	type DeviceUpdateStatusLike,
	deviceInstallLatest,
	deviceVersionLines,
	type InstallLatestAction,
	type ServerUpdatesModel,
	type TrackCommand,
	type VersionLine,
} from './updatesPageModel';

function formatCheckTime(iso: string): string {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

/** Running and Latest, each with the exact version and what it means. Rows for a card. */
export function VersionLines({ lines }: Readonly<{ lines: readonly VersionLine[] }>) {
	return (
		<>
			{lines.map((line) => (
				<Row
					key={line.label}
					title={line.label}
					wrap
					data-version-line={line.label}
					{...(line.version === undefined && line.note === undefined
						? {}
						: {
								detail: (
									<>
										{line.version === undefined ? null : (
											<code className="settings-version">{line.version}</code>
										)}
										{line.version === undefined || line.note === undefined ? null : ' · '}
										{line.note === undefined ? null : (
											<span
												className="settings-version-note"
												data-tone={line.tone}
											>
												{line.note}
											</span>
										)}
									</>
								),
							})}
				/>
			))}
		</>
	);
}

function CopyButton({ text, label }: Readonly<{ text: string; label: string }>) {
	const [copied, setCopied] = useState(false);
	return (
		<Button
			aria-label={label}
			onClick={() => {
				void navigator.clipboard
					?.writeText(text)
					.then(() => setCopied(true))
					.catch(() => undefined);
			}}
		>
			{copied ? 'Copied' : 'Copy'}
		</Button>
	);
}

/**
 * The Install latest row: the target build, and a button that opens the
 * confirmation. Off, with its reason said, when it cannot run.
 */
export function InstallLatestRow({
	action,
	onChoose,
}: Readonly<{ action: InstallLatestAction; onChoose: () => void }>) {
	const { command } = action;
	return (
		<Row
			title={action.label}
			wrap
			data-install-latest={action.enabled ? 'enabled' : 'disabled'}
			detail={
				<>
					<span>
						{action.reason ??
							(action.downgrade
								? `Installs ${action.version}, which is older than the running build.`
								: `Installs ${action.version}.`)}
					</span>
					{command === undefined ? null : (
						<code className="settings-track-command">{command}</code>
					)}
				</>
			}
			action={
				<>
					{command === undefined ? null : (
						<CopyButton text={command} label={`Copy the ${action.label} command`} />
					)}
					<Button off={!action.enabled} onClick={onChoose}>
						Install latest…
					</Button>
				</>
			}
		/>
	);
}

/** What moving to an older build may cost, said once wherever it is confirmed. */
export const DOWNGRADE_WARNING =
	'This is older than what is running now. Settings and state written by the newer release might not carry over.';

/** The confirmation before Terminay Desktop installs its channel's latest build. */
export function DeviceInstallLatestConfirmation({
	action,
	currentVersion,
	error,
	progress,
	onCancel,
	onConfirm,
}: Readonly<{
	action: InstallLatestAction;
	currentVersion: string;
	error?: string;
	/** Set once confirmed: what the download is doing. */
	progress?: string;
	onCancel: () => void;
	onConfirm: () => void;
}>) {
	const busy = progress !== undefined;
	return (
		<div className="project-edit-modal server-upgrade-dialog" data-install-latest-dialog="device">
			<p className="server-upgrade-dialog__summary">
				Terminay is running <strong>{currentVersion}</strong>. {action.label} installs{' '}
				<strong>{action.version}</strong>.
			</p>
			{action.downgrade ? (
				<p className="server-upgrade-dialog__warning" data-install-latest-downgrade>
					{DOWNGRADE_WARNING}
				</p>
			) : null}
			<p className="server-upgrade-dialog__consequence">
				Terminay downloads and verifies it, then restarts into it. Terminals keep running.
			</p>
			{progress === undefined ? null : (
				<p className="server-upgrade-dialog__consequence" role="status">
					{progress}
				</p>
			)}
			{error === undefined ? null : (
				<div className="server-upgrade-dialog__error" role="alert">
					{error}
				</div>
			)}
			<div className="project-edit-actions">
				<button type="button" onClick={onCancel}>
					Cancel
				</button>
				<button
					type="button"
					className="server-upgrade-dialog__primary"
					disabled={busy}
					onClick={onConfirm}
				>
					{busy ? 'Installing…' : 'Install and restart'}
				</button>
			</div>
		</div>
	);
}

function downloadProgress(status: DeviceUpdateStatusLike): string | undefined {
	if (status.installingLatest == null) return undefined;
	const percent = (status as AppUpdateStatus).downloadPercent;
	return typeof percent === 'number'
		? `Downloading ${status.installingLatest}… ${Math.round(percent)}%`
		: `Downloading ${status.installingLatest}…`;
}

/** What this device's update channel reaches, in one line, as the last part of its card. */
export function DeviceUpdatesNote({ deviceName }: Readonly<{ deviceName: string }>) {
	return (
		<CardPart
			className="settings-updates-reach"
			help={`This channel updates Terminay Desktop on ${deviceName.replace(/^This /, 'this ')} and the Local server built into it. It does not change any other server; each server's Updates page shows its own track.`}
		/>
	);
}

/**
 * Terminay Desktop's exact versions. The host's updater paces its own checks,
 * so asking for its status here costs no extra network check.
 */
export function DeviceUpdateVersions({ channel }: Readonly<{ channel: string | undefined }>) {
	const [status, setStatus] = useState<DeviceUpdateStatusLike | null>(null);
	useEffect(() => {
		let current = true;
		const refresh = () => {
			void checkForAppUpdate()
				.then((next: AppUpdateStatus | null) => {
					if (current && next !== null) setStatus(next);
				})
				.catch(() => undefined);
		};
		refresh();
		const stop = subscribeAppUpdateStatusChanged(refresh);
		return () => {
			current = false;
			stop();
		};
	}, [channel]);
	const [confirming, setConfirming] = useState(false);
	const [starting, setStarting] = useState(false);
	const [error, setError] = useState<string>();
	const install = deviceInstallLatest(status, channel);
	// A download in progress is reported while the dialog stays open; the host
	// restarts once it is verified.
	const progress =
		status === null ? undefined : (downloadProgress(status) ?? (starting ? 'Starting…' : undefined));
	const confirm = (version: string) => {
		setError(undefined);
		setStarting(true);
		void installLatestAppUpdate(version)
			.then((next) => {
				if (next === null) {
					setError('This host cannot install updates.');
					return;
				}
				setStatus(next);
				if (next.installingLatest == null && next.errorMessage !== null)
					setError(next.errorMessage);
			})
			.catch((reason: unknown) => {
				setError(reason instanceof Error ? reason.message : String(reason));
			})
			.finally(() => setStarting(false));
	};
	return (
		<div id="section-device-versions">
			<Section title="Versions">
				<Form card label="Versions">
					<VersionLines lines={deviceVersionLines(status, channel, formatCheckTime)} />
					{install === null ? null : (
						<InstallLatestRow
							action={install}
							onChoose={() => {
								setError(undefined);
								setConfirming(true);
							}}
						/>
					)}
				</Form>
			</Section>
			{confirming && status !== null && install?.version !== undefined
				? createPortal(
						<InPageWindow
							icon={<TriangleAlert size={14} className="server-upgrade-dialog__title-icon" />}
							kind={{ resizable: false, width: 440 }}
							name="install-latest"
							title={install.label}
							onClose={() => setConfirming(false)}
							busy={progress !== undefined}
						>
							<DeviceInstallLatestConfirmation
								action={install}
								currentVersion={status.currentVersion}
								{...(error === undefined ? {} : { error })}
								{...(progress === undefined || error !== undefined ? {} : { progress })}
								onCancel={() => setConfirming(false)}
								onConfirm={() => confirm(install.version as string)}
							/>
						</InPageWindow>,
						document.body,
					)
				: null}
		</div>
	);
}

function CopyCommand({ command }: Readonly<{ command: TrackCommand }>) {
	return (
		<Row
			title={`Move to ${command.label}`}
			wrap
			data-track-command={command.label}
			detail={<code className="settings-track-command">{command.command}</code>}
			action={<CopyButton text={command.command} label={`Copy the ${command.label} command`} />}
		/>
	);
}

/** A server's Updates page: its track, its exact versions, how to move it. */
export function ServerUpdatesPage({
	model,
	serverName,
	onUpgrade,
	onInstallLatest,
	onCheck,
	check,
	onOpenDeviceUpdates,
}: Readonly<{
	model: ServerUpdatesModel;
	serverName: string;
	onUpgrade?: () => void;
	onInstallLatest?: () => void;
	/** Ask the server to read its release channel now. */
	onCheck?: () => void;
	/** The check in flight, or the line the last one left. */
	check?: Readonly<{ checking: boolean; result?: string }>;
	onOpenDeviceUpdates?: () => void;
}>) {
	if (model.kind === 'local')
		return (
			<Section title="Release track">
				<Form card label="Release track">
					<Row
						title="Follows Terminay Desktop"
						wrap
						detail="The Local server is built into Terminay Desktop and follows its update channel."
						{...(onOpenDeviceUpdates === undefined
							? {}
							: {
									action: (
										<Button onClick={onOpenDeviceUpdates}>Open Terminay Desktop updates</Button>
									),
								})}
					/>
					{model.running === undefined ? null : <VersionLines lines={[model.running]} />}
				</Form>
			</Section>
		);
	if (model.kind === 'no-status')
		return (
			<Section title="Release track">
				<Form card label="Release track">
					{model.running === undefined ? null : <VersionLines lines={[model.running]} />}
					<Row title="Track" wrap detail={`${serverName} does not report a release track.`} />
				</Form>
			</Section>
		);
	return (
		<>
			<Section title="Release track">
				<Form card label="Release track">
					<Row
						title="Track"
						value={<span data-server-track={model.trackLabel}>{model.trackLabel}</span>}
					/>
					<VersionLines lines={[model.running, model.latest]} />
					{onCheck === undefined ? null : (
						<Row
							title="Look for a newer release"
							wrap
							detail={
								<span role="status">{check?.checking === true ? '' : (check?.result ?? '')}</span>
							}
							action={
								<Button data-server-update-check="" busy={check?.checking === true} onClick={onCheck}>
									Check for updates
								</Button>
							}
						/>
					)}
					{model.installLatest === undefined || onInstallLatest === undefined ? null : (
						<InstallLatestRow action={model.installLatest} onChoose={onInstallLatest} />
					)}
					{model.upgradeAvailable && onUpgrade !== undefined ? (
						<Row
							title="A newer release is ready"
							wrap
							detail="What it changes is shown before anything is installed."
							action={
								<Button kind="primary" onClick={onUpgrade}>
									Upgrade {serverName}…
								</Button>
							}
						/>
					) : null}
				</Form>
			</Section>
			{model.commands.length === 0 ? null : (
				<Section title="Change track">
					<Form card label="Change track">
						{model.commands.map((command) => (
							<CopyCommand key={command.label} command={command} />
						))}
						<CardPart
							help={
								<>
									Run one of these on the server's host. A system install runs it with{' '}
									<code>sudo</code>. A host with both a system and a user install adds{' '}
									<code>--system</code> or <code>--user</code>. A move to an older release adds{' '}
									<code>--allow-downgrade</code>. A server in a container changes track by its image
									tag instead.
								</>
							}
						/>
					</Form>
				</Section>
			)}
		</>
	);
}
