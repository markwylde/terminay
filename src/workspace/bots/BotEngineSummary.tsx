/**
 * The container engine and bot image of one server: the summary Settings ›
 * Bots draws in full, a bot's recovery draws when it has a problem, and the
 * banner the Bots page shows only while something is wrong.
 */

import {
	Actions,
	Banner,
	Button,
	CardPart,
	Field,
	Form,
	Placeholder,
	Row,
	Section,
	Status,
	useConfirm,
} from '@terminay/design-system';
import { useEffect, useRef, useState } from 'react';
import { BuildBanner } from './BotBuildProgress';
import {
	engineChoiceNeeded,
	engineProblem,
	engineReasonText,
	engineStatus,
} from './botsModel';
import { type BotEngineView, useBotEngine } from './useBotEngine';
import type { ServerBots } from './useServerBots';
import './bots.css';
import './botPanels.css';

const ENGINE_NAMES = { podman: 'Podman', docker: 'Docker' } as const;

export function EngineSummary({
	engine,
	label,
	compact = false,
	hidden = false,
	visible = true,
	showBanner = true,
	buildOpen,
	onBuildOpenChange,
	onShowBuild,
}: Readonly<{
	engine: BotEngineView;
	label: string | undefined;
	compact?: boolean;
	/** Hide the card: the owner shows it only for a problem it knows of. */
	hidden?: boolean;
	visible?: boolean;
	/** False where the owner draws the build banner somewhere else. */
	showBanner?: boolean;
	buildOpen?: boolean;
	onBuildOpenChange?: (open: boolean) => void;
	/** Opens the build page where the owner draws the banner. */
	onShowBuild?: () => void;
}>) {
	const { status } = engine;
	const confirm = useConfirm();
	const [ownBuildOpen, setOwnBuildOpen] = useState(false);
	const setBuildOpen = onBuildOpenChange ?? setOwnBuildOpen;
	// A dismissed ready notice leaves this as the way to the finished build.
	const showBuild =
		onShowBuild ?? (showBanner ? () => setBuildOpen(true) : undefined);
	// The build banner owns the space while a build runs. The full summary
	// stays after a failed build, for its other actions.
	const building =
		status?.image.state === 'building' ||
		(compact && status?.image.state === 'failed');
	const imageExists =
		status?.available === true &&
		status.image.state !== 'missing' &&
		status.image.state !== 'building' &&
		(status.image.state !== 'failed' || status.image.fingerprint !== null);
	const socket = status?.pinned?.address ?? null;
	const [naming, setNaming] = useState(false);
	const [path, setPath] = useState('');
	const [pathError, setPathError] = useState<string>();
	// Each opening of the form, and each server, is its own attempt: an
	// answer that arrives after Cancel, or for another server, is dropped.
	const attempt = useRef(0);
	const closeNaming = () => {
		attempt.current++;
		setNaming(false);
		setPath('');
		setPathError(undefined);
	};
	useEffect(closeNaming, [engine.serverId]);
	const nameSocket = async () => {
		const mine = ++attempt.current;
		setPathError(undefined);
		let answer = await engine.useSocket(path, false);
		if (mine !== attempt.current) return;
		if (answer.kind === 'confirm') {
			const kindName = ENGINE_NAMES[answer.engine];
			const yes = await confirm({
				title: `Switch to ${kindName} at this socket?`,
				body: `New containers will use ${kindName} at ${answer.address}. Bots already on ${status?.pinned ? ENGINE_NAMES[status.pinned.kind] : 'the current engine'} keep their containers and homes there, untouched.`,
				verb: 'Switch',
				danger: false,
			});
			if (!yes || mine !== attempt.current) return;
			answer = await engine.useSocket(path, true);
			if (mine !== attempt.current) return;
		}
		if (answer.kind === 'refused') {
			setPathError(answer.reason);
			return;
		}
		if (answer.kind === 'used') closeNaming();
	};
	const chosen = status?.engine ?? status?.pinned?.kind;
	const name =
		status === undefined
			? '—'
			: chosen
				? ENGINE_NAMES[chosen]
				: status.reason === 'not-installed'
					? 'None found'
					: 'None in use';
	const title = `Container engine${label === undefined ? '' : ` · ${label}`}`;
	const candidates =
		status?.candidates.filter(
			(candidate) =>
				candidate.available &&
				candidate.address !== null &&
				(!status.available ||
					status.pinned === null ||
					candidate.kind !== status.pinned.kind ||
					candidate.address !== status.pinned.address),
		) ?? [];
	const card = (
		<Form card label={title}>
			<Row
				title="Engine"
				detail={
					status === undefined ? undefined : status.available ? (
						'Available'
					) : (
						<Status {...engineStatus(status)} />
					)
				}
				value={name}
			/>
			{!compact && socket !== null ? (
				<CardPart
					label="Socket"
					className="bots-engine__socket"
					data={{ 'data-terminay-bots-engine-socket': '' }}
				>
					<span className="bots-engine__address">{socket}</span>
				</CardPart>
			) : null}
			{!compact ? (
				<Row
					title="Containers"
					value={`${status?.runningContainers ?? 0} / ${status?.botContainers ?? 0} running`}
				/>
			) : null}
			{!compact || status?.available ? (
				<Row
					title="Image"
					value={
						<span data-terminay-bots-image={status?.image.state ?? 'unknown'}>
							{status === undefined
								? '—'
								: {
										missing: 'Not built',
										building: 'Building…',
										current: 'Built and current',
										outdated: 'Out of date',
										failed: 'Build failed',
									}[status.image.state]}
						</span>
					}
				/>
			) : null}
			{status !== undefined && !status.available ? (
				<CardPart
					className="bots-engine__note"
					data={{
						'data-terminay-bots-engine-reason': status.reason ?? 'unknown',
					}}
				>
					{engineReasonText(status)}
				</CardPart>
			) : null}
			{status?.available && status.image.error ? (
				<CardPart className="bots-engine__note">{status.image.error}</CardPart>
			) : null}
			{engine.error ? (
				<CardPart className="bots-engine__note">{engine.error}</CardPart>
			) : null}
			<Actions>
				<Button off={engine.busy} onClick={engine.checkAgain}>
					Check again
				</Button>
				{status?.available && status.image.state !== 'current' ? (
					<Button off={engine.busy} onClick={engine.buildImage}>
						Build image
					</Button>
				) : null}
				{!compact && imageExists ? (
					<Button
						off={engine.busy}
						onClick={async () => {
							const yes = await confirm({
								title: 'Rebuild the bot image?',
								body: 'The image is built again from scratch, without the cache and with a fresh base image. Each bot moves to the new image before its next run.',
								verb: 'Rebuild',
								danger: false,
							});
							if (yes) engine.rebuildImage();
						}}
						data-terminay-bots-image-rebuild=""
					>
						Rebuild image
					</Button>
				) : null}
				{!compact && !naming ? (
					<Button
						off={engine.busy || status?.image.state === 'building'}
						onClick={() => {
							setPathError(undefined);
							setNaming(true);
						}}
						data-terminay-bots-engine-name-socket=""
					>
						Use another socket
					</Button>
				) : null}
				{showBuild && status?.build?.state === 'completed' ? (
					<Button onClick={showBuild} data-terminay-build-details>
						Build details
					</Button>
				) : null}
				{!compact && imageExists ? (
					<Button
						kind="danger"
						off={engine.busy}
						onClick={async () => {
							const yes = await confirm({
								title: 'Delete the bot image?',
								body: 'terminay-bot:local is deleted from the engine. Bot homes are kept, and the next bot to start builds the image again.',
								verb: 'Delete',
							});
							if (yes) engine.deleteImage();
						}}
						data-terminay-bots-image-delete=""
					>
						Delete image
					</Button>
				) : null}
			</Actions>
			{!compact && naming ? (
				<>
					<Field
						label="Socket path"
						value={path}
						onChange={(value) => {
							setPath(value);
							setPathError(undefined);
						}}
						mono
						autoFocus
						spellCheck={false}
						autoComplete="off"
						placeholder="/var/run/docker.sock"
						help="A local Docker or Podman socket on the server."
						error={pathError}
						data={{ 'data-terminay-bots-engine-socket-path': '' }}
						onKeyDown={(event) => {
							// Inside the card's own form: Enter uses the socket here
							// instead of submitting that form.
							if (event.key !== 'Enter') return;
							event.preventDefault();
							if (path.trim() !== '' && !engine.busy) void nameSocket();
						}}
					/>
					<Actions>
						<Button
							kind="primary"
							busy={engine.busy}
							off={path.trim() === ''}
							onClick={() => void nameSocket()}
							data-terminay-bots-engine-socket-use=""
						>
							Use this socket
						</Button>
						<Button onClick={closeNaming}>Cancel</Button>
					</Actions>
				</>
			) : null}
			{candidates.map((candidate) => {
				const kindName = ENGINE_NAMES[candidate.kind];
				return (
					<CardPart
						key={`${candidate.kind}:${candidate.address}`}
						label={`${kindName} found`}
						className="bots-engine__candidate"
						data={{ 'data-terminay-bots-engine-candidate': '' }}
					>
						<span className="bots-engine__address">{candidate.address}</span>
						<Button
							off={engine.busy}
							onClick={async () => {
								if (status?.pinned == null) {
									engine.useEngine(candidate, false);
									return;
								}
								const yes = await confirm({
									title: `Switch to ${kindName}?`,
									body: `New containers will use ${kindName}. Bots already on ${ENGINE_NAMES[status.pinned.kind]} keep their containers and homes there, untouched.`,
									verb: 'Switch',
									danger: false,
								});
								if (yes) engine.useEngine(candidate, true);
							}}
							data-terminay-bots-engine-use={candidate.kind}
						>
							Use this engine
						</Button>
					</CardPart>
				);
			})}
		</Form>
	);
	return (
		<section data-terminay-bots-engine={status?.available ? 'ready' : 'setup'}>
			{showBanner ? (
				<BuildBanner
					engine={engine}
					label={label}
					visible={visible}
					open={buildOpen ?? ownBuildOpen}
					onOpenChange={setBuildOpen}
				/>
			) : null}
			<div className="bots-engine" hidden={building || hidden}>
				{compact ? card : <Section title={title}>{card}</Section>}
			</div>
		</section>
	);
}

/**
 * What the Bots page says about the engine: nothing while it is fine, and
 * otherwise what is wrong, with the way to Settings › Bots where it is fixed.
 */
export function EngineBanner({
	engine,
	label,
	onOpenSettings,
}: Readonly<{
	engine: BotEngineView;
	/** The server's name, when more than one is attached. */
	label: string | undefined;
	onOpenSettings?: () => void;
}>) {
	const problem = engineProblem(engine);
	if (problem === undefined) return null;
	const { status } = engine;
	const words = {
		error: {
			title: 'Bots could not check the container engine',
			detail: engine.error,
		},
		unavailable: {
			title:
				status && engineChoiceNeeded(status)
					? 'No container engine is chosen'
					: 'The container engine is unavailable',
			detail: status && engineReasonText(status),
		},
		missing: {
			title: 'The bot image is not built',
			detail: 'Bots start once it is. Build it in Settings.',
		},
		failed: {
			title: 'The bot image did not build',
			detail: status?.image.error ?? 'Build it again in Settings.',
		},
	}[problem];
	return (
		<Banner
			role="alert"
			title={label === undefined ? words.title : `${label} · ${words.title}`}
			detail={words.detail}
			{...(onOpenSettings === undefined
				? {}
				: { action: { label: 'Open settings', onPress: onOpenSettings } })}
			second={{ label: 'Check again', onPress: engine.checkAgain }}
			data={{
				'data-terminay-bots-engine-banner': problem,
				...(problem === 'unavailable' && status?.reason
					? { 'data-terminay-bots-engine-reason': status.reason }
					: {}),
			}}
		/>
	);
}

/**
 * Settings › Bots on one server: its container engine in full. The Bots page
 * owns the image's ready notice, so seeing it here does not retire it.
 * Without a server yet, it waits for the connection.
 */
export function BotEngineSettings({
	server,
}: Readonly<{
	server: Pick<ServerBots, 'serverId' | 'transport'> | undefined;
}>) {
	const engine = useBotEngine(server);
	return (
		<div
			className="bots-ui bots-engine-settings"
			data-terminay-settings-bots=""
		>
			{server === undefined ? (
				<Placeholder mark two waitingFor="Loading the container engine" />
			) : (
				<EngineSummary engine={engine} label={undefined} visible={false} />
			)}
		</div>
	);
}
