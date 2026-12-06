import {
	Choice,
	CollectionBar,
	CollectionCount,
	Dark,
	DisplayMenu,
	EmptyState,
	type FilterChip,
	type FilterGroup,
	FilterMenu,
	Form,
	formatDuration,
	Page,
	PageHeader,
	Row,
	Search,
	SearchToggle,
	Section,
} from '@terminay/design-system';
import {
	ChevronDown,
	ChevronRight,
	CircleCheck,
	CircleDashed,
	CircleX,
	Columns3,
	FileText,
	Folder,
	GitPullRequest,
	LayoutGrid,
	List,
	Monitor,
	TerminalSquare,
} from 'lucide-react';
import { LiveTerminalTitle } from '../shared/useWorkspaceProjection';
import {
	type CSSProperties,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { AgentStatusIndicator } from '../components/AgentStatusIndicator';
import {
	type ChecksTone,
	checksAccessibleName,
	checksChip,
	checksTone,
	pullRequestChip,
	pullRequestTitle,
} from '../components/folders/worktreePropertyPresentation';
import {
	buildCrossServerDashboardGroups,
	type DashboardServerSource,
	flattenCrossServerDashboardGroups,
	type ServerScopedRow,
} from './crossServerRows';
import { useCompactHome } from './compact/CompactHomeContext';
import {
	CompactEmpty,
	CompactGroupHeader,
	CompactRow,
} from './compact/CompactRow';
import { SheetSegment, SheetToggle } from './compact/CompactSheet';
import { CompactSectionPage } from './compact/CompactSectionPage';
import { countTabs, rowsForTab } from './compact/compactSectionModel';
import {
	filterDashboardGroups,
	narrowDashboardGroups,
} from './dashboardFilter';
import type {
	DashboardAgent,
	DashboardPanelRow,
	DashboardProjectGroup,
	DashboardProjectRow,
	DashboardRow,
} from './dashboardRows';
import { summarizeDashboard } from './dashboardRows';
import {
	type DashboardBoardColumn,
	DASHBOARD_BOARD_COLUMN_EMPTY,
	DASHBOARD_BOARD_COLUMN_LABELS,
	DASHBOARD_BOARD_COLUMNS,
	DASHBOARD_VIEW_MODE_LABELS,
	DASHBOARD_VIEW_MODES,
	type DashboardBoardItem,
	type DashboardBoardLane,
	type DashboardViewMode,
	boardColumnFor,
	boardColumnForItem,
	buildDashboardBoardItems,
	buildDashboardBoardLanes,
	groupBoardItemsByColumn,
} from './dashboardViewMode';
import {
	recallDashboardBoardGrouped,
	recallDashboardBoardUntrackedCollapsed,
	recallDashboardViewMode,
	rememberDashboardBoardGrouped,
	rememberDashboardBoardUntrackedCollapsed,
	rememberDashboardViewMode,
} from './localViewState';
import type { WorkspaceInventoryWorktreeFacts } from './workspaceInventory';
import './workspaceDashboard.css';

/**
 * The whole workspace on one screen.
 *
 * It answers "what is running and what is waiting on me?" without visiting each
 * project in turn — and it answers it with everything a project's own Agents
 * pane knows, because it reads the same agent projection that pane does.
 *
 * Three views, one model. List inventories the workspace one unwrapped line at
 * a time. Board sorts by what each thing needs from you. Projects groups by
 * where the work lives. The arrangement changes; the facts never do.
 */

const KIND_ICON = {
	file: FileText,
	folder: Folder,
	'forge-item': GitPullRequest,
	'server-desktop': Monitor,
	terminal: TerminalSquare,
} as const;

const KIND_LABEL = {
	file: 'File',
	folder: 'Folder',
	'forge-item': 'Pull request or issue',
	'server-desktop': 'Desktop',
	terminal: 'Terminal',
} as const;

const VIEW_MODE_ICON = {
	board: Columns3,
	list: List,
	projects: LayoutGrid,
} as const;

/** How often the "waiting for 4m" labels move on. Cheap, and never per row. */
const ELAPSED_TICK_MS = 15_000;

export type DashboardActivateRow = (
	serverId: string,
	row: DashboardRow,
) => void;

export type DashboardActivateAgent = (
	serverId: string,
	projectId: string,
	agent: DashboardAgent,
) => void;

/** Coarse on purpose: nothing under a minute, and whole minutes after, since
 * the clock behind it ticks every few seconds. */
function formatElapsed(startedAt: number, now: number): string | undefined {
	const minutes = Math.floor((now - startedAt) / 60_000);
	if (!Number.isFinite(minutes) || minutes < 1) return undefined;
	return formatDuration(minutes * 60_000);
}

/** A clock that only ticks while the dashboard is mounted. */
function useNow(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = globalThis.setInterval(
			() => setNow(Date.now()),
			ELAPSED_TICK_MS,
		);
		return () => globalThis.clearInterval(timer);
	}, []);
	return now;
}

function CountChip({
	count,
	label,
	tone,
}: {
	count: number;
	label: string;
	tone: 'attention' | 'done' | 'working';
}) {
	if (count <= 0) return null;
	return (
		<span
			className={`workspace-dashboard__count workspace-dashboard__count--${tone}`}
		>
			{count} {label}
		</span>
	);
}

/** Project identity, small enough to sit inside a card that has left its list. */
function ProjectChip({
	project,
	serverLabel,
}: {
	project: DashboardProjectRow;
	serverLabel?: string;
}) {
	return (
		<span
			className="workspace-dashboard__project-chip"
			style={{ '--row-color': project.color } as CSSProperties}
		>
			<span className="workspace-dashboard__swatch" aria-hidden="true" />
			<span className="workspace-dashboard__project-chip-name">
				{project.emoji ? `${project.emoji} ` : ''}
				{project.title}
			</span>
			{serverLabel === undefined ? null : (
				<span className="workspace-dashboard__server">{serverLabel}</span>
			)}
		</span>
	);
}

/**
 * What an agent is doing, in the words the agent itself supplied: the tool it
 * is running, or why it stopped. Shown only when it says more than the state
 * dot beside it already does.
 */
function agentActivityNote(agent: DashboardAgent): string | undefined {
	if (agent.state === 'waiting' || agent.state === 'blocked')
		return agent.waitingReason;
	if (agent.state === 'working') return agent.activeToolName;
	return undefined;
}

function AgentDetail({
	agent,
	now,
}: {
	agent: DashboardAgent;
	now: number;
}) {
	// An untracked agent's state is not shown, so nothing derived from it is.
	const note = agent.untracked ? undefined : agentActivityNote(agent);
	const elapsed = agent.untracked
		? undefined
		: formatElapsed(agent.stateStartedAt, now);
	return (
		<>
			{agent.metadata ? (
				<span className="workspace-dashboard__meta">{agent.metadata}</span>
			) : null}
			{agent.prompt ? (
				<span className="workspace-dashboard__prompt">{agent.prompt}</span>
			) : null}
			<span className="workspace-dashboard__footnotes">
				<span className="workspace-dashboard__state">
					{agent.untracked ? 'untracked' : agent.state}
				</span>
				{elapsed ? (
					<span className="workspace-dashboard__elapsed">for {elapsed}</span>
				) : null}
				{agent.subagentCount > 0 ? (
					<span className="workspace-dashboard__subagents">
						{agent.subagentCount} subagent
						{agent.subagentCount === 1 ? '' : 's'}
					</span>
				) : null}
				{note ? (
					<span className="workspace-dashboard__note">{note}</span>
				) : null}
			</span>
		</>
	);
}

/* -------------------------------------------------------------------------- */
/* List view                                                                  */
/* -------------------------------------------------------------------------- */

function ProjectRow({
	onActivate,
	row,
	serverLabel,
}: {
	onActivate: () => void;
	row: DashboardProjectRow;
	/** Present only when the window has more than one server attached. */
	serverLabel?: string;
}) {
	return (
		<Row
			className="workspace-dashboard__row workspace-dashboard__row--project"
			data-terminay-dashboard-project={row.projectId}
			mark={<span className="workspace-dashboard__swatch" aria-hidden="true" />}
			onPress={onActivate}
			style={{ '--row-color': row.color } as CSSProperties}
			title={
				<span className="workspace-dashboard__title">
					{row.emoji ? `${row.emoji} ` : ''}
					{row.title}
				</span>
			}
			value={
				<span className="workspace-dashboard__row-end">
					{serverLabel === undefined ? null : (
						<span className="workspace-dashboard__server">{serverLabel}</span>
					)}
					<ProjectCounts counts={row.counts} />
				</span>
			}
		/>
	);
}

/** A project's roll-up: what needs a person, what is running, what is done. */
function ProjectCounts({ counts }: { counts: DashboardProjectRow['counts'] }) {
	const quiet =
		counts.attention === 0 && counts.working === 0 && counts.done === 0;
	return (
		<span className="workspace-dashboard__counts">
			<CountChip count={counts.attention} label="waiting" tone="attention" />
			<CountChip count={counts.working} label="working" tone="working" />
			<CountChip count={counts.done} label="done" tone="done" />
			{quiet ? (
				<span className="workspace-dashboard__count workspace-dashboard__count--quiet">
					{counts.panels === 0
						? 'no tabs'
						: `${counts.panels} ${counts.panels === 1 ? 'tab' : 'tabs'}`}
				</span>
			) : null}
		</span>
	);
}

/**
 * A panel's one line. When an agent owns it, the line is the agent's: its name
 * replaces a terminal title that would only have said `Terminal 1`, and the
 * panel title moves into the trailing detail beside the provider and model.
 *
 * The line is a grid of its own inside the shared row, so the pull request and
 * checks are never clipped: the detail and then the title give way first.
 */
function PanelRow({
	now,
	onActivate,
	row,
	serverLabel,
}: {
	now: number;
	onActivate: () => void;
	row: DashboardPanelRow;
	serverLabel?: string;
}) {
	const KindIcon = KIND_ICON[row.panelKind];
	const agent = row.agents[0];
	const extraAgents = row.agents.length - 1;
	const elapsed =
		agent === undefined
			? undefined
			: formatElapsed(agent.stateStartedAt, now);
	// The agent's metadata already carries the terminal's title when it differs
	// from the agent's name, so the panel title is not repeated beside it.
	const detail = agent
		? [
				agent.metadata,
				agent.subagentCount > 0
					? `${agent.subagentCount} subagent${agent.subagentCount === 1 ? '' : 's'}`
					: undefined,
				extraAgents > 0 ? `+${extraAgents} more` : undefined,
				elapsed ? `for ${elapsed}` : undefined,
			]
				.filter(Boolean)
				.join(' · ')
		: undefined;
	return (
		// The whole line, for when it is cut. The row's press target covers its
		// words, so the tooltip is held by a box-less parent.
		<div
			className="workspace-dashboard__tip"
			title={[agent?.name ?? row.title, detail, agent?.prompt]
				.filter(Boolean)
				.join('\n')}
		>
		<Row
			className="workspace-dashboard__row workspace-dashboard__row--panel"
			data-terminay-dashboard-agent={agent?.entryId}
			data-terminay-dashboard-panel={row.panelId}
			data-terminay-dashboard-status={row.status}
			mark={
				<AgentStatusIndicator
					showIdle
					state={row.status}
					unknown={row.unknown}
					{...(row.isAgentStatus
						? {}
						: { label: `${KIND_LABEL[row.panelKind]} ${rowStatusText(row)}` })}
				/>
			}
			onPress={onActivate}
			style={{ '--row-color': row.color } as CSSProperties}
			title={
				<span className="workspace-dashboard__line">
					<span className="workspace-dashboard__swatch" aria-hidden="true" />
					<KindIcon
						aria-hidden="true"
						className="workspace-dashboard__kind"
						size={15}
					/>
					<span className="workspace-dashboard__title">
						{row.emoji ? `${row.emoji} ` : ''}
						{agent?.name ?? <PanelRowTitle row={row} />}
						{agent?.unread ? (
							<span
								aria-label="Unread result"
								className="workspace-dashboard__unread"
								role="img"
								title="Unread result"
							/>
						) : null}
					</span>
					{detail ? (
						<span className="workspace-dashboard__row-detail">{detail}</span>
					) : null}
					<WorktreeChips worktree={row.worktree} />
					{serverLabel === undefined ? null : (
						<span className="workspace-dashboard__server">{serverLabel}</span>
					)}
				</span>
			}
			value={
				// The word the dot stands for: the Board column the row is in.
				<span className="workspace-dashboard__row-state">
					{rowStatusWords(row)}
				</span>
			}
		/>
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/* Worktree facts                                                             */
/* -------------------------------------------------------------------------- */

const CHECKS_ICON: Readonly<Record<ChecksTone, typeof CircleX>> = {
	failed: CircleX,
	pending: CircleDashed,
	passed: CircleCheck,
};

/**
 * A row's status in the dashboard's own words (Idle, Working, Needs you, Done,
 * Untracked), with the finer state as detail: "Needs you, blocked".
 */
function rowStatusWords(row: DashboardPanelRow): string {
	if (row.untracked) return DASHBOARD_BOARD_COLUMN_LABELS.untracked;
	const column = boardColumnFor(row.status);
	const word = DASHBOARD_BOARD_COLUMN_LABELS[column];
	if (row.unknown) return `${word}, unknown`;
	return column === 'attention' ? `${word}, ${row.status}` : word;
}

/** A panel's state as a word. */
function rowStatusText(row: DashboardPanelRow): string {
	return row.unknown ? 'unknown' : row.status;
}

/**
 * The pull request and checks of the panel's folder, worded as its Folders row
 * words them. Read-only: a card has one action, and it is activation.
 */
function WorktreeChips({
	worktree,
}: {
	worktree: WorkspaceInventoryWorktreeFacts | undefined;
}) {
	if (worktree === undefined) return null;
	const { pullRequest, checks } = worktree;
	if (pullRequest === undefined && checks === undefined) return null;
	return (
		<span
			className="workspace-dashboard__worktree"
			data-terminay-dashboard-worktree=""
		>
			{pullRequest === undefined ? null : (
				<PullRequestChip pullRequest={pullRequest} />
			)}
			{checks === undefined ? null : <ChecksChip checks={checks} />}
		</span>
	);
}

function PullRequestChip({
	pullRequest,
}: {
	pullRequest: NonNullable<WorkspaceInventoryWorktreeFacts['pullRequest']>;
}) {
	const chip = pullRequestChip(pullRequest);
	return (
		<span
			className={`workspace-dashboard__chip workspace-dashboard__pr workspace-dashboard__pr--${pullRequest.state}`}
			title={pullRequestTitle(pullRequest)}
		>
			{chip.prefix} {chip.number}
			{chip.state === undefined ? null : ` ${chip.state}`}
		</span>
	);
}

function ChecksChip({
	checks,
}: {
	checks: NonNullable<WorkspaceInventoryWorktreeFacts['checks']>;
}) {
	const tone = checksTone(checks);
	const chip = checksChip(checks);
	const Icon = CHECKS_ICON[tone];
	return (
		<span
			className={`workspace-dashboard__chip workspace-dashboard__checks workspace-dashboard__checks--${tone}`}
			title={checksAccessibleName(checks).replace(/\. Show checks$/, '')}
		>
			<Icon aria-hidden="true" size={9} />
			{chip.count} {chip.word}
		</span>
	);
}

/* -------------------------------------------------------------------------- */
/* Card views                                                                 */
/* -------------------------------------------------------------------------- */

function AgentCard({
	agent,
	now,
	onActivate,
	project,
	serverLabel,
	showProject,
	worktree,
}: {
	agent: DashboardAgent;
	now: number;
	onActivate: () => void;
	project: DashboardProjectRow;
	serverLabel?: string;
	showProject: boolean;
	/** The facts of the folder the agent's terminal is in. */
	worktree?: WorkspaceInventoryWorktreeFacts;
}) {
	return (
		<button
			className={`workspace-dashboard__card${agent.unread && !agent.external ? ' workspace-dashboard__card--unread' : ''}`}
			aria-disabled={agent.external ? true : undefined}
			data-terminay-dashboard-agent={agent.entryId}
			data-terminay-dashboard-status={agent.state}
			onClick={onActivate}
			style={{ '--row-color': project.color } as CSSProperties}
			type="button"
		>
			<span className="workspace-dashboard__card-head">
				{agent.untracked ? null : (
					<AgentStatusIndicator showIdle size="medium" state={agent.state} />
				)}
				<span className="workspace-dashboard__card-name">{agent.name}</span>
				{agent.external ? (
					<span
						className="workspace-dashboard__external"
						title="Running outside Terminay"
					>
						External
					</span>
				) : null}
				{agent.unread && !agent.external ? (
					<span
						aria-label="Unread result"
						className="workspace-dashboard__unread"
						role="img"
						title="Unread result"
					/>
				) : null}
			</span>
			{showProject ? (
				<ProjectChip project={project} serverLabel={serverLabel} />
			) : null}
			<AgentDetail agent={agent} now={now} />
			<WorktreeChips worktree={worktree} />
		</button>
	);
}

function PanelCard({
	onActivate,
	project,
	row,
	serverLabel,
	showProject,
}: {
	onActivate: () => void;
	project: DashboardProjectRow;
	row: DashboardPanelRow;
	serverLabel?: string;
	showProject: boolean;
}) {
	const KindIcon = KIND_ICON[row.panelKind];
	return (
		<button
			className="workspace-dashboard__card"
			data-terminay-dashboard-panel={row.panelId}
			data-terminay-dashboard-status={row.status}
			onClick={onActivate}
			style={{ '--row-color': row.color } as CSSProperties}
			type="button"
		>
			<span className="workspace-dashboard__card-head">
				{row.untracked ? null : (
					<AgentStatusIndicator
						showIdle
						size="medium"
						state={row.status}
						unknown={row.unknown}
						label={`${KIND_LABEL[row.panelKind]} ${rowStatusText(row)}`}
					/>
				)}
				<KindIcon
					aria-hidden="true"
					className="workspace-dashboard__kind"
					size={13}
				/>
				<span className="workspace-dashboard__card-name">
					{row.emoji ? `${row.emoji} ` : ''}
					<PanelRowTitle row={row} />
				</span>
			</span>
			{showProject ? (
				<ProjectChip project={project} serverLabel={serverLabel} />
			) : null}
			<span className="workspace-dashboard__footnotes">
				<span className="workspace-dashboard__state">
					{KIND_LABEL[row.panelKind]} ·{' '}
					{row.untracked ? 'untracked' : rowStatusText(row)}
				</span>
			</span>
			<WorktreeChips worktree={row.worktree} />
		</button>
	);
}

/** A board item is an agent, or the agent-free panel that stood in for one. */
function BoardCard({
	item,
	now,
	onActivateAgent,
	onActivateRow,
	showProject = true,
}: {
	item: DashboardBoardItem;
	now: number;
	onActivateAgent: DashboardActivateAgent;
	onActivateRow: DashboardActivateRow;
	/** False inside a lane, which has already named the project. */
	showProject?: boolean;
}) {
	const { agent, panel, project, serverId } = item;
	const serverLabel = showProject ? item.serverLabel : undefined;
	if (agent !== undefined) {
		return (
			<AgentCard
				agent={agent}
				now={now}
				onActivate={() =>
					onActivateAgent(serverId, project.projectId, agent)
				}
				project={project}
				serverLabel={serverLabel}
				showProject={showProject}
				worktree={panel?.worktree}
			/>
		);
	}
	if (panel === undefined) return null;
	return (
		<PanelCard
			onActivate={() => onActivateRow(serverId, panel)}
			project={project}
			row={panel}
			serverLabel={serverLabel}
			showProject={showProject}
		/>
	);
}

/**
 * The control that opens and closes the Untracked column. It names the column
 * and how much is in it whether open or not, so a closed column still says
 * what it holds.
 */
function UntrackedToggle({
	className,
	collapsed,
	count,
	onToggle,
}: {
	className?: string;
	collapsed: boolean;
	count: number;
	onToggle: () => void;
}) {
	const Chevron = collapsed ? ChevronRight : ChevronDown;
	return (
		<button
			aria-expanded={!collapsed}
			aria-label={`${DASHBOARD_BOARD_COLUMN_LABELS.untracked}, ${count} tab${count === 1 ? '' : 's'}. ${collapsed ? 'Expand' : 'Collapse'}`}
			className={`workspace-dashboard__untracked-toggle${className ? ` ${className}` : ''}`}
			data-terminay-dashboard-untracked-toggle="true"
			onClick={onToggle}
			title={collapsed ? 'Show untracked tabs' : 'Hide untracked tabs'}
			type="button"
		>
			<Chevron aria-hidden="true" size={13} />
			<span className="workspace-dashboard__column-name">
				{DASHBOARD_BOARD_COLUMN_LABELS.untracked}
			</span>
			<span className="workspace-dashboard__column-count">{count}</span>
		</button>
	);
}

/** How the Board's Untracked column is shown, and how to change it. */
type UntrackedColumnState = Readonly<{
	collapsed: boolean;
	onToggle: () => void;
}>;

function BoardColumn({
	column,
	items,
	now,
	onActivateAgent,
	onActivateRow,
	untracked,
}: {
	column: DashboardBoardColumn;
	items: readonly DashboardBoardItem[];
	now: number;
	onActivateAgent: DashboardActivateAgent;
	onActivateRow: DashboardActivateRow;
	untracked: UntrackedColumnState;
}) {
	const collapsible = column === 'untracked';
	const collapsed = collapsible && untracked.collapsed;
	return (
		<section
			aria-label={DASHBOARD_BOARD_COLUMN_LABELS[column]}
			className={`workspace-dashboard__column workspace-dashboard__column--${column}${collapsed ? ' workspace-dashboard__column--collapsed' : ''}`}
			data-terminay-dashboard-column={column}
			data-terminay-dashboard-column-collapsed={
				collapsible ? String(collapsed) : undefined
			}
		>
			{collapsible ? (
				<header className="workspace-dashboard__column-head">
					<UntrackedToggle
						collapsed={collapsed}
						count={items.length}
						onToggle={untracked.onToggle}
					/>
				</header>
			) : (
				<header className="workspace-dashboard__column-head">
					<span className="workspace-dashboard__column-name">
						{DASHBOARD_BOARD_COLUMN_LABELS[column]}
					</span>
					<span className="workspace-dashboard__column-count">
						{items.length}
					</span>
				</header>
			)}
			{collapsed ? null : (
				<div className="workspace-dashboard__column-body">
					{items.length === 0 ? (
						<p className="workspace-dashboard__column-empty">
							{DASHBOARD_BOARD_COLUMN_EMPTY[column]}
						</p>
					) : (
						items.map((item) => (
							<BoardCard
								item={item}
								key={item.key}
								now={now}
								onActivateAgent={onActivateAgent}
								onActivateRow={onActivateRow}
							/>
						))
					)}
				</div>
			)}
		</section>
	);
}

/**
 * The grouped Board: the same five columns, banded by project. The Untracked
 * column opens and closes in every lane at once.
 *
 * The column names are stated once, above every lane, so a lane is read across
 * rather than re-learned. A narrow window cannot hold four cells side by side,
 * so there each cell names its own column and an empty cell steps aside.
 */
function BoardLanes({
	lanes,
	now,
	onActivateAgent,
	onActivateRow,
	untracked,
}: {
	lanes: readonly DashboardBoardLane[];
	now: number;
	onActivateAgent: DashboardActivateAgent;
	onActivateRow: DashboardActivateRow;
	untracked: UntrackedColumnState;
}) {
	const untrackedCount = lanes.reduce(
		(total, lane) => total + lane.columns.untracked.length,
		0,
	);
	return (
		<div
			className={`workspace-dashboard__lanes${untracked.collapsed ? ' workspace-dashboard__lanes--untracked-collapsed' : ''}`}
			data-terminay-dashboard-board-grouped="true"
		>
			<div className="workspace-dashboard__lanes-head">
				{DASHBOARD_BOARD_COLUMNS.map((column) =>
					column === 'untracked' ? (
						<span
							className="workspace-dashboard__column-head workspace-dashboard__column--untracked"
							key={column}
						>
							<UntrackedToggle
								collapsed={untracked.collapsed}
								count={untrackedCount}
								onToggle={untracked.onToggle}
							/>
						</span>
					) : (
					<span
						className={`workspace-dashboard__column-head workspace-dashboard__column--${column}`}
						key={column}
					>
						<span className="workspace-dashboard__column-name">
							{DASHBOARD_BOARD_COLUMN_LABELS[column]}
						</span>
						<span className="workspace-dashboard__column-count">
							{lanes.reduce(
								(total, lane) => total + lane.columns[column].length,
								0,
							)}
						</span>
					</span>
					),
				)}
			</div>
			{lanes.length === 0 ? (
				<div className="workspace-dashboard__lanes-empty">
					<EmptyState text="Nothing is open in any project" />
				</div>
			) : null}
			{lanes.map((lane) => (
				<section
					aria-label={lane.project.title}
					className="workspace-dashboard__lane"
					data-terminay-dashboard-lane={lane.project.projectId}
					key={lane.key}
					style={{ '--row-color': lane.project.color } as CSSProperties}
				>
					<button
						className="workspace-dashboard__lane-head"
						data-terminay-dashboard-project={lane.project.projectId}
						onClick={() => onActivateRow(lane.serverId, lane.project)}
						type="button"
					>
						<span className="workspace-dashboard__swatch" aria-hidden="true" />
						<span className="workspace-dashboard__title">
							{lane.project.emoji ? `${lane.project.emoji} ` : ''}
							{lane.project.title}
						</span>
						{lane.serverLabel === undefined ? null : (
							<span className="workspace-dashboard__server">
								{lane.serverLabel}
							</span>
						)}
						<span className="workspace-dashboard__column-count">
							{lane.total}
						</span>
					</button>
					<div className="workspace-dashboard__lane-cells">
						{DASHBOARD_BOARD_COLUMNS.map((column) => {
							const items = lane.columns[column];
							if (column === 'untracked') {
								return (
									<div
										className={`workspace-dashboard__lane-cell workspace-dashboard__column--untracked${items.length === 0 ? ' workspace-dashboard__lane-cell--empty' : ''}`}
										data-terminay-dashboard-column={column}
										data-terminay-dashboard-column-collapsed={String(
											untracked.collapsed,
										)}
										key={column}
									>
										{/* Narrow windows drop the shared head, so each lane
										    carries the control for its own cell. */}
										<UntrackedToggle
											className="workspace-dashboard__lane-cell-label"
											collapsed={untracked.collapsed}
											count={items.length}
											onToggle={untracked.onToggle}
										/>
										{untracked.collapsed
											? null
											: items.map((item) => (
													<BoardCard
														item={item}
														key={item.key}
														now={now}
														onActivateAgent={onActivateAgent}
														onActivateRow={onActivateRow}
														showProject={false}
													/>
												))}
									</div>
								);
							}
							return (
								<div
									className={`workspace-dashboard__lane-cell workspace-dashboard__column--${column}${items.length === 0 ? ' workspace-dashboard__lane-cell--empty' : ''}`}
									data-terminay-dashboard-column={column}
									key={column}
								>
									<span className="workspace-dashboard__lane-cell-label workspace-dashboard__column-name">
										{DASHBOARD_BOARD_COLUMN_LABELS[column]}
									</span>
									{items.map((item) => (
										<BoardCard
											item={item}
											key={item.key}
											now={now}
											onActivateAgent={onActivateAgent}
											onActivateRow={onActivateRow}
											showProject={false}
										/>
									))}
								</div>
							);
						})}
					</div>
				</section>
			))}
		</div>
	);
}

function ProjectCard({
	group,
	now,
	onActivateAgent,
	onActivateRow,
	serverId,
	serverLabel,
}: {
	group: DashboardProjectGroup;
	now: number;
	onActivateAgent: DashboardActivateAgent;
	onActivateRow: DashboardActivateRow;
	serverId: string;
	serverLabel?: string;
}) {
	return (
		<section
			className="workspace-dashboard__project-card"
			data-terminay-dashboard-project-card={group.project.projectId}
			style={{ '--row-color': group.project.color } as CSSProperties}
		>
			<button
				className="workspace-dashboard__project-card-head"
				data-terminay-dashboard-project={group.project.projectId}
				onClick={() => onActivateRow(serverId, group.project)}
				type="button"
			>
				<span className="workspace-dashboard__swatch" aria-hidden="true" />
				<span className="workspace-dashboard__title">
					{group.project.emoji ? `${group.project.emoji} ` : ''}
					{group.project.title}
				</span>
				{serverLabel === undefined ? null : (
					<span className="workspace-dashboard__server">{serverLabel}</span>
				)}
				<ProjectCounts counts={group.project.counts} />
			</button>
			<div className="workspace-dashboard__project-card-body">
				{group.panels.length === 0 && group.detachedAgents.length === 0 ? (
					<p className="workspace-dashboard__column-empty">
						Nothing open in this project
					</p>
				) : null}
				{group.panels.map((panel) =>
					panel.agents.length === 0 ? (
						<PanelCard
							key={panel.panelId}
							onActivate={() => onActivateRow(serverId, panel)}
							project={group.project}
							row={panel}
							showProject={false}
						/>
					) : (
						panel.agents.map((agent) => (
							<AgentCard
								agent={agent}
								key={agent.entryId}
								now={now}
								onActivate={() =>
									onActivateAgent(serverId, group.project.projectId, agent)
								}
								project={group.project}
								showProject={false}
								worktree={panel.worktree}
							/>
						))
					),
				)}
				{group.detachedAgents.map((agent) => (
					<AgentCard
						agent={agent}
						key={agent.entryId}
						now={now}
						onActivate={() =>
							onActivateAgent(serverId, group.project.projectId, agent)
						}
						project={group.project}
						showProject={false}
					/>
				))}
			</div>
		</section>
	);
}

/* -------------------------------------------------------------------------- */
/* Header                                                                     */
/* -------------------------------------------------------------------------- */

/** The statuses a reader can narrow to, most urgent first. */
const FILTER_STATUSES: readonly DashboardBoardColumn[] = [
	'attention',
	'working',
	'done',
	'idle',
	'untracked',
];

/** How a page's tabs are drawn: the three views, then the Board's grouping. */
export function TabsDisplayOptions({
	mode,
	boardGrouped,
	onBoardGrouped,
}: {
	mode: DashboardViewMode;
	boardGrouped: boolean;
	onBoardGrouped: (next: boolean) => void;
}) {
	// Grouping refines the Board, so nothing else offers it.
	if (mode !== 'board') return null;
	return (
		<Choice
			label="Group"
			value={boardGrouped ? 'project' : 'none'}
			onChange={(next) => onBoardGrouped(next === 'project')}
			options={[
				{ value: 'none', label: 'None' },
				{ value: 'project', label: 'Project' },
			]}
			data={{ 'data-terminay-dashboard-group-by-project': 'true' }}
		/>
	);
}

/** The views of the Display menu, each pressing its mode. */
function viewSwitchFor(
	mode: DashboardViewMode,
	onChange: (next: DashboardViewMode) => void,
) {
	return {
		label: 'Dashboard view',
		value: mode,
		onChange: (next: string) => onChange(next as DashboardViewMode),
		options: DASHBOARD_VIEW_MODES.map((candidate) => ({
			value: candidate,
			label: DASHBOARD_VIEW_MODE_LABELS[candidate],
			icon: VIEW_MODE_ICON[candidate],
			data: { 'data-terminay-dashboard-mode': candidate },
		})),
	};
}

/** What needs the reader, for the header's note: nothing when nothing does. */
function attentionAlert(count: number, onPress: () => void) {
	if (count === 0) return null;
	return {
		label: `${count} need${count === 1 ? 's' : ''} you`,
		onPress,
		data: { 'data-terminay-dashboard-alert': 'attention' },
	};
}

/* -------------------------------------------------------------------------- */

/**
 * Home, over every attached server.
 *
 * Groups are aggregated, never merged: each one keeps the server that owns it,
 * and is named with that server whenever the window has more than one
 * attached. Two servers restored from one data root produce the same project
 * ids, so every key carries the server too.
 */
export function WorkspaceDashboard({
	onActivate,
	onActivateAgent,
	sources,
}: {
	onActivate: DashboardActivateRow;
	onActivateAgent: DashboardActivateAgent;
	sources: readonly DashboardServerSource[];
}) {
	const [mode, setMode] = useState<DashboardViewMode>(recallDashboardViewMode);
	// Transient by design: a filter is what you are doing right now, not a
	// setting. It is never persisted and never leaves this device.
	const [filter, setFilter] = useState('');
	const [searchOpen, setSearchOpen] = useState(false);
	const searchInput = useRef<HTMLInputElement>(null);
	const [statuses, setStatuses] = useState<DashboardBoardColumn[]>(
		[],
	);
	const [projects, setProjects] = useState<string[]>([]);
	// Opened, the search takes the focus so typing goes straight in.
	useEffect(() => {
		if (searchOpen) searchInput.current?.focus();
	}, [searchOpen]);
	const toggleSearch = () => {
		if (searchOpen || filter !== '') {
			setSearchOpen(false);
			setFilter('');
		} else setSearchOpen(true);
	};
	const toggleStatus = (status: DashboardBoardColumn) =>
		setStatuses((now) =>
			now.includes(status)
				? now.filter((candidate) => candidate !== status)
				: [...now, status],
		);
	const toggleProject = (key: string) =>
		setProjects((now) =>
			now.includes(key)
				? now.filter((candidate) => candidate !== key)
				: [...now, key],
		);
	const clearFilters = () => {
		setStatuses([]);
		setProjects([]);
	};
	const [boardGrouped, setBoardGrouped] = useState(
		recallDashboardBoardGrouped,
	);
	const [untrackedCollapsed, setUntrackedCollapsed] = useState(
		recallDashboardBoardUntrackedCollapsed,
	);
	const untracked = useMemo<UntrackedColumnState>(
		() => ({
			collapsed: untrackedCollapsed,
			onToggle: () => {
				const next = !untrackedCollapsed;
				setUntrackedCollapsed(next);
				rememberDashboardBoardUntrackedCollapsed(next);
			},
		}),
		[untrackedCollapsed],
	);
	const now = useNow();

	const allGroups = useMemo(
		() => buildCrossServerDashboardGroups(sources),
		[sources],
	);
	const groups = useMemo(
		() =>
			narrowDashboardGroups(filterDashboardGroups(allGroups, filter), {
				projects,
				statuses,
			}),
		[allGroups, filter, projects, statuses],
	);
	const summary = useMemo(
		() => summarizeDashboard(allGroups.map((scoped) => scoped.row)),
		[allGroups],
	);
	const namesServers = sources.length > 1;
	const filtering =
		filter.trim().length > 0 || statuses.length > 0 || projects.length > 0;

	const selectMode = (next: DashboardViewMode) => {
		setMode(next);
		rememberDashboardViewMode(next);
	};
	const selectBoardGrouped = (next: boolean) => {
		setBoardGrouped(next);
		rememberDashboardBoardGrouped(next);
	};

	// A phone's page. Its tab and the Untracked option live here, above the
	// branch, so they survive a round trip and the breakpoint.
	const compact = useCompactHome();
	const [compactTab, setCompactTab] = useState<TabsCompactTab>('all');
	const [showUntracked, setShowUntracked] = useState(false);
	if (compact)
		return (
			<section
				aria-label="Dashboard"
				className="workspace-dashboard workspace-dashboard--compact cpage-host"
				data-terminay-dashboard="true"
				data-terminay-dashboard-view={mode === 'projects' ? 'projects' : 'list'}
			>
				<TabsCompactPage
					allGroups={allGroups}
					filter={filter}
					onFilter={setFilter}
					mode={mode}
					onMode={selectMode}
					now={now}
					onActivate={onActivate}
					onActivateAgent={onActivateAgent}
					tab={compactTab}
					onTab={setCompactTab}
					showUntracked={showUntracked}
					onShowUntracked={setShowUntracked}
					namesServers={namesServers}
				/>
			</section>
		);

	// What the filter left: every tab and agent, and each project with neither.
	const matches = groups.reduce(
		(total, { row }) =>
			total + Math.max(1, row.panels.length + row.detachedAgents.length),
		0,
	);
	// Every tab and agent in the workspace, whatever the filter leaves.
	const tabCount =
		summary.attention +
		summary.working +
		summary.done +
		summary.idle +
		summary.untracked;
	const statusCount: Record<DashboardBoardColumn, number> = {
		attention: summary.attention,
		done: summary.done,
		idle: summary.idle,
		untracked: summary.untracked,
		working: summary.working,
	};
	const projectName = ({ row, serverLabel }: (typeof allGroups)[number]) =>
		namesServers && serverLabel !== undefined
			? `${row.project.title} · ${serverLabel}`
			: row.project.title;
	const filterGroups: FilterGroup[] = [
		{
			id: 'status',
			label: 'Status',
			value: statuses,
			onToggle: (value) => toggleStatus(value as DashboardBoardColumn),
			options: FILTER_STATUSES.filter(
				// Untracked is offered only while something is.
				(status) =>
					status !== 'untracked' ||
					summary.untracked > 0 ||
					statuses.includes(status),
			).map((status) => ({
				value: status,
				label: DASHBOARD_BOARD_COLUMN_LABELS[status],
				count: statusCount[status],
				data: { 'data-terminay-dashboard-summary': status },
			})),
		},
		...(allGroups.length < 2 && projects.length === 0
			? []
			: [
					{
						id: 'project',
						label: 'Project',
						value: projects,
						onToggle: toggleProject,
						options: allGroups.map((scoped) => ({
							value: scoped.key,
							label: projectName(scoped),
							count:
								scoped.row.panels.length + scoped.row.detachedAgents.length,
							data: { 'data-terminay-dashboard-filter-project': scoped.key },
						})),
					},
				]),
	];
	const chips: FilterChip[] = [
		...statuses.map((status) => ({
			id: `status:${status}`,
			label: DASHBOARD_BOARD_COLUMN_LABELS[status],
			onRemove: () => toggleStatus(status),
			data: { 'data-terminay-dashboard-chip': status },
		})),
		...projects.map((key) => {
			const scoped = allGroups.find((candidate) => candidate.key === key);
			return {
				id: `project:${key}`,
				label: scoped === undefined ? 'Project' : projectName(scoped),
				onRemove: () => toggleProject(key),
				data: { 'data-terminay-dashboard-chip': `project:${key}` },
			};
		}),
	];
	const searchShown = searchOpen || filter !== '';
	return (
		<section
			aria-label="Dashboard"
			className="workspace-dashboard"
			data-terminay-dashboard="true"
			data-terminay-dashboard-view={mode}
		>
			<Dark>
				<Page
					// The Board's columns scroll, so its page does not.
					panes={mode === 'board'}
					label="Tabs"
					header={
						<PageHeader
							title="Tabs"
							note={
								<CollectionCount
									total={tabCount}
									alert={attentionAlert(summary.attention, () => {
										setStatuses(['attention']);
										setProjects([]);
									})}
								/>
							}
							actions={
								<>
									<SearchToggle
										open={searchShown}
										onToggle={toggleSearch}
										data={{ 'data-terminay-dashboard-search-toggle': 'true' }}
									/>
									<FilterMenu
										groups={filterGroups}
										data={{ 'data-terminay-dashboard-filter-menu': 'true' }}
									/>
									<DisplayMenu
										views={viewSwitchFor(mode, selectMode)}
										data={{ 'data-terminay-dashboard-display': 'true' }}
									>
										<TabsDisplayOptions
											mode={mode}
											boardGrouped={boardGrouped}
											onBoardGrouped={selectBoardGrouped}
										/>
									</DisplayMenu>
								</>
							}
						/>
					}
				>
					<CollectionBar
						label="Search and filters"
						search={
							searchShown ? (
								<Search
									label="Filter the dashboard"
									hint="Filter projects, tabs, agents…"
									value={filter}
									onChange={setFilter}
									count={matches}
									inputRef={searchInput}
									onKeyDown={(event) => {
										// Escape in an empty field closes it; Search clears text first.
										if (event.key === 'Escape') {
											event.preventDefault();
											setSearchOpen(false);
										}
									}}
									data={{ 'data-terminay-dashboard-filter': 'true' }}
								/>
							) : null
						}
						chips={chips}
						onClear={clearFilters}
						data={{ 'data-terminay-dashboard-bar': 'true' }}
					/>
					<DashboardBody
						boardGrouped={boardGrouped}
						empty={
							filtering ? (
								<EmptyState
									text="Nothing matches this filter. The workspace is not empty — clear the filter to see it."
									action={{
										label: 'Clear filter',
										kind: 'outlined',
										onPress: () => {
											setFilter('');
											clearFilters();
										},
									}}
								/>
							) : (
								<EmptyState text="No projects in this workspace yet." />
							)
						}
						groups={groups}
						mode={mode}
						now={now}
						onActivate={onActivate}
						onActivateAgent={onActivateAgent}
						untracked={untracked}
					/>
				</Page>
			</Dark>
		</section>
	);
}

function DashboardBody({
	boardGrouped,
	empty,
	groups,
	mode,
	now,
	onActivate,
	onActivateAgent,
	untracked,
}: {
	boardGrouped: boolean;
	/** What to say when there is no project to show. */
	empty: ReactNode;
	groups: readonly ServerScopedRow<DashboardProjectGroup>[];
	mode: DashboardViewMode;
	now: number;
	onActivate: DashboardActivateRow;
	onActivateAgent: DashboardActivateAgent;
	untracked: UntrackedColumnState;
}): ReactNode {
	const boardColumns = useMemo(
		() =>
			mode === 'board' && !boardGrouped
				? groupBoardItemsByColumn(buildDashboardBoardItems(groups))
				: undefined,
		[boardGrouped, groups, mode],
	);
	const boardLanes = useMemo(
		() =>
			mode === 'board' && boardGrouped
				? buildDashboardBoardLanes(groups)
				: undefined,
		[boardGrouped, groups, mode],
	);
	// Each project heads the rows of its own panels.
	const listGroups = useMemo(() => {
		const out: {
			head: ServerScopedRow<DashboardProjectRow>;
			panels: ServerScopedRow<DashboardPanelRow>[];
		}[] = [];
		if (mode !== 'list') return out;
		for (const { row, ...scoped } of flattenCrossServerDashboardGroups(groups)) {
			if (row.kind === 'project') out.push({ head: { ...scoped, row }, panels: [] });
			else out.at(-1)?.panels.push({ ...scoped, row });
		}
		return out;
	}, [groups, mode]);

	// The Board always shows its columns: an empty column is a true statement
	// about the workspace, and hiding it would make an empty board look broken.
	if (groups.length === 0 && mode !== 'board') {
		return (
			<Section title="Projects">
				<Form card label="Projects">
					<div className="workspace-dashboard__empty">{empty}</div>
				</Form>
			</Section>
		);
	}

	if (boardLanes !== undefined) {
		return (
			<BoardLanes
				lanes={boardLanes}
				now={now}
				onActivateAgent={onActivateAgent}
				onActivateRow={onActivate}
				untracked={untracked}
			/>
		);
	}

	if (mode === 'board' && boardColumns !== undefined) {
		return (
			<div
				className={`workspace-dashboard__board${untracked.collapsed ? ' workspace-dashboard__board--untracked-collapsed' : ''}`}
			>
				{DASHBOARD_BOARD_COLUMNS.map((column) => (
					<BoardColumn
						column={column}
						items={boardColumns[column]}
						key={column}
						now={now}
						onActivateAgent={onActivateAgent}
						onActivateRow={onActivate}
						untracked={untracked}
					/>
				))}
			</div>
		);
	}

	if (mode === 'projects') {
		return (
			<div className="workspace-dashboard__projects">
				{groups.map((scoped) => (
					<ProjectCard
						group={scoped.row}
						key={scoped.key}
						now={now}
						onActivateAgent={onActivateAgent}
						onActivateRow={onActivate}
						serverId={scoped.serverId}
						serverLabel={scoped.serverLabel}
					/>
				))}
			</div>
		);
	}

	return (
		<div className="workspace-dashboard__list">
			{listGroups.map(({ head, panels }) => {
				const name = `${head.row.emoji ? `${head.row.emoji} ` : ''}${head.row.title}`;
				return (
					<Form card key={head.key} label={name}>
						<ProjectRow
							onActivate={() => onActivate(head.serverId, head.row)}
							row={head.row}
							serverLabel={head.serverLabel}
						/>
						{panels.map(({ key, row, serverId, serverLabel }) => (
							<PanelRow
								key={key}
								now={now}
								onActivate={() => onActivate(serverId, row)}
								row={row}
								serverLabel={serverLabel}
							/>
						))}
					</Form>
				);
			})}
		</div>
	);
}

/** A panel row's name. A terminal's follows the terminal's title. */
function PanelRowTitle({ row }: { row: DashboardPanelRow }) {
	return row.panelKind === 'terminal' ? (
		<LiveTerminalTitle panelId={row.panelId} fallback={row.title} />
	) : (
		row.title
	);
}

/* -------------------------------------------------------------------------- */
/* Compact section page (a phone)                                             */
/* -------------------------------------------------------------------------- */

type TabsCompactTab = 'all' | DashboardBoardColumn;

const TABS_COMPACT_LABELS: Readonly<Record<TabsCompactTab, string>> = {
	all: 'All',
	attention: 'Needs you',
	working: 'Working',
	done: 'Done',
	idle: 'Idle',
	untracked: 'Untracked',
};

/** What an agent row says it is doing, in one line. */
function agentLine(agent: DashboardAgent): string | undefined {
	if (agent.state === 'waiting' || agent.state === 'blocked')
		return agent.waitingReason ?? agentActivityNote(agent) ?? 'Waiting for you';
	return agentActivityNote(agent) ?? agent.prompt ?? agent.metadata;
}

function TabsCompactRow({
	item,
	now,
	showServer,
	onActivateAgent,
	onActivateRow,
}: {
	item: DashboardBoardItem;
	now: number;
	showServer: boolean;
	onActivateAgent: DashboardActivateAgent;
	onActivateRow: DashboardActivateRow;
}) {
	const { agent, panel, project, serverId } = item;
	const column = boardColumnForItem(item);
	const KindIcon = KIND_ICON[panel?.panelKind ?? 'terminal'];
	const since =
		agent === undefined ? undefined : formatElapsed(agent.stateStartedAt, now);
	const title =
		agent?.name ??
		(panel === undefined ? '' : (
			<>
				{panel.emoji ? `${panel.emoji} ` : ''}
				<PanelRowTitle row={panel} />
			</>
		));
	const detail = agent === undefined ? undefined : agentLine(agent);
	const meta = [
		agent !== undefined && panel !== undefined ? panel.title : undefined,
		agent?.external ? 'Running outside Terminay' : undefined,
		agent !== undefined && agent.subagentCount > 0
			? `${agent.subagentCount} subagent${agent.subagentCount === 1 ? '' : 's'}`
			: undefined,
		showServer ? item.serverLabel : undefined,
	]
		.filter(Boolean)
		.join(' · ');
	const activate =
		agent !== undefined
			? agent.external
				? undefined
				: () => onActivateAgent(serverId, project.projectId, agent)
			: panel === undefined
				? undefined
				: () => onActivateRow(serverId, panel);
	return (
		<CompactRow
			lead={
				// The same indicator a dashboard card shows on a wide window, so a
				// phone and a desktop never disagree about a status colour.
				column === 'untracked' ||
				(agent === undefined && column === 'idle' && !panel?.unknown) ? (
					<KindIcon aria-hidden="true" size={15} />
				) : (
					<AgentStatusIndicator
						showIdle
						size="medium"
						state={item.state}
						unknown={agent === undefined && panel?.unknown}
						{...(agent !== undefined || panel === undefined
							? {}
							: { label: `${KIND_LABEL[panel.panelKind]} ${rowStatusText(panel)}` })}
					/>
				)
			}
			title={title}
			trailing={since}
			{...(detail === undefined ? {} : { detail })}
			{...(column === 'attention' ? { detailTone: 'attention' as const } : {})}
			{...(meta === '' ? {} : { meta })}
			{...(panel?.worktree === undefined
				? {}
				: { chips: <WorktreeChips worktree={panel.worktree} /> })}
			{...(activate === undefined ? {} : { onActivate: activate })}
			rowProps={{
				'data-terminay-dashboard-agent': agent?.entryId,
				'data-terminay-dashboard-panel': panel?.panelId,
				'data-terminay-dashboard-status': item.state,
			}}
		/>
	);
}

function TabsCompactPage({
	allGroups,
	filter,
	onFilter,
	mode,
	onMode,
	now,
	onActivate,
	onActivateAgent,
	tab,
	onTab,
	showUntracked,
	onShowUntracked,
	namesServers,
}: {
	allGroups: readonly ServerScopedRow<DashboardProjectGroup>[];
	filter: string;
	onFilter: (filter: string) => void;
	mode: DashboardViewMode;
	onMode: (mode: DashboardViewMode) => void;
	now: number;
	onActivate: DashboardActivateRow;
	onActivateAgent: DashboardActivateAgent;
	tab: TabsCompactTab;
	onTab: (tab: TabsCompactTab) => void;
	showUntracked: boolean;
	onShowUntracked: (show: boolean) => void;
	namesServers: boolean;
}) {
	const groups = useMemo(
		() => filterDashboardGroups(allGroups, filter),
		[allGroups, filter],
	);
	const items = useMemo(() => buildDashboardBoardItems(groups), [groups]);
	const counted = showUntracked
		? items
		: items.filter((item) => item.untracked !== true);
	const tabDefs = [
		{ id: 'all' as TabsCompactTab, label: TABS_COMPACT_LABELS.all },
		...(['attention', 'working', 'done', 'idle'] as const).map((column) => ({
			id: column as TabsCompactTab,
			label: TABS_COMPACT_LABELS[column],
			attention: column === 'attention',
			test: (item: DashboardBoardItem) => boardColumnForItem(item) === column,
		})),
		...(showUntracked
			? [
					{
						id: 'untracked' as TabsCompactTab,
						label: TABS_COMPACT_LABELS.untracked,
						test: (item: DashboardBoardItem) => item.untracked === true,
					},
				]
			: []),
	];
	// Untracked turned off while its tab was selected: back to All.
	const selected = tabDefs.some((candidate) => candidate.id === tab)
		? tab
		: 'all';
	const tabs = countTabs(counted, tabDefs);
	const shown = rowsForTab(counted, tabDefs, selected);
	const asProjects = mode === 'projects';
	const term = filter.trim();

	let body: ReactNode;
	if (allGroups.length === 0) {
		body = <CompactEmpty title="No projects in this workspace yet" />;
	} else if (shown.length === 0 && (selected !== 'all' || term !== '')) {
		body =
			term === '' ? (
				<CompactEmpty title={`Nothing is ${TABS_COMPACT_LABELS[selected].toLowerCase()}`} />
			) : (
				<CompactEmpty
					title="Nothing matches this search."
					action={{ label: 'Clear search', onActivate: () => onFilter('') }}
				>
					The workspace is not empty — clear the search to see it.
				</CompactEmpty>
			);
	} else {
		const byGroup = new Map<string, DashboardBoardItem[]>();
		for (const item of shown) {
			const key = `${item.serverId}:${item.project.projectId}`;
			const bucket = byGroup.get(key);
			if (bucket === undefined) byGroup.set(key, [item]);
			else bucket.push(item);
		}
		body = (
			<div className={asProjects ? 'ctabs ctabs--projects' : 'ctabs'}>
				{groups.map((scoped) => {
					const members = byGroup.get(`${scoped.serverId}:${scoped.row.project.projectId}`);
					const empty = scoped.row.panels.length === 0 && scoped.row.detachedAgents.length === 0;
					// A project with no tabs still shows under All: the dashboard
					// says what exists, not only what is busy.
					if (members === undefined && !(empty && selected === 'all' && term === ''))
						return null;
					const { project } = scoped.row;
					return (
						<section
							key={scoped.key}
							className="ctabs__group"
							aria-label={project.title}
							data-terminay-dashboard-project={project.projectId}
						>
							<CompactGroupHeader
								label={`${project.emoji ? `${project.emoji} ` : ''}${project.title}`}
								color={project.color}
								count={
									namesServers && scoped.serverLabel !== undefined
										? `${scoped.serverLabel} · ${members?.length ?? 0}`
										: (members?.length ?? 0)
								}
							/>
							{members === undefined ? (
								<p className="ctabs__none">No tabs open</p>
							) : (
								members.map((item) => (
									<TabsCompactRow
										key={item.key}
										item={item}
										now={now}
										showServer={false}
										onActivateAgent={onActivateAgent}
										onActivateRow={onActivate}
									/>
								))
							)}
						</section>
					);
				})}
			</div>
		);
	}

	const projectCount = allGroups.length;
	return (
		<CompactSectionPage
			section="tabs"
			title="Tabs"
			summary={`${projectCount} project${projectCount === 1 ? '' : 's'}`}
			search={{
				value: filter,
				onChange: onFilter,
				placeholder: 'Search projects, tabs, agents',
				label: 'Filter the dashboard',
			}}
			tabs={tabs}
			selectedTab={selected}
			onSelectTab={onTab}
			sheet={{
				title: 'Tabs',
				canReset: asProjects || showUntracked,
				onReset: () => {
					onMode('list');
					onShowUntracked(false);
				},
				content: (
					<>
						<SheetSegment
							label="Layout"
							value={asProjects ? 'projects' : 'list'}
							options={[
								{ value: 'list', label: 'List' },
								{ value: 'projects', label: 'Projects' },
							]}
							onChange={onMode}
						/>
						<SheetToggle
							label="Untracked tabs"
							hint="Terminals with Track activity off, under a tab of their own."
							checked={showUntracked}
							onChange={onShowUntracked}
						/>
					</>
				),
			}}
		>
			{body}
		</CompactSectionPage>
	);
}
