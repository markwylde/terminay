/**
 * Home's automation tabs.
 *
 * Automations are server-owned, workspace-wide trigger → action rules. The
 * Automations section is a list of one server's — the one the window works in
 * unless a person picks another — and never merges two servers' lists.
 * Everything a person opens from it is a Home tab of its own: an automation
 * with its run history, an editor, a new automation, one run, one automation
 * terminal. So the list stays where it was, and several of these can be open,
 * side by side, at once.
 *
 * Each panel here is the content of one such tab. A panel is bound to the
 * server its tab names and talks to its tab through `AutomationTabHost`; it
 * knows nothing else about how Home arranges tabs.
 */

import type {
	AutomationDefinition,
	AutomationDraft,
	AutomationRunEntry,
} from '@terminay/client-core';
import {
	Actions,
	Banner,
	Body,
	Button,
	CardPart,
	Choice,
	Code,
	ColumnHeads,
	EmptyState,
	Field,
	Form,
	formatAgo,
	formatFull,
	formatWhen,
	Icon,
	type MenuItem,
	MenuButton,
	Page,
	PageHeader,
	Placeholder,
	Row,
	Section,
	STATUSES,
	Status,
	StatusDot,
	Switch,
	SwitchRow,
	useConfirm,
	usePageWide,
} from '@terminay/design-system';
import {
	BellRing,
	Clock,
	Play,
	Plus,
	SquareTerminal,
	Zap,
} from 'lucide-react';
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import type { WorkspaceConnectionContext } from '../../shared/connections/connectionRegistry';
import { staleNotice } from '../../shared/staleContent';
import { removeWithUndo, undoableRemovals } from '../../shared/undoableRemovals';
import { UndoToast, useHeldRemovals } from '../../shared/useUndoableRemovals';
import {
	isReservedWorkspaceProject,
	type ServerWorkspaceSnapshot,
} from '../../shared/serverWorkspaceReconciliation';
import { useCompactHome } from '../compact/CompactHomeContext';
import { CompactToastPage } from '../compact/CompactToastPage';
import { AutomationEditor } from './AutomationEditor';
import {
	type AutomationsCompactTab,
	AutomationsCompactPage,
} from './AutomationsCompactPage';
import { AutomationTerminalView } from './AutomationTerminalView';
import { ExitedAutomationTerminalView } from './ExitedAutomationTerminalView';
import {
	ACTION_LABELS,
	AUTOMATIONS_FEATURE,
	type AutomationForm,
	type AutomationServerCandidate,
	type AutomationSpaceTerminal,
	DEFAULT_PRUNE_DAYS,
	describeTrigger,
	emptyAutomationForm,
	formatDuration,
	formFromAutomation,
	type AutomationOpened,
	saveAutomation,
	groupSpaceTerminals,
	hasTerminalSubject,
	launchesRunTerminal,
	latestRuns,
	nextRunAt,
	prunableRuns,
	pruneDays,
	refusalMessage,
	runStatus,
	selectAutomationServer,
	supportsAutomations,
} from './automationsModel';
import type { ServerAutomations } from './useServerAutomations';
import './automations.css';

/** One attached connection, with the context the panels talk through. */
export type AutomationsSectionServer = AutomationServerCandidate &
	Readonly<{ context?: WorkspaceConnectionContext }>;

/** What every automation tab reads: one projection, so none can disagree. */
export type AutomationsData = Readonly<{
	servers: readonly AutomationsSectionServer[];
	automations: ReadonlyMap<string, ServerAutomations>;
	/** The server the window is working in; the list's default choice. */
	workingServerId?: string;
	now: number;
}>;

/** A tab an automation panel can ask for. */
export type AutomationTabTarget =
	| Readonly<{ kind: 'list' }>
	| Readonly<{ kind: 'automation'; serverId: string; automationId: string }>
	| Readonly<{ kind: 'edit'; serverId: string; automationId: string }>
	| Readonly<{
			kind: 'new';
			serverId: string;
			form?: Partial<AutomationForm>;
	  }>
	| Readonly<{
			kind: 'run';
			serverId: string;
			automationId: string;
			runId: string;
	  }>
	| Readonly<{ kind: 'terminal'; serverId: string; panelId: string }>;

/** A panel's own tab, and the way to open others. */
export type AutomationTabHost = Readonly<{
	/** Open a tab, or bring it to the front if it is already open. */
	open: (target: AutomationTabTarget) => void;
	/**
	 * Close this tab without asking. `why` says what took it away, and is told
	 * to the person when unsaved edits went with it.
	 */
	close: (why?: string) => void;
	/** Close this tab as a person would: unsaved edits are asked about. */
	requestClose: () => void;
	setTitle: (title: string) => void;
	setDirty: (dirty: boolean) => void;
	/** No tab strip is drawn, so the panel draws its own way out. */
	compact: boolean;
}>;

const AUTOMATION_SPACE_KIND = 'automations';

/** The list that offers Undo for one server's automations. */
const automationUndoScope = (serverId: string) => `automations:${serverId}`;

/** A time as every automation screen writes it: Today 06:00, Mon 09:00, 1 Dec 08:00. */
function formatTime(at: number, now: number): string {
	return formatWhen(at, { now });
}

/** A time that has passed, as every screen writes it: now, 4m, 13h, 6d ago, 12 Oct. */
function formatPast(at: number, now: number): string {
	return formatAgo(at, { now: Math.max(now, at) });
}

/** The automation space and its terminals on one connection, kept live. */
function useAutomationSpace(context: WorkspaceConnectionContext | undefined) {
	const store = context?.workspaceSnapshotStore;
	const [snapshot, setSnapshot] = useState<ServerWorkspaceSnapshot | null>(
		store?.snapshot ?? null,
	);
	useEffect(() => {
		if (store === undefined) {
			setSnapshot(null);
			return;
		}
		return store.subscribe(setSnapshot);
	}, [store]);
	return useMemo(() => {
		if (snapshot === null) return { loaded: false, subjects: [] };
		const space = Object.values(snapshot.projects).find(
			(project) => project.kind === AUTOMATION_SPACE_KIND,
		);
		const terminals: AutomationSpaceTerminal[] = [];
		for (const panelId of space?.panelIds ?? []) {
			const panel = snapshot.panels[panelId];
			if (panel?.type !== 'terminal' || panel.sessionId === undefined) continue;
			terminals.push({
				panelId: panel.id,
				sessionId: panel.sessionId,
				title: panel.title ?? 'Automation terminal',
				status: snapshot.terminalSessions[panel.sessionId]?.status ?? 'running',
			});
		}
		// Terminals a subject action can be run on by hand: every terminal in
		// the server's own projects.
		const subjects = Object.values(snapshot.projects)
			.filter((project) => !isReservedWorkspaceProject(project))
			.flatMap((project) =>
				project.panelIds.flatMap((panelId) => {
					const panel = snapshot.panels[panelId];
					if (panel?.type !== 'terminal' || panel.sessionId === undefined)
						return [];
					return [
						{
							projectId: project.id,
							sessionId: panel.sessionId,
							label: `${project.name} · ${panel.title ?? 'Terminal'}`,
						},
					];
				}),
			);
		return {
			loaded: true,
			subjects,
			...(space === undefined
				? {}
				: {
						space: {
							projectId: space.id,
							root: space.root,
							terminals,
						},
					}),
		};
	}, [snapshot]);
}

/** A run's outcome as one of the shared status words, with the finer state as detail. */
function RunStatus({ run }: Readonly<{ run: AutomationRunEntry }>) {
	const outcome = runStatus(run);
	return (
		<span data-terminay-automation-outcome={run.outcome ?? run.status}>
			<Status
				status={outcome.status}
				{...(outcome.detail === undefined ? {} : { detail: outcome.detail })}
			/>
		</span>
	);
}

/**
 * The page every automation tab draws: the shared page and header, in the
 * workspace's appearance. `onBack` is given only where no tab strip is:
 * it closes the tab, which returns to the tab it was opened from.
 */
function AutomationPage({
	actions,
	children,
	data,
	fixed,
	note,
	onBack,
	title,
}: Readonly<{
	title: string;
	/** Said after the title, small: the server, or what a terminal belongs to. */
	note?: ReactNode;
	onBack?: () => void;
	actions?: ReactNode;
	/** The page holds a terminal, which scrolls itself. */
	fixed?: boolean;
	data?: Record<`data-${string}`, string | undefined>;
	children: ReactNode;
}>) {
	return (
		<div
				className={`home-section home-automations${fixed ? ' home-automations--terminal' : ''}`}
				data-terminay-automations
				{...data}
			>
				<Page
					label={title}
					data={{ 'data-entity': '' }}
					{...(fixed ? { panes: true } : {})}
					header={
						<PageHeader
							title={
								note === undefined ? (
									title
								) : (
									<>
										{title}
										<span className="automations-title-note"> {note}</span>
									</>
								)
							}
							{...(onBack === undefined
								? {}
								: { back: { label: 'Automations', onPress: onBack } })}
							actions={actions}
						/>
					}
				>
					{children}
				</Page>
			</div>
	);
}

/** One line on a card's ground: what is loading, missing or empty. */
function CardNote({
	children,
	label,
}: Readonly<{ label: string; children: ReactNode }>) {
	return (
		<Section title={label}>
			<Form card label={label}>
				{children}
			</Form>
		</Section>
	);
}

function RunDetail({
	context,
	onOpenTerminal,
	onStop,
	run,
	server,
	terminals,
}: Readonly<{
	context?: WorkspaceConnectionContext;
	run: AutomationRunEntry;
	/** Named when more than one server is attached. */
	server?: string;
	terminals: readonly AutomationSpaceTerminal[];
	onStop: (runId: string) => void;
	onOpenTerminal: (panelId: string) => void;
}>) {
	const [revealError, setRevealError] = useState<string>();
	return (
		<section
			data-terminay-automation-run-detail={run.runId}
			aria-label="Run detail"
		>
			{revealError === undefined ? null : (
				<Banner
					role="alert"
					title="The recording could not be shown"
					detail={revealError}
				/>
			)}
			<Section title="Run">
				<Form card label="Run">
					<Row title="Outcome" value={<RunStatus run={run} />} />
					<Row title="Started" value={formatFull(run.startedAt)} />
					<Row title="Started by" value={describeStartedBy(run)} />
					{run.durationMs === undefined ? null : (
						<Row title="Duration" value={formatDuration(run.durationMs)} />
					)}
					<Row
						title="Exit code"
						value={
							<span data-terminay-automation-run-exit-code="true">
								{run.exitCode ?? '—'}
							</span>
						}
					/>
					{run.subject === undefined ? null : (
						<Row
							title="Subject"
							value={
								run.subject.kind === 'terminal'
									? [run.subject.projectTitle, run.subject.title]
											.filter(Boolean)
											.join(' · ') || 'A terminal'
									: run.subject.kind === 'project'
										? (run.subject.title ?? 'A project')
										: (run.subject.name ?? 'A device')
							}
						/>
					)}
					{run.suppressedEvents > 0 ? (
						<Row
							title="Cooldown"
							wrap
							detail={`${run.suppressedEvents} repeated ${run.suppressedEvents === 1 ? 'event' : 'events'} during the cooldown`}
						/>
					) : null}
					{run.reason === undefined ? null : (
						<Row title="Note" wrap detail={run.reason} />
					)}
					{server === undefined ? null : <Row title="Server" value={server} />}
					{run.status === 'running' || run.recordingId !== undefined ? (
						<Actions>
							{run.status === 'running' ? (
								<Button onClick={() => onStop(run.runId)}>Stop run</Button>
							) : null}
							{run.recordingId === undefined ? null : (
								<Button
									data-terminay-automation-run-recording={run.recordingId}
									onClick={() => {
										const recordingId = run.recordingId;
										if (recordingId === undefined) return;
										setRevealError(undefined);
										void context?.recordingsClient
											?.reveal(recordingId)
											.catch((error: unknown) =>
												setRevealError(refusalMessage(error)),
											);
									}}
								>
									Show recording
								</Button>
							)}
						</Actions>
					) : null}
				</Form>
			</Section>
			{terminals.length === 0 ? null : (
				<Section title="Terminals">
					<Form card label="Terminals">
						{terminals.map((terminal) => (
							<TerminalRow
								key={terminal.panelId}
								terminal={terminal}
								onOpen={onOpenTerminal}
							/>
						))}
					</Form>
				</Section>
			)}
			<Section title="Output">
				<Form card label="Output">
					{run.outputTail === undefined || run.outputTail.length === 0 ? (
						<EmptyState
							text={
								run.status === 'running'
									? 'The output is kept when the run ends.'
									: 'No output was kept for this run.'
							}
						/>
					) : (
						<CardPart
							className="automations-output"
							data={{ 'data-terminay-automation-run-tail': 'true' }}
						>
							<Code>{run.outputTail}</Code>
						</CardPart>
					)}
				</Form>
			</Section>
		</section>
	);
}

function TerminalRow({
	detail,
	onOpen,
	terminal,
}: Readonly<{
	terminal: AutomationSpaceTerminal;
	detail?: string;
	onOpen: (panelId: string) => void;
}>) {
	const running = terminal.status === 'running';
	return (
		<Row
			data-terminay-automation-terminal={terminal.sessionId}
			mark={<Icon of={SquareTerminal} />}
			title={
				<span data-terminay-automation-terminal-title="true">
					{terminal.title}
				</span>
			}
			detail={
				<Status
					status={running ? 'working' : 'stopped'}
					detail={[running ? undefined : 'exited', detail]
						.filter(Boolean)
						.join(' · ')}
				/>
			}
			end="next"
			onPress={() => onOpen(terminal.panelId)}
		/>
	);
}

/** One-click starting points for an empty list: the editor, pre-filled. */
const STARTING_POINTS = [
	{
		id: 'agent-needs-input',
		icon: BellRing,
		title: 'Tell me when an agent needs me',
		detail: 'When an agent needs input · run a command',
		form: {
			name: 'Tell me when an agent needs me',
			triggerKind: 'event',
			event: 'agent.needsInput',
			command: 'echo "$TERMINAY_TERMINAL_TITLE needs you"',
		},
	},
	{
		id: 'agent-finished',
		icon: Zap,
		title: 'Count finished agents',
		detail: 'When an agent finishes · run a command',
		form: {
			name: 'Count finished agents',
			triggerKind: 'event',
			event: 'agent.finished',
			command: 'echo 1 >> ~/agent-stats.txt',
		},
	},
	{
		id: 'hourly-script',
		icon: Clock,
		title: 'Run a script every hour',
		detail: 'Every hour, on the hour · run a command',
		form: {
			name: 'Hourly script',
			triggerKind: 'schedule',
			cron: '0 * * * *',
			command: '~/bin/hourly.sh',
		},
	},
] as const satisfies readonly Readonly<{
	id: string;
	icon: typeof Clock;
	title: string;
	detail: string;
	form: Partial<AutomationForm>;
}>[];

// --- What a panel is bound to ------------------------------------------------

type Binding =
	| Readonly<{ state: 'waiting' | 'unsupported' | 'loading' }>
	| Readonly<{ state: 'error'; data: ServerAutomations }>
	| Readonly<{
			state: 'ready';
			data: ServerAutomations;
			server: AutomationsSectionServer;
			context?: WorkspaceConnectionContext;
	  }>;

/**
 * The server a tab is bound to, as it stands now.
 *
 * A tab names its server, so it does not move when the list's server selector
 * does. A server that was attached and no longer is closes the tab; one that
 * has not attached yet — a tab restored before its connection — is waited for.
 */
function useBinding(
	{ automations, servers }: AutomationsData,
	serverId: string,
	host: AutomationTabHost,
): Binding {
	const server = servers.find((candidate) => candidate.serverId === serverId);
	const seenRef = useRef(false);
	const closeRef = useRef(host.close);
	closeRef.current = host.close;
	const attached = server !== undefined;
	useEffect(() => {
		if (attached) {
			seenRef.current = true;
			return;
		}
		if (seenRef.current)
			closeRef.current('its server is no longer connected');
	}, [attached]);
	const data = automations.get(serverId);
	if (server === undefined) return { state: 'waiting' };
	if (data === undefined)
		return {
			state:
				server.usable && !supportsAutomations(server.capabilities)
					? 'unsupported'
					: 'loading',
		};
	// A refresh that failed keeps what was read before on show (rule 44); only
	// a server that was never read has nothing but the error to show.
	if (data.loadedAt === undefined) {
		if (data.status === 'error') return { state: 'error', data };
		if (data.status !== 'ready') return { state: 'loading' };
	}
	return {
		state: 'ready',
		data,
		server,
		...(server.context === undefined ? {} : { context: server.context }),
	};
}

/** What a bound tab shows while its server cannot be read. */
function BindingPlaceholder({
	binding,
	host,
	title,
}: Readonly<{
	binding: Binding;
	host: AutomationTabHost;
	title: string;
}>) {
	if (binding.state === 'ready') return null;
	return (
		<AutomationPage
			title={title}
			{...(host.compact ? { onBack: host.requestClose } : {})}
		>
			<Body>
				{binding.state === 'error' ? (
					<Banner
						role="alert"
						title="This server’s automations are unavailable"
						{...(binding.data.error === undefined
							? {}
							: { detail: binding.data.error })}
						action={{ label: 'Try again', onPress: binding.data.refresh }}
					/>
				) : (
					<div role="status" data-terminay-automation-waiting={binding.state}>
						<CardNote label={title}>
							{binding.state === 'loading' ? (
								<Placeholder mark two waitingFor="Loading automations" />
							) : (
								<EmptyState
									text={
										binding.state === 'waiting'
											? 'Waiting for this tab’s server to connect.'
											: 'This server does not support automations.'
									}
								/>
							)}
						</CardNote>
					</div>
				)}
			</Body>
		</AutomationPage>
	);
}

/** Names the owning server on a tab when more than one is attached. */
function serverNote(
	data: AutomationsData,
	serverId: string,
): string | undefined {
	const named = data.servers.filter(
		(candidate) => candidate.serverId !== undefined,
	);
	if (named.length < 2) return undefined;
	return named.find((candidate) => candidate.serverId === serverId)?.label;
}

/** Says that the automations on show are from before a refresh failed (rule 44). */
function staleAutomationsBanner(
	data: ServerAutomations | undefined,
	now: number,
): ReactNode {
	if (data?.status !== 'error' || data.loadedAt === undefined) return null;
	const notice = staleNotice({
		what: 'automations',
		loadedAt: data.loadedAt,
		now,
		reason: data.error,
	});
	return (
		<Banner
			role="status"
			title={notice.title}
			detail={notice.detail}
			action={{ label: 'Retry', onPress: data.refresh }}
			data={{ 'data-terminay-automations-stale': 'true' }}
		/>
	);
}

function useActionError() {
	const [actionError, setActionError] = useState<string>();
	const perform = useCallback(async (work: () => Promise<unknown>) => {
		setActionError(undefined);
		try {
			await work();
		} catch (error) {
			setActionError(refusalMessage(error));
		}
	}, []);
	const errorBanner =
		actionError === undefined ? null : (
			<Banner
				role="alert"
				title="That did not happen"
				detail={actionError}
				data={{ 'data-terminay-automation-action-error': 'true' }}
			/>
		);
	return { errorBanner, perform };
}

/** Sets a tab's title to follow what it shows. */
function useTabTitle(host: AutomationTabHost, title: string | undefined) {
	const setTitleRef = useRef(host.setTitle);
	setTitleRef.current = host.setTitle;
	useEffect(() => {
		if (title !== undefined) setTitleRef.current(title);
	}, [title]);
}

/**
 * Closes a tab once what it shows is gone.
 *
 * Missing is not yet gone: a tab can open a moment before the list that names
 * its automation or run has caught up — one just saved, a run just started —
 * and a restored tab may name something deleted while the device was closed.
 * So the first time the thing is found missing the server is asked again, and
 * it is gone only if it was here before, or is still missing from an answer
 * newer than the one the tab first saw. `version` is the list it is looked for
 * in, which is replaced on every answer.
 */
function useCloseWhenGone(
	host: AutomationTabHost,
	state: Readonly<{
		/** The server has answered at least once. */
		ready: boolean;
		present: boolean;
		version: unknown;
		refresh?: () => void;
	}>,
	why: string,
) {
	const { present, ready, version } = state;
	const closeRef = useRef(host.close);
	closeRef.current = host.close;
	const refreshRef = useRef(state.refresh);
	refreshRef.current = state.refresh;
	const seenRef = useRef(false);
	if (present) seenRef.current = true;
	const firstVersionRef = useRef<unknown>(undefined);
	if (ready && firstVersionRef.current === undefined)
		firstVersionRef.current = version;
	const missing = ready && !present;
	useEffect(() => {
		if (missing) refreshRef.current?.();
	}, [missing]);
	const gone =
		missing && (seenRef.current || version !== firstVersionRef.current);
	useEffect(() => {
		if (gone) closeRef.current(why);
	}, [gone, why]);
}

type PanelProps = Readonly<{ data: AutomationsData; host: AutomationTabHost }>;

// --- The list ----------------------------------------------------------------

export function AutomationsListPanel({ data: shared, host }: PanelProps) {
	const { automations, now, servers, workingServerId } = shared;
	const [requestedServer, setRequestedServer] = useState<string>();
	// A phone's page; its tab lives here so a round trip keeps it.
	const compact = useCompactHome();
	const [compactTab, setCompactTab] = useState<AutomationsCompactTab>('all');
	const selection = useMemo(
		() =>
			selectAutomationServer(
				// A server between connections whose automations are still held
				// stays a choice, so the list keeps them on show (#1063).
				servers.map((candidate) =>
					candidate.usable ||
					candidate.serverId === undefined ||
					!automations.has(candidate.serverId)
						? candidate
						: {
								...candidate,
								usable: true,
								capabilities: [AUTOMATIONS_FEATURE],
							},
				),
				requestedServer,
				workingServerId,
			),
		[automations, requestedServer, servers, workingServerId],
	);
	const serverId = selection.selected?.serverId;
	const server = servers.find((candidate) => candidate.serverId === serverId);
	const context = server?.context;
	const data = serverId === undefined ? undefined : automations.get(serverId);
	const { space } = useAutomationSpace(context);
	const { errorBanner, perform } = useActionError();

	// An automation whose deletion can still be undone is already out of the list.
	const undoScope =
		serverId === undefined ? undefined : automationUndoScope(serverId);
	const removals = useHeldRemovals(undoScope);
	const loaded = data?.automations;
	const list = useMemo(
		() =>
			(loaded ?? []).filter(
				(automation) => !removals.held.has(automation.id),
			),
		[loaded, removals.held],
	);
	const runs = data?.runs ?? [];
	const latest = useMemo(() => latestRuns(runs), [runs]);
	const groups = useMemo(
		() => groupSpaceTerminals(space?.terminals ?? [], runs),
		[runs, space?.terminals],
	);
	const automationName = (automationId: string) =>
		list.find((automation) => automation.id === automationId)?.name ??
		'Deleted automation';

	const unsupportedNames = selection.unsupported
		.map((choice) => choice.label)
		.join(', ');
	const doNot = selection.unsupported.length === 1 ? 'does' : 'do';

	const serverSelector = selection.showsSelector ? (
		<Section title="Server">
			<Form card label="Server">
				<Choice
					label="Server"
					value={serverId ?? null}
					options={selection.choices.map((choice) => ({
						value: choice.serverId,
						label: choice.label,
					}))}
					onChange={setRequestedServer}
					help="The list shows one server's automations at a time."
					data={{ 'data-terminay-automations-server-selector': 'true' }}
				/>
			</Form>
		</Section>
	) : null;

	if (selection.selected === undefined || serverId === undefined)
		return (
			<AutomationPage title="Automations">
				<Body>
					<div data-terminay-automations-unsupported="true">
						<CardNote label="Automations">
							<EmptyState
								text={
									selection.unsupported.length === 0
										? 'Automations appear here once a server is connected.'
										: `${unsupportedNames} ${doNot} not support automations. Update Terminay Server there to use them.`
								}
							/>
						</CardNote>
					</div>
				</Body>
			</AutomationPage>
		);

	if (data === undefined || (data.status !== 'ready' && data.loadedAt === undefined))
		return (
			<AutomationPage title="Automations">
				<Body>
					{data?.status === 'error' ? (
						<Banner
							role="alert"
							title="This server’s automations are unavailable"
							{...(data.error === undefined ? {} : { detail: data.error })}
							action={{ label: 'Try again', onPress: data.refresh }}
						/>
					) : null}
					{serverSelector}
					{data?.status === 'error' ? null : (
						<CardNote label="Automations">
							<Placeholder mark two waitingFor="Loading automations" />
						</CardNote>
					)}
				</Body>
			</AutomationPage>
		);

	const staleBanner = staleAutomationsBanner(data, now);

	const openNew = (form?: Partial<AutomationForm>) =>
		host.open({
			kind: 'new',
			serverId,
			...(form === undefined ? {} : { form }),
		});

	const setEnabled = (automation: AutomationDefinition, enabled: boolean) =>
		void perform(async () => {
			await data.client.setEnabled(automation.id, enabled, {
				expectedRevision: data.revision,
			});
			data.refresh();
		});

	const emptyState = (
		<>
			{/* The page is named Automations, so its one list is not named again. */}
			<Section>
				<Form card label="Automations">
					<EmptyState text="No automations yet. Run a command, a Macro or some text on a schedule, or when something happens in your workspace." />
					{/* A wide page has New automation in its header. */}
					{compact ? (
						<Actions>
							<Button
								data-terminay-automation-new="true"
								onClick={() => openNew()}
							>
								New automation
							</Button>
						</Actions>
					) : null}
				</Form>
			</Section>
			<Section title="Start from">
				<Form card label="Start from">
					{STARTING_POINTS.map((start) => (
						<Row
							key={start.id}
							mark={<Icon of={start.icon} />}
							title={start.title}
							detail={start.detail}
							end="next"
							onPress={() => openNew(start.form)}
							pressData={{ 'data-terminay-automation-start': start.id }}
						/>
					))}
				</Form>
			</Section>
		</>
	);
	const unsupportedNote =
		selection.unsupported.length > 0 ? (
			<Banner
				title={`${unsupportedNames} ${doNot} not support automations`}
				detail="Update Terminay Server there to use them."
				data={{ 'data-terminay-automations-unsupported-note': 'true' }}
			/>
		) : null;

	if (compact)
		return (
			<div
					className="home-section home-automations home-automations--compact cpage-section tds-alone"
					data-terminay-automations
					data-terminay-automations-list="true"
				>
					<CompactToastPage label="Automations">
					<UndoToast scope={undoScope} />
					<AutomationsCompactPage
						automations={list}
						latest={latest}
						timeZone={data.timeZone}
						now={now}
						tab={compactTab}
						onTab={setCompactTab}
						onNew={() => openNew()}
						onOpen={(automationId) =>
							host.open({ kind: 'automation', serverId, automationId })
						}
						onSetEnabled={setEnabled}
						terminalGroups={space === undefined ? [] : groups}
						automationName={automationName}
						onOpenTerminal={(panelId) =>
							host.open({ kind: 'terminal', serverId, panelId })
						}
						{...(selection.showsSelector
							? {
									server: {
										value: serverId,
										choices: selection.choices,
										onChange: setRequestedServer,
									},
								}
							: {})}
						notes={
							unsupportedNote === null &&
							errorBanner === null &&
							staleBanner === null &&
							removals.failure === undefined ? null : (
								<div className="cpage__notes">
									{unsupportedNote}
									{staleBanner}
									{errorBanner}
									{removals.failure === undefined ? null : (
										<Banner
											role="alert"
											title={removals.failure.title}
											detail={removals.failure.detail}
											action={{ label: 'Close', onPress: removals.clearFailure }}
											data={{ 'data-terminay-automation-delete-failed': 'true' }}
										/>
									)}
								</div>
							)
						}
						emptyState={emptyState}
					/>
					</CompactToastPage>
				</div>
		);

	return (
		<AutomationPage
			title="Automations"
			data={{ 'data-terminay-automations-list': 'true' }}
			actions={
				<Button
					kind="primary"
					icon={Plus}
					data-terminay-automation-new="true"
					onClick={() => openNew()}
				>
					New automation
				</Button>
			}
		>
			<UndoToast scope={undoScope} />
			<Body>
				{unsupportedNote}
				{staleBanner}
				{errorBanner}
				{removals.failure === undefined ? null : (
					<Banner
						role="alert"
						title={removals.failure.title}
						detail={removals.failure.detail}
						action={{ label: 'Close', onPress: removals.clearFailure }}
						data={{ 'data-terminay-automation-delete-failed': 'true' }}
					/>
				)}
				{serverSelector}
				{list.length === 0 ? (
					emptyState
				) : (
					<Section>
						<Form card label="Automations">
							<div className="automations-list">
								<ColumnHeads
									title="Automation"
									columns={[{ label: 'Last run' }, { label: 'Next run' }]}
									grid={LIST_GRID}
									mark
									end="next"
									action={36}
								/>
								{list.map((automation) => {
									const next = nextRunAt(automation, now, data.timeZone);
									const last = latest.get(automation.id);
									const lastWords =
										last === undefined
											? 'Never run'
											: runStatusWords(last);
									return (
										<Row
											key={automation.id}
											data-terminay-automation-row={automation.id}
											data-enabled={automation.enabled ? 'true' : 'false'}
											mark={
												<Icon
													of={
														automation.trigger.kind === 'event' ? Zap : Clock
													}
												/>
											}
											title={
												<>
													<span data-terminay-automation-name="true">
														{automation.name}
													</span>
													<span
														className="automations-row__trigger"
														data-terminay-automation-trigger="true"
													>
														{describeTrigger(automation.trigger)}
													</span>
												</>
											}
											detail={[
												lastWords,
												automation.enabled && next !== undefined
													? `Next ${formatTime(next, now)}`
													: undefined,
											]
												.filter(Boolean)
												.join(' · ')}
											columns={[
												{
													value:
														last === undefined ? (
															'Never run'
														) : (
															<RunStatus run={last} />
														),
												},
												{
													value:
														automation.enabled && next !== undefined ? (
															<span data-terminay-automation-next-run="true">
																{formatTime(next, now)}
															</span>
														) : (
															'—'
														),
												},
											]}
											grid={LIST_GRID}
											action={
												<Switch
													label={`${automation.name} enabled`}
													checked={automation.enabled}
													onChange={(enabled) =>
														setEnabled(automation, enabled)
													}
													data={{ 'data-terminay-automation-enabled': 'true' }}
												/>
											}
											end="next"
											onPress={() =>
												host.open({
													kind: 'automation',
													serverId,
													automationId: automation.id,
												})
											}
											pressData={{ 'data-terminay-automation-open': 'true' }}
										/>
									);
								})}
							</div>
						</Form>
					</Section>
				)}

				{space === undefined || space.terminals.length === 0 ? null : (
					<section
						aria-label="Automation terminals"
						data-terminay-automation-terminals="true"
					>
						<Section title="Terminals opened by automations">
							<Form card label="Terminals opened by automations">
								{groups.map((group) => (
									<div
										key={group.run?.runId ?? 'unowned'}
										className="automations-group"
										data-terminay-automation-terminal-group={
											group.run?.runId ?? 'other'
										}
									>
										{group.terminals.map((terminal) => (
											<TerminalRow
												key={terminal.panelId}
												terminal={terminal}
												{...(group.run === undefined
													? {}
													: {
															detail: `${automationName(group.run.automationId)} · ${formatPast(group.run.startedAt, now)}`,
														})}
												onOpen={(panelId) =>
													host.open({ kind: 'terminal', serverId, panelId })
												}
											/>
										))}
									</div>
								))}
							</Form>
						</Section>
					</section>
				)}
			</Body>
		</AutomationPage>
	);
}

/** The list's columns after the name: last run, next run. */
const LIST_GRID = 'minmax(0, 200px) minmax(0, 120px)';

/** A run's status in words, where a dot is already beside it. */
function runStatusWords(run: AutomationRunEntry): string {
	const outcome = runStatus(run);
	return outcome.detail === undefined
		? STATUSES[outcome.status]
		: `${STATUSES[outcome.status]}, ${outcome.detail}`;
}

// --- One automation ----------------------------------------------------------

export function AutomationDetailPanel({
	automationId,
	data: shared,
	host,
	serverId,
}: PanelProps & Readonly<{ serverId: string; automationId: string }>) {
	const { now } = shared;
	const binding = useBinding(shared, serverId, host);
	const ready = binding.state === 'ready' ? binding : undefined;
	const { subjects } = useAutomationSpace(ready?.context);
	const { errorBanner, perform } = useActionError();
	const confirm = useConfirm();
	const [choosingSubject, setChoosingSubject] = useState(false);
	const [subjectSessionId, setSubjectSessionId] = useState('');
	/** The open Prune form's days, as typed. */
	const [pruning, setPruning] = useState<string>();

	const automation = ready?.data.automations.find(
		(candidate) => candidate.id === automationId,
	);
	useTabTitle(host, automation?.name);
	useCloseWhenGone(
		host,
		{
			ready: ready !== undefined,
			present: automation !== undefined,
			version: ready?.data.automations,
			...(ready === undefined ? {} : { refresh: ready.data.refresh }),
		},
		'the automation was deleted',
	);

	if (ready === undefined)
		return (
			<BindingPlaceholder binding={binding} host={host} title="Automation" />
		);
	if (automation === undefined)
		return (
			<AutomationPage
				title="Automation"
				{...(host.compact ? { onBack: host.requestClose } : {})}
			>
				<Body>
					<CardNote label="Automation">
						<Placeholder two waitingFor="Loading this automation" />
					</CardNote>
				</Body>
			</AutomationPage>
		);

	const { data } = ready;
	const history = data.runs.filter((run) => run.automationId === automation.id);
	const next = nextRunAt(automation, now, data.timeZone);
	const needsSubject =
		hasTerminalSubject(automation.trigger) &&
		!launchesRunTerminal(automation.action.kind);
	const server = serverNote(shared, serverId);

	const setEnabled = (enabled: boolean) =>
		void perform(async () => {
			await data.client.setEnabled(automation.id, enabled, {
				expectedRevision: data.revision,
			});
			data.refresh();
		});

	const runNow = (sessionId?: string) =>
		perform(async () => {
			const subject =
				sessionId === undefined
					? undefined
					: subjects.find((candidate) => candidate.sessionId === sessionId);
			const run = await data.client.run(
				automation.id,
				subject === undefined
					? undefined
					: {
							serverId,
							projectId: subject.projectId,
							sessionId: subject.sessionId,
						},
			);
			setChoosingSubject(false);
			data.refresh();
			host.open({
				kind: 'run',
				serverId,
				automationId: automation.id,
				runId: run.runId,
			});
		});

	/** Open the Prune form, pre-filled with the days this automation was
	 * last pruned with on any client. */
	const openPrune = () =>
		perform(async () => {
			const snapshot = await data.client.runs(automation.id);
			setPruning(
				String(snapshot.pruneChoice?.olderThanDays ?? DEFAULT_PRUNE_DAYS),
			);
		});

	/**
	 * Deletes at once and offers Undo in the list (rule 32): the server is told
	 * when the toast has gone, so Undo brings the automation back with its
	 * history. The list is brought forward first, because this tab closes.
	 */
	const remove = async () => {
		const scope = automationUndoScope(serverId);
		host.open({ kind: 'list' });
		await undoableRemovals.whenHosted(scope);
		await perform(async () => {
			const outcome = await removeWithUndo(
				{
					scope,
					key: automation.id,
					text: `${automation.name} deleted.`,
					failedTitle: `${automation.name} was not deleted`,
					commit: async () => {
						await data.client.remove(automation.id);
						data.refresh();
					},
				},
				() =>
					confirm({
						title: `Delete ${automation.name}?`,
						body: 'The automation and its run history are removed. Runs already in progress keep going.',
						verb: 'Delete automation',
					}),
			);
			if (outcome !== 'cancelled') host.close();
		});
	};

	const edit = () =>
		host.open({ kind: 'edit', serverId, automationId: automation.id });
	const pruneDaysNow = pruning === undefined ? undefined : pruneDays(pruning);
	const pruneCount =
		pruneDaysNow === undefined
			? 0
			: prunableRuns(history, pruneDaysNow, Math.max(now, Date.now())).length;

	return (
		<AutomationPage
			title={automation.name}
			data={{ 'data-terminay-automation-detail': automation.id }}
			{...(host.compact ? { onBack: host.requestClose } : {})}
			actions={
				<DetailActions
					choosing={choosingSubject}
					onRun={() => {
						if (needsSubject) {
							setChoosingSubject(true);
							setSubjectSessionId(subjects[0]?.sessionId ?? '');
							return;
						}
						void runNow();
					}}
					onEdit={edit}
					onDuplicate={() =>
						host.open({
							kind: 'new',
							serverId,
							form: formFromAutomation(automation, true),
						})
					}
					onDelete={() => void remove()}
					name={automation.name}
				/>
			}
		>
			<Body>
				{staleAutomationsBanner(ready?.data, now)}
				{errorBanner}
				{choosingSubject ? (
					<div data-terminay-automation-subject-chooser>
						<Section title="Run on a terminal">
							<Form card label="Run on a terminal">
								{subjects.length === 0 ? (
									<EmptyState text="This automation acts on a terminal, and none is open. Open a terminal in a project, then run it again." />
								) : (
									<Choice
										label="Run on"
										value={subjectSessionId === '' ? null : subjectSessionId}
										options={subjects.map((subject) => ({
											value: subject.sessionId,
											label: subject.label,
										}))}
										onChange={setSubjectSessionId}
										help="The terminal this automation acts on for this run."
									/>
								)}
								<Actions>
									{subjects.length === 0 ? null : (
										<Button
											kind="primary"
											off={subjectSessionId === ''}
											onClick={() => void runNow(subjectSessionId)}
										>
											Run
										</Button>
									)}
									<Button onClick={() => setChoosingSubject(false)}>
										Cancel
									</Button>
								</Actions>
							</Form>
						</Section>
					</div>
				) : null}
				<Section title="Automation">
					<Form card label="Automation">
						<SwitchRow
							label="Enabled"
							detail={
								automation.enabled
									? 'Runs on its trigger'
									: 'Runs only when you run it'
							}
							checked={automation.enabled}
							onChange={setEnabled}
							data={{ 'data-terminay-automation-detail-enabled': 'true' }}
						/>
						<Row
							title="When"
							mark={
								<Icon
									of={automation.trigger.kind === 'event' ? Zap : Clock}
								/>
							}
							value={describeTrigger(automation.trigger)}
						/>
						<Row
							title="Do"
							mark={<Icon of={Play} />}
							value={ACTION_LABELS[automation.action.kind]}
						/>
						{automation.action.kind === 'runCommand' ||
						automation.action.kind === 'promptAgent' ? (
							<CardPart label="Command" className="automations-output">
								<Code>{automation.action.command}</Code>
							</CardPart>
						) : null}
						{automation.action.kind === 'promptAgent' ? (
							<CardPart label="Prompt" className="automations-prompt">
								<pre data-terminay-automation-prompt="true">
									{automation.action.prompt}
								</pre>
							</CardPart>
						) : null}
						{automation.enabled && next !== undefined ? (
							<Row title="Next run" value={formatTime(next, now)} />
						) : null}
						{server === undefined ? null : (
							<Row title="Server" value={server} />
						)}
					</Form>
				</Section>
				{pruning === undefined ? null : (
					// biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own frame around the card.
					<div
						role="group"
						aria-label="Prune runs"
						data-terminay-automation-prune-form="true"
					>
						<Section title="Prune runs">
							<Form card label="Prune runs">
								<Field
									label="Remove finished runs older than (days)"
									type="number"
									min={0}
									max={3650}
									value={pruning}
									onChange={setPruning}
									data={{ 'data-terminay-automation-prune-days': 'true' }}
									help={
										<span data-terminay-automation-prune-count={pruneCount}>
											{pruneDaysNow === undefined
												? 'Enter a whole number of days; 0 removes every finished run.'
												: pruneCount === 0
													? 'No finished runs are that old.'
													: `${pruneCount} ${pruneCount === 1 ? 'run' : 'runs'} will be removed.`}
										</span>
									}
								/>
								<Actions>
									<Button
										kind="danger"
										off={pruneDaysNow === undefined || pruneCount === 0}
										data-terminay-automation-confirm-prune="true"
										onClick={() =>
											pruneDaysNow === undefined
												? undefined
												: void perform(async () => {
														await data.client.pruneRuns(
															automation.id,
															pruneDaysNow,
														);
														setPruning(undefined);
														data.refresh();
													})
										}
									>
										Prune
									</Button>
									<Button onClick={() => setPruning(undefined)}>Cancel</Button>
								</Actions>
							</Form>
						</Section>
					</div>
				)}
				<Section title="Runs">
					<Form card label="Runs">
						{history.length === 0 ? (
							<EmptyState text="No runs yet. Run now starts one." />
						) : (
							<div data-terminay-automation-runs="true">
								{history.map((run) => (
									<Row
										key={run.runId}
										data-terminay-automation-run={run.runId}
										mark={<StatusDot status={runStatus(run).status} />}
										title={formatPast(run.startedAt, now)}
										detail={
											<>
												<span
													data-terminay-automation-outcome={
														run.outcome ?? run.status
													}
												>
													{runStatusWords(run)}
												</span>
												{` · ${describeStartedBy(run)}`}
												{run.durationMs === undefined
													? ''
													: ` · ${formatDuration(run.durationMs)}`}
											</>
										}
										action={
											run.status === 'running' ? undefined : (
												<Button
													kind="quiet"
													aria-label={`Delete the run from ${formatFull(run.startedAt)}`}
													data-terminay-automation-delete-run={run.runId}
													onClick={() =>
														void perform(async () => {
															await data.client.removeRun(run.runId);
															data.refresh();
														})
													}
												>
													Delete
												</Button>
											)
										}
										end="next"
										onPress={() =>
											host.open({
												kind: 'run',
												serverId,
												automationId: automation.id,
												runId: run.runId,
											})
										}
									/>
								))}
							</div>
						)}
						{history.length === 0 ? null : (
							<Actions>
								<Button
									data-terminay-automation-prune="true"
									onClick={() => void openPrune()}
								>
									Prune…
								</Button>
							</Actions>
						)}
					</Form>
				</Section>
			</Body>
		</AutomationPage>
	);
}

/**
 * An automation's actions. From 600px Run now and Edit have words and the rest
 * is under More; below it Edit joins them there.
 */
function DetailActions({
	choosing,
	name,
	onDelete,
	onDuplicate,
	onEdit,
	onRun,
}: Readonly<{
	name: string;
	/** A subject terminal is being chosen, so Run now is not the next step. */
	choosing: boolean;
	onRun: () => void;
	onEdit: () => void;
	onDuplicate: () => void;
	onDelete: () => void;
}>) {
	const wide = usePageWide();
	const more: MenuItem[] = [
		...(wide
			? []
			: [
					{
						id: 'edit',
						label: 'Edit',
						onSelect: onEdit,
						data: { 'data-terminay-automation-edit': 'true' },
					} satisfies MenuItem,
				]),
		{ id: 'duplicate', label: 'Duplicate', onSelect: onDuplicate },
		{
			id: 'delete',
			label: 'Delete automation',
			danger: true,
			onSelect: onDelete,
			data: { 'data-terminay-automation-delete': 'true' },
		},
	];
	return (
		<>
			<Button
				kind={choosing ? 'outlined' : 'primary'}
				icon={Play}
				data-terminay-automation-run-now="true"
				onClick={onRun}
			>
				Run now
			</Button>
			{wide ? (
				<Button data-terminay-automation-edit="true" onClick={onEdit}>
					Edit
				</Button>
			) : null}
			<MenuButton
				icon="more"
				label={`More for ${name}`}
				items={more}
				data={{ 'data-terminay-automation-more': 'true' }}
			/>
		</>
	);
}

function describeStartedBy(run: AutomationRunEntry): string {
	return run.startedBy === 'user'
		? 'Run by you'
		: run.startedBy === 'mcp'
			? 'Run by an agent'
			: 'Triggered';
}

// --- One run -----------------------------------------------------------------

export function AutomationRunPanel({
	automationId,
	data: shared,
	host,
	runId,
	serverId,
}: PanelProps &
	Readonly<{ serverId: string; automationId: string; runId: string }>) {
	const { now } = shared;
	const binding = useBinding(shared, serverId, host);
	// Runs not yet read are unknown, not empty: until a runs read answers, the
	// tab waits rather than judging its run removed.
	const ready =
		binding.state === 'ready' && binding.data.runsLoaded ? binding : undefined;
	const { space } = useAutomationSpace(ready?.context);
	const { errorBanner, perform } = useActionError();

	const automation = (
		binding.state === 'ready' ? binding.data : undefined
	)?.automations.find((candidate) => candidate.id === automationId);
	const run = ready?.data.runs.find((candidate) => candidate.runId === runId);
	const terminals = useMemo(
		() =>
			groupSpaceTerminals(space?.terminals ?? [], ready?.data.runs ?? []).find(
				(group) => group.run?.runId === runId,
			)?.terminals ?? [],
		[ready?.data.runs, runId, space?.terminals],
	);
	const name = automation?.name ?? 'Deleted automation';
	useTabTitle(
		host,
		run === undefined ? undefined : `${name} · ${formatPast(run.startedAt, now)}`,
	);
	useCloseWhenGone(
		host,
		{
			ready: ready !== undefined,
			present: run !== undefined,
			version: ready?.data.runs,
			...(ready === undefined ? {} : { refresh: ready.data.refresh }),
		},
		'the run was removed',
	);

	if (binding.state !== 'ready')
		return <BindingPlaceholder binding={binding} host={host} title="Run" />;
	if (ready === undefined || run === undefined) {
		const runsError = ready === undefined ? binding.data.runsError : undefined;
		return (
			<AutomationPage
				title={name}
				{...(host.compact ? { onBack: host.requestClose } : {})}
			>
				<Body>
					{runsError === undefined ? (
						<CardNote label="Run">
							<Placeholder two waitingFor="Loading this run" />
						</CardNote>
					) : (
						<Banner
							role="alert"
							title="This server’s runs could not be read"
							detail={runsError}
							action={{ label: 'Try again', onPress: binding.data.refresh }}
						/>
					)}
				</Body>
			</AutomationPage>
		);
	}

	const server = serverNote(shared, serverId);
	return (
		<AutomationPage
			title={name}
			note={`Run · ${formatPast(run.startedAt, now)}`}
			data={{ 'data-terminay-automation-run-page': run.runId }}
			{...(host.compact ? { onBack: host.requestClose } : {})}
			actions={
				automation === undefined ? undefined : (
					<Button
						data-terminay-automation-run-open-automation="true"
						onClick={() =>
							host.open({ kind: 'automation', serverId, automationId })
						}
					>
						Open automation
					</Button>
				)
			}
		>
			<Body>
				{staleAutomationsBanner(ready?.data, now)}
				{errorBanner}
				<RunDetail
					run={run}
					terminals={terminals}
					{...(server === undefined ? {} : { server })}
					onOpenTerminal={(panelId) =>
						host.open({ kind: 'terminal', serverId, panelId })
					}
					onStop={(stopped) =>
						void perform(() => ready.data.client.stop(stopped))
					}
					{...(ready.context === undefined ? {} : { context: ready.context })}
				/>
			</Body>
		</AutomationPage>
	);
}

// --- The editor --------------------------------------------------------------

export function AutomationEditorPanel({
	automationId,
	data: shared,
	host,
	initialForm,
	serverId,
}: PanelProps &
	Readonly<{
		serverId: string;
		/** The automation being edited; absent for a new one. */
		automationId?: string;
		/** What a new automation starts from: blank, a copy, or a starting point. */
		initialForm?: Partial<AutomationForm>;
	}>) {
	const { now } = shared;
	const binding = useBinding(shared, serverId, host);
	const ready = binding.state === 'ready' ? binding : undefined;
	const automation =
		automationId === undefined
			? undefined
			: ready?.data.automations.find(
					(candidate) => candidate.id === automationId,
				);
	// What the editor opened with is fixed the first time it can be known, so
	// a newer copy of the automation never replaces what is being typed. Saving
	// is checked against the same reading.
	const [opened, setOpened] = useState<
		Readonly<{ form: AutomationForm; from?: AutomationOpened }> | undefined
	>(() =>
		automationId === undefined
			? { form: { ...emptyAutomationForm(), ...initialForm } }
			: undefined,
	);
	const revision = ready?.data.revision;
	useEffect(() => {
		if (
			opened === undefined &&
			automation !== undefined &&
			revision !== undefined
		)
			setOpened({
				form: formFromAutomation(automation),
				from: { automation, revision },
			});
	}, [automation, opened, revision]);
	useCloseWhenGone(
		host,
		{
			ready: ready !== undefined,
			present: automationId === undefined || automation !== undefined,
			version: ready?.data.automations,
			...(ready === undefined ? {} : { refresh: ready.data.refresh }),
		},
		'the automation was deleted',
	);
	const fallbackTitle =
		automationId === undefined ? 'New automation' : 'Edit automation';
	const [title, setTitle] = useState<string>();
	useTabTitle(host, title);
	const hostRef = useRef(host);
	hostRef.current = host;
	const handleChange = useCallback(
		(form: AutomationForm, dirty: boolean) => {
			const name = form.name.trim();
			setTitle(
				automationId === undefined
					? name || 'New automation'
					: `Edit ${name || 'automation'}`,
			);
			hostRef.current.setDirty(dirty);
		},
		[automationId],
	);
	useEffect(() => () => hostRef.current.setDirty(false), []);

	if (ready === undefined)
		return (
			<BindingPlaceholder binding={binding} host={host} title={fallbackTitle} />
		);
	if (opened === undefined) return null;

	const { data } = ready;
	const save = async (draft: AutomationDraft) => {
		const before = new Set(data.automations.map((existing) => existing.id));
		let state: Awaited<ReturnType<typeof saveAutomation>>;
		try {
			state = await saveAutomation(data.client, draft, opened.from);
		} catch (cause) {
			// The refusal may be news the list has not heard yet.
			data.refresh();
			throw cause;
		}
		const saved =
			draft.id === undefined
				? // The server appends, and others may have added some unheard of.
					state.automations.filter((candidate) => !before.has(candidate.id)).at(-1)
				: state.automations.find((candidate) => candidate.id === draft.id);
		data.refresh();
		host.setDirty(false);
		host.open(
			saved === undefined
				? { kind: 'list' }
				: { kind: 'automation', serverId, automationId: saved.id },
		);
		host.close();
	};

	const owner = serverNote(shared, serverId);
	return (
		<AutomationPage
			title={title ?? fallbackTitle}
			{...(owner === undefined ? {} : { note: owner })}
			{...(host.compact ? { onBack: host.requestClose } : {})}
			fixed
		>
			<AutomationEditor
				// A newer copy is a new form.
				key={opened.from?.revision ?? 'new'}
				initial={opened.form}
				onLoadNewer={(refused) => {
					// The list may have moved on while the notice was up.
					const current =
						automation !== undefined && data.revision > refused.revision
							? { automation, revision: data.revision }
							: refused;
					setOpened({
						form: formFromAutomation(current.automation),
						from: current,
					});
					data.refresh();
				}}
				now={now}
				{...(data.timeZone === undefined ? {} : { timeZone: data.timeZone })}
				onCancel={host.requestClose}
				onChange={handleChange}
				onSave={save}
				{...(ready.context?.applicationClient === undefined
					? {}
					: { applicationClient: ready.context.applicationClient })}
			/>
		</AutomationPage>
	);
}

// --- One automation space terminal -------------------------------------------

export function AutomationTerminalPanel({
	data: shared,
	host,
	panelId,
	serverId,
}: PanelProps & Readonly<{ serverId: string; panelId: string }>) {
	const { now } = shared;
	const binding = useBinding(shared, serverId, host);
	const ready = binding.state === 'ready' ? binding : undefined;
	const { loaded, space } = useAutomationSpace(ready?.context);
	const { errorBanner, perform } = useActionError();
	const terminal = space?.terminals.find(
		(candidate) => candidate.panelId === panelId,
	);
	useTabTitle(host, terminal?.title);
	// The workspace snapshot is always current, so a terminal missing from it
	// is gone.
	const closeTabRef = useRef(host.close);
	closeTabRef.current = host.close;
	const terminalGone = ready !== undefined && loaded && terminal === undefined;
	useEffect(() => {
		if (terminalGone) closeTabRef.current('the terminal was closed');
	}, [terminalGone]);
	const group = useMemo(
		() =>
			groupSpaceTerminals(space?.terminals ?? [], ready?.data.runs ?? []).find(
				(candidate) =>
					candidate.terminals.some((item) => item.panelId === panelId),
			),
		[panelId, ready?.data.runs, space?.terminals],
	);
	// One terminal per tab: the inner host shows this terminal and no other.
	const shown = useMemo(
		() => (terminal === undefined ? [] : [terminal]),
		[terminal],
	);

	if (ready === undefined)
		return (
			<BindingPlaceholder
				binding={binding}
				host={host}
				title="Automation terminal"
			/>
		);
	if (
		terminal === undefined ||
		space === undefined ||
		ready.context === undefined
	)
		return null;

	const { context } = ready;
	// Closing the terminal is its own action; closing its tab only closes the
	// view of it.
	const closeTerminal = (target: string) =>
		void perform(async () => {
			await context.workspaceSnapshotStore?.closePanel(target);
		});
	const automationName =
		group?.run === undefined
			? undefined
			: (ready.data.automations.find(
					(candidate) => candidate.id === group.run?.automationId,
				)?.name ?? 'Deleted automation');

	return (
		<AutomationPage
			title={terminal.title}
			note={
				group?.run === undefined
					? 'Automation terminal'
					: `${automationName} · ${formatPast(group.run.startedAt, now)}`
			}
			data={{ 'data-terminay-automation-terminal-page': terminal.sessionId }}
			{...(host.compact ? { onBack: host.requestClose } : {})}
			fixed
			actions={
				<Button
					aria-label={`Close ${terminal.title}`}
					onClick={() => closeTerminal(terminal.panelId)}
				>
					Close terminal
				</Button>
			}
		>
			{errorBanner}
			<div className="automations-terminal-page">
				{terminal.status === 'running' ? (
					<AutomationTerminalView
						context={context}
						serverId={serverId}
						projectId={space.projectId}
						projectRoot={space.root}
						terminals={shown}
						selectedPanelId={terminal.panelId}
						onSelect={() => undefined}
						onClose={closeTerminal}
					/>
				) : (
					<ExitedAutomationTerminalView
						key={terminal.panelId}
						context={context}
						serverId={serverId}
						projectId={space.projectId}
						terminal={terminal}
						onClose={closeTerminal}
					/>
				)}
			</div>
		</AutomationPage>
	);
}
