/**
 * Home › Bots: the fleet dashboard.
 *
 * Every bot on every attached server, as a card in Grid or a row in List.
 * The header holds search, the status filter and the layout; the container
 * engine lives in Settings › Bots, and shows here only as a banner while
 * something is wrong. Cards update as the servers report changes; nothing
 * here polls.
 */

import {
	Banner,
	Button,
	CollectionBar,
	CollectionCount,
	ColumnHeads,
	Dark,
	DisplayMenu,
	EmptyState,
	FilterMenu,
	Form,
	MenuButton,
	Page,
	PageHeader,
	Placeholder,
	Row,
	Search,
	SearchToggle,
	Section,
	STATUSES,
	Status,
} from '@terminay/design-system';
import { LayoutGrid, List, MessageSquare, Plus, Settings } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { staleNotice } from '../../shared/staleContent';
import { useCompactHome } from '../compact/CompactHomeContext';
import {
	type BotsSectionView,
	recallBotsSectionView,
	rememberBotsSectionView,
} from '../localViewState';
import { BotAvatar } from './BotAvatar';
import { BuildBanner } from './BotBuildProgress';
import { EngineBanner } from './BotEngineSummary';
import { BotsCompactPage } from './BotsCompactPage';
import { subscribeNewBot } from './botFocus';
import {
	BOT_ACTIVITY_LABELS,
	BOT_STATUS_FILTERS,
	type BotEntry,
	type BotFilter,
	botActivity,
	ENVIRONMENT_STATUS,
	engineProblem,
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
import { useBotEngine } from './useBotEngine';
import { useNow } from './useNow';
import { botEntries, type ServerBots } from './useServerBots';
import '../../components/AgentStatusIndicator.css';
import './bots.css';
import './botPanels.css';

export type BotsSectionProps = Readonly<{
	servers: ReadonlyMap<string, ServerBots>;
	host: BotTabHost;
	/** Opens Settings at a category, such as Bots for the container engine. */
	onOpenSettings?: (categoryId: string) => void;
}>;

type StatusFilter = Exclude<BotFilter, 'all'>;

export function BotsSection({
	servers,
	host,
	onOpenSettings,
}: BotsSectionProps) {
	const now = useNow();
	// Status filters: none on shows every bot.
	const [statuses, setStatuses] = useState<readonly StatusFilter[]>([]);
	const toggleStatus = (status: StatusFilter) =>
		setStatuses((on) =>
			on.includes(status)
				? on.filter((each) => each !== status)
				: [...on, status],
		);
	const [search, setSearch] = useState('');
	// The search row shows while it is open or still holds text.
	const [searchOpen, setSearchOpen] = useState(false);
	const searching = searchOpen || search !== '';
	const searchInput = useRef<HTMLInputElement>(null);
	const searchWasOpen = useRef(searching);
	useEffect(() => {
		if (searching && !searchWasOpen.current) searchInput.current?.focus();
		searchWasOpen.current = searching;
	}, [searching]);
	const closeSearch = () => {
		setSearchOpen(false);
		setSearch('');
	};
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
		() => visibleBots(entries, statuses, search),
		[entries, statuses, search],
	);
	const waiting = useMemo(() => needsYou(entries), [entries]);
	// The engine is per server; Home shows the first that serves bots, and
	// names it when there is more than one.
	const primary = servers.values().next().value as ServerBots | undefined;
	const engine = useBotEngine(primary);
	const loading = [...servers.values()].some((s) => s.status === 'loading');
	// A phone draws the compact section page. The build page's open state
	// lives here, so a build followed on one survives the breakpoint.
	const compact = useCompactHome();
	const [buildOpen, setBuildOpen] = useState(false);
	const engineLabel = servers.size > 1 ? primary?.label : undefined;
	const errors = [...servers.values()].filter((s) => s.status === 'error');
	const openEngineSettings =
		onOpenSettings === undefined ? undefined : () => onOpenSettings('bots');
	const problem = engineProblem(engine);
	const engineState =
		engine.status === undefined && engine.error === undefined
			? 'unknown'
			: (problem ??
				(engine.status?.build?.state === 'running' ? 'building' : 'ready'));

	const notes = (
		<>
			<EngineBanner
				engine={engine}
				label={engineLabel}
				{...(openEngineSettings === undefined
					? {}
					: { onOpenSettings: openEngineSettings })}
			/>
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
					data-terminay-bots-engine-state={engineState}
				>
					<BotsCompactPage
						servers={servers}
						entries={entries}
						visible={visible}
						counts={counts}
						waiting={waiting}
						filter={statuses.length === 1 ? (statuses[0] ?? 'all') : 'all'}
						onFilter={(next) => setStatuses(next === 'all' ? [] : [next])}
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
	// The waiting session a bot's status opens: its oldest.
	const waitingFor = (entry: BotEntry) =>
		waiting.find(
			(item) => item.serverId === entry.serverId && item.botId === entry.bot.id,
		);
	const openWaiting = (item: NeedsYouEntry) =>
		host.openBot({
			serverId: item.serverId,
			botId: item.botId,
			sessionId: item.sessionId,
		});
	const needsYouCount = counts['needs-you'];
	return (
		<Dark>
			<div
				className="bots-ui bots-section"
				data-terminay-bots="dashboard"
				data-terminay-bots-engine-state={engineState}
			>
				<Page
					panes
					label="Bots"
					data={{ 'data-entity': '' }}
					header={
						<PageHeader
							title="Bots"
							note={
								entries.length > 0 ? (
									<CollectionCount
										total={entries.length}
										alert={
											needsYouCount > 0
												? {
														label: `${needsYouCount} needs you`,
														onPress: () => setStatuses(['needs-you']),
														data: {
															'data-terminay-bots-needs-you':
																String(needsYouCount),
														},
													}
												: null
										}
									/>
								) : undefined
							}
							actions={
								<>
									{entries.length > 0 ? (
										<>
											<SearchToggle
												open={searching}
												onToggle={() =>
													searching ? closeSearch() : setSearchOpen(true)
												}
												label="Search bots"
												data={{ 'data-terminay-bots-search-toggle': 'true' }}
											/>
											<FilterMenu
												data={{ 'data-terminay-bots-filter': 'true' }}
												groups={[
													{
														id: 'status',
														label: 'Status',
														value: [...statuses],
														onToggle: (value) =>
															toggleStatus(value as StatusFilter),
														options: BOT_STATUS_FILTERS.map((status) => ({
															value: status,
															label: BOT_ACTIVITY_LABELS[status],
															count: counts[status],
															data: {
																'data-terminay-bots-filter-status': status,
															},
														})),
													},
												]}
											/>
											<DisplayMenu
												data={{ 'data-terminay-bots-display': 'true' }}
												views={{
													label: 'Bots view',
													value: view,
													onChange: (next) =>
														chooseView(next as BotsSectionView),
													options: [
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
													],
												}}
											/>
										</>
									) : null}
									<Button
										kind="primary"
										icon={Plus}
										onClick={() => setCreating(true)}
										data-terminay-bots-new="true"
									>
										New bot
									</Button>
								</>
							}
						/>
					}
				>
					{/* One pane the page's width: its lists measure it for their columns. */}
					<div className="bots-dmain tds-pane">
						<BuildBanner
							engine={engine}
							label={engineLabel}
							visible={host.isVisible}
							open={buildOpen}
							onOpenChange={setBuildOpen}
						/>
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
								<CollectionBar
									label="Filter bots"
									search={
										searching ? (
											<Search
												label="Search bots"
												value={search}
												onChange={setSearch}
												count={visible.length}
												inputRef={searchInput}
												onKeyDown={(event) => {
													if (event.key === 'Escape') closeSearch();
												}}
												data={{ 'data-terminay-bots-search': 'true' }}
											/>
										) : null
									}
									chips={statuses.map((status) => ({
										id: status,
										label: BOT_ACTIVITY_LABELS[status],
										onRemove: () => toggleStatus(status),
										data: { 'data-terminay-bots-filter-chip': status },
									}))}
									onClear={() => setStatuses([])}
								/>
								{view === 'list' ? (
									visible.length > 0 ? (
										<BotList
											entries={visible}
											showServer={servers.size > 1}
											now={now}
											onToggle={toggle}
											waitingFor={waitingFor}
											onOpenWaiting={openWaiting}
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
												waiting={waitingFor(entry)}
												onOpenWaiting={openWaiting}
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
													setStatuses([]);
													closeSearch();
												},
											}}
										/>
									</Form>
								)}
							</>
						)}
					</div>
				</Page>
				{dialog}
			</div>
		</Dark>
	);
}

/**
 * A bot's status; while it waits on the user, a link that opens the waiting
 * session in its settings tab.
 */
function WaitingStatus({
	entry,
	now,
	waiting,
	onOpenWaiting,
}: Readonly<{
	entry: BotEntry;
	now: number;
	waiting: NeedsYouEntry | undefined;
	onOpenWaiting: (item: NeedsYouEntry) => void;
}>) {
	if (waiting === undefined) return <BotStatus entry={entry} now={now} />;
	return (
		<Button
			kind="quiet"
			className="bots-needs-link"
			aria-label={`${entry.bot.name} needs you: ${waiting.summary}. Open the session`}
			data-terminay-bots-needs-session={waiting.sessionId}
			onClick={() => onOpenWaiting(waiting)}
		>
			<BotStatus entry={entry} now={now} />
		</Button>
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
	waitingFor,
	onOpenWaiting,
}: Readonly<{
	entries: readonly BotEntry[];
	showServer: boolean;
	now: number;
	onOpen: (entry: BotEntry, mode: 'chat' | 'configure') => void;
	onToggle: (entry: BotEntry) => void;
	waitingFor: (entry: BotEntry) => NeedsYouEntry | undefined;
	onOpenWaiting: (item: NeedsYouEntry) => void;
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
						const waiting = waitingFor(entry);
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
									{
										value: (
											<WaitingStatus
												entry={entry}
												now={now}
												waiting={waiting}
												onOpenWaiting={onOpenWaiting}
											/>
										),
									},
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
											...(waiting === undefined
												? []
												: [
														{
															id: 'waiting',
															label: 'Open waiting session',
															onSelect: () => onOpenWaiting(waiting),
														},
													]),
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
	waiting,
	onOpenWaiting,
}: Readonly<{
	entry: BotEntry;
	showServer: boolean;
	now: number;
	onOpen: (mode: 'chat' | 'configure') => void;
	onToggle: () => void;
	waiting: NeedsYouEntry | undefined;
	onOpenWaiting: (item: NeedsYouEntry) => void;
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
				<WaitingStatus
					entry={entry}
					now={now}
					waiting={waiting}
					onOpenWaiting={onOpenWaiting}
				/>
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
