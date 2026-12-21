/**
 * Home › Workflows on a compact workspace: the compact section page, and a
 * workflow's detail page.
 *
 * The tabs are this page's own state; the stored view (text, projects,
 * finished, sort, group, and a status filter chosen on a wide window) is the
 * section's, shared with the wide page. A workflow's page opens its terminal or
 * bot, and deletes it once the user confirms; nothing here changes a step. Every piece of workflow text is a text node.
 */

import { formatAgo } from '@terminay/design-system';
import { Bot, ChevronLeft, GitPullRequest, SquareTerminal } from 'lucide-react';
import { type ReactElement, useEffect, useLayoutEffect, useRef } from 'react';
import { CompactSectionPage } from '../compact/CompactSectionPage';
import {
	CompactEmpty,
	CompactGroupHeader,
	CompactRow,
	type CompactTone,
	StatusMark,
} from '../compact/CompactRow';
import {
	SheetChecklist,
	SheetSegment,
	SheetSelect,
	SheetToggle,
} from '../compact/CompactSheet';
import {
	appliedOptions,
	countTabs,
	rowsForTab,
} from '../compact/compactSectionModel';
import { WorkflowDeleteFailure, WorkflowMore } from './WorkflowDelete';
import { WorkflowPullRequest } from './WorkflowPullRequest';
import { WorkflowStepMarker } from './workflowIcons';
import { elapsed, statusLabel, stepTime } from './workflowPanelModel';
import {
	applyWorkflowsHomeView,
	isHighlighted,
	WORKFLOW_ENDED,
	workflowRowContext,
	workflowRowLabel,
	workflowRowSpoken,
	type WorkflowsHomeRow,
	type WorkflowsHomeTone,
} from './workflowsHomeModel';
import type {
	WorkflowsHomeGroup,
	WorkflowsHomeSort,
	WorkflowsHomeStatus,
	WorkflowsHomeView,
} from './workflowsHomeView';

export type WorkflowsCompactTab = 'all' | 'alert' | 'running' | 'done';

const TABS = [
	{ id: 'all', label: 'All' },
	{
		id: 'alert',
		label: 'Needs you',
		attention: true,
		test: (row: WorkflowsHomeRow) => row.tone === 'alert',
	},
	{
		id: 'running',
		label: 'Working',
		test: (row: WorkflowsHomeRow) => row.tone === 'running',
	},
	{
		id: 'done',
		label: 'Done',
		test: (row: WorkflowsHomeRow) => row.tone === 'done',
	},
] as const;

const TONE_MARK: Readonly<Record<WorkflowsHomeTone, CompactTone>> = {
	alert: 'attention',
	running: 'working',
	done: 'done',
	idle: 'idle',
};

const STATUS_WORDS: Readonly<Record<WorkflowsHomeStatus, string>> = {
	alert: 'Needs you',
	running: 'Working',
	done: 'Done',
};

const SORT_OPTIONS: readonly Readonly<{
	value: WorkflowsHomeSort;
	label: string;
}>[] = [
	{ value: 'attention', label: 'Needs you first' },
	{ value: 'recent', label: 'Recently updated' },
	{ value: 'progress', label: 'Most progress' },
	{ value: 'name', label: 'Name' },
];

const GROUP_OPTIONS: readonly Readonly<{
	value: WorkflowsHomeGroup;
	label: string;
}>[] = [
	{ value: 'none', label: 'None' },
	{ value: 'project', label: 'Project' },
	{ value: 'workflow', label: 'Workflow' },
];

/** "4m", "2h", "3d ago": how long ago, for a row's trailing age. */
export function shortSince(at: number | null, now: number): string | undefined {
	return at === null ? undefined : formatAgo(Math.min(at, now), { now });
}

/** The one line a row says about where the workflow is. */
function currentLine(row: WorkflowsHomeRow): Readonly<{
	text: string;
	attention: boolean;
}> {
	if (row.view.state !== 'attached')
		return {
			text: 'Workflow could not be restored',
			attention: row.tone === 'alert',
		};
	if (row.owner === 'ended' && row.tone !== 'done')
		return { text: WORKFLOW_ENDED, attention: false };
	const { steps } = row.view.workflow;
	const blocked = steps.find(
		(step) => step.status === 'failed' || step.status === 'needs_input',
	);
	if (blocked !== undefined)
		return {
			text: `${blocked.title}${blocked.note === '' ? '' : ` — ${blocked.note}`}`,
			attention: true,
		};
	const running = steps.find((step) => step.status === 'running');
	if (running !== undefined) return { text: running.title, attention: false };
	if (row.tone === 'done') return { text: 'Finished', attention: false };
	const next = steps.find((step) => step.status === 'not_started');
	return {
		text: next === undefined ? 'Not started' : `Next: ${next.title}`,
		attention: false,
	};
}

function OwnerIcon(props: {
	readonly row: WorkflowsHomeRow;
	readonly size: number;
}): ReactElement {
	const Icon = props.row.owner === 'bot' ? Bot : SquareTerminal;
	return <Icon size={props.size} aria-hidden="true" />;
}

const openWords = (row: WorkflowsHomeRow) =>
	row.owner === 'bot' ? 'Open bot' : 'Open terminal';

/** Where the workflow is: its project and terminal, and its age at the end. */
function RowContext(props: {
	readonly row: WorkflowsHomeRow;
	readonly showProject: boolean;
	readonly ownerTitle: string | undefined;
	readonly age: string | undefined;
}): ReactElement {
	const { row, showProject, ownerTitle, age } = props;
	const pullRequest = row.pullRequest?.words;
	return (
		<span className="crow__context">
			{showProject ? (
				<span className="crow__context-part" data-workflow-context="project">
					<span
						className="crow-group__swatch"
						style={{ background: row.projectColor }}
						aria-hidden="true"
					/>
					<span className="crow__context-text">{row.projectTitle}</span>
				</span>
			) : null}
			{ownerTitle === undefined ? null : (
				<span className="crow__context-part" data-workflow-context="terminal">
					<OwnerIcon row={row} size={13} />
					<span className="crow__context-text">{ownerTitle}</span>
				</span>
			)}
			{pullRequest === undefined ? null : (
				<span className="crow__context-part" data-workflow-context="pull-request">
					<GitPullRequest size={13} aria-hidden="true" />
					<span className="crow__context-text">{pullRequest}</span>
				</span>
			)}
			{age === undefined ? null : (
				<span className="crow__context-age" data-workflow-context="age">
					{age}
				</span>
			)}
		</span>
	);
}

export function WorkflowsCompactPage(props: {
	readonly rows: readonly WorkflowsHomeRow[];
	readonly loading: boolean;
	readonly view: WorkflowsHomeView;
	readonly onChange: (patch: Partial<WorkflowsHomeView>) => void;
	readonly tab: WorkflowsCompactTab;
	readonly onTab: (tab: WorkflowsCompactTab) => void;
	readonly detailKey: string | undefined;
	readonly onDetail: (key: string | undefined) => void;
	readonly now: number;
	readonly onOpen: (row: WorkflowsHomeRow) => void;
	readonly onOpenSettings: () => void;
}): ReactElement {
	const { rows, view, onChange, tab, now } = props;
	const scrollTop = useRef(0);
	const rootRef = useRef<HTMLDivElement>(null);
	const returnFocusKey = useRef<string | undefined>(undefined);

	const detailRow =
		props.detailKey === undefined
			? undefined
			: rows.find((row) => row.key === props.detailKey);
	// A workflow removed or replaced while open: back to the list.
	const { detailKey, onDetail } = props;
	useEffect(() => {
		if (detailKey !== undefined && detailRow === undefined) onDetail(undefined);
	}, [detailKey, detailRow, onDetail]);

	// Back from a detail page: the list is where it was, focus on its row.
	const showingDetail = detailRow !== undefined;
	useLayoutEffect(() => {
		if (showingDetail) return;
		const body = rootRef.current?.querySelector<HTMLElement>('.cpage__body');
		if (body !== null && body !== undefined) body.scrollTop = scrollTop.current;
		const key = returnFocusKey.current;
		if (key === undefined) return;
		returnFocusKey.current = undefined;
		rootRef.current
			?.querySelector<HTMLElement>(
				`[data-workflows-home-row="${CSS.escape(key)}"] .crow__main`,
			)
			?.focus();
	}, [showingDetail]);

	if (detailRow !== undefined)
		return (
			<div ref={rootRef} className="cpage-host">
				<WorkflowDetail
					row={detailRow}
					now={now}
					onBack={() => {
						returnFocusKey.current = detailRow.key;
						props.onDetail(undefined);
					}}
					onOpen={() => props.onOpen(detailRow)}
				/>
			</div>
		);

	// Everything but the tab: the stored view, flat and sorted.
	const model = applyWorkflowsHomeView(rows, { ...view, group: 'none' });
	const tabs = countTabs(model.shown, TABS);
	const shown = rowsForTab(model.shown, TABS, tab);

	const present = model.projects;
	const included = present.filter((project) => project.included);
	const applied = appliedOptions([
		included.length < present.length && {
			id: 'projects',
			label:
				included.length === 0
					? 'No projects'
					: included.length <= 2
						? included.map((project) => project.title).join(', ')
						: `${included.length} of ${present.length} projects`,
			reset: () => onChange({ excludedProjects: [] }),
		},
		!view.showFinished && {
			id: 'finished',
			label: 'Finished hidden',
			reset: () => onChange({ showFinished: true }),
		},
		view.statuses.length > 0 && {
			id: 'statuses',
			label: view.statuses.map((status) => STATUS_WORDS[status]).join(', '),
			reset: () => onChange({ statuses: [] }),
		},
	]);
	const canReset =
		applied !== undefined || view.sort !== 'attention' || view.group !== 'none';

	const openDetail = (row: WorkflowsHomeRow) => {
		scrollTop.current =
			rootRef.current?.querySelector<HTMLElement>('.cpage__body')?.scrollTop ??
			0;
		props.onDetail(row.key);
	};

	const renderRow = (row: WorkflowsHomeRow) => {
		const line = currentLine(row);
		const context = workflowRowContext(row, view.group);
		return (
			<CompactRow
				key={row.key}
				lead={
					<StatusMark
						tone={TONE_MARK[row.tone]}
						label={row.tone === 'alert' ? 'Needs you' : undefined}
					/>
				}
				title={workflowRowLabel(row)}
				trailing={row.total === 0 ? undefined : `${row.done}/${row.total}`}
				subtitle={context.name}
				detail={line.text}
				detailTone={line.attention ? 'attention' : undefined}
				meta={
					<RowContext
						row={row}
						showProject={view.group !== 'project'}
						ownerTitle={context.ownerTitle}
						age={shortSince(row.lastChange, now)}
					/>
				}
				chips={
					row.total === 0 ? undefined : (
						<span className="crow__progress" aria-hidden="true">
							<span style={{ width: `${Math.round(row.fraction * 100)}%` }} />
						</span>
					)
				}
				onActivate={() => openDetail(row)}
				activateLabel={`${workflowRowSpoken(row)}${row.total === 0 ? '' : `, ${row.done} of ${row.total} done`}${row.tone === 'alert' ? ', needs you' : ''}`}
				rowProps={{
					'data-workflows-home-row': row.key,
					'data-workflows-home-column': row.ownerTitle,
					'data-tone': row.tone,
				}}
			/>
		);
	};

	let body: ReactElement;
	if (props.loading && rows.length === 0) {
		body = <CompactEmpty title="Loading workflows…" />;
	} else if (rows.length === 0) {
		body = (
			<CompactEmpty
				title="No workflows yet"
				action={{
					label: 'Open Settings › Workflows',
					onActivate: props.onOpenSettings,
				}}
			>
				Launch one from a terminal’s Command bar.
			</CompactEmpty>
		);
	} else if (shown.length === 0) {
		const term = view.text.trim();
		body =
			term !== '' ? (
				<CompactEmpty
					title="No workflows match."
					action={{
						label: 'Clear search',
						onActivate: () => onChange({ text: '' }),
					}}
				/>
			) : applied !== undefined ? (
				<CompactEmpty
					title="No workflow matches these options"
					action={{ label: 'Clear options', onActivate: applied.clear }}
				/>
			) : (
				<CompactEmpty title="Nothing here right now" />
			);
	} else if (view.group === 'none') {
		body = <div>{shown.map(renderRow)}</div>;
	} else {
		const groups = new Map<string, WorkflowsHomeRow[]>();
		for (const row of shown) {
			const key =
				view.group === 'project' ? row.projectKey : `workflow:${row.name}`;
			const bucket = groups.get(key);
			if (bucket === undefined) groups.set(key, [row]);
			else bucket.push(row);
		}
		body = (
			<div>
				{[...groups].map(([key, members]) => {
					const first = members[0] as WorkflowsHomeRow;
					return (
						<section
							key={key}
							aria-label={
								view.group === 'project' ? first.projectTitle : first.name
							}
						>
							<CompactGroupHeader
								label={
									view.group === 'project' ? first.projectTitle : first.name
								}
								count={members.length}
								{...(view.group === 'project'
									? { color: first.projectColor }
									: {})}
							/>
							{members.map(renderRow)}
						</section>
					);
				})}
			</div>
		);
	}

	return (
		<div ref={rootRef} className="cpage-host">
			<CompactSectionPage
				section="workflows"
				title="Workflows"
				summary={rows.length === 0 ? undefined : String(model.shown.length)}
				search={{
					value: view.text,
					onChange: (text) => onChange({ text }),
					placeholder: 'Search workflows',
					label: 'Filter workflows',
				}}
				tabs={tabs}
				selectedTab={tab}
				onSelectTab={props.onTab}
				applied={applied}
				sheet={{
					title: 'Workflows',
					canReset,
					onReset: () =>
						onChange({
							excludedProjects: [],
							showFinished: true,
							statuses: [],
							sort: 'attention',
							group: 'none',
						}),
					content: (
						<>
							<SheetSelect
								label="Sort"
								value={view.sort}
								options={SORT_OPTIONS}
								onChange={(sort) => onChange({ sort })}
							/>
							<SheetSegment
								label="Group"
								value={view.group}
								options={GROUP_OPTIONS}
								onChange={(group) => onChange({ group })}
							/>
							{present.length > 1 ? (
								<SheetChecklist
									label="Projects"
									items={present.map((project) => ({
										id: project.key,
										label: project.title,
										color: project.color,
										count: project.count,
										checked: project.included,
									}))}
									onToggle={(key, checked) =>
										onChange({
											excludedProjects: checked
												? view.excludedProjects.filter(
														(candidate) => candidate !== key,
													)
												: [...view.excludedProjects, key],
										})
									}
									{...(included.length < present.length
										? {
												onAll: {
													label: 'Include every project',
													onActivate: () => onChange({ excludedProjects: [] }),
												},
											}
										: {})}
								/>
							) : null}
							<SheetToggle
								label="Finished workflows"
								hint="Show workflows whose every step is done."
								checked={view.showFinished}
								onChange={(showFinished) => onChange({ showFinished })}
							/>
						</>
					),
				}}
			>
				<WorkflowDeleteFailure rows={rows} />
				{body}
			</CompactSectionPage>
		</div>
	);
}

function WorkflowDetail(props: {
	readonly row: WorkflowsHomeRow;
	readonly now: number;
	readonly onBack: () => void;
	readonly onOpen: () => void;
}) {
	const { row, now } = props;
	const context = workflowRowContext(row, 'none');
	const backRef = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		backRef.current?.focus();
	}, []);
	const workflow =
		row.view.state === 'attached' ? row.view.workflow : undefined;
	const since = workflow === undefined ? undefined : elapsed(workflow, row.view.endedAt ?? now);
	const { pullRequest } = row;
	return (
		<div
			className="cpage cdetail"
			data-compact-section="workflow-detail"
			data-workflows-home-detail={row.key}
			onKeyDown={(event) => {
				if (event.key !== 'Escape' || event.defaultPrevented) return;
				event.preventDefault();
				event.stopPropagation();
				props.onBack();
			}}
		>
			<div className="cpage__top">
				<div className="cpage__head cdetail__head">
					<button
						ref={backRef}
						type="button"
						className="cdetail__back"
						onClick={props.onBack}
						data-workflows-home-back="true"
					>
						<ChevronLeft size={20} aria-hidden="true" />
						Workflows
					</button>
					<WorkflowMore row={row} />
				</div>
			</div>
			<div className="cpage__body cdetail__body">
				<WorkflowDeleteFailure rows={[row]} />
				<p className="cdetail__eyebrow">
					<span
						className="crow-group__swatch"
						style={{ background: row.projectColor }}
						aria-hidden="true"
					/>
					{row.projectTitle}
				</p>
				<h1
					className={`cdetail__title${context.name === undefined && context.ownerTitle === undefined ? '' : ' cdetail__title--named'}`}
				>
					{workflowRowLabel(row)}
				</h1>
				{context.name === undefined ? null : (
					<p className="cdetail__name">{context.name}</p>
				)}
				{context.ownerTitle === undefined ? null : (
					<p className="cdetail__terminal">
						<OwnerIcon row={row} size={14} />
						<span className="crow__context-text">{context.ownerTitle}</span>
					</p>
				)}
				{workflow === undefined ? (
					<p className="cdetail__note" role="status">
						This workflow could not be restored.
					</p>
				) : (
					<div className="cdetail__progress">
						<span className="crow__progress" aria-hidden="true">
							<span style={{ width: `${Math.round(row.fraction * 100)}%` }} />
						</span>
						<span className="cdetail__progress-text">
							{row.tone === 'done'
								? `${row.done} of ${row.total} done · finished`
								: `${row.done} of ${row.total} done${since === undefined ? '' : ` · ${since} elapsed`}${row.owner === 'ended' && row.panel !== undefined ? ' · ended' : ''}`}
						</span>
					</div>
				)}
				{pullRequest === undefined ? null : (
					<div className="cdetail__pr">
						<WorkflowPullRequest pullRequest={pullRequest} />
					</div>
				)}
				{row.owner === 'ended' && row.panel === undefined ? null : (
					<button
						type="button"
						className="cdetail__open"
						onClick={props.onOpen}
						data-workflows-home-open={row.ownerTitle}
					>
						<OwnerIcon row={row} size={17} /> {openWords(row)}
					</button>
				)}
				{workflow === undefined ? null : (
					<>
						{workflow.openingPrompt === '' ? null : (
							<section className="cdetail__section" aria-label="Brief">
								<h2 className="csheet__label">Brief</h2>
								<p className="cdetail__brief workflow-text">
									{workflow.openingPrompt}
								</p>
							</section>
						)}
						<section className="cdetail__section" aria-label="Steps">
							<h2 className="csheet__label">Steps</h2>
							<ol className="cdetail__steps">
								{workflow.steps.map((step) => {
									const highlighted = isHighlighted(step.status);
									const needsUser =
										step.status === 'needs_input' || step.status === 'failed';
									const time = stepTime(step, row.view.endedAt ?? now);
									return (
										<li
											key={step.id}
											className={`cdetail__step${highlighted ? ' cdetail__step--active' : ''}${needsUser ? ' cdetail__step--attention' : ''}${step.status === 'skipped' ? ' cdetail__step--skipped' : ''}`}
											data-status={step.status}
										>
											<WorkflowStepMarker step={step} labelled={false} />
											<div className="cdetail__step-body">
												<span className="cdetail__step-title">
													{step.title}
													<span className="workflow-visually-hidden">
														{`, ${statusLabel(step.status)}`}
													</span>
												</span>
												{step.note === '' ? null : (
													<span className="cdetail__step-note workflow-text">
														{step.note}
													</span>
												)}
												{needsUser && row.owner !== 'ended' ? (
													<button
														type="button"
														className="cdetail__step-open"
														onClick={props.onOpen}
													>
														<OwnerIcon row={row} size={14} /> {openWords(row)}
													</button>
												) : null}
											</div>
											{time === undefined ? null : (
												<span className="cdetail__step-time">{time}</span>
											)}
										</li>
									);
								})}
							</ol>
						</section>
					</>
				)}
			</div>
		</div>
	);
}
