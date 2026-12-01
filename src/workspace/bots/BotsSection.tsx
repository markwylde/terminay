import { BuildBanner } from './BotBuildProgress';
/**
 * Home › Bots: the fleet dashboard.
 *
 * Every bot on every attached server, as a card, with filters, the container
 * engine's summary, and a Needs you list. Cards update as the servers report
 * changes; nothing here polls.
 */

import {
	Actions,
	Banner,
	Button,
	CardPart,
	Dark,
	EmptyState,
	FilterStrip,
	Form,
	Page,
	PageHeader,
	Placeholder,
	Row,
	Search,
	Section,
	STATUSES,
	Status,
	StatusDot,
	useConfirm,
} from '@terminay/design-system';
import { MessageSquare, Plus, Settings } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useCompactHome } from '../compact/CompactHomeContext';
import { BotAvatar } from './BotAvatar';
import { BotPaneSeparator } from './BotPaneSeparator';
import { staleNotice } from '../../shared/staleContent';
import { BotsCompactPage } from './BotsCompactPage';
import { subscribeNewBot } from './botFocus';
import {
	BOT_FILTER_LABELS,
	BOT_FILTERS,
	type BotEntry,
	type BotFilter,
	botActivity,
	ENVIRONMENT_STATUS,
	filterCounts,
	type NeedsYouEntry,
	needsYou,
	SESSION_STATUS,
	sessionTitle,
	shortAge,
	visibleBots,
} from './botsModel';
import type { BotTabHost } from './botTabHost';
import { NewBotDialog } from './NewBotDialog';
import {
	type BotEngineView,
	ENGINE_REASON_TEXT,
	useBotEngine,
} from './useBotEngine';
import {
	botPaneStyle,
	useBotPaneRow,
	useBotPaneWidth,
} from './useBotPaneWidth';
import { useNow } from './useNow';
import { botEntries, type ServerBots } from './useServerBots';
import '../../components/AgentStatusIndicator.css';
import './bots.css';
import './botPanels.css';

export type BotsSectionProps = Readonly<{
	servers: ReadonlyMap<string, ServerBots>;
	host: BotTabHost;
}>;

export function BotsSection({ servers, host }: BotsSectionProps) {
	const now = useNow();
	const row = useBotPaneRow();
	const rail = useBotPaneWidth('botsRail', row);
	const [filter, setFilter] = useState<BotFilter>('all');
	const [search, setSearch] = useState('');
	const [creating, setCreating] = useState(false);
	const [availabilityError, setAvailabilityError] = useState<string>();
	useEffect(() => subscribeNewBot(() => setCreating(true)), []);
	const entries = useMemo(() => botEntries(servers), [servers]);
	useEffect(() => {
		for (const server of servers.values()) server.wantAgents();
	}, [servers]);
	const counts = useMemo(() => filterCounts(entries), [entries]);
	const visible = useMemo(
		() => visibleBots(entries, filter, search),
		[entries, filter, search],
	);
	const waiting = useMemo(() => needsYou(entries), [entries]);
	// The engine summary is per server; Home shows the first that serves bots,
	// and names it when there is more than one.
	const primary = servers.values().next().value as ServerBots | undefined;
	const engine = useBotEngine(primary);
	const loading = [...servers.values()].some((s) => s.status === 'loading');
	// A phone draws the compact section page. The build page's open state
	// lives here, so a build followed on one survives the breakpoint.
	const compact = useCompactHome();
	const [buildOpen, setBuildOpen] = useState(false);
	const engineLabel = servers.size > 1 ? primary?.label : undefined;
	const errors = [...servers.values()].filter((s) => s.status === 'error');

	const notes = (
		<>
			{availabilityError ? (
				<Banner
					role="alert"
					title="The bot's availability did not change"
					detail={availabilityError}
				/>
			) : null}
			{[...servers.values()]
				.filter((s) => s.warning)
				.map((s) => (
					<Banner role="status" title={s.warning} key={s.serverId} />
				))}
			{errors.map((server) => {
				// Rule 44: bots listed before stay on show, with how old they are.
				const stale =
					server.loadedAt === undefined
						? undefined
						: staleNotice({
								what: 'bots',
								loadedAt: server.loadedAt,
								now,
								reason: server.error,
							});
				return stale === undefined ? (
					<Banner
						role="alert"
						key={server.serverId}
						title={`${server.label} could not list its bots`}
						detail={server.error}
						action={{ label: 'Try again', onPress: server.refresh }}
					/>
				) : (
					<Banner
						role="status"
						key={server.serverId}
						title={stale.title}
						detail={stale.detail}
						action={{ label: 'Retry', onPress: server.refresh }}
						data={{ 'data-terminay-bots-stale': 'true' }}
					/>
				);
			})}
		</>
	);
	const dialog = creating ? (
		<NewBotDialog
			servers={servers}
			onClose={() => setCreating(false)}
			onCreated={(serverId, botId) => {
				setCreating(false);
				host.openBot({ serverId, botId, mode: 'configure' });
			}}
		/>
	) : null;

	if (servers.size === 0)
		return (
			<Dark>
				<div className="bots-ui bots-section" data-terminay-bots="unavailable">
					<Page label="Bots" header={<PageHeader title="Bots" />}>
						<Section>
							<Form card label="Bots">
								<EmptyState text="No attached server offers bots. Bots run on a Terminay server with Docker or Podman." />
							</Form>
						</Section>
					</Page>
				</div>
			</Dark>
		);

	if (compact)
		return (
			<Dark>
				<div
					className="bots-ui bots-section bots-section--compact tds-alone"
					data-terminay-bots="dashboard"
				>
					<BotsCompactPage
						servers={servers}
						entries={entries}
						visible={visible}
						counts={counts}
						waiting={waiting}
						filter={filter}
						onFilter={setFilter}
						search={search}
						onSearch={setSearch}
						engine={engine}
						engineLabel={engineLabel}
						isVisible={host.isVisible}
						buildOpen={buildOpen}
						onBuildOpenChange={setBuildOpen}
						now={now}
						loading={loading}
						onCreate={() => setCreating(true)}
						onOpenBot={host.openBot}
						notes={notes}
					/>
					{dialog}
				</div>
			</Dark>
		);

	const toggle = (entry: BotEntry) => {
		const server = servers.get(entry.serverId);
		if (server)
			void server.client
				.enableBot(entry.bot.id, entry.bot.enabled === false)
				.catch((e) =>
					setAvailabilityError(e instanceof Error ? e.message : String(e)),
				);
	};
	return (
		<Dark>
			<div className="bots-ui bots-section" data-terminay-bots="dashboard">
				<Page
					panes
					label="Bots"
					data={{ 'data-entity': '' }}
					header={
						<PageHeader
							title="Bots"
							actions={
								<Button
									kind="primary"
									icon={Plus}
									onClick={() => setCreating(true)}
									data-terminay-bots-new="true"
								>
									New bot
								</Button>
							}
						/>
					}
				>
					<div
						className="bots-dbody"
						ref={row.rowRef}
						style={botPaneStyle({ botsRail: rail })}
					>
						<div className="bots-dmain tds-pane">
							{notes}
							{entries.length === 0 && !loading ? (
								<div data-terminay-bots-empty="true">
									<Section>
										<Form card label="Bots">
											<EmptyState
												text="No bots yet. A bot is an agent with its own container, desktop, files, memories and triggers."
												action={{
													label: 'New bot',
													kind: 'outlined',
													onPress: () => setCreating(true),
												}}
											/>
										</Form>
									</Section>
								</div>
							) : (
								<>
									<Section>
									<Form card label="Filter bots">
										<Search
											label="Filter bots"
											value={search}
											onChange={setSearch}
											count={visible.length}
											data={{ 'data-terminay-bots-search': 'true' }}
										/>
										<CardPart className="bots-filters">
											<FilterStrip
												label="Show bots"
												value={filter}
												options={BOT_FILTERS.map((candidate) => ({
													value: candidate,
													label: `${BOT_FILTER_LABELS[candidate]} ${counts[candidate]}`,
												}))}
												onChange={(next) => setFilter(next as BotFilter)}
											/>
										</CardPart>
									</Form>
									</Section>
									<div className="bots-agrid" data-terminay-bots-cards="true">
										{visible.map((entry) => (
											<BotCard
												key={`${entry.serverId}:${entry.bot.id}`}
												entry={entry}
												showServer={servers.size > 1}
												onToggle={() => toggle(entry)}
												now={now}
												onOpen={(mode) =>
													host.openBot({
														serverId: entry.serverId,
														botId: entry.bot.id,
														mode,
													})
												}
											/>
										))}
										{visible.length > 0 ? (
											<button
												type="button"
												className="bots-acard bots-acard--new"
												onClick={() => setCreating(true)}
											>
												<Plus size={20} aria-hidden="true" />
												<span>New bot</span>
											</button>
										) : null}
									</div>
									{visible.length > 0 ? null : loading ? (
										<Placeholder mark two waitingFor="Loading bots" />
									) : (
										<Form card label="Bots">
											<EmptyState
												text="No bots match."
												action={{
													label: 'Show all bots',
													kind: 'outlined',
													onPress: () => {
														setFilter('all');
														setSearch('');
													},
												}}
											/>
										</Form>
									)}
								</>
							)}
						</div>
						<BotPaneSeparator pane="botsRail" width={rail} />
						<aside className="bots-rail tds-pane" aria-label="Bots overview">
							<EngineSummary
								engine={engine}
								label={engineLabel}
								visible={host.isVisible}
								buildOpen={buildOpen}
								onBuildOpenChange={setBuildOpen}
							/>
							<NeedsYouList
								entries={waiting}
								now={now}
								onOpen={(item) =>
									host.openBot({
										serverId: item.serverId,
										botId: item.botId,
										mode: 'chat',
										sessionId: item.sessionId,
									})
								}
							/>
						</aside>
					</div>
				</Page>
				{dialog}
			</div>
		</Dark>
	);
}

/** One bot in the list: who, what it is doing, and its actions under More. */
function BotCard({
	entry,
	showServer,
	now,
	onOpen,
	onToggle,
}: Readonly<{
	entry: BotEntry;
	showServer: boolean;
	now: number;
	onOpen: (mode: 'chat' | 'configure') => void;
	onToggle: () => void;
}>) {
	const { bot } = entry;
	const activity = botActivity(entry.sessions, entry.environment);
	const latest = entry.sessions[0];
	const live = entry.sessions.find((s) => s.state === 'running');
	const machine = ENVIRONMENT_STATUS[entry.environment];
	return (
		<article
			className="bots-acard"
			data-terminay-bot-card={bot.id}
			data-terminay-bot-activity={activity}
		>
			<button
				type="button"
				className="bots-acard__open"
				onClick={() => onOpen('chat')}
				aria-label={`Open ${bot.name}`}
			>
				<BotAvatar bot={bot} activity={activity} size="lg" />
				<span className="bots-acard__name">
					<b>{bot.name}</b>
					<span>
						{[
							entry.agentName ?? bot.agentId,
							bot.modelId,
							showServer ? entry.serverLabel : null,
						]
							.filter(Boolean)
							.join(' · ')}
					</span>
				</span>
			</button>
			<div className="bots-acard__state">
				{bot.enabled === false ? (
					<Status status="stopped" detail="turned off" />
				) : (
					<Status
						status={activity}
						detail={
							live === undefined ? undefined : shortAge(live.startedAt, now)
						}
					/>
				)}
				<span className="bots-acard__env">
					Machine {STATUSES[machine.status].toLowerCase()}
					{machine.detail ? `, ${machine.detail}` : ''}
				</span>
			</div>
			<p className="bots-acard__desc">{bot.description || 'No description'}</p>
			<div className="bots-acard__meta">
				<span>
					{latest === undefined
						? 'No sessions yet'
						: `${sessionTitle(latest)} · ${STATUSES[SESSION_STATUS[latest.state].status].toLowerCase()} ${shortAge(latest.startedAt, now)}`}
				</span>
				<span>
					{entry.nextTrigger === undefined
						? 'No upcoming triggers'
						: `Next: ${entry.nextTrigger.name}`}
				</span>
			</div>
			<div className="bots-acard__actions">
				<Button onClick={onToggle}>
					{bot.enabled === false ? 'Enable bot' : 'Disable bot'}
				</Button>
				<Button icon={MessageSquare} onClick={() => onOpen('chat')}>
					Chat
				</Button>
				<Button icon={Settings} onClick={() => onOpen('configure')}>
					Configure
				</Button>
			</div>
		</article>
	);
}

const ENGINE_NAMES = { podman: 'Podman', docker: 'Docker' } as const;

export function EngineSummary({
	engine,
	label,
	compact = false,
	hideReady = false,
	visible = true,
	showBanner = true,
	buildOpen,
	onBuildOpenChange,
	onShowBuild,
}: Readonly<{
	engine: BotEngineView;
	label: string | undefined;
	compact?: boolean;
	/** Hide the card while the engine is available: the owner has decided
	 * the image state needs no engine card (an out-of-date image is a routine
	 * update, built on the next start). */
	hideReady?: boolean;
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
					status === undefined ? undefined : (
						status.available ? (
							'Available'
						) : (
							<Status status="offline" detail="unavailable" />
						)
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
			<div
				className="bots-engine"
				hidden={building || (hideReady && status?.available)}
			>
				{compact ? card : <Section title={title}>{card}</Section>}
			</div>
		</section>
	);
}

function NeedsYouList({
	entries,
	now,
	onOpen,
}: Readonly<{
	entries: readonly NeedsYouEntry[];
	now: number;
	onOpen: (entry: NeedsYouEntry) => void;
}>) {
	return (
		<div data-terminay-bots-needs-you={entries.length}>
			<Section title="Needs you">
				<Form card label="Needs you">
					{entries.length === 0 ? (
						<EmptyState text="Nothing is waiting on you." />
					) : (
						entries.map((entry) => (
							<Row
								key={`${entry.serverId}:${entry.sessionId}`}
								mark={<StatusDot status="needs-you" />}
								title={entry.botName}
								detail={entry.summary}
								value={shortAge(entry.since, now)}
								onPress={() => onOpen(entry)}
								pressData={{
									'data-terminay-bots-needs-session': entry.sessionId,
								}}
								wrap
							/>
						))
					)}
				</Form>
			</Section>
		</div>
	);
}
