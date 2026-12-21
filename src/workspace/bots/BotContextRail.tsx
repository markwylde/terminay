import {
	Button,
	CardPart,
	Form,
	formatWhen,
	Icon,
	Row,
	Section,
	STATUSES,
	StatusDot,
} from '@terminay/design-system';
import type { BotProfile, BotSessionSummary } from '@terminay/protocol';
import {
	Bookmark,
	Brain,
	FolderOpen,
	History,
	ListChecks,
	Monitor,
	Repeat,
	SquareTerminal,
	Zap,
} from 'lucide-react';
import { useContext } from 'react';
import { WorkflowsContext } from '../workflows/useServerWorkflows';
import { workflowEntryLabel } from '../workflows/workflowOwnership';
import { tabSummary } from '../workflows/workflowPanelModel';
import { WorkflowDial } from '../workflows/WorkflowTabBadge';
import { BotDesktopCanvas } from './BotDesktopView';
import type { BotEnvironmentSubTab } from './BotEnvironmentPanel';
import type { BotConfigTab } from './BotTab';
import { useBotUnfinishedWorkflows } from './BotWorkflowsPanel';
import {
	isActiveSession,
	recentSessions,
	SESSION_STATUS,
	sessionTitle,
	shortAge,
} from './botsModel';
import { distinctUpcoming } from './triggersModel';
import { useNow } from './useNow';
import type { ServerBots } from './useServerBots';

/** How many sessions the rail lists, active ones first. */
const RAIL_SESSIONS = 6;
/** How many unfinished workflows it lists, newest first. */
const RAIL_WORKFLOWS = 5;

export function BotContextRail({
	server,
	bot,
	sessions,
	environment,
	visible,
	onConfigure,
	onExecution,
	bookmarks,
}: {
	/** How many bookmarks the bot has; undefined when its server keeps none. */
	bookmarks?: number;
	server: ServerBots;
	bot: BotProfile;
	sessions: readonly BotSessionSummary[];
	environment: string;
	visible: boolean;
	onConfigure: (tab: BotConfigTab, sub?: BotEnvironmentSubTab) => void;
	onExecution: (id: string) => void;
}) {
	const now = useNow();
	const workflows = useBotUnfinishedWorkflows(server.serverId, bot.id);
	const keepsWorkflows = useContext(WorkflowsContext).has(server.serverId);
	const upcoming = distinctUpcoming(server.upcoming.get(bot.id) ?? []).slice(
		0,
		3,
	);
	return (
		<aside
			className="bots-rail bots-rail--context bots-scroll"
			aria-label={`${bot.name} context`}
		>
			<Section title="Desktop">
				<Form card label="Desktop">
					<CardPart>
						{environment === 'running' && visible ? (
							<div
								className="bots-desk bots-desk--live"
								data-terminay-bot-desk-thumb="live"
							>
								<BotDesktopCanvas
									server={server}
									bot={bot}
									mode="view-only"
									thumbnail
								/>
								<button
									type="button"
									className="bots-desk__open"
									aria-label="Open the desktop"
									onClick={() => onConfigure('environment', 'desktop')}
								/>
							</div>
						) : (
							<button
								type="button"
								className="bots-desk"
								onClick={() => onConfigure('environment', 'desktop')}
								data-terminay-bot-desk-thumb={environment}
							>
								<Monitor size={20} aria-hidden="true" />
								<span>The desktop shows while the container runs</span>
							</button>
						)}
					</CardPart>
				</Form>
			</Section>
			<Section title="Recent sessions">
				<Form card label="Recent sessions">
					{sessions.length === 0 ? (
						<CardPart help="No sessions yet." />
					) : (
						<ul className="bots-sesslist">
							{recentSessions(sessions, RAIL_SESSIONS).map((s) => {
								const { status, detail } = SESSION_STATUS[s.state];
								const live = isActiveSession(s);
								return (
									<li
										key={s.id}
										data-terminay-bot-sess={s.id}
										data-terminay-bot-sess-active={live ? 'true' : undefined}
									>
										<Row
											mark={
												<span
													className={`bots-sess__dot${live ? ' bots-sess__dot--live' : ''}`}
												>
													<StatusDot status={status} solid={live} />
												</span>
											}
											title={sessionTitle(s)}
											detail={
												<span data-terminay-bot-sess-state={s.state}>
													{STATUSES[status]}
													{detail === undefined ? '' : `, ${detail}`}
													{' · '}
													{shortAge(s.startedAt, now)}
												</span>
											}
											onPress={() => onExecution(s.id)}
											pressData={{ 'data-terminay-bot-sess-open': s.id }}
											action={
												live ? (
													<Button
														data-terminay-bot-stop={s.id}
														aria-label={`Stop session ${s.id}`}
														onClick={() =>
															void server.client
																.control(bot.id, s.id, 'stop')
																.then(() => server.refreshBot(bot.id))
																.catch(() => server.refreshBot(bot.id))
														}
													>
														Stop
													</Button>
												) : undefined
											}
										/>
									</li>
								);
							})}
						</ul>
					)}
					<Row
						mark={<Icon of={History} />}
						title="All sessions"
						end="next"
						onPress={() => onConfigure('sessions')}
					/>
				</Form>
			</Section>
			{workflows.length === 0 ? null : (
				<Section title="Workflows">
					<Form card label="Workflows">
						<ul className="bots-upnext" data-terminay-bot-rail-workflows="true">
							{workflows.slice(0, RAIL_WORKFLOWS).map((view) => {
								const summary = tabSummary(view, now);
								return (
									<li key={view.id}>
										<Row
											mark={
												summary === undefined ? undefined : (
													<WorkflowDial summary={summary} />
												)
											}
											title={workflowEntryLabel(view)}
											detail={summary?.label}
											onPress={() => onConfigure('workflows')}
											pressData={{ 'data-terminay-bot-rail-workflow': view.id }}
										/>
									</li>
								);
							})}
						</ul>
						{workflows.length > RAIL_WORKFLOWS ? (
							<Row
								title="All workflows"
								value={String(workflows.length)}
								end="next"
								onPress={() => onConfigure('workflows')}
							/>
						) : null}
					</Form>
				</Section>
			)}
			<Section title="Upcoming">
				<Form card label="Upcoming">
					{upcoming.length === 0 ? (
						<CardPart help="No upcoming firings." />
					) : (
						<ul className="bots-upnext" data-terminay-bot-upcoming="true">
							{upcoming.map((firing) => (
								<li key={firing.triggerId}>
									<Row
										title={firing.triggerName}
										detail={formatWhen(firing.at, { now })}
										value={
											firing.repeats ? (
												<Repeat
													size={14}
													className="bots-upnext__repeat"
													aria-label="Repeats"
												>
													<title>Repeats</title>
												</Repeat>
											) : undefined
										}
									/>
								</li>
							))}
						</ul>
					)}
				</Form>
			</Section>
			<Section title="Shortcuts">
				<Form card label="Shortcuts">
					{environment === 'running' ? (
						<Row
							mark={<Icon of={Monitor} />}
							title="Desktop"
							end="next"
							onPress={() => onConfigure('environment', 'desktop')}
						/>
					) : null}
					<Row
						mark={<Icon of={FolderOpen} />}
						title="Files"
						end="next"
						onPress={() => onConfigure('environment', 'files')}
					/>
					<Row
						mark={<Icon of={SquareTerminal} />}
						title="Shell"
						end="next"
						onPress={() => onConfigure('environment', 'shell')}
					/>
					<Row
						mark={<Icon of={Brain} />}
						title="Memories"
						end="next"
						onPress={() => onConfigure('memories')}
					/>
					{bookmarks === undefined ? null : (
						<Row
							mark={<Icon of={Bookmark} />}
							title="Bookmarks"
							value={bookmarks > 0 ? String(bookmarks) : undefined}
							end="next"
							onPress={() => onConfigure('bookmarks')}
							data-terminay-bot-rail-bookmarks={String(bookmarks)}
						/>
					)}
					<Row
						mark={<Icon of={Zap} />}
						title="Triggers"
						end="next"
						onPress={() => onConfigure('triggers')}
					/>
					{keepsWorkflows ? (
						<Row
							mark={<Icon of={ListChecks} />}
							title="Workflows"
							value={workflows.length > 0 ? String(workflows.length) : undefined}
							end="next"
							onPress={() => onConfigure('workflows')}
							data-terminay-bot-rail-shortcut="workflows"
						/>
					) : null}
				</Form>
			</Section>
		</aside>
	);
}
