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
	Form,
	Placeholder,
	Row,
	Section,
	Status,
	useConfirm,
} from '@terminay/design-system';
import { useState } from 'react';
import { BuildBanner } from './BotBuildProgress';
import { engineProblem } from './botsModel';
import {
	type BotEngineView,
	ENGINE_REASON_TEXT,
	useBotEngine,
} from './useBotEngine';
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
	const building =
		status?.image.state === 'building' || status?.image.state === 'failed';
	const name = status?.engine ? ENGINE_NAMES[status.engine] : '—';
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
						<Status status="offline" detail="unavailable" />
					)
				}
				value={status !== undefined && !status.engine ? 'None found' : name}
			/>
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
			{status?.reason ? (
				<CardPart
					className="bots-engine__note"
					data={{ 'data-terminay-bots-engine-reason': status.reason }}
				>
					{ENGINE_REASON_TEXT[status.reason]}
					{!compact && status.detail ? ` ${status.detail}` : ''}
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
				{showBuild && status?.build?.state === 'completed' ? (
					<Button onClick={showBuild} data-terminay-build-details>
						Build details
					</Button>
				) : null}
			</Actions>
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
			title: 'The container engine is unavailable',
			detail: status?.reason
				? ENGINE_REASON_TEXT[status.reason]
				: 'Bots cannot start until it is available.',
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
