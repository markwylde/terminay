/**
 * The Home overview's widgets, one component each.
 *
 * Renderers only: every number and every order comes from `homeOverviewModel`
 * and `homeOverviewItems`. A widget decides how an item reads and which
 * callback activating it calls; where that leads is the caller's business.
 */

import type { RecordingListItem } from '@terminay/client-core';
import {
	Button,
	EmptyState,
	formatAgo,
	formatDuration,
	formatWhen,
	Icon,
	IconButton,
	Placeholder,
	Row,
	STATUSES,
	StatusDot,
	type StatusName,
} from '@terminay/design-system';
import type { BotBookmark } from '@terminay/protocol';
import {
	AlarmClock,
	Bookmark,
	Bot,
	CalendarClock,
	CirclePlay,
	Command,
	FolderPlus,
	GitPullRequest,
	GitPullRequestDraft,
	MessagesSquare,
	Settings,
	Smartphone,
	Workflow,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useLiveTerminalTitle } from '../shared/useWorkspaceProjection';
import type { TerminalActivityOverviewItem } from './activityStates';
import { terminalOverviewStateToAgentState } from './activityStates';
import { BotAvatar } from './bots/BotAvatar';
import { bookmarkTitle } from './bots/bookmarksModel';
import {
	botStatusLabel,
	ENVIRONMENT_STATUS,
	SESSION_STATUS,
} from './bots/botsModel';
import type { DashboardAgent } from './dashboardRows';
import type { HomeAttentionItem, HomeWorkflowItem } from './homeOverviewItems';
import {
	HOME_OVERVIEW_AGENT_GROUP_LABELS,
	HOME_OVERVIEW_AGENT_GROUPS,
	type HomeOverview,
	type HomeOverviewAgentGroup,
	type HomeOverviewRunOutcome,
} from './homeOverviewModel';
import { notificationHeadline } from './notificationText';
import { SavedFileWidgetRow } from './SavedFileNotificationRow';
import { homeWorkflowLabel, TERMINAL_CLOSED } from './workflows/workflowsHomeModel';

/** What activating an automation widget asks the Automations section to show. */
export type HomeOverviewAutomationTarget =
	| Readonly<{ kind: 'list' }>
	| Readonly<{ kind: 'create' }>
	| Readonly<{ kind: 'automation'; serverId: string; automationId: string }>
	| Readonly<{
			kind: 'run';
			serverId: string;
			automationId: string;
			runId: string;
	  }>;

export type HomeQuickActions = Readonly<{
	onNewProject: () => void;
	onNewBot: () => void;
	onNewAutomation: () => void;
	onOpenCommandBar: () => void;
	onOpenSettings: () => void;
	shortcuts?: Readonly<{
		newProject?: string;
		commandBar?: string;
		settings?: string;
	}>;
}>;

export type HomeRecordingsState =
	| Readonly<{ state: 'loading' }>
	| Readonly<{ state: 'unsupported'; serverLabel?: string }>
	| Readonly<{ state: 'error' }>
	| Readonly<{ state: 'ready'; items: readonly RecordingListItem[] }>;

/** Every callback a widget may call. */
export type HomeWidgetActions = Readonly<{
	onOpenTabs: () => void;
	onOpenAutomations: (target: HomeOverviewAutomationTarget) => void;
	onActivatePanel: (
		serverId: string,
		projectId: string,
		panelId: string,
		sessionId?: string,
	) => void;
	onActivateAgent: (
		serverId: string,
		projectId: string,
		agent: DashboardAgent,
	) => void;
	/** Opens a bot's chat, or with a session, that session in its settings. */
	onOpenBot: (serverId: string, botId: string, sessionId?: string) => void;
	/** Opens a bot's Workflows page (bot-workflows). */
	onOpenBotWorkflows: (serverId: string, botId: string) => void;
	/** Opens a bookmarked message in its bot's chat (bot-bookmarks). */
	onOpenBookmark?: (serverId: string, bookmark: BotBookmark) => void;
	onActivateNotification: (item: TerminalActivityOverviewItem) => void;
	onDismissNotification: (item: TerminalActivityOverviewItem) => void;
	onDismissAllNotifications: () => void;
	onOpenRecording: (recordingId: string) => void;
	/** Opens Settings at a category, such as `workflows`. */
	onOpenSettings: (categoryId: string) => void;
	quickActions: HomeQuickActions;
}>;

export type HomeWidgetProps = Readonly<{
	overview: HomeOverview;
	actions: HomeWidgetActions;
	recordings: HomeRecordingsState;
	now: number;
}>;

type StatusWords = Readonly<{ status: StatusName; detail?: string }>;

/** A run's outcome as one of the shared status words, the finer state as detail. */
const OUTCOME_STATUS: Record<HomeOverviewRunOutcome, StatusWords> = {
	cancelled: { status: 'stopped' },
	failure: { status: 'failed' },
	running: { status: 'working' },
	skipped: { status: 'stopped', detail: 'skipped' },
	success: { status: 'done' },
	'timed-out': { status: 'failed', detail: 'timed out' },
};

/** The dashboard's agent groups as the shared status marks. */
const AGENT_GROUP_STATUS: Record<HomeOverviewAgentGroup, StatusName> = {
	done: 'done',
	idle: 'idle',
	needsYou: 'needs-you',
	working: 'working',
};

/** "Failed, timed out": the word, then the finer state where it would lose it. */
function statusWords(status: StatusWords): string {
	return status.detail
		? `${STATUSES[status.status]}, ${status.detail}`
		: STATUSES[status.status];
}

function plural(count: number, singular: string, pluralForm = `${singular}s`) {
	return count === 1 ? singular : pluralForm;
}

function serverSuffix(item: { serverLabel?: string }): string {
	return item.serverLabel === undefined ? '' : ` · ${item.serverLabel}`;
}

/** A count that only a colour would otherwise carry, said for screen readers too. */
function Count({
	status,
	count,
	words,
}: Readonly<{ status: StatusName; count: number; words: string }>) {
	return (
		<span className="home-count" title={`${count} ${words}`}>
			<StatusDot status={status} solid />
			{count}
			<span className="home-sr-only"> {words}</span>
		</span>
	);
}

// --- Dials and bars ---------------------------------------------------------

const DIAL_TONE_COLOUR = {
	alert: 'var(--home-needs)',
	done: 'var(--home-done)',
	idle: 'var(--home-idle)',
	running: 'var(--home-working)',
} as const;

function WorkflowRing({
	workflow,
	size = 20,
}: Readonly<{ workflow: HomeWorkflowItem; size?: number }>) {
	const stroke = Math.max(3, Math.round(size / 8));
	const radius = (size - stroke) / 2;
	const circumference = 2 * Math.PI * radius;
	const filled =
		Math.min(1, Math.max(0, workflow.summary.fraction)) * circumference;
	return (
		<svg
			className="home-workflow__ring"
			width={size}
			height={size}
			viewBox={`0 0 ${size} ${size}`}
			role="img"
			aria-label={workflow.summary.label}
		>
			<circle
				cx={size / 2}
				cy={size / 2}
				r={radius}
				fill="none"
				stroke="var(--home-track)"
				strokeWidth={stroke}
			/>
			{filled > 0 ? (
				<circle
					cx={size / 2}
					cy={size / 2}
					r={radius}
					fill="none"
					stroke={DIAL_TONE_COLOUR[workflow.summary.tone]}
					strokeWidth={stroke}
					strokeLinecap="round"
					strokeDasharray={`${filled} ${circumference}`}
					transform={`rotate(-90 ${size / 2} ${size / 2})`}
				/>
			) : null}
		</svg>
	);
}

function StepBar({ workflow }: Readonly<{ workflow: HomeWorkflowItem }>) {
	if (workflow.steps.length === 0) return null;
	return (
		<span className="home-workflow__steps" aria-hidden="true">
			{workflow.steps.map((status, index) => (
				<i
					// Steps have no stable id here; their order is their identity.
					key={index}
					className={`home-workflow__step home-workflow__step--${status}`}
				/>
			))}
		</span>
	);
}

function workflowMeta(workflow: HomeWorkflowItem, now: number): string {
	const parts: string[] = [];
	if (workflow.summary.total > 0)
		parts.push(`${workflow.summary.done} of ${workflow.summary.total}`);
	if (workflow.currentStartedAt !== undefined)
		parts.push(formatDuration(Math.max(0, now - workflow.currentStartedAt)));
	else if (workflow.finishedAt !== undefined)
		parts.push(formatAgo(workflow.finishedAt, { now }));
	return parts.join(' · ');
}

/** What Home calls a workflow, following its terminal's title when untitled. */
function WorkflowLabel({ workflow }: Readonly<{ workflow: HomeWorkflowItem }>) {
	const ownerTitle =
		useLiveTerminalTitle(workflow.panelId, workflow.ownerTitle) ??
		workflow.ownerTitle;
	return homeWorkflowLabel({
		...workflow,
		title: workflow.title ?? '',
		ownerTitle,
	});
}

/** A row's first line: the workflow's label. */
function workflowTitle(workflow: HomeWorkflowItem): ReactNode {
	if (workflow.title === undefined) return 'Workflow could not be restored';
	return <WorkflowLabel workflow={workflow} />;
}

/** Where the workflow is, in words; undefined when it has no steps to name. */
function workflowStepLine(workflow: HomeWorkflowItem): ReactNode {
	if (workflow.title === undefined)
		return <WorkflowLabel workflow={workflow} />;
	if (workflow.rank === 'finished')
		return `All ${workflow.summary.total} steps done`;
	if (workflow.owner === 'closed') return TERMINAL_CLOSED;
	const current = workflow.current;
	if (current === undefined) return undefined;
	const verb =
		current.status === 'needs_input'
			? ' needs you'
			: current.status === 'failed'
				? ' failed'
				: current.status === 'not_started'
					? ' is next'
					: '';
	return `${current.title}${verb}`;
}

// --- Widgets ----------------------------------------------------------------

export function QuickActionsWidget({ actions }: HomeWidgetProps) {
	const quick = actions.quickActions;
	const items = [
		{
			id: 'new-project',
			icon: FolderPlus,
			label: 'New project',
			onSelect: quick.onNewProject,
			shortcut: quick.shortcuts?.newProject,
		},
		{ id: 'new-bot', icon: Bot, label: 'New bot', onSelect: quick.onNewBot },
		{
			id: 'new-automation',
			icon: Workflow,
			label: 'New automation',
			onSelect: quick.onNewAutomation,
		},
		{
			id: 'command-bar',
			icon: Command,
			label: 'Command bar',
			onSelect: quick.onOpenCommandBar,
			shortcut: quick.shortcuts?.commandBar,
		},
		{
			id: 'settings',
			icon: Settings,
			label: 'Settings',
			onSelect: quick.onOpenSettings,
			shortcut: quick.shortcuts?.settings,
		},
	];
	return (
		<div className="home-quick">
			{items.map((item) => (
				<Button
					key={item.id}
					icon={item.icon}
					className="home-quick__action"
					data-terminay-home-quick-action={item.id}
					onClick={item.onSelect}
				>
					{item.label}
					{item.shortcut ? (
						<kbd className="home-quick__kbd">{item.shortcut}</kbd>
					) : null}
				</Button>
			))}
		</div>
	);
}

const ATTENTION_KIND_LABEL: Record<HomeAttentionItem['kind'], string> = {
	agent: 'Agent',
	bot: 'Bot session',
	workflow: 'Workflow',
};

export function NeedsYouWidget({ overview, actions, now }: HomeWidgetProps) {
	const items = overview.attention.items;
	if (items.length === 0)
		return <EmptyState text="Nothing needs you right now." />;
	return (
		<ul className="home-widget__list home-attention">
			{items.map((item) => (
				<li key={item.key}>
					<Row
						className="home-widget__row home-attention__item"
						data-terminay-home-attention={item.kind}
						onPress={() => {
							if (item.kind === 'agent')
								actions.onActivateAgent(
									item.serverId,
									item.projectId,
									item.agent,
								);
							else if (item.kind === 'bot')
								actions.onOpenBot(item.serverId, item.bot.id, item.sessionId);
							else openWorkflowOwner(actions, item.workflow);
						}}
						mark={
							item.kind === 'bot' ? (
								<BotAvatar bot={item.bot} size="sm" />
							) : item.kind === 'workflow' ? (
								<WorkflowRing workflow={item.workflow} />
							) : (
								<StatusDot status="needs-you" />
							)
						}
						title={
							item.kind === 'agent'
								? item.agent.name
								: item.kind === 'bot'
									? item.bot.name
									: workflowTitle(item.workflow)
						}
						detail={
							<>
								{ATTENTION_KIND_LABEL[item.kind]} ·{' '}
								<span className="home-workflow__line">
									{item.kind === 'agent' ? (
										`${item.agent.waitingReason ?? 'Waiting for you'} · ${item.projectTitle}${serverSuffix(item)}`
									) : item.kind === 'bot' ? (
										`${item.summary}${serverSuffix(item)}`
									) : (
										<>
											{workflowStepLine(item.workflow)} ·{' '}
											{item.workflow.projectTitle}
										</>
									)}
								</span>
							</>
						}
						value={formatDuration(Math.max(0, now - item.since))}
					/>
				</li>
			))}
		</ul>
	);
}

export function AgentsWidget({ overview, actions }: HomeWidgetProps) {
	const { agents } = overview;
	const size = 88;
	const stroke = 10;
	const radius = (size - stroke) / 2;
	const circumference = 2 * Math.PI * radius;
	const gap = agents.total > 1 ? 3 : 0;
	let offset = 0;
	const segments = HOME_OVERVIEW_AGENT_GROUPS.filter(
		(group) => agents[group] > 0,
	).map((group) => {
		const length = (agents[group] / agents.total) * circumference;
		const segment = (
			<circle
				key={group}
				cx={size / 2}
				cy={size / 2}
				r={radius}
				fill="none"
				className={`home-agents__segment home-agents__segment--${group}`}
				strokeWidth={stroke}
				strokeDasharray={`${Math.max(0, length - gap)} ${circumference}`}
				strokeDashoffset={-offset}
				transform={`rotate(-90 ${size / 2} ${size / 2})`}
			/>
		);
		offset += length;
		return segment;
	});
	return (
		<button
			type="button"
			className="home-agents"
			onClick={actions.onOpenTabs}
			aria-label={`Agents: ${HOME_OVERVIEW_AGENT_GROUPS.map((group) => `${agents[group]} ${HOME_OVERVIEW_AGENT_GROUP_LABELS[group]}`).join(', ')}`}
		>
			<svg
				width={size}
				height={size}
				viewBox={`0 0 ${size} ${size}`}
				aria-hidden="true"
			>
				<circle
					cx={size / 2}
					cy={size / 2}
					r={radius}
					fill="none"
					stroke="var(--home-track)"
					strokeWidth={stroke}
				/>
				{segments}
				<text
					x={size / 2}
					y={size / 2 - 1}
					textAnchor="middle"
					className="home-agents__total"
				>
					{agents.total}
				</text>
				<text
					x={size / 2}
					y={size / 2 + 14}
					textAnchor="middle"
					className="home-agents__caption"
				>
					{plural(agents.total, 'agent')}
				</text>
			</svg>
			<span className="home-agents__legend">
				{HOME_OVERVIEW_AGENT_GROUPS.map((group) => (
					<span
						key={group}
						className="home-agents__group"
						data-terminay-home-agent-group={group}
					>
						<StatusDot status={AGENT_GROUP_STATUS[group]} solid />
						<span className="home-widget__unit">
							{HOME_OVERVIEW_AGENT_GROUP_LABELS[group]}
						</span>
						<span className="home-widget__number">{agents[group]}</span>
					</span>
				))}
			</span>
		</button>
	);
}

/** Open a workflow's terminal or its bot's page; a closed terminal opens nothing. */
function openWorkflowOwner(
	actions: HomeWidgetActions,
	workflow: HomeWorkflowItem,
): void {
	if (workflow.botId !== undefined)
		actions.onOpenBotWorkflows(workflow.serverId, workflow.botId);
	else if (workflow.owner === 'terminal')
		actions.onActivatePanel(
			workflow.serverId,
			workflow.projectId,
			workflow.panelId,
			workflow.sessionId,
		);
}

export function WorkflowsWidget({ overview, actions, now }: HomeWidgetProps) {
	const items = overview.workflows.items;
	if (items.length === 0)
		return (
			<EmptyState
				text="No terminal or bot has a workflow."
				action={{
					label: 'Open Settings › Workflows',
					onPress: () => actions.onOpenSettings('workflows'),
					kind: 'outlined',
				}}
			/>
		);
	return (
		<ul className="home-widget__list">
			{items.map((workflow) => {
				const line = workflowStepLine(workflow);
				const { pullRequest } = workflow;
				return (
					<li key={workflow.key}>
						<Row
							className="home-widget__row home-workflow"
							data-terminay-home-workflow={workflow.sessionId}
							data-terminay-home-workflow-rank={workflow.rank}
							onPress={() => openWorkflowOwner(actions, workflow)}
							mark={<WorkflowRing workflow={workflow} />}
							title={workflowTitle(workflow)}
							detail={
								line === undefined &&
								pullRequest === undefined &&
								workflow.steps.length === 0 ? undefined : (
									<>
										{line === undefined && pullRequest === undefined ? null : (
											<span className="home-workflow__line">
												{line}
												{pullRequest === undefined ? null : (
													<span
														className="home-workflow__pr"
														data-terminay-home-workflow-pr=""
													>
														{line === undefined ? pullRequest : ` · ${pullRequest}`}
													</span>
												)}
											</span>
										)}
										<StepBar workflow={workflow} />
									</>
								)
							}
							value={workflowMeta(workflow, now) || undefined}
						/>
					</li>
				);
			})}
		</ul>
	);
}

export function BotsWidget({ overview, actions, now }: HomeWidgetProps) {
	const { items, nextTrigger } = overview.bots;
	if (items.length === 0)
		return (
			<EmptyState
				text="No bots yet."
				action={{
					label: 'Create a bot',
					onPress: actions.quickActions.onNewBot,
					kind: 'outlined',
				}}
			/>
		);
	return (
		<div className="home-widget__stack">
			<ul className="home-widget__list home-bots">
				{items.map((item) => (
					<li key={item.key}>
						<Row
							className="home-widget__row"
							data-terminay-home-bot={item.bot.id}
							onPress={() => actions.onOpenBot(item.serverId, item.bot.id)}
							mark={
								<BotAvatar bot={item.bot} activity={item.activity} size="sm" />
							}
							title={item.bot.name}
							detail={`${botStatusLabel(item.bot, item.activity)} · Environment ${statusWords(ENVIRONMENT_STATUS[item.environment]).toLowerCase()}${serverSuffix(item)}`}
							value={
								item.needsYou > 0
									? `${STATUSES['needs-you']}: ${item.needsYou}`
									: undefined
							}
						/>
					</li>
				))}
			</ul>
			{nextTrigger === undefined ? null : (
				<Row
					className="home-widget__row home-widget__footer-row"
					onPress={() =>
						actions.onOpenBot(nextTrigger.serverId, nextTrigger.bot.id)
					}
					mark={<Icon of={AlarmClock} />}
					title={`Next: ${nextTrigger.nextTrigger.name}`}
					detail={nextTrigger.bot.name}
					value={formatWhen(nextTrigger.nextTrigger.at, { now })}
				/>
			)}
		</div>
	);
}

export function BotSessionsWidget({ overview, actions, now }: HomeWidgetProps) {
	const items = overview.botSessions;
	if (items.length === 0) return <EmptyState text="No bot sessions yet." />;
	return (
		<ul className="home-widget__list">
			{items.map((item) => {
				const status: StatusWords = item.needsYou
					? { status: 'needs-you' }
					: SESSION_STATUS[item.state];
				return (
					<li key={item.key}>
						<Row
							className="home-widget__row"
							data-terminay-home-bot-session={item.sessionId}
							onPress={() => actions.onOpenBot(item.serverId, item.botId)}
							mark={<StatusDot status={status.status} />}
							title={item.title}
							detail={`${statusWords(status)} · ${item.botName}${serverSuffix(item)}`}
							value={formatAgo(item.startedAt, { now })}
						/>
					</li>
				);
			})}
		</ul>
	);
}

export function BookmarksWidget({ overview, actions, now }: HomeWidgetProps) {
	const items = overview.bookmarks?.items ?? [];
	if (items.length === 0) return <EmptyState text="No bookmarks yet." />;
	return (
		<ul className="home-widget__list">
			{items.map((item) => (
				<li key={item.key}>
					<Row
						className="home-widget__row"
						data-terminay-home-bookmark={item.bookmark.messageId}
						onPress={() =>
							actions.onOpenBookmark?.(item.serverId, item.bookmark)
						}
						mark={
							<Icon of={item.bookmark.thread ? MessagesSquare : Bookmark} />
						}
						title={bookmarkTitle(item.bookmark)}
						detail={`${item.bookmark.thread ? 'Thread · ' : ''}${item.botName}${serverSuffix(item)}`}
						value={formatAgo(item.bookmark.createdAt, { now })}
					/>
				</li>
			))}
		</ul>
	);
}

export function AutomationsWidget({ overview, actions, now }: HomeWidgetProps) {
	const { automations } = overview;
	if (automations.isEmpty)
		return (
			<div data-terminay-home-create-automation="true">
				<EmptyState
					text="No automations yet."
					action={{
						label: 'Create an automation',
						onPress: () => actions.onOpenAutomations({ kind: 'create' }),
						kind: 'outlined',
					}}
				/>
			</div>
		);
	return (
		<div className="home-widget__stack">
			<button
				type="button"
				className="home-widget__headline"
				onClick={() => actions.onOpenAutomations({ kind: 'list' })}
			>
				<span className="home-widget__number">{automations.active.length}</span>
				<span className="home-widget__unit">active</span>
			</button>
			{automations.active.length === 0 ? (
				<EmptyState text="No automation is enabled." />
			) : (
				<ul className="home-widget__list">
					{automations.active.slice(0, 3).map((automation, index) => {
						const next = index === 0 && automation.nextRunAt !== undefined;
						return (
							<li key={`${automation.serverId}:${automation.automationId}`}>
								<Row
									className="home-widget__row"
									{...(index === 0 &&
									automations.nextRun?.automationId === automation.automationId
										? { 'data-terminay-home-next-run': 'true' }
										: {})}
									onPress={() =>
										actions.onOpenAutomations({
											kind: 'automation',
											serverId: automation.serverId,
											automationId: automation.automationId,
										})
									}
									mark={<Icon of={CalendarClock} />}
									title={automation.name}
									detail={
										[next ? 'Next to run' : undefined, automation.serverLabel]
											.filter((part) => part !== undefined)
											.join(' · ') || undefined
									}
									value={
										automation.nextRunAt === undefined
											? 'On event'
											: formatWhen(automation.nextRunAt, { now })
									}
								/>
							</li>
						);
					})}
				</ul>
			)}
		</div>
	);
}

export function RunHistoryWidget({ overview, actions, now }: HomeWidgetProps) {
	const { history, recentRuns } = overview.automations;
	if (history.runs.length === 0)
		return (
			<EmptyState
				text="No runs yet."
				action={{
					label: 'Open automations',
					onPress: () => actions.onOpenAutomations({ kind: 'list' }),
					kind: 'outlined',
				}}
			/>
		);
	const open = (run: (typeof recentRuns)[number]) =>
		actions.onOpenAutomations({
			kind: 'run',
			serverId: run.serverId,
			automationId: run.automationId,
			runId: run.runId,
		});
	// Oldest on the left, so the strip reads like a timeline.
	const strip = [...history.runs].reverse();
	const others = [
		history.failed > 0 ? `${history.failed} failed` : undefined,
		history.skipped > 0 ? `${history.skipped} skipped` : undefined,
		history.cancelled > 0 ? `${history.cancelled} cancelled` : undefined,
		history.running > 0 ? `${history.running} running` : undefined,
	].filter((part) => part !== undefined);
	return (
		<div className="home-widget__stack">
			<div className="home-runs__kpis">
				{history.successRate === undefined ? null : (
					<span className="home-widget__headline" data-terminay-home-run-rate>
						<span className="home-widget__number home-widget__number--big">
							{Math.round(history.successRate * 100)}%
						</span>
						<span className="home-widget__unit">succeeded</span>
					</span>
				)}
				{others.length === 0 ? null : (
					<span className="home-widget__note">{others.join(' · ')}</span>
				)}
			</div>
			<ul className="home-runs__strip" aria-label="Recent runs">
				{strip.map((run) => {
					const words = statusWords(OUTCOME_STATUS[run.outcome]);
					const when = formatAgo(run.startedAt, { now });
					return (
						<li key={`${run.serverId}:${run.runId}`}>
							<button
								type="button"
								className={`home-runs__mark home-runs__mark--${OUTCOME_STATUS[run.outcome].status}`}
								title={`${run.automationName} · ${words} · ${when}`}
								aria-label={`${run.automationName}, ${words}, ${when}`}
								onClick={() => open(run)}
							/>
						</li>
					);
				})}
			</ul>
			<ul className="home-widget__list">
				{recentRuns.slice(0, 3).map((run) => (
					<li key={`${run.serverId}:${run.runId}`}>
						<Row
							className="home-widget__row"
							data-terminay-home-run={run.runId}
							data-terminay-home-run-outcome={run.outcome}
							onPress={() => open(run)}
							mark={<StatusDot status={OUTCOME_STATUS[run.outcome].status} />}
							title={run.automationName}
							detail={`${statusWords(OUTCOME_STATUS[run.outcome])}${serverSuffix(run)}`}
							value={formatAgo(run.startedAt, { now })}
						/>
					</li>
				))}
			</ul>
		</div>
	);
}

export function PullRequestsWidget({ overview, actions }: HomeWidgetProps) {
	const items = overview.pullRequests.items;
	if (items.length === 0) return <EmptyState text="No open pull requests." />;
	return (
		<ul className="home-widget__list">
			{items.map((item) => {
				const checks = item.checks;
				const failing = (checks?.failed ?? 0) > 0;
				return (
					<li key={item.key}>
						<Row
							className="home-widget__row"
							data-terminay-home-pull-request={String(item.number)}
							onPress={() =>
								actions.onActivatePanel(
									item.serverId,
									item.projectId,
									item.panelId,
								)
							}
							mark={
								<Icon
									of={item.draft ? GitPullRequestDraft : GitPullRequest}
									className={`home-pr__icon home-pr__icon--${failing ? 'failed' : item.draft ? 'draft' : 'open'}`}
								/>
							}
							title={`#${item.number} ${item.title}`}
							detail={`${item.draft ? 'Draft · ' : ''}${item.projectTitle} › ${item.panelTitle}${serverSuffix(item)}`}
							value={
								checks === undefined ? (
									'No checks'
								) : (
									<span
										className={`home-pr__status${failing ? ' home-pr__status--failed' : ''}`}
									>
										<span
											className="home-pr__checks"
											aria-hidden="true"
											title={`${checks.passed} passed · ${checks.failed} failed · ${checks.pending} pending`}
										>
											{checks.passed > 0 ? (
												<i
													className="home-pr__check--done"
													style={{ flex: checks.passed }}
												/>
											) : null}
											{checks.failed > 0 ? (
												<i
													className="home-pr__check--failed"
													style={{ flex: checks.failed }}
												/>
											) : null}
											{checks.pending > 0 ? (
												<i
													className="home-pr__check--working"
													style={{ flex: checks.pending }}
												/>
											) : null}
											{checks.skipped > 0 ? (
												<i
													className="home-pr__check--idle"
													style={{ flex: checks.skipped }}
												/>
											) : null}
										</span>
										{failing
											? `${checks.failed} failed`
											: checks.pending > 0
												? `${checks.passed}/${checks.total} · ${checks.pending} pending`
												: `${checks.passed}/${checks.total} passed`}
									</span>
								)
							}
						/>
					</li>
				);
			})}
		</ul>
	);
}

export function NotificationsWidget({
	overview,
	actions,
	now,
}: HomeWidgetProps) {
	const items = overview.notifications;
	if (items.length === 0) return <EmptyState text="No notifications." />;
	return (
		<div className="home-widget__stack">
			<ul className="home-widget__list">
				{items.slice(0, 5).map((item) => {
					if (item.savedFile !== undefined)
						return (
							<li
								key={`saved-file:${item.savedFile.id}`}
								className="home-notification"
							>
								<SavedFileWidgetRow
									item={item}
									notice={item.savedFile}
									now={now}
									onDismiss={actions.onDismissNotification}
								/>
							</li>
						);
					const state = terminalOverviewStateToAgentState(item.state);
					const status: StatusName =
						state === 'blocked' || state === 'waiting'
							? 'needs-you'
							: state === 'working'
								? 'working'
								: 'done';
					const headline =
						item.sent?.title ??
						item.sent?.body ??
						// The list holds no working terminal; a stale one reads as finished.
						notificationHeadline(
							state === 'working' ? 'done' : state,
							item.isAgentStatus,
						);
					return (
						<li
							key={`${item.projectId}:${item.panelId}:${item.notificationId ?? ''}`}
							className="home-notification"
						>
							<Row
								className="home-widget__row"
								data-terminay-home-notification={item.panelId}
								onPress={() => actions.onActivateNotification(item)}
								mark={<StatusDot status={status} solid />}
								title={headline}
								detail={`${item.serverUpgrade === undefined ? `${item.projectTitle} › ${item.title}` : item.title}${item.since === undefined ? '' : ` · ${formatAgo(item.since, { now })}`}`}
								action={
									<IconButton
										icon="close"
										label={`Dismiss ${headline}`}
										data-terminay-home-dismiss-notification={item.panelId}
										onClick={() => actions.onDismissNotification(item)}
									/>
								}
							/>
						</li>
					);
				})}
			</ul>
			<Button
				kind="quiet"
				className="home-widget__footer-link"
				onClick={actions.onDismissAllNotifications}
			>
				Clear all
			</Button>
		</div>
	);
}

export function ProjectsWidget({ overview, actions }: HomeWidgetProps) {
	const { projects, projectItems } = overview;
	return (
		<div className="home-widget__stack">
			<button
				type="button"
				className="home-widget__headline"
				onClick={actions.onOpenTabs}
			>
				<span
					className="home-widget__number"
					data-terminay-home-count={plural(projects.value, 'project')}
				>
					{projects.value}
				</span>
				<span className="home-widget__unit">
					{plural(projects.value, 'project')}
				</span>
			</button>
			<ul className="home-widget__list">
				{projectItems.slice(0, 6).map((item) => (
					<li key={item.key}>
						<Row
							className="home-widget__row"
							onPress={actions.onOpenTabs}
							mark={
								<span
									className="home-project__chip"
									style={{ ['--home-project-colour' as string]: item.color }}
									aria-hidden="true"
								>
									{item.emoji || item.title.slice(0, 1).toUpperCase()}
								</span>
							}
							title={item.title}
							detail={
								item.tabs === undefined
									? (item.serverLabel ?? 'Tabs not counted here')
									: `${item.tabs} ${plural(item.tabs, 'tab')} · ${item.terminals} ${plural(item.terminals ?? 0, 'terminal')}${serverSuffix(item)}`
							}
							value={
								item.counts.attention + item.counts.working + item.counts.done >
								0 ? (
									<span className="home-project__counts">
										{item.counts.attention > 0 ? (
											<Count
												status="needs-you"
												count={item.counts.attention}
												words="need you"
											/>
										) : null}
										{item.counts.working > 0 ? (
											<Count
												status="working"
												count={item.counts.working}
												words="working"
											/>
										) : null}
										{item.counts.done > 0 ? (
											<Count
												status="done"
												count={item.counts.done}
												words="done"
											/>
										) : null}
									</span>
								) : undefined
							}
						/>
					</li>
				))}
			</ul>
		</div>
	);
}

export function TabsWidget({ overview, actions }: HomeWidgetProps) {
	const { tabs, terminals } = overview;
	return (
		<button
			type="button"
			className="home-widget__headline home-widget__headline--pair"
			onClick={actions.onOpenTabs}
		>
			<span className="home-widget__count">
				<span
					className="home-widget__number home-widget__number--big"
					data-terminay-home-count={plural(tabs.value, 'tab')}
				>
					{tabs.value}
				</span>
				<span className="home-widget__unit">{plural(tabs.value, 'tab')}</span>
			</span>
			<span className="home-widget__count">
				<span
					className="home-widget__number home-widget__number--big"
					data-terminay-home-count={plural(terminals.value, 'terminal')}
				>
					{terminals.value}
				</span>
				<span className="home-widget__unit">
					{plural(terminals.value, 'terminal')}
				</span>
			</span>
		</button>
	);
}

export function ConnectionsWidget({ overview }: HomeWidgetProps) {
	const { connections } = overview;
	const devices = connections.devices;
	return (
		<div className="home-widget__stack">
			<span className="home-widget__headline">
				<span className="home-widget__number">{connections.available}</span>
				<span className="home-widget__unit">
					of {connections.attached} {plural(connections.attached, 'server')}{' '}
					connected
				</span>
			</span>
			<Row
				className="home-widget__row"
				mark={<Icon of={Smartphone} />}
				wrap
				title={
					devices.state === 'on'
						? `${devices.connected} of ${devices.paired} paired ${plural(devices.paired, 'device')} connected`
						: devices.state === 'off'
							? 'Remote access is off'
							: 'Remote access status unavailable'
				}
			/>
		</div>
	);
}

export function RecordingsWidget({ recordings, actions }: HomeWidgetProps) {
	if (recordings.state === 'loading')
		return <Placeholder rows={3} two mark waitingFor="Loading recordings" />;
	if (recordings.state === 'unsupported')
		return (
			<EmptyState
				text={`Recordings are unavailable${
					recordings.serverLabel === undefined
						? ''
						: ` on ${recordings.serverLabel}`
				}.`}
			/>
		);
	if (recordings.state === 'error')
		return <EmptyState text="Recordings could not be read." />;
	if (recordings.items.length === 0)
		return <EmptyState text="No recordings yet." />;
	const now = Date.now();
	return (
		<ul className="home-widget__list">
			{recordings.items.map((item) => (
				<li key={item.recordingId}>
					<Row
						className="home-widget__row"
						data-terminay-home-recording={item.recordingId}
						onPress={() => actions.onOpenRecording(item.recordingId)}
						mark={<Icon of={CirclePlay} />}
						title={item.title || 'Untitled recording'}
						detail={
							[
								item.projectName,
								item.durationMs === null
									? undefined
									: formatDuration(item.durationMs),
							]
								.filter((part) => part !== null && part !== undefined)
								.join(' · ') || undefined
						}
						value={formatAgo(Date.parse(item.startedAt), { now })}
					/>
				</li>
			))}
		</ul>
	);
}
