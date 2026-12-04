import { BotRecovery } from './BotRecovery';
/**
 * One bot's tab: Chat, or Configure with its Profile, Agent, Environment, Memories,
 * Triggers, and Sessions. The tab reads the same per-server projection as the
 * dashboard, so a card and its tab never disagree.
 */

import {
	Banner,
	Body,
	Button,
	Dark,
	EmptyState,
	EntityHeader,
	Icon,
	MenuButton,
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
	Box,
	CalendarClock,
	History,
	type LucideIcon,
	NotebookText,
	Sparkles,
	UserRound,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { BotAgentPanel } from './BotAgentPanel';
import { BotAvatar } from './BotAvatar';
import { BotChat } from './BotChat';
import {
	BOT_ENVIRONMENT_TAB_LABELS,
	BotEnvironmentPanel,
	type BotEnvironmentSubTab,
} from './BotEnvironmentPanel';
import { BotMemoriesPanel } from './BotMemoriesPanel';
import { BotProfilePanel } from './BotProfilePanel';
import { BotSessionsPanel, type SessionsTrigger } from './BotSessionsPanel';
import { BotTriggersPanel } from './BotTriggersPanel';
import type { BotActionReveal } from './botActions';
import { subscribeBotFocus } from './botFocus';
import {
	type BotActivity,
	botActivity,
	ENVIRONMENT_STATUS,
} from './botsModel';
import type { BotTabHost } from './botTabHost';
import type { BotPlaceInside } from './useBotPaneWidth';
import { useBotRailVisible } from './useBotRailVisible';
import type { ServerBots } from './useServerBots';
import '../../components/AgentStatusIndicator.css';
import './bots.css';
import './botPanels.css';

export const BOT_CONFIG_TABS = [
	'profile',
	'agent',
	'environment',
	'memories',
	'triggers',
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
	triggers: 'Triggers',
	sessions: 'Sessions',
};
const CONFIG_ICONS: Readonly<Record<BotConfigTab, LucideIcon>> = {
	profile: UserRound,
	agent: Sparkles,
	environment: Box,
	memories: NotebookText,
	triggers: CalendarClock,
	sessions: History,
};

export function BotTab({
	server,
	botId,
	host,
	onRevealAction,
}: Readonly<{
	server: ServerBots | undefined;
	botId: string;
	host: BotTabHost;
	/** Reveal what a bot's recorded Terminay action touched, on its server. */
	onRevealAction?: (
		serverId: string,
		target: BotActionTarget,
	) => Promise<BotActionReveal>;
}>) {
	const [mode, setMode] = useState<'chat' | 'configure'>('chat');
	const [configTab, setConfigTab] = useState<BotConfigTab>('profile');
	// Under 600px Configure's places are rows behind the back link; this says
	// the rows are showing. A wide tab always shows a place.
	const [index, setIndex] = useState(false);
	const [envTab, setEnvTab] = useState<BotEnvironmentSubTab>('overview');
	const [chatSessionId, setChatSessionId] = useState<string>();
	// Sessions filtered to one trigger, entered from that trigger's Sessions
	// action. The name is the one the trigger had when the filter was applied.
	const [sessionsTrigger, setSessionsTrigger] = useState<SessionsTrigger>();
	// Set when Open memories asks the Memories tab to select the index; a
	// tab the user chooses clears it.
	const [memoryIndexRequest, setMemoryIndexRequest] = useState<number>();
	// A message Chat should bring into view, such as a remember session's.
	const [messageFocus, setMessageFocus] = useState<string>();
	// What Sessions or Memories shows in place of its list under 600px.
	const [listInside, setListInside] = useState<BotPlaceInside>();
	const [draft, setDraft] = useState('');
	// Whether Chat shows its context rail, chosen once on the device; and
	// whether a thread's panel is in the rail's place, which Chat reports.
	const [railVisible, setRailVisible] = useBotRailVisible();
	const [threadOpen, setThreadOpen] = useState(false);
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
	const counts = useTabCounts(server, botId, mode === 'configure', sessions);

	useEffect(() => {
		if (bot !== undefined) setTitle(bot.name);
	}, [bot, setTitle]);

	// A bot that was shown and then vanished from a ready projection was
	// deleted, here or on another device.
	useEffect(() => {
		if (bot !== undefined) seen.current = true;
		else if (seen.current && server?.status === 'ready')
			close('This bot was deleted.');
	}, [bot, server?.status, close]);

	useEffect(() => {
		if (server === undefined) return;
		return subscribeBotFocus(server.serverId, botId, (target) => {
			setInteraction((count) => count + 1);
			if (target.mode !== undefined) setMode(target.mode);
			if (target.configTab !== undefined) {
				setMode('configure');
				setConfigTab(target.configTab);
				setIndex(false);
			}
			if (target.sessionId !== undefined) {
				setSessionsTrigger(undefined);
				setMode('configure');
				setConfigTab('sessions');
				setIndex(false);
				setChatSessionId(target.sessionId);
			}
		});
	}, [server, botId]);

	if (server === undefined)
		return (
			<Dark>
				<div className="bots-ui" data-terminay-bot-tab="unavailable">
					<Page label="Bot">
						<EmptyState text="This bot's server is not connected right now." />
					</Page>
				</div>
			</Dark>
		);
	if (bot === undefined)
		return (
			<Dark>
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
			</Dark>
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
	const openTab = (tab: BotConfigTab) => {
		if (tab === 'sessions') setSessionsTrigger(undefined);
		setMemoryIndexRequest(undefined);
		setConfigTab(tab);
		setIndex(false);
	};
	const places: Place[] = BOT_CONFIG_TABS.map((tab) => ({
		id: tab,
		label: CONFIG_LABELS[tab],
		icon: <Icon of={CONFIG_ICONS[tab]} />,
		detail:
			tab === 'agent'
				? `${agent?.displayName ?? bot.agentId} / ${bot.modelId ?? 'Default model'}`
				: tab === 'environment'
					? machineWords(environment)
					: undefined,
		count: counts[tab],
		data: { 'data-terminay-bot-config-tab': tab },
	}));
	return (
		<Dark>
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
						agentLine={
							<>
								{agent?.displayName ?? bot.agentId}
								{' / '}
								{bot.modelId ?? 'Default model'}
								{' · container '}
								<code>{`terminay-bot-${bot.id}`}</code>
							</>
						}
						mode={mode}
						onMode={setMode}
						onToggleEnabled={toggleAvailability}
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
									<BotChat
										server={server}
										bot={bot}
										sessions={sessions}
										environment={environment}
										sessionId={chatSessionId}
										onSessionChange={setChatSessionId}
										draft={draft}
										onDraftChange={setDraft}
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
										onConfigure={(tab, sub) => {
											openTab(tab);
											if (sub !== undefined) setEnvTab(sub);
											setMode('configure');
										}}
										focusMessageId={messageFocus}
										onMessageFocused={() => setMessageFocus(undefined)}
										onOpenMemoryIndex={() => {
											setMemoryIndexRequest((count) => (count ?? 0) + 1);
											setConfigTab('memories');
											setIndex(false);
											setMode('configure');
										}}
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
										) : configTab === 'triggers' ? (
											<BotTriggersPanel
												server={server}
												bot={bot}
												onShowSessions={(trigger) => {
													setSessionsTrigger(trigger);
													setChatSessionId(undefined);
													setConfigTab('sessions');
												}}
											/>
										) : (
											<BotSessionsPanel
												onInside={setListInside}
												onOpenTriggers={() => setConfigTab('triggers')}
												selectedId={chatSessionId}
												server={server}
												bot={bot}
												trigger={sessionsTrigger}
												onClearTrigger={() => setSessionsTrigger(undefined)}
												onOpenInChat={(sessionId) => {
													setChatSessionId(sessionId);
													setMode('chat');
												}}
												onOpenMessage={(messageId) => {
													setMessageFocus(messageId);
													setMode('chat');
												}}
											/>
										)}
									</div>
								)}
							</>
						)}
					</BotTabHeader>
				</Page>
			</div>
		</Dark>
	);
}

type Mode = 'chat' | 'configure';

/**
 * The bot's header, kept on screen at every depth, then what is under it.
 * From 600px it names the agent and offers the two views, Disable bot, and
 * in Chat the context rail's toggle; under 600px, where Chat has no rail, the
 * views and Disable bot are in one menu, and Configure's places are rows
 * behind a back link.
 */
function BotTabHeader({
	bot,
	activity,
	agentLine,
	mode,
	onMode,
	onToggleEnabled,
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
	agentLine: ReactNode;
	mode: Mode;
	onMode: (mode: Mode) => void;
	/** Absent when the server cannot change a bot's availability. */
	onToggleEnabled: (() => void) | undefined;
	places: Place[];
	place: string;
	onPlace: (place: string) => void;
	/** Something opened inside the place. Its back link takes the tabs' row. */
	inside: Readonly<{ title: string; onBack: () => void }> | undefined;
	/** The phone's list of places is showing in place of one of them. */
	index: boolean;
	onIndex: () => void;
	/** The context rail's toggle; absent outside Chat and while a thread is open. */
	sidebar: Readonly<{ open: boolean; onToggle: () => void }> | undefined;
	children: (showIndex: boolean) => ReactNode;
}>) {
	const wide = usePageWide();
	const disabled = bot.enabled === false;
	const availability = disabled ? 'Enable bot' : 'Disable bot';
	const shown = places.find((each) => each.id === place);
	const showIndex = !wide && index;
	return (
		<>
			<div className="tds-header" data-terminay-bot-header="true">
				<EntityHeader
					name={
						<>
							<span data-terminay-bot-name="true">{bot.name}</span>
							{wide ? (
								<span
									className="bots-tab__agent"
									data-terminay-bot-agent-line="true"
								>
									{agentLine}
								</span>
							) : null}
						</>
					}
					avatar={<BotAvatar bot={bot} activity={activity} size="hd" />}
					status={
						<span
							className={wide || disabled ? undefined : 'tds-sr'}
							data-terminay-bot-status={disabled ? 'disabled' : activity}
						>
							{disabled ? (
								<Status status="stopped" detail="turned off" />
							) : (
								<Status status={activity} />
							)}
						</span>
					}
					actions={
						wide ? (
							<>
								{onToggleEnabled === undefined ? null : (
									<Button onClick={onToggleEnabled}>{availability}</Button>
								)}
								<fieldset className="bots-tab__views" aria-label="Bot view">
									<Button
										pressed={mode === 'chat'}
										onClick={() => onMode('chat')}
										data-terminay-bot-mode-button="chat"
									>
										Chat
									</Button>
									<Button
										pressed={mode === 'configure'}
										onClick={() => onMode('configure')}
										data-terminay-bot-mode-button="configure"
									>
										Configure
									</Button>
								</fieldset>
								{sidebar === undefined ? null : (
									<SidebarToggle
										open={sidebar.open}
										onClick={sidebar.onToggle}
										data-terminay-bot-sidebar-toggle="true"
									/>
								)}
							</>
						) : (
							<MenuButton
								icon="more"
								label="Bot settings"
								data={{ 'data-terminay-bot-settings': 'true' }}
								items={[
									{
										id: 'chat',
										label: 'Chat',
										checked: mode === 'chat',
										onSelect: () => onMode('chat'),
										data: { 'data-terminay-bot-settings-item': 'chat' },
									},
									{
										id: 'configure',
										label: 'Configure',
										checked: mode === 'configure',
										onSelect: () => {
											// The menu is the narrow tab's way in, and it names no
											// place, so Configure opens on the list of places.
											if (mode === 'chat') onIndex();
											onMode('configure');
										},
										data: { 'data-terminay-bot-settings-item': 'configure' },
									},
									...(onToggleEnabled === undefined
										? []
										: [
												{
													id: 'availability',
													label: availability,
													line: true,
													onSelect: onToggleEnabled,
													data: {
														'data-terminay-bot-settings-item': 'availability',
													} as const,
												},
											]),
								]}
							/>
						)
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
 * Counts shown beside the Memories, Triggers and Sessions tabs. Re-read
 * whenever the bot's sessions change, which is when memories and trigger
 * firings move too.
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
	useEffect(() => {
		if (client === undefined || !active) return;
		let live = true;
		void Promise.allSettled([
			client.memories(botId, ''),
			client.triggers(botId),
		]).then(([memories, triggers]) => {
			if (!live) return;
			setCounts({
				memories:
					memories.status === 'fulfilled'
						? memories.value.memories.length
						: undefined,
				triggers:
					triggers.status === 'fulfilled'
						? triggers.value.triggers.length
						: undefined,
			});
		});
		return () => {
			live = false;
		};
	}, [client, botId, active, sessions]);
	return {
		memories: counts.memories || undefined,
		triggers: counts.triggers || undefined,
		sessions: sessions.length || undefined,
	};
}
