import type { TerminalClientIdentity } from '@terminay/client-core';
import { IDockviewPanelHeaderProps } from 'dockview-react';
import {
	AlertCircle,
	CheckCircle2,
	ChevronDown,
	ChevronRight,
	Circle,
	ExternalLink,
	FileEdit,
	FolderInput,
	FolderSync,
	LoaderCircle,
	Settings,
	Sparkles,
	SquarePlus,
	Trash2,
	XCircle,
} from 'lucide-react';
import {
	CSSProperties,
	MouseEvent,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { AgentState } from '../types/agentStatus';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { DockTabChrome } from './DockTabChrome';
import { TerminalPanelClientContext } from './TerminalPanel';
import { useTerminalMcpApprovals } from '../workspace/mcpApprovals/useServerMcpApprovals';
import { TerminalAppWindowBadge } from '../workspace/appWindows/AppWindowBadge';
import { TerminalWorkflowBadge } from '../workspace/workflows/WorkflowTabBadge';
import { trackedTerminalTabAgentState, visibleTerminalTabAgentState } from './terminalTabAgentPresentation';

export type TerminalTabMacroRunStep = {
	id: string;
	status: 'pending' | 'running' | 'completed' | 'canceled' | 'failed';
	title: string;
};

export type TerminalTabMacroRun = {
	id: string;
	startedAt: number;
	status: 'running' | 'canceling' | 'completed' | 'canceled' | 'failed';
	steps: TerminalTabMacroRunStep[];
	title: string;
};

export type TerminalActivityState =
	| 'viewed'
	| 'recent'
	| 'unviewed'
	| 'attention'
	/** The server cannot currently tell. Neutral: neither working nor finished. */
	| 'unknown';

export type TerminalContextSnapshot = {
	recentOutput: string;
};

export type TerminalContextReader = () => TerminalContextSnapshot;

export type TerminalTabMoveProject = {
	emoji: string;
	id: string;
	title: string;
};

/** Another folder of the terminal's own project it can be moved to. */
export type TerminalTabMoveFolder = {
	id: string;
	name: string;
};

export type TerminalPanelParams = {
	sessionId: string;
	terminalHydrationStatus?: 'loading' | 'ready' | 'failed';
	terminalSessionStatus?: 'running' | 'exited' | 'interrupted';
	cwd?: string;
	/** Optional server-owned stream used by the incremental panel migration. */
	terminalPanelClient?: import('@terminay/client-core').TerminayTerminalPanelClient;
	terminalClientIdentity?: Pick<
		TerminalClientIdentity,
		'serverId' | 'projectId'
	>;
	terminalClientId?: string;
	terminalClientMode?: 'attach' | 'resume';
	terminalClientFromPosition?: number;
	activityIndicatorsEnabled?: boolean;
	showActiveTabActivityIndicator?: boolean;
	showFinishedTabActivityIndicator?: boolean;
	recordingError?: string | null;
	recordingId?: string | null;
	recordingStatus?: 'failed' | 'idle' | 'recording';
	terminalActivityState?: TerminalActivityState;
	agentState?: AgentState;
	agentNeedsAttention?: boolean;
	agentUnread?: boolean;
	color?: string;
	emoji?: string;
	inheritsProjectColor?: boolean;
	isFocused?: boolean;
	onCancelMacroRun?: (runId: string) => void;
	onClearFinishedMacroRuns?: () => void;
	onClearMacroRun?: (runId: string) => void;
	macroRuns?: TerminalTabMacroRun[];
	onMoveToProject?: (projectId: string) => void;
	/** Move this terminal to another folder of its project. */
	onMoveToFolder?: (folderId: string) => void;
	foldersForMove?: TerminalTabMoveFolder[];
	onRevealRecording?: (recordingId: string) => void;
	onStartRecording?: () => void;
	onStopRecording?: () => void;
	registerTerminalContextReader?: (
		sessionId: string,
		reader: TerminalContextReader,
	) => () => void;
	onUpdateNote?: (note: string | undefined) => void;
	projectsForMove?: TerminalTabMoveProject[];
	projectColor?: string;
	terminalNote?: string;
	titleUpdateNonce?: number;
	/** A title is being generated here; shown in place of the title, which
	 * stays the server's until the result is applied. */
	aiTitlePending?: boolean;
};

const DEFAULT_TERMINAL_TAB_COLOR = '#0a0a0a';

export function TerminalTab(
	props: IDockviewPanelHeaderProps<TerminalPanelParams>,
) {
	// The tab follows its own title. A terminal's title changes as often as
	// its program rewrites it, and nothing around the tab is rendered for
	// that, so the tab cannot wait for a render from above to show it.
	const [title, setTitle] = useState(props.api.title);
	useEffect(() => {
		setTitle(props.api.title);
		const subscription = props.api.onDidTitleChange((event) =>
			setTitle(event.title),
		);
		return () => subscription.dispose();
	}, [props.api]);
	const params = props.params;
	const {
		color,
		emoji,
		macroRuns = [],
		onCancelMacroRun,
		onClearFinishedMacroRuns,
		onClearMacroRun,
	} = params || {};
	const recordingStatus = params?.recordingStatus ?? 'idle';
	const isHydrating =
		params?.terminalHydrationStatus !== 'ready' &&
		params?.terminalHydrationStatus !== 'failed';
	const terminalActivityState = params?.terminalActivityState ?? 'viewed';
	// An untracked tab shows none of its activity, its agent's state included.
	const isUntracked = params?.activityIndicatorsEnabled === false;
	const trackedAgentState = trackedTerminalTabAgentState(params);
	const displayedActivityState =
		isUntracked ||
		((terminalActivityState === 'recent' ||
			terminalActivityState === 'unknown') &&
			params?.showActiveTabActivityIndicator !== true) ||
		(terminalActivityState === 'unviewed' &&
			params?.showFinishedTabActivityIndicator === false)
			? 'viewed'
			: terminalActivityState;
	const fallbackAgentState: AgentState | undefined =
		displayedActivityState === 'recent'
			? 'working'
			: displayedActivityState === 'unviewed'
				? 'done'
				: displayedActivityState === 'attention'
					? 'blocked'
					: displayedActivityState === 'unknown'
						? 'idle'
						: undefined;
	// A pending MCP approval always asks for the user, whatever else the tab shows.
	const terminalClientContext = useContext(TerminalPanelClientContext);
	const pendingMcpApproval =
		useTerminalMcpApprovals(terminalClientContext?.serverId, params?.sessionId) !==
		undefined;
	const displayedAgentState =
		pendingMcpApproval
			? 'blocked'
			: trackedAgentState !== undefined
			? visibleTerminalTabAgentState(
					trackedAgentState,
					params?.agentUnread === true,
					params,
				)
			: fallbackAgentState;
	const displayedAgentNeedsAttention =
		pendingMcpApproval ||
		(trackedAgentState !== undefined
			? params?.agentNeedsAttention === true &&
				params?.agentUnread === true &&
				displayedAgentState !== undefined
			: displayedActivityState === 'attention');
	const displayedAgentStatusLabel = pendingMcpApproval
		? 'Waiting for your approval'
		: trackedAgentState !== undefined || displayedAgentState === undefined
			? undefined
			: displayedActivityState === 'attention'
				? 'Terminal needs attention'
				: displayedActivityState === 'recent'
					? 'Terminal active'
					: displayedActivityState === 'unknown'
						? 'Terminal activity unknown'
					: 'Terminal finished';
	const isFocused = params?.isFocused === true;
	const hasCustomColor =
		typeof color === 'string' && color !== DEFAULT_TERMINAL_TAB_COLOR;
	const [isMacroMenuOpen, setIsMacroMenuOpen] = useState(false);
	const [contextMenuPosition, setContextMenuPosition] = useState<{
		left: number;
		top: number;
	} | null>(null);
	const [moveMenuPosition, setMoveMenuPosition] = useState<{
		left: number;
		top: number;
	} | null>(null);
	const [folderMenuPosition, setFolderMenuPosition] = useState<{
		left: number;
		top: number;
	} | null>(null);
	const [popoverPosition, setPopoverPosition] = useState<{
		left: number;
		top: number;
	} | null>(null);
	const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>(
		{},
	);
	const macroMenuRef = useRef<HTMLDivElement | null>(null);
	const macroTriggerRef = useRef<HTMLButtonElement | null>(null);
	const macroPopoverRef = useRef<HTMLDivElement | null>(null);
	const contextMenuTargetRef = useRef<HTMLElement | null>(null);
	const activeMacroCount = macroRuns.filter(
		(run) => run.status === 'running' || run.status === 'canceling',
	).length;
	const finishedMacroCount = macroRuns.filter(
		(run) => run.status !== 'running' && run.status !== 'canceling',
	).length;
	const hasMacroHistory = macroRuns.length > 0;

	const style = useMemo(() => {
		return {
			'--tab-color': color || '#717b85',
		} as CSSProperties;
	}, [color]);

	useEffect(() => {
		if (!hasMacroHistory) {
			setIsMacroMenuOpen(false);
		}
	}, [hasMacroHistory]);

	useEffect(() => {
		const nextExpanded: Record<string, boolean> = {};

		for (const run of macroRuns) {
			if (run.status === 'running' || run.status === 'canceling') {
				nextExpanded[run.id] = true;
			}
		}

		setExpandedRunIds((current) => ({
			...current,
			...nextExpanded,
		}));
	}, [macroRuns]);

	useEffect(() => {
		if (!isMacroMenuOpen) {
			return;
		}

		let ownerWindow: Window;
		try {
			ownerWindow = props.api.getWindow();
		} catch {
			ownerWindow = window;
		}

		const updatePosition = () => {
			const trigger = macroTriggerRef.current;
			if (!trigger) {
				return;
			}

			const rect = trigger.getBoundingClientRect();
			const popoverWidth = 320;
			const margin = 8;
			const left = Math.min(
				Math.max(margin, rect.right - popoverWidth),
				Math.max(margin, ownerWindow.innerWidth - popoverWidth - margin),
			);
			const top = rect.bottom + 8;

			setPopoverPosition({ left, top });
		};

		updatePosition();

		const onPointerDown = (event: PointerEvent) => {
			const target = event.target as Node;
			const container = macroMenuRef.current;
			const popover = macroPopoverRef.current;
			if (container?.contains(target) || popover?.contains(target)) {
				return;
			}

			setIsMacroMenuOpen(false);
		};

		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setIsMacroMenuOpen(false);
			}
		};

		ownerWindow.addEventListener('pointerdown', onPointerDown);
		ownerWindow.addEventListener('keydown', onKeyDown);
		ownerWindow.addEventListener('resize', updatePosition);
		ownerWindow.addEventListener('scroll', updatePosition, true);

		return () => {
			ownerWindow.removeEventListener('pointerdown', onPointerDown);
			ownerWindow.removeEventListener('keydown', onKeyDown);
			ownerWindow.removeEventListener('resize', updatePosition);
			ownerWindow.removeEventListener('scroll', updatePosition, true);
		};
	}, [isMacroMenuOpen, props.api]);

	const onClose = (event: MouseEvent) => {
		event.stopPropagation();
		requestClose();
	};

	const requestClose = () => {
		window.dispatchEvent(
			new CustomEvent('terminay-request-close-terminal', {
				detail: { panelId: props.api.id, sessionId: params?.sessionId },
			}),
		);
	};

	const onClick = () => {
		const sessionId = params?.sessionId;
		if (!sessionId) {
			return;
		}

		window.dispatchEvent(
			new CustomEvent('terminay-terminal-user-input', {
				detail: { sessionId },
			}),
		);
	};

	const dispatchEditTerminalEvent = (target: HTMLElement) => {
		const customEvent = new CustomEvent('terminay-edit-terminal', {
			bubbles: true,
			detail: { panelId: props.api.id },
		});
		target.dispatchEvent(customEvent);
	};

	const dispatchGenerateTitleEvent = (target: HTMLElement) => {
		const customEvent = new CustomEvent('terminay-generate-tab-title', {
			bubbles: true,
			detail: { panelId: props.api.id },
		});
		target.dispatchEvent(customEvent);
	};

	const dispatchNewTerminalWithProfileEvent = (target: HTMLElement) => {
		target.dispatchEvent(
			new CustomEvent('terminay-new-terminal-with-profile', { bubbles: true }),
		);
	};

	const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
		event.preventDefault();
		event.stopPropagation();
		dispatchEditTerminalEvent(event.currentTarget);
	};

	const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
		event.preventDefault();
		event.stopPropagation();
		setIsMacroMenuOpen(false);
		setMoveMenuPosition(null);
		contextMenuTargetRef.current = event.currentTarget;
		setContextMenuPosition({ left: event.clientX, top: event.clientY });
	};

	const dispatchFocusNoteEvent = () => {
		const sessionId = params?.sessionId;
		if (!sessionId) {
			return;
		}

		let ownerWindow: Window;
		try {
			ownerWindow = props.api.getWindow();
		} catch {
			ownerWindow = window;
		}

		ownerWindow.requestAnimationFrame(() => {
			ownerWindow.dispatchEvent(
				new CustomEvent('terminay-focus-terminal-note', {
					detail: { sessionId },
				}),
			);
		});
	};

	const onToggleMacroMenu = (event: MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
		setIsMacroMenuOpen((current) => !current);
	};

	const toggleRunExpanded = (runId: string) => {
		setExpandedRunIds((current) => ({
			...current,
			[runId]: !current[runId],
		}));
	};

	const sortedRuns = useMemo(() => {
		return [...macroRuns].sort((a, b) => {
			const aIsActive = a.status === 'running' || a.status === 'canceling';
			const bIsActive = b.status === 'running' || b.status === 'canceling';
			if (aIsActive !== bIsActive) {
				return aIsActive ? -1 : 1;
			}

			return b.startedAt - a.startedAt;
		});
	}, [macroRuns]);

	const moveProjects = params?.projectsForMove ?? [];
	const moveFolders = params?.foldersForMove ?? [];
	const hasTerminalNote = typeof params?.terminalNote === 'string';
	const recordingId = params?.recordingId;
	const contextMenuItems: ContextMenuItem[] = [
		{
			label: 'New Terminal with Profile…',
			icon: <SquarePlus size={14} />,
			onClick: () =>
				dispatchNewTerminalWithProfileEvent(
					contextMenuTargetRef.current ?? document.body,
				),
		},
		{
			label: 'Close',
			icon: <XCircle size={14} />,
			danger: true,
			onClick: requestClose,
		},
		{
			label: 'Open Settings',
			icon: <Settings size={14} />,
			onClick: () => {
				dispatchEditTerminalEvent(
					contextMenuTargetRef.current ?? document.body,
				);
			},
		},
		{
			label: 'Set tab title with AI',
			icon: <Sparkles size={14} />,
			onClick: () => {
				dispatchGenerateTitleEvent(
					contextMenuTargetRef.current ?? document.body,
				);
			},
		},
		{
			label:
				recordingStatus === 'recording' ? 'Stop Recording' : 'Start Recording',
			icon:
				recordingStatus === 'recording' ? (
					<XCircle size={14} />
				) : (
					<Circle size={14} />
				),
			disabled: recordingStatus === 'failed',
			onClick: () => {
				if (recordingStatus === 'recording') {
					params?.onStopRecording?.();
					return;
				}

				params?.onStartRecording?.();
			},
		},
		...(recordingId
			? [
					{
						label:
							recordingStatus === 'recording'
								? 'Reveal Current Recording'
								: 'Reveal Last Recording',
						icon: <ExternalLink size={14} />,
						onClick: () => params?.onRevealRecording?.(recordingId),
					},
				]
			: []),
		{
			label: hasTerminalNote ? 'Remove Note' : 'Add Note',
			icon: <FileEdit size={14} />,
			onClick: () => {
				if (hasTerminalNote) {
					params?.onUpdateNote?.(undefined);
					return;
				}

				params?.onUpdateNote?.('');
				dispatchFocusNoteEvent();
			},
		},
		{
			separator: true,
			label: '',
			onClick: () => {},
			key: 'move-separator',
		},
		// Offered only where the project has another folder to move to.
		...(moveFolders.length === 0
			? []
			: [
					{
						label: 'Move to folder',
						icon: <FolderInput size={14} />,
						onClick: () => {
							if (!contextMenuPosition) {
								return;
							}

							setFolderMenuPosition({
								left: contextMenuPosition.left + 16,
								top: contextMenuPosition.top + 16,
							});
						},
					},
				]),
		{
			label: 'Move to project',
			icon: <FolderSync size={14} />,
			disabled: moveProjects.length === 0,
			onClick: () => {
				if (!contextMenuPosition) {
					return;
				}

				setMoveMenuPosition({
					left: contextMenuPosition.left + 16,
					top: contextMenuPosition.top + 16,
				});
			},
		},
	];

	const moveMenuItems: ContextMenuItem[] = moveProjects.map((project) => ({
		key: project.id,
		label: `${project.emoji ? `${project.emoji} ` : ''}${project.title}`,
		onClick: () => {
			params?.onMoveToProject?.(project.id);
			setMoveMenuPosition(null);
			setContextMenuPosition(null);
		},
	}));

	const folderMenuItems: ContextMenuItem[] = moveFolders.map((folder) => ({
		key: folder.id,
		label: folder.name,
		onClick: () => {
			params?.onMoveToFolder?.(folder.id);
			setFolderMenuPosition(null);
			setContextMenuPosition(null);
		},
	}));

	let portalRoot: HTMLElement | null = null;
	try {
		portalRoot = props.api.getWindow().document.body;
	} catch {
		portalRoot = document.body;
	}

	const renderStepIcon = (status: TerminalTabMacroRunStep['status']) => {
		switch (status) {
			case 'completed':
				return (
					<CheckCircle2
						className="terminal-tab-macro-step__icon terminal-tab-macro-step__icon--completed"
						aria-hidden="true"
					/>
				);
			case 'running':
				return (
					<LoaderCircle
						className="terminal-tab-macro-step__icon terminal-tab-macro-step__icon--running"
						aria-hidden="true"
					/>
				);
			case 'failed':
				return (
					<AlertCircle
						className="terminal-tab-macro-step__icon terminal-tab-macro-step__icon--failed"
						aria-hidden="true"
					/>
				);
			case 'canceled':
				return (
					<XCircle
						className="terminal-tab-macro-step__icon terminal-tab-macro-step__icon--canceled"
						aria-hidden="true"
					/>
				);
			case 'pending':
				return (
					<Circle
						className="terminal-tab-macro-step__icon terminal-tab-macro-step__icon--pending"
						aria-hidden="true"
					/>
				);
		}
	};

	const macroTrigger = hasMacroHistory ? (
		<div
			ref={macroMenuRef}
			className={`terminal-tab-macro-menu${isMacroMenuOpen ? ' terminal-tab-macro-menu--open' : ''}`}
			onClick={(event) => event.stopPropagation()}
			onPointerDown={(event) => event.stopPropagation()}
			onDoubleClick={(event) => event.stopPropagation()}
		>
			<button
				ref={macroTriggerRef}
				type="button"
				className="terminal-tab-macro-trigger"
				onClick={onToggleMacroMenu}
				aria-label={`Show macro queue (${macroRuns.length})`}
				aria-haspopup="menu"
				aria-expanded={isMacroMenuOpen}
				title={
					activeMacroCount > 0
						? `${activeMacroCount} running macro${activeMacroCount === 1 ? '' : 's'}`
						: `${macroRuns.length} recent macro run${macroRuns.length === 1 ? '' : 's'}`
				}
			>
				<span
					className={`terminal-tab-macro-spinner${activeMacroCount === 0 ? ' terminal-tab-macro-spinner--idle' : ''}${macroRuns.some((run) => run.status === 'canceling') ? ' terminal-tab-macro-spinner--canceling' : ''}`}
					aria-hidden="true"
				/>
				<span className="terminal-tab-macro-count">{activeMacroCount}</span>
			</button>
		</div>
	) : null;
	const recordingIndicator =
		recordingStatus === 'idle' ? null : (
			<span
				className={`terminal-tab-recording-indicator terminal-tab-recording-indicator--${recordingStatus}`}
				title={
					recordingStatus === 'recording'
						? 'Recording terminal session'
						: (params?.recordingError ?? 'Recording failed')
				}
				role="img"
				aria-label={
					recordingStatus === 'recording'
						? 'Recording terminal session'
						: 'Recording failed'
				}
			/>
		);

	return (
		<>
			<DockTabChrome
				title={params?.aiTitlePending ? 'Generating...' : title}
				panelId={props.api.id}
				isActive={isFocused}
				hasCustomColor={hasCustomColor}
				activityState={displayedActivityState}
				agentState={displayedAgentState}
				agentNeedsAttention={displayedAgentNeedsAttention}
				activityUnknown={
					!pendingMcpApproval &&
					trackedAgentState === undefined &&
					displayedActivityState === 'unknown'
				}
				agentStatusLabel={displayedAgentStatusLabel}
				style={style}
				onClick={onClick}
				onDoubleClick={onDoubleClick}
				onContextMenu={onContextMenu}
				closeAriaLabel="Close terminal"
				onClose={onClose}
				leading={
					isHydrating ? (
						<LoaderCircle
							className="terminal-tab-loading-icon"
							aria-label="Loading terminal"
						/>
					) : emoji ? (
						<span className="terminal-tab-emoji">{emoji}</span>
					) : null
				}
				afterTitle={
					<>
						<TerminalAppWindowBadge
							serverId={terminalClientContext?.serverId}
							sessionId={params?.sessionId}
						/>
						{recordingIndicator}
						{macroTrigger}
						{/* Last, so the dial sits just before the close button. */}
						<TerminalWorkflowBadge
							serverId={terminalClientContext?.serverId}
							sessionId={params?.sessionId}
						/>
					</>
				}
			/>
			{contextMenuPosition ? (
				<ContextMenu
					x={contextMenuPosition.left}
					y={contextMenuPosition.top}
					items={contextMenuItems}
					onClose={() => setContextMenuPosition(null)}
					portalContainer={portalRoot ?? undefined}
				/>
			) : null}
			{moveMenuPosition ? (
				<ContextMenu
					x={moveMenuPosition.left}
					y={moveMenuPosition.top}
					items={moveMenuItems}
					onClose={() => setMoveMenuPosition(null)}
					portalContainer={portalRoot ?? undefined}
				/>
			) : null}
			{folderMenuPosition ? (
				<ContextMenu
					x={folderMenuPosition.left}
					y={folderMenuPosition.top}
					items={folderMenuItems}
					onClose={() => setFolderMenuPosition(null)}
					portalContainer={portalRoot ?? undefined}
				/>
			) : null}
			{isMacroMenuOpen && portalRoot && popoverPosition
				? createPortal(
						<div
							ref={macroPopoverRef}
							className="terminal-tab-macro-popover"
							style={{
								left: popoverPosition.left,
								top: popoverPosition.top,
							}}
							role="menu"
							aria-label="Macro queue"
							onClick={(event) => event.stopPropagation()}
							onPointerDown={(event) => event.stopPropagation()}
							onDoubleClick={(event) => event.stopPropagation()}
						>
							<div className="terminal-tab-macro-popover__header">
								<div className="terminal-tab-macro-popover__label">
									Macro queue
								</div>
								{finishedMacroCount > 0 ? (
									<button
										type="button"
										className="terminal-tab-macro-popover__clear"
										onClick={(event) => {
											event.preventDefault();
											event.stopPropagation();
											onClearFinishedMacroRuns?.();
										}}
									>
										Clear
									</button>
								) : null}
							</div>
							<div className="terminal-tab-macro-popover__list">
								{sortedRuns.map((run) => {
									const isExpanded = expandedRunIds[run.id] ?? false;
									const isActive =
										run.status === 'running' || run.status === 'canceling';

									return (
										<div key={run.id} className="terminal-tab-macro-run">
											<button
												type="button"
												className="terminal-tab-macro-run__header"
												onClick={() => toggleRunExpanded(run.id)}
											>
												{isExpanded ? (
													<ChevronDown
														className="terminal-tab-macro-run__expand"
														aria-hidden="true"
													/>
												) : (
													<ChevronRight
														className="terminal-tab-macro-run__expand"
														aria-hidden="true"
													/>
												)}
												<span className="terminal-tab-macro-run__title">
													{run.title}
												</span>
												{!isActive ? (
													<button
														type="button"
														className="terminal-tab-macro-run__clear"
														onClick={(event) => {
															event.preventDefault();
															event.stopPropagation();
															onClearMacroRun?.(run.id);
														}}
														aria-label={`Clear ${run.title}`}
														title="Clear run"
													>
														<Trash2
															className="terminal-tab-macro-run__clear-icon"
															aria-hidden="true"
														/>
													</button>
												) : null}
												<span
													className={`terminal-tab-macro-run__status terminal-tab-macro-run__status--${run.status}`}
												>
													{run.status}
												</span>
											</button>
											{isExpanded ? (
												<div className="terminal-tab-macro-run__body">
													<div className="terminal-tab-macro-steps">
														{run.steps.map((step) => (
															<div
																key={step.id}
																className="terminal-tab-macro-step"
															>
																<span
																	className="terminal-tab-macro-step__marker"
																	aria-hidden="true"
																>
																	{renderStepIcon(step.status)}
																</span>
																<span
																	className={`terminal-tab-macro-step__title terminal-tab-macro-step__title--${step.status}`}
																>
																	{step.title}
																</span>
															</div>
														))}
													</div>
													{isActive ? (
														<button
															type="button"
															className="terminal-tab-macro-popover__cancel"
															onClick={(event) => {
																event.preventDefault();
																event.stopPropagation();
																onCancelMacroRun?.(run.id);
															}}
															disabled={run.status === 'canceling'}
														>
															{run.status === 'canceling'
																? 'Canceling'
																: 'Cancel macro'}
														</button>
													) : null}
												</div>
											) : null}
										</div>
									);
								})}
							</div>
						</div>,
						portalRoot,
					)
				: null}
		</>
	);
}
