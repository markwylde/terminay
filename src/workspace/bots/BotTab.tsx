import { BotRecovery } from './BotRecovery';
/**
 * One bot's tab: Chat, or Configure with its Profile, Environment, Memories,
 * Triggers, and Sessions. The tab reads the same per-server projection as the
 * dashboard, so a card and its tab never disagree.
 */

import type { BotActionTarget } from '@terminay/protocol';
import { useEffect, useRef, useState } from 'react';
import { BotAvatar } from './BotAvatar';
import { BotChat } from './BotChat';
import {
	BotEnvironmentPanel,
	type BotEnvironmentSubTab,
} from './BotEnvironmentPanel';
import { BotMemoriesPanel } from './BotMemoriesPanel';
import { BotProfilePanel } from './BotProfilePanel';
import { BotSessionsPanel, type SessionsTrigger } from './BotSessionsPanel';
import { BotSettingsMenu } from './BotSettingsMenu';
import { BotTriggersPanel } from './BotTriggersPanel';
import type { BotActionReveal } from './botActions';
import { subscribeBotFocus } from './botFocus';
import { BOT_ACTIVITY_LABELS, botActivity } from './botsModel';
import type { BotTabHost } from './botTabHost';
import type { ServerBots } from './useServerBots';
import '../../components/AgentStatusIndicator.css';
import './bots.css';
import './botPanels.css';

export const BOT_CONFIG_TABS = [
	'profile',
	'environment',
	'memories',
	'triggers',
	'sessions',
] as const;
export type BotConfigTab = (typeof BOT_CONFIG_TABS)[number];
const CONFIG_LABELS: Readonly<Record<BotConfigTab, string>> = {
	profile: 'Profile',
	environment: 'Environment',
	memories: 'Memories',
	triggers: 'Triggers',
	sessions: 'Sessions',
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
	const [draft, setDraft] = useState('');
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
			if (target.sessionId !== undefined) {
				setSessionsTrigger(undefined);
				setMode('configure');
				setConfigTab('sessions');
				setChatSessionId(target.sessionId);
			}
		});
	}, [server, botId]);

	if (server === undefined)
		return (
			<div className="bots-ui" data-terminay-bot-tab="unavailable">
				<div className="bots-placeholder">
					<b>Server not connected</b>
					<span>This bot's server is not attached right now.</span>
				</div>
			</div>
		);
	if (bot === undefined)
		return (
			<div className="bots-ui" data-terminay-bot-tab="missing">
				<div className="bots-placeholder">
					{server.status === 'loading' ? (
						<span>Loading bot…</span>
					) : (
						<>
							<b>This bot no longer exists</b>
							<span>It was deleted, or you no longer have access to it.</span>
							<button
								type="button"
								className="bots-btn"
								onClick={() => host.close()}
							>
								Close tab
							</button>
						</>
					)}
				</div>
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
	return (
		<div
			className="bots-ui bots-tab"
			data-terminay-bot-tab={bot.id}
			data-terminay-bot-mode={mode}
			onPointerDownCapture={interacted}
			onKeyDownCapture={interacted}
		>
			<header className="bots-ahead">
				<BotAvatar bot={bot} activity={activity} size="md" />
				<div className="bots-ahead__name">
					<b>{bot.name}</b>
					<span>
						{agent?.displayName ?? bot.agentId}
						{' / '}
						{bot.modelId ?? 'Default model'}
						{' · container '}
						<code>{`terminay-bot-${bot.id}`}</code>
					</span>
				</div>
				<span
					className={`bots-chip bots-chip--small bots-chip--${activity}${bot.enabled === false ? ' bots-ahead__chip--disabled' : ''}`}
				>
					{bot.enabled === false ? 'Disabled' : BOT_ACTIVITY_LABELS[activity]}
				</span>
				{toggleAvailability === undefined ? null : (
					<button
						type="button"
						className="bots-btn bots-btn--sm bots-ahead__wide"
						onClick={toggleAvailability}
					>
						{bot.enabled === false ? 'Enable bot' : 'Disable bot'}
					</button>
				)}
				<fieldset className="bots-seg bots-ahead__wide" aria-label="Bot view">
					<button
						type="button"
						className={mode === 'chat' ? 'bots-seg--on' : ''}
						aria-pressed={mode === 'chat'}
						onClick={() => setMode('chat')}
						data-terminay-bot-mode-button="chat"
					>
						Chat
					</button>
					<button
						type="button"
						className={mode === 'configure' ? 'bots-seg--on' : ''}
						aria-pressed={mode === 'configure'}
						onClick={() => setMode('configure')}
						data-terminay-bot-mode-button="configure"
					>
						Configure
					</button>
				</fieldset>
				<BotSettingsMenu
					mode={mode}
					onMode={setMode}
					enabled={bot.enabled !== false}
					onToggleEnabled={toggleAvailability}
					visible={host.isVisible}
				/>
			</header>
			<BotRecovery server={server} botId={bot.id} visible={host.isVisible} />
			{availabilityError ? (
				<div role="alert" className="bots-note bots-note--error">
					{availabilityError}
				</div>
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
					interaction={interaction}
					{...(onRevealAction
						? {
								onRevealAction: (target: BotActionTarget) =>
									onRevealAction(server.serverId, target),
							}
						: {})}
					onConfigure={(tab, sub) => {
						if (tab === 'sessions') setSessionsTrigger(undefined);
						setMemoryIndexRequest(undefined);
						setConfigTab(tab);
						if (sub !== undefined) setEnvTab(sub);
						setMode('configure');
					}}
					focusMessageId={messageFocus}
					onMessageFocused={() => setMessageFocus(undefined)}
					onOpenMemoryIndex={() => {
						setMemoryIndexRequest((count) => (count ?? 0) + 1);
						setConfigTab('memories');
						setMode('configure');
					}}
				/>
			) : (
				<div className="bots-cfg">
					<div className="bots-ctabs" role="tablist" aria-label="Configure">
						{BOT_CONFIG_TABS.map((tab) => (
							<button
								key={tab}
								type="button"
								role="tab"
								aria-selected={configTab === tab}
								className={configTab === tab ? 'bots-ctabs--on' : ''}
								onClick={() => {
									if (tab === 'sessions') setSessionsTrigger(undefined);
									setMemoryIndexRequest(undefined);
									setConfigTab(tab);
								}}
								data-terminay-bot-config-tab={tab}
							>
								{CONFIG_LABELS[tab]}
								{counts[tab] === undefined ? null : (
									<span className="bots-ctabs__count">{counts[tab]}</span>
								)}
							</button>
						))}
					</div>
					<div className="bots-cbody" role="tabpanel">
						{configTab === 'profile' ? (
							<BotProfilePanel
								server={server}
								bot={bot}
								onDeleted={(warning) => host.close(warning)}
							/>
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
				</div>
			)}
		</div>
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
