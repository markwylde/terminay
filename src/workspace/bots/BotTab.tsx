import { BotMessagesClient } from '@terminay/client-core';
import { BotBanner } from './BotBanner';
import { BotRecovery } from './BotRecovery';
/**
 * One of a bot's two tabs: its chat, or its settings with Profile, Agent,
 * Environment, Memories, Triggers, and Sessions. Each reads the same
 * per-server projection as the dashboard, so a card and its tabs never
 * disagree; links between them go through Home, which brings the other forward.
 */

import {
	Banner,
	Body,
	EmptyState,
	EntityHeader,
	Icon,
	MenuButton,
	type MenuItem,
	Page,
	PageHeader,
	type Place,
	Placeholder,
	PlaceRows,
	SidebarToggle,
	STATUSES,
	Status,
	Tabs,
	usePageWide,
} from '@terminay/design-system';
import type { BotActionTarget, BotProfile } from '@terminay/protocol';
import {
	Bookmark,
	Box,
	CalendarClock,
	History,
	ListChecks,
	type LucideIcon,
	NotebookText,
	Sparkles,
	UserRound,
} from 'lucide-react';
import {
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { useHeldRemovals } from '../../shared/useUndoableRemovals';
import { BotAgentPanel } from './BotAgentPanel';
import { BotAvatar } from './BotAvatar';
import { BotBookmarksPanel } from './BotBookmarksPanel';
import { BotChat } from './BotChat';
import {
	BOT_ENVIRONMENT_TAB_LABELS,
	BotEnvironmentPanel,
	type BotEnvironmentSubTab,
} from './BotEnvironmentPanel';
import { BotMemoriesPanel } from './BotMemoriesPanel';
import { BotProfilePanel } from './BotProfilePanel';
import {
	BotSessionsPanel,
	type SessionOpenRequest,
	type SessionsTrigger,
} from './BotSessionsPanel';
import { BotTriggersPanel } from './BotTriggersPanel';
import {
	bookmarksByMessage,
	bookmarkUndoScope,
	botBookmarks,
} from './bookmarksModel';
import type { BotActionReveal } from './botActions';
import { subscribeBotFocus } from './botFocus';
import {
	type BotActivity,
	botActivity,
	ENVIRONMENT_STATUS,
	isActiveSession,
} from './botsModel';
import type { BotTabHost, BotTabTarget, BotTabView } from './botTabHost';
import { useLiveReads } from './liveReads';
import { setToolCallsShown, useToolCallsShown } from './toolCallsShown';
import { useBotBookmarkList } from './useBotBookmarks';
import { useBotOutbox } from './useBotOutbox';
import type { BotPlaceInside } from './useBotPaneWidth';
import { useBotRailVisible } from './useBotRailVisible';
import type { ServerBots } from './useServerBots';
import '../../components/AgentStatusIndicator.css';
import { openExternalUrl } from '../../host/nativeActions';
import { WorkflowsContext } from '../workflows/useServerWorkflows';
import { MessageWorkflowServerContext } from '../workflows/WorkflowEmbed';
import { OpenPullRequestContext } from '../workflows/WorkflowPullRequest';
import {
	BotWorkflowsPanel,
	useBotUnfinishedWorkflows,
} from './BotWorkflowsPanel';
import './bots.css';
import './botPanels.css';

export const BOT_CONFIG_TABS = [
	'profile',
	'agent',
	'environment',
	'memories',
	'bookmarks',
	'triggers',
	'workflows',
	'sessions',
] as const;
export type BotConfigTab = (typeof BOT_CONFIG_TABS)[number];
/** The machine's state in the shared status words, as one line. */
function machineWords(environment: keyof typeof ENVIRONMENT_STATUS): string {
	const { status, detail } = ENVIRONMENT_STATUS[environment];
	return detail ? `${STATUSES[status]}, ${detail}` : STATUSES[status];
}

const CONFIG_LABELS: Readonly<Record<BotConfigTab, string>> = {
	profile: 'Profile',
	agent: 'Agent',
	environment: 'Environment',
	memories: 'Memories',
	bookmarks: 'Bookmarks',
	triggers: 'Triggers',
	workflows: 'Workflows',
	sessions: 'Sessions',
};
const CONFIG_ICONS: Readonly<Record<BotConfigTab, LucideIcon>> = {
	profile: UserRound,
	agent: Sparkles,
	environment: Box,
	memories: NotebookText,
	bookmarks: Bookmark,
	triggers: CalendarClock,
	workflows: ListChecks,
	sessions: History,
};

/** What Chat lets the header's bot menu do. */
export type BotChatActions = Readonly<{
	/** Anything is unread: a divider, or a thread marked new. */
	unread: boolean;
	clearUnreads: () => void;
	/** The chat has messages to clear. */
	clearable: boolean;
	busy: boolean;
	clearChat: () => void;
}>;

/** "1 session active", "2 sessions active". */
export function activeWords(count: number): string {
	return `${count} session${count === 1 ? '' : 's'} active`;
}

export function BotTab({
	server,
	botId,
	view,
	host,
	onRevealAction,
}: Readonly<{
	server: ServerBots | undefined;
	botId: string;
	/** The bot's chat, or its settings. */
	view: BotTabView;
	host: BotTabHost;
	/** Reveal what a bot's recorded Terminay action touched, on its server. */
	onRevealAction?: (
		serverId: string,
		target: BotActionTarget,
	) => Promise<BotActionReveal>;
}>) {
	const mode: Mode = view === 'chat' ? 'chat' : 'configure';
	const [configTab, setConfigTab] = useState<BotConfigTab>('profile');
	// Under 600px the settings' places are rows behind the back link; this
	// says the rows are showing. Settings opened without naming a place start
	// on them. A wide tab always shows a place.
	const [index, setIndex] = useState(true);
	const [envTab, setEnvTab] = useState<BotEnvironmentSubTab>('overview');
	const [sessionRequest, setSessionRequest] = useState<SessionOpenRequest>();
	const clearSessionRequest = useCallback((request: SessionOpenRequest) => {
		setSessionRequest((current) => (current === request ? undefined : current));
	}, []);
	// Sessions filtered to one trigger, entered from that trigger's Sessions
	// action. The name is the one the trigger had when the filter was applied.
	const [sessionsTrigger, setSessionsTrigger] = useState<SessionsTrigger>();
	// Set when a Remembered row asks the Memories tab to select the index; a
	// tab the user chooses clears it.
	const [memoryIndexRequest, setMemoryIndexRequest] = useState<number>();
	// A message Chat should bring into view, such as a remember session's.
	const [messageFocus, setMessageFocus] = useState<{
		id: string;
		openThread: boolean;
		nonce: number;
	}>();
	// This bot's bookmarks, read for it alone, less any whose removal is
	// waiting on its Undo in Chat or in the Bookmarks place.
	const bookmarkConnection = useBotBookmarkList(server, botId);
	const keeps = server?.bookmarksSupported === true;
	const heldInChat = useHeldRemovals(
		keeps ? bookmarkUndoScope(server.serverId, botId, 'chat') : undefined,
	);
	const heldInPlace = useHeldRemovals(
		keeps ? bookmarkUndoScope(server.serverId, botId, 'place') : undefined,
	);
	const shownBookmarks = useMemo(
		() =>
			keeps
				? botBookmarks(bookmarkConnection?.items ?? [], botId).filter(
						(b) =>
							!heldInChat.held.has(b.messageId) &&
							!heldInPlace.held.has(b.messageId),
					)
				: undefined,
		[keeps, bookmarkConnection, botId, heldInChat.held, heldInPlace.held],
	);
	const bookmarksByMessageId = useMemo(
		() =>
			shownBookmarks === undefined
				? undefined
				: bookmarksByMessage(shownBookmarks, botId),
		[shownBookmarks, botId],
	);
	// What Sessions or Memories shows in place of its list under 600px.
	const [listInside, setListInside] = useState<BotPlaceInside>();
	const [draft, setDraft] = useState('');
	// Messages sent from Chat that the server has not stored yet. The tab owns
	// them, so one that failed is still there after Configure and back.
	const outboxClient = useMemo(
		() => new BotMessagesClient(server?.transport as never),
		[server?.transport],
	);
	const outbox = useBotOutbox({
		client: outboxClient,
		serverId: server?.serverId ?? '',
		botId,
	});
	// Whether Chat shows its context rail, chosen once on the device; and
	// whether a thread's panel is in the rail's place, which Chat reports.
	const [railVisible, setRailVisible] = useBotRailVisible();
	const [threadOpen, setThreadOpen] = useState(false);
	const [chatActions, setChatActions] = useState<BotChatActions>();
	const showToolCalls = useToolCallsShown();
	const [availabilityError, setAvailabilityError] = useState<string>();
	// How many times the user has done something with this bot: asked for it,
	// or pressed a pointer or key inside its tab. Only this acknowledges its
	// posts; the tab being on screen does not.
	const [interaction, setInteraction] = useState(0);
	const interacted = () => setInteraction((count) => count + 1);
	const bot = server?.bots.find((candidate) => candidate.id === botId);
	useEffect(() => server?.wantAgents(), [server]);
	const sessions = server?.sessions.get(botId) ?? [];
	const environment = server?.environments.get(botId) ?? 'unknown';
	const { setTitle, close } = host;
	const seen = useRef(false);
	const workflows = useBotUnfinishedWorkflows(server?.serverId ?? '', botId);
	const keepsWorkflows = useContext(WorkflowsContext).has(
		server?.serverId ?? '',
	);
	const counts = useTabCounts(server, botId, mode === 'configure', sessions);

	const name = bot?.name;
	useEffect(() => {
		if (name !== undefined)
			setTitle(view === 'chat' ? name : `${name} settings`);
	}, [name, view, setTitle]);

	// A bot that was shown and then vanished from a ready projection was
	// deleted, here or on another device.
	useEffect(() => {
		if (bot !== undefined) seen.current = true;
		else if (seen.current && server?.status === 'ready')
			close('This bot was deleted.');
	}, [bot, server?.status, close]);

	useEffect(() => {
		if (server === undefined) return;
		return subscribeBotFocus(server.serverId, botId, view, (target) => {
			setInteraction((count) => count + 1);
			if (target.messageId !== undefined)
				setMessageFocus({
					id: target.messageId,
					openThread: target.openThread === true,
					nonce: target.focusNonce ?? Date.now(),
				});
			// Settings asked for without a place or session open on the list of
			// places, as a new settings tab does.
			if (
				target.configTab === undefined &&
				target.sessionId === undefined &&
				target.mode === 'configure'
			)
				setIndex(true);
			if (target.configTab !== undefined) {
				if (target.configTab === 'sessions') setSessionsTrigger(undefined);
				setMemoryIndexRequest(
					target.memoryIndex ? (count) => (count ?? 0) + 1 : undefined,
				);
				setConfigTab(target.configTab);
				if (target.environmentTab !== undefined)
					setEnvTab(target.environmentTab);
				setIndex(false);
			}
			if (target.sessionId !== undefined) {
				setSessionsTrigger(undefined);
				setConfigTab('sessions');
				setIndex(false);
				setSessionRequest({ id: target.sessionId });
			} else if (target.configTab !== undefined || target.mode === 'configure') {
				setSessionRequest(undefined);
			}
		});
	}, [server, botId, view]);

	if (server === undefined)
		return (
			<div className="bots-ui" data-terminay-bot-tab="unavailable">
					<Page label="Bot">
						<EmptyState text="This bot's server is not connected right now." />
					</Page>
				</div>
		);
	if (bot === undefined)
		return (
			<div className="bots-ui" data-terminay-bot-tab="missing">
					<Page label="Bot">
						{server.status === 'loading' ? (
							<Placeholder mark two waitingFor="Loading bot" />
						) : (
							<EmptyState
								text="This bot no longer exists. It was deleted, or you no longer have access to it."
								action={{
									label: 'Close tab',
									kind: 'outlined',
									onPress: () => host.close(),
								}}
							/>
						)}
					</Page>
				</div>
		);

	const activity = botActivity(sessions, environment);
	const agent = server.agents.find((a) => a.id === bot.agentId);
	const toggleAvailability =
		server.sourcesSupported === false
			? undefined
			: () =>
					void server.client
						.enableBot(bot.id, bot.enabled === false)
						.catch((e) =>
							setAvailabilityError(
								e instanceof Error
									? e.message
									: 'Could not change bot availability',
							),
						);
	const active = sessions.filter(isActiveSession);
	const open = (target: Omit<BotTabTarget, 'serverId' | 'botId'>) =>
		host.openBot({ serverId: server.serverId, botId: bot.id, ...target });
	const stopAll = () =>
		void Promise.allSettled(
			active.map((session) =>
				server.client.control(bot.id, session.id, 'stop'),
			),
		).then(() => server.refreshBot(bot.id));
	const menu: MenuItem[] = [
		view === 'chat'
			? {
					id: 'settings',
					label: 'Bot settings',
					onSelect: () => open({ mode: 'configure' }),
					data: { 'data-terminay-bot-menu-item': 'settings' },
				}
			: {
					id: 'chat',
					label: 'Chat',
					onSelect: () => open({ mode: 'chat' }),
					data: { 'data-terminay-bot-menu-item': 'chat' },
				},
		...(view === 'chat'
			? [
					{
						id: 'unreads',
						label: 'Clear all unreads',
						...(chatActions?.unread ? {} : { off: 'Nothing is unread' }),
						onSelect: () => chatActions?.clearUnreads(),
						data: { 'data-terminay-bot-menu-item': 'unreads' } as const,
					},
					{
						id: 'tool-calls',
						label: showToolCalls ? 'Hide tool calls' : 'Show tool calls',
						onSelect: () => setToolCallsShown(!showToolCalls),
						data: { 'data-terminay-bot-menu-item': 'tool-calls' } as const,
					},
				]
			: []),
		{
			id: 'stop',
			label: 'Stop all sessions',
			...(active.length ? {} : { off: 'No session is running' }),
			onSelect: stopAll,
			data: { 'data-terminay-bot-menu-item': 'stop' },
		},
		...(toggleAvailability === undefined
			? []
			: [
					{
						id: 'availability',
						label: bot.enabled === false ? 'Enable bot' : 'Disable bot',
						line: true,
						onSelect: toggleAvailability,
						data: { 'data-terminay-bot-menu-item': 'availability' } as const,
					},
				]),
		...(view === 'chat' && chatActions?.clearable
			? [
					{
						id: 'clear',
						label: 'Clear chat…',
						danger: true,
						line: true,
						...(chatActions.busy ? { off: 'Busy' } : {}),
						onSelect: chatActions.clearChat,
						data: { 'data-terminay-bot-menu-item': 'clear' } as const,
					},
				]
			: []),
	];
	const openTab = (tab: BotConfigTab) => {
		if (tab === 'sessions') setSessionsTrigger(undefined);
		setMemoryIndexRequest(undefined);
		setSessionRequest(undefined);
		setConfigTab(tab);
		setIndex(false);
	};
	const places: Place[] = BOT_CONFIG_TABS.filter(
		(tab) =>
			(tab !== 'bookmarks' || server?.bookmarksSupported === true) &&
			(tab !== 'workflows' || keepsWorkflows),
	).map((tab) => ({
		id: tab,
		label: CONFIG_LABELS[tab],
		icon: <Icon of={CONFIG_ICONS[tab]} />,
		detail:
			tab === 'agent'
				? `${agent?.displayName ?? bot.agentId} / ${bot.modelId ?? (bot.signIn.kind === 'custom' ? 'No model chosen' : 'Default model')}`
				: tab === 'environment'
					? machineWords(environment)
					: undefined,
		count:
			tab === 'bookmarks'
				? shownBookmarks?.length || undefined
				: tab === 'workflows'
					? workflows.length || undefined
					: counts[tab],
		data: { 'data-terminay-bot-config-tab': tab },
	}));
	return (
		<MessageWorkflowServerContext value={server.serverId}>
		<OpenPullRequestContext value={openPullRequest}>
		<div
				className="bots-ui bots-tab"
				data-terminay-bot-tab={bot.id}
				data-terminay-bot-mode={mode}
				onPointerDownCapture={interacted}
				onKeyDownCapture={interacted}
			>
				<Page panes label={bot.name} data={{ 'data-entity': '' }}>
					<BotTabHeader
						bot={bot}
						activity={activity}
						active={active.length}
						mode={mode}
						menu={menu}
						places={places}
						place={configTab}
						onPlace={(tab) => openTab(tab as BotConfigTab)}
						inside={
							configTab === 'environment' && envTab !== 'overview'
								? {
										title: BOT_ENVIRONMENT_TAB_LABELS[envTab],
										onBack: () => setEnvTab('overview'),
									}
								: configTab === 'sessions' || configTab === 'memories'
									? listInside
									: undefined
						}
						index={index}
						onIndex={() => setIndex(true)}
						sidebar={
							mode === 'chat' && !threadOpen
								? {
										open: railVisible,
										onToggle: () => setRailVisible(!railVisible),
									}
								: undefined
						}
					>
						{(showIndex) => (
							<>
								<BotRecovery
									server={server}
									botId={bot.id}
									visible={host.isVisible}
								/>
								{availabilityError ? (
									<Banner
										role="alert"
										title="The bot's availability did not change"
										detail={availabilityError}
									/>
								) : null}
								{mode === 'chat' ? (
									<BotBanner server={server} botId={bot.id} />
								) : null}
								{mode === 'chat' ? (
									<BotChat
										server={server}
										bot={bot}
										sessions={sessions}
										environment={environment}
										onOpenSession={(id) =>
											open({ configTab: 'sessions', sessionId: id })
										}
										onActions={setChatActions}
										{...(host.openAttachment
											? {
													onOpenAttachment: (attachment: {
														id: string;
														name: string;
														size: number;
													}) =>
														host.openAttachment?.({
															serverId: server.serverId,
															botId: bot.id,
															attachmentId: attachment.id,
															name: attachment.name,
															size: attachment.size,
														}),
												}
											: {})}
										draft={draft}
										onDraftChange={setDraft}
										outbox={outbox}
										visible={host.isVisible}
										railVisible={railVisible}
										onThreadOpen={setThreadOpen}
										interaction={interaction}
										{...(onRevealAction
											? {
													onRevealAction: (target: BotActionTarget) =>
														onRevealAction(server.serverId, target),
												}
											: {})}
										onConfigure={(tab, sub) =>
											open({
												configTab: tab,
												...(sub === undefined ? {} : { environmentTab: sub }),
											})
										}
										focusMessageId={messageFocus?.id}
										focusOpenThread={messageFocus?.openThread}
										focusNonce={messageFocus?.nonce}
										onMessageFocused={() => setMessageFocus(undefined)}
										bookmarks={bookmarksByMessageId}
										onOpenMemoryIndex={() =>
											open({ configTab: 'memories', memoryIndex: true })
										}
									/>
								) : showIndex ? (
									<Body>
										<PlaceRows
											places={places}
											onPlace={(tab) => openTab(tab as BotConfigTab)}
										/>
									</Body>
								) : (
									<div className="bots-cbody" role="tabpanel">
										{configTab === 'profile' ? (
											<BotProfilePanel
												server={server}
												bot={bot}
												onDeleted={(warning) => host.close(warning)}
											/>
										) : configTab === 'agent' ? (
											<BotAgentPanel server={server} bot={bot} />
										) : configTab === 'environment' ? (
											<BotEnvironmentPanel
												server={server}
												bot={bot}
												tab={envTab}
												onTabChange={setEnvTab}
												visible={host.isVisible}
											/>
										) : configTab === 'memories' ? (
											<BotMemoriesPanel
												server={server}
												bot={bot}
												selectIndex={memoryIndexRequest}
												onInside={setListInside}
											/>
										) : configTab === 'bookmarks' ? (
											<BotBookmarksPanel
												server={server}
												bot={bot}
												bookmarks={shownBookmarks ?? []}
												status={bookmarkConnection}
												onOpen={(bookmark) =>
													open({
														mode: 'chat',
														messageId: bookmark.messageId,
														openThread: bookmark.thread,
														focusNonce: Date.now(),
													})
												}
											/>
										) : configTab === 'workflows' ? (
											<BotWorkflowsPanel serverId={server.serverId} bot={bot} />
										) : configTab === 'triggers' ? (
											<BotTriggersPanel
												server={server}
												bot={bot}
												onShowSessions={(trigger) => {
													setSessionsTrigger(trigger);
													setSessionRequest(undefined);
													setConfigTab('sessions');
												}}
											/>
										) : (
											<BotSessionsPanel
												onInside={setListInside}
												onOpenTriggers={() => setConfigTab('triggers')}
												openRequest={sessionRequest}
												onOpenRequestHandled={clearSessionRequest}
												server={server}
												bot={bot}
												trigger={sessionsTrigger}
												onClearTrigger={() => setSessionsTrigger(undefined)}
												onOpenInChat={() => open({ mode: 'chat' })}
												onOpenMessage={(messageId) =>
													open({ mode: 'chat', messageId })
												}
											/>
										)}
									</div>
								)}
							</>
						)}
					</BotTabHeader>
				</Page>
			</div>
		</OpenPullRequestContext>
		</MessageWorkflowServerContext>
	);
}

const openPullRequest = (url: string) => void openExternalUrl(url);

type Mode = 'chat' | 'configure';

/**
 * The bot's header, kept on screen at every depth, then what is under it. It
 * names the bot and says what it is doing; every action is in the bot menu
 * at its end, with the context rail's toggle after it in a wide chat. In
 * settings, the places follow as tabs from 600px, and under 600px as rows
 * behind a back link.
 */
function BotTabHeader({
	bot,
	activity,
	active,
	mode,
	menu,
	places,
	place,
	onPlace,
	inside,
	index,
	onIndex,
	sidebar,
	children,
}: Readonly<{
	bot: BotProfile;
	activity: BotActivity;
	/** How many of the bot's sessions are active: queued, running or waiting. */
	active: number;
	mode: Mode;
	menu: MenuItem[];
	places: Place[];
	place: string;
	onPlace: (place: string) => void;
	/** Something opened inside the place. Its back link takes the tabs' row. */
	inside: Readonly<{ title: string; onBack: () => void }> | undefined;
	/** The phone's list of places is showing in place of one of them. */
	index: boolean;
	onIndex: () => void;
	/** The context rail's toggle; absent in settings and while a thread is open. */
	sidebar: Readonly<{ open: boolean; onToggle: () => void }> | undefined;
	children: (showIndex: boolean) => ReactNode;
}>) {
	const wide = usePageWide();
	const disabled = bot.enabled === false;
	const shown = places.find((each) => each.id === place);
	const showIndex = !wide && index;
	const status = disabled ? (
		<Status status="stopped" detail="turned off" />
	) : (
		<Status status={activity} />
	);
	return (
		<>
			<div className="tds-header" data-terminay-bot-header="true">
				<EntityHeader
					name={
						<>
							<span className="bots-tab__name" data-terminay-bot-name="true">
								{bot.name}
							</span>
							<span
								className="bots-tab__status"
								data-terminay-bot-status-line="true"
								aria-hidden="true"
							>
								{status}
								{!disabled && active > 0 ? ` · ${activeWords(active)}` : null}
							</span>
						</>
					}
					avatar={<BotAvatar bot={bot} activity={activity} size="hd" />}
					status={
						<span
							className="tds-sr"
							data-terminay-bot-status={disabled ? 'disabled' : activity}
						>
							{status}
							{!disabled && active > 0 ? `, ${activeWords(active)}` : null}
						</span>
					}
					actions={
						<>
							<MenuButton
								icon="settings"
								label="Bot menu"
								data={{ 'data-terminay-bot-menu': 'true' }}
								items={menu}
							/>
							{wide && sidebar !== undefined ? (
								<SidebarToggle
									open={sidebar.open}
									onClick={sidebar.onToggle}
									data-terminay-bot-sidebar-toggle="true"
								/>
							) : null}
						</>
					}
				/>
				{mode !== 'configure' ? null : inside !== undefined &&
					shown !== undefined &&
					!showIndex ? (
					<PageHeader
						title={inside.title}
						back={{ label: shown.label, onPress: inside.onBack }}
					/>
				) : wide ? (
					<Tabs
						places={places}
						place={place}
						onPlace={onPlace}
						label="Configure"
					/>
				) : showIndex || shown === undefined ? null : (
					<PageHeader
						title={shown.label}
						back={{ label: bot.name, onPress: onIndex }}
					/>
				)}
			</div>
			{children(showIndex)}
		</>
	);
}

/**
 * Counts shown beside the Memories, Triggers and Sessions tabs. Re-read when
 * the bot changes, which is when memories and triggers move too, but at most
 * once a second and one read at a time: a streaming session changes the bot
 * several times a second (ADR-0209).
 */
function useTabCounts(
	server: ServerBots | undefined,
	botId: string,
	active: boolean,
	sessions: readonly unknown[],
): Partial<Record<BotConfigTab, number>> {
	const [counts, setCounts] = useState<{
		memories?: number;
		triggers?: number;
	}>({});
	const client = server?.client;
	const read = useCallback(async () => {
		if (client === undefined || !active) return undefined;
		const [memories, triggers] = await Promise.allSettled([
			client.memories(botId, ''),
			client.triggers(botId),
		]);
		return {
			memories:
				memories.status === 'fulfilled'
					? memories.value.memories.length
					: undefined,
			triggers:
				triggers.status === 'fulfilled'
					? triggers.value.triggers.length
					: undefined,
		};
	}, [client, botId, active]);
	useLiveReads(
		read,
		(next) => {
			if (next === undefined) return;
			setCounts((held) =>
				held.memories === next.memories && held.triggers === next.triggers
					? held
					: next,
			);
		},
		() => {},
		// The projection's own array, a new one on each change to the bot; held
		// still while the counts are not shown.
		active ? server?.sessions.get(botId) : undefined,
	);
	return {
		memories: counts.memories || undefined,
		triggers: counts.triggers || undefined,
		sessions: sessions.length || undefined,
	};
}
