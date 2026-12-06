import { BuildBanner } from './BotBuildProgress';
/**
 * Home › Bots: the fleet dashboard.
 *
 * Every bot on every attached server, as a card in Grid or a row in List,
 * with filters, the container engine's summary, and a Needs you list. Cards update as the servers report
 * changes; nothing here polls.
 */

import {
	Actions,
	Banner,
	Button,
	CardPart,
	CollectionBar,
	ColumnHeads,
	Dark,
	EmptyState,
	FilterStrip,
	Form,
	MenuButton,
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
	ViewSwitch,
} from '@terminay/design-system';
import {
	LayoutGrid,
	List,
	MessageSquare,
	Plus,
	Settings,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { staleNotice } from '../../shared/staleContent';
import { useCompactHome } from '../compact/CompactHomeContext';
import {
	type BotsSectionView,
	recallBotsSectionView,
	rememberBotsSectionView,
} from '../localViewState';
import { BotAvatar } from './BotAvatar';
import { BotPaneSeparator } from './BotPaneSeparator';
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
	// Grid or List, remembered on this device; never sent to a server.
	const [view, setView] = useState<BotsSectionView>(recallBotsSectionView);
	const chooseView = (next: BotsSectionView) => {
		setView(next);
		rememberBotsSectionView(next);
	};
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
				// A new bot is not signed in yet: open where it signs in.
				host.openBot({ serverId, botId, configTab: 'agent' });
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
							note={entries.length > 0 ? entries.length : undefined}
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
										<CollectionBar
											label="Filter bots"
											search={
												<Search
													label="Filter bots"
													value={search}
													onChange={setSearch}
													count={visible.length}
													data={{ 'data-terminay-bots-search': 'true' }}
												/>
											}
											views={
												<ViewSwitch
													label="Bots view"
													value={view}
													onChange={chooseView}
													options={[
														{
															value: 'grid',
															label: 'Grid',
															icon: LayoutGrid,
															data: { 'data-terminay-bots-view': 'grid' },
														},
														{
															value: 'list',
															label: 'List',
															icon: List,
															data: { 'data-terminay-bots-view': 'list' },
														},
													]}
												/>
											}
											filters={
												<FilterStrip
													label="Show bots"
													value={filter}
													options={BOT_FILTERS.map((candidate) => ({
														value: candidate,
														label: BOT_FILTER_LABELS[candidate],
														count: counts[candidate],
													}))}
													onChange={(next) => setFilter(next as BotFilter)}
												/>
											}
										/>
									</Section>
									{view === 'list' ? (
										visible.length > 0 ? (
											<BotList
												entries={visible}
												showServer={servers.size > 1}
												now={now}
												onToggle={toggle}
												onOpen={(entry, mode) =>
													host.openBot({
														serverId: entry.serverId,
														botId: entry.bot.id,
														mode,
													})
												}
											/>
										) : null
									) : (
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
									)}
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

/** Agent, model, and the server when more than one is attached. */
function botWho(entry: BotEntry, showServer: boolean): string {
	return [
		entry.agentName ?? entry.bot.agentId,
		entry.bot.modelId,
		showServer ? entry.serverLabel : null,
	]
		.filter(Boolean)
		.join(' · ');
}

/** The bot's latest session in words, or that it has none. */
function latestWords(entry: BotEntry, now: number): string {
	const latest = entry.sessions[0];
	return latest === undefined
		? 'No sessions yet'
		: `${sessionTitle(latest)} · ${STATUSES[SESSION_STATUS[latest.state].status].toLowerCase()} ${shortAge(latest.startedAt, now)}`;
}

/** The bot's next trigger in words, or that it has none. */
function nextWords(entry: BotEntry): string {
	return entry.nextTrigger === undefined
		? 'No upcoming triggers'
		: `Next: ${entry.nextTrigger.name}`;
}

/** The bot's status, in words: turned off, or what it is doing. */
function BotStatus({ entry, now }: Readonly<{ entry: BotEntry; now: number }>) {
	const activity = botActivity(entry.sessions, entry.environment);
	const live = entry.sessions.find((s) => s.state === 'running');
	return entry.bot.enabled === false ? (
		<Status status="stopped" detail="turned off" />
	) : (
		<Status
			status={activity}
			detail={live === undefined ? undefined : shortAge(live.startedAt, now)}
		/>
	);
}

const LIST_GRID = 'minmax(0, 160px) minmax(0, 200px) minmax(0, 160px)';

/** List: the bots as rows under Bot, Status, Last session and Next trigger. */
function BotList({
	entries,
	showServer,
	now,
	onOpen,
	onToggle,
}: Readonly<{
	entries: readonly BotEntry[];
	showServer: boolean;
	now: number;
	onOpen: (entry: BotEntry, mode: 'chat' | 'configure') => void;
	onToggle: (entry: BotEntry) => void;
}>) {
	return (
		<Section>
			<Form card label="Bots">
				<div className="bots-list" data-terminay-bots-list="true">
					<ColumnHeads
						title="Bot"
						columns={[
							{ label: 'Status' },
							{ label: 'Last session' },
							{ label: 'Next trigger' },
						]}
						grid={LIST_GRID}
						mark
						action={36}
					/>
					{entries.map((entry) => {
						const { bot } = entry;
						const activity = botActivity(entry.sessions, entry.environment);
						const who = botWho(entry, showServer);
						return (
							<Row
								key={`${entry.serverId}:${bot.id}`}
								className="bots-lrow"
								data-terminay-bot-row={bot.id}
								data-terminay-bot-activity={activity}
								mark={<BotAvatar bot={bot} activity={activity} size="sm" />}
								title={
									<>
										<span className="bots-lrow__name">{bot.name}</span>
										{who ? <span className="bots-lrow__who">{who}</span> : null}
									</>
								}
								pressLabel={`Open ${bot.name}`}
								onPress={() => onOpen(entry, 'chat')}
								detail={
									<>
										<BotStatus entry={entry} now={now} />
										{` · ${latestWords(entry, now)}`}
									</>
								}
								columns={[
									{ value: <BotStatus entry={entry} now={now} /> },
									{ value: latestWords(entry, now) },
									{ value: nextWords(entry) },
								]}
								grid={LIST_GRID}
								action={
									<MenuButton
										icon="more"
										label={`More for ${bot.name}`}
										data={{ 'data-terminay-bot-row-more': bot.id }}
										items={[
											{
												id: 'chat',
												label: 'Chat',
												icon: MessageSquare,
												onSelect: () => onOpen(entry, 'chat'),
											},
											{
												id: 'configure',
												label: 'Configure',
												icon: Settings,
												onSelect: () => onOpen(entry, 'configure'),
											},
											{
												id: 'availability',
												label:
													bot.enabled === false ? 'Enable bot' : 'Disable bot',
												onSelect: () => onToggle(entry),
											},
										]}
									/>
								}
							/>
						);
					})}
				</div>
			</Form>
		</Section>
	);
}

/** One bot as a card: who, what it is doing, and its actions as buttons. */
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
					<span>{botWho(entry, showServer)}</span>
				</span>
			</button>
			<div className="bots-acard__state">
				<BotStatus entry={entry} now={now} />
				<span className="bots-acard__env">
					Machine {STATUSES[machine.status].toLowerCase()}
					{machine.detail ? `, ${machine.detail}` : ''}
				</span>
			</div>
			<p className="bots-acard__desc">{bot.description || 'No description'}</p>
			<div className="bots-acard__meta">
				<span>{latestWords(entry, now)}</span>
				<span>{nextWords(entry)}</span>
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
			<div className="bots-engine" hidden={building || hidden}>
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
