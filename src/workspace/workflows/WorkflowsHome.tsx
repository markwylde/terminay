/**
 * Home's Workflows section: every workflow on a terminal the dashboard lists,
 * as columns that scroll sideways, with filters, grouping, sort and density.
 * At 600px or less it is compact: columns stack and scroll with the page,
 * and most options fold behind View options. The page, its header, the card
 * of filters and every control are the design system's; the columns are the
 * section's own tiles.
 *
 * Read-only (ADR-0097): it never changes a step and never types into a
 * terminal. Its one action opens a workflow's terminal through the
 * dashboard's own activation. Every piece of workflow text is a text node.
 */

import {
	Button,
	CardPart,
	Choice,
	Dark,
	EmptyState,
	Form,
	Icon,
	MenuButton,
	Page,
	PageHeader,
	Placeholder,
	Search,
	Section,
	Switch,
	SwitchRow,
} from '@terminay/design-system';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { type ReactElement, type RefObject, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { TerminalTitleStoreContext } from '../../shared/useWorkspaceProjection';
import { useCompactHome } from '../compact/CompactHomeContext';
import { type WorkflowsCompactTab, WorkflowsCompactPage } from './WorkflowsCompactPage';
import { analyzeStages, unimpliedDependencies } from './workflowGraph';
import { WorkflowStepMarker } from './workflowIcons';
import { renderStages } from './WorkflowPanel';
import { WORKFLOW_DIAL_TICK_MS, WorkflowDial } from './WorkflowTabBadge';
import { elapsed, statusLabel, stepTime, tabSummary } from './workflowPanelModel';
import {
	applyWorkflowsHomeView,
	isHighlighted,
	workflowRowContext,
	workflowRowLabel,
	workflowRowSpoken,
	type WorkflowsHomeGroupModel,
	type WorkflowsHomeRow,
} from './workflowsHomeModel';
import {
	DEFAULT_WORKFLOWS_HOME_VIEW,
	isDefaultWorkflowsHomeView,
	readWorkflowsHomeView,
	type WorkflowsHomeGroup,
	type WorkflowsHomeLayout,
	type WorkflowsHomeNotes,
	type WorkflowsHomeSort,
	type WorkflowsHomeStatus,
	type WorkflowsHomeView,
	writeWorkflowsHomeView,
} from './workflowsHomeView';
import './WorkflowPanel.css';
import './WorkflowsHome.css';

export type WorkflowsHomeProps = Readonly<{
	rows: readonly WorkflowsHomeRow[];
	/** True until the server's workflows have been read once. */
	loading: boolean;
	/** Open the row's terminal, as its dashboard row would. */
	onOpen: (row: WorkflowsHomeRow) => void;
	/** For tests: the view to start from instead of the remembered one. */
	initialView?: WorkflowsHomeView;
	/** For tests: a fixed time. */
	now?: number;
}>;

const STATUS_OPTIONS: readonly [WorkflowsHomeStatus, string][] = [
	['alert', 'Needs you'],
	['running', 'Working'],
	['done', 'Done'],
];
const GROUP_OPTIONS: readonly [WorkflowsHomeGroup, string][] = [
	['none', 'None'],
	['project', 'Project'],
	['workflow', 'Workflow'],
];
const LAYOUT_OPTIONS: readonly [WorkflowsHomeLayout, string][] = [
	['side', 'Side by side'],
	['rows', 'Rows'],
];
const SORT_OPTIONS: readonly [WorkflowsHomeSort, string][] = [
	['attention', 'Needs you first'],
	['recent', 'Recently updated'],
	['progress', 'Most progress'],
	['name', 'Name'],
];
const NOTES_OPTIONS: readonly [WorkflowsHomeNotes, string][] = [
	['full', 'Full'],
	['short', '2 lines'],
	['current', 'Current only'],
];

/** The width at or below which the section is compact (phones, narrow Home tabs). */
export const WORKFLOWS_HOME_COMPACT_WIDTH = 600;

/** Whether the element is at most the compact width, followed as it resizes. */
function useCompact(ref: RefObject<HTMLElement | null>): boolean {
	const [compact, setCompact] = useState(false);
	useEffect(() => {
		const element = ref.current;
		if (element === null || typeof ResizeObserver === 'undefined') return;
		// The border box, so the scrollbar compact mode adds cannot keep it compact.
		const measure = () =>
			setCompact(element.getBoundingClientRect().width <= WORKFLOWS_HOME_COMPACT_WIDTH);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element, { box: 'border-box' });
		return () => observer.disconnect();
	}, [ref]);
	return compact;
}

/** One clock for the whole section, ticking only while a step is active. */
function useSectionNow(rows: readonly WorkflowsHomeRow[], fixed: number | undefined): number {
	const ticking =
		fixed === undefined &&
		rows.some(
			(row) =>
				row.view.state === 'attached' &&
				row.view.workflow.steps.some(
					(step) => step.status === 'running' || step.status === 'needs_input',
				),
		);
	const [now, setNow] = useState(() => fixed ?? Date.now());
	useEffect(() => {
		if (!ticking) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), WORKFLOW_DIAL_TICK_MS);
		return () => clearInterval(timer);
	}, [ticking]);
	return fixed ?? now;
}

/**
 * Rows with each terminal's title as it is now (ADR-0058): rows are built when
 * the inventory changes, and a rename reaches the title stream first. The
 * filter, sort, and labels all read the live title.
 */
function useLiveTitles(rows: readonly WorkflowsHomeRow[]): readonly WorkflowsHomeRow[] {
	const store = useContext(TerminalTitleStoreContext);
	const [version, setVersion] = useState(0);
	const panelIds = useMemo(() => new Set(rows.map((row) => row.panel.panelId)), [rows]);
	useEffect(() => {
		if (store === undefined) return;
		return store.subscribeChanges((panelId) => {
			if (panelIds.has(panelId)) setVersion((current) => current + 1);
		});
	}, [store, panelIds]);
	return useMemo(() => {
		void version;
		if (store === undefined) return rows;
		return rows.map((row) => {
			const title = store.title(row.panel.panelId);
			return title === undefined || title === row.terminalTitle ? row : { ...row, terminalTitle: title };
		});
	}, [rows, store, version]);
}

export function WorkflowsHome(props: WorkflowsHomeProps): ReactElement {
	const [view, setView] = useState<WorkflowsHomeView>(
		() => props.initialView ?? readWorkflowsHomeView(),
	);
	const first = useRef(true);
	useEffect(() => {
		// The view read from storage need not be written straight back.
		if (first.current) {
			first.current = false;
			return;
		}
		writeWorkflowsHomeView(view);
	}, [view]);
	const update = (patch: Partial<WorkflowsHomeView>) =>
		setView((previous) => ({ ...previous, ...patch }));
	const reset = () => setView(DEFAULT_WORKFLOWS_HOME_VIEW);

	const root = useRef<HTMLDivElement | null>(null);
	const compact = useCompact(root);
	const rows = useLiveTitles(props.rows);
	const model = useMemo(() => applyWorkflowsHomeView(rows, view), [rows, view]);
	const now = useSectionNow(model.shown, props.now);
	const projectCount = new Set(model.shown.map((row) => row.projectKey)).size;
	// A phone's page: its tab and open workflow live here, above the branch,
	// so a round trip to another Home tab or across the breakpoint keeps them.
	const compactHome = useCompactHome();
	const [compactTab, setCompactTab] = useState<WorkflowsCompactTab>('all');
	const [detailKey, setDetailKey] = useState<string>();
	if (compactHome)
		return (
			<div className="home-section workflows-home cpage-section" data-terminay-home-workflows>
				<WorkflowsCompactPage
					rows={rows}
					loading={props.loading}
					view={view}
					onChange={update}
					tab={compactTab}
					onTab={setCompactTab}
					detailKey={detailKey}
					onDetail={setDetailKey}
					now={now}
					onOpen={props.onOpen}
				/>
			</div>
		);

	const changed = !isDefaultWorkflowsHomeView(view);
	let body: ReactElement;
	if (props.loading && props.rows.length === 0) {
		body = (
			<div data-workflows-home-state="loading">
				<Section>
					<Form card label="Workflows">
						<Placeholder rows={3} two waitingFor="Loading workflows" />
					</Form>
				</Section>
			</div>
		);
	} else if (props.rows.length === 0) {
		body = (
			<div data-workflows-home-state="empty">
				<Section>
					<Form card label="Workflows">
						<EmptyState text="No workflows yet. Launch one from a terminal’s Command bar." />
					</Form>
				</Section>
			</div>
		);
	} else if (model.shown.length === 0) {
		body = (
			<div data-workflows-home-state="no-match">
				<Form card label="Workflows">
					<EmptyState
						text="No workflows match this view."
						action={{ label: 'Reset view', kind: 'outlined', onPress: reset }}
					/>
				</Form>
			</div>
		);
	} else if (model.groups === undefined) {
		body = (
			<div className="workflows-home__scroller" data-workflows-home-layout="flat">
				{model.shown.map((row) => (
					<WorkflowColumn key={row.key} row={row} view={view} now={now} onOpen={props.onOpen} />
				))}
			</div>
		);
	} else {
		const toggle = (key: string) =>
			update({
				folded: view.folded.includes(key)
					? view.folded.filter((candidate) => candidate !== key)
					: [...view.folded, key],
			});
		const groups = model.groups.map((group) => (
			<WorkflowGroup
				key={group.key}
				group={group}
				view={view}
				now={now}
				onOpen={props.onOpen}
				onToggle={() => toggle(group.key)}
			/>
		));
		body =
			view.layout === 'rows' ? (
				<div className="workflows-home__rows" data-workflows-home-layout="rows">
					{groups}
				</div>
			) : (
				<div className="workflows-home__scroller" data-workflows-home-layout="side">
					{groups}
				</div>
			);
	}

	return (
		<Dark>
			<div
				ref={root}
				className={`home-section workflows-home workflows-home--board workflows-home--notes-${view.notes}${
					view.narrow ? ' workflows-home--narrow' : ''
				}${compact ? ' workflows-home--compact' : ''}`}
				data-terminay-home-workflows
				data-workflows-home-compact={compact ? 'true' : 'false'}
			>
				{/* Wide, the columns scroll, not the page; narrow, the page is the one scroll area. */}
				<Page
					label="Workflows"
					panes={!compact}
					data={{ 'data-entity': '' }}
					header={
						<PageHeader
							title="Workflows"
							actions={
								changed && !compact ? <Button onClick={reset}>Reset view</Button> : undefined
							}
						/>
					}
				>
					{props.rows.length === 0 ? null : (
						<WorkflowsToolbar
							view={view}
							model={model}
							compact={compact}
							changed={changed}
							count={`${model.shown.length} of ${model.total} ${
								model.total === 1 ? 'workflow' : 'workflows'
							}${
								model.shown.length > 0
									? ` · ${projectCount} ${projectCount === 1 ? 'project' : 'projects'}`
									: ''
							}`}
							onChange={update}
							onReset={reset}
						/>
					)}
					<div className="workflows-home__body">{body}</div>
				</Page>
			</div>
		</Dark>
	);
}

type ViewChange = (patch: Partial<WorkflowsHomeView>) => void;
type ViewModel = ReturnType<typeof applyWorkflowsHomeView>;

/** One option of the view, as a button that opens its choices with the current one ticked. */
function ViewMenu<T extends string>(props: {
	readonly id: string;
	readonly label: string;
	readonly options: readonly [T, string][];
	readonly value: T;
	readonly onChange: (value: T) => void;
}) {
	const current = props.options.find(([value]) => value === props.value)?.[1] ?? '';
	return (
		<MenuButton
			label={props.label}
			data={{ 'data-workflows-home-menu': props.id }}
			items={props.options.map(([value, text]) => ({
				id: value,
				label: text,
				checked: value === props.value,
				onSelect: () => props.onChange(value),
				data: { 'data-workflows-home-option': `${props.id}:${value}` },
			}))}
		>
			{`${props.label}: ${current}`}
			<Icon of={ChevronDown} />
		</MenuButton>
	);
}

/** The same option as a row of the View options card. */
function ViewChoice<T extends string>(props: {
	readonly id: string;
	readonly label: string;
	readonly options: readonly [T, string][];
	readonly value: T;
	readonly onChange: (value: T) => void;
}) {
	return (
		<Choice
			label={props.label}
			value={props.value}
			options={props.options.map(([value, label]) => ({ value, label }))}
			onChange={(value) => props.onChange(value as T)}
			data={{ 'data-workflows-home-menu': props.id }}
		/>
	);
}

function projectsLabel(model: ViewModel): string {
	const included = model.projects.filter((project) => project.included);
	if (included.length === model.projects.length) return 'All projects';
	if (included.length === 0) return 'No projects';
	if (included.length === 1) return included[0]?.title ?? '';
	return `${included.length} projects`;
}

function workflowCount(count: number): string {
	return count === 1 ? '1 workflow' : `${count} workflows`;
}

function WorkflowsToolbar(props: {
	readonly view: WorkflowsHomeView;
	readonly model: ViewModel;
	readonly compact: boolean;
	readonly changed: boolean;
	readonly count: string;
	readonly onChange: ViewChange;
	readonly onReset: () => void;
}) {
	const { view, model, compact, changed, onChange } = props;
	const [optionsOpen, setOptionsOpen] = useState(false);
	const all = model.projects.every((project) => project.included);
	const setIncluded = (key: string, include: boolean) =>
		onChange({
			excludedProjects: include
				? view.excludedProjects.filter((candidate) => candidate !== key)
				: [...view.excludedProjects, key],
		});
	const setAll = () =>
		onChange({
			excludedProjects: all
				? [...new Set([...view.excludedProjects, ...model.projects.map((project) => project.key)])]
				: view.excludedProjects.filter(
						(key) => !model.projects.some((project) => project.key === key),
					),
		});
	const allLabel = all ? 'Leave out all' : 'Include all';
	const group = { id: 'group', label: 'Group', options: GROUP_OPTIONS, value: view.group };
	const sort = { id: 'sort', label: 'Sort', options: SORT_OPTIONS, value: view.sort };
	const notes = { id: 'notes', label: 'Notes', options: NOTES_OPTIONS, value: view.notes };
	return (
		<div className="workflows-home__toolbar">
			<Form card label="Filter workflows">
				<Search
					label="Filter workflows"
					hint="Filter by title, name or terminal"
					value={view.text}
					onChange={(text) => onChange({ text: text.slice(0, 200) })}
				/>
				<CardPart className="workflows-home__bar">
					<fieldset className="workflows-home__statuses" aria-label="Status">
						{STATUS_OPTIONS.map(([status, label]) => {
							const selected = view.statuses.includes(status);
							return (
								<Button
									key={status}
									className={`workflows-home__status workflows-home__status--${status}`}
									data-workflows-home-status={status}
									pressed={selected}
									onClick={() =>
										onChange({
											statuses: selected
												? view.statuses.filter((candidate) => candidate !== status)
												: [...view.statuses, status],
										})
									}
								>
									<span className="workflows-home__dot" aria-hidden="true" />
									{label}
									<span className="workflows-home__chip-count">{model.statusCounts[status]}</span>
								</Button>
							);
						})}
					</fieldset>
					<span className="workflows-home__count" data-workflows-home-count>
						{props.count}
					</span>
				</CardPart>
				{compact ? (
					<CardPart className="workflows-home__bar">
						<Button
							icon={SlidersHorizontal}
							className="workflows-home__options-toggle"
							aria-expanded={optionsOpen}
							aria-controls="workflows-home-options"
							aria-label={changed ? 'View options, changed' : 'View options'}
							data-workflows-home-options-toggle
							onClick={() => setOptionsOpen((open) => !open)}
						>
							View options
							{changed ? (
								<span className="workflows-home__changed" aria-hidden="true">
									· changed
								</span>
							) : null}
						</Button>
					</CardPart>
				) : (
					<CardPart className="workflows-home__bar">
						<MenuButton
							label="Projects"
							data={{ 'data-workflows-home-projects': 'true' }}
							items={[
								...model.projects.map((project) => ({
									id: project.key,
									label: project.title,
									detail: workflowCount(project.count),
									checked: project.included,
									onSelect: () => setIncluded(project.key, !project.included),
									data: { 'data-workflows-home-project': project.title },
								})),
								{
									id: 'workflows-home-all-projects',
									label: allLabel,
									line: true,
									onSelect: setAll,
									data: { 'data-workflows-home-projects-all': 'true' },
								},
							]}
						>
							{`Projects: ${projectsLabel(model)}`}
							<Icon of={ChevronDown} />
						</MenuButton>
						<ViewMenu {...group} onChange={(value) => onChange({ group: value })} />
						{view.group === 'none' ? null : (
							<ViewMenu
								id="layout"
								label="Layout"
								options={LAYOUT_OPTIONS}
								value={view.layout}
								onChange={(layout) => onChange({ layout })}
							/>
						)}
						<ViewMenu {...sort} onChange={(value) => onChange({ sort: value })} />
						<ViewMenu {...notes} onChange={(value) => onChange({ notes: value })} />
						{/* biome-ignore lint/a11y/noLabelWithoutControl: the switch is the label's control. */}
						<label className="workflows-home__switch">
							<span>Show finished</span>
							<Switch
								label="Show finished"
								checked={view.showFinished}
								onChange={(showFinished) => onChange({ showFinished })}
								data={{ 'data-workflows-home-toggle': 'finished' }}
							/>
						</label>
						{/* biome-ignore lint/a11y/noLabelWithoutControl: the switch is the label's control. */}
						<label className="workflows-home__switch">
							<span>Narrow columns</span>
							<Switch
								label="Narrow columns"
								checked={view.narrow}
								onChange={(narrow) => onChange({ narrow })}
								data={{ 'data-workflows-home-toggle': 'narrow' }}
							/>
						</label>
					</CardPart>
				)}
				{compact && optionsOpen ? (
					<div id="workflows-home-options" data-workflows-home-options>
						<ViewChoice {...group} onChange={(value) => onChange({ group: value })} />
						<ViewChoice {...sort} onChange={(value) => onChange({ sort: value })} />
						<ViewChoice {...notes} onChange={(value) => onChange({ notes: value })} />
						<SwitchRow
							label="Show finished"
							checked={view.showFinished}
							onChange={(showFinished) => onChange({ showFinished })}
							data={{ 'data-workflows-home-toggle': 'finished' }}
						/>
						{model.projects.map((project) => (
							<SwitchRow
								key={project.key}
								label={project.title}
								detail={`Project, ${workflowCount(project.count)}`}
								mark={
									<span
										className="workflows-home__swatch"
										style={{ background: project.color }}
										aria-hidden="true"
									/>
								}
								checked={project.included}
								onChange={(include) => setIncluded(project.key, include)}
								data={{ 'data-workflows-home-project': project.title }}
							/>
						))}
						<CardPart className="workflows-home__bar">
							<Button className="workflows-home__option" onClick={setAll}>
								{all ? 'Leave out all projects' : 'Include all projects'}
							</Button>
							{changed ? (
								<Button className="workflows-home__option" onClick={props.onReset}>
									Reset view
								</Button>
							) : null}
						</CardPart>
					</div>
				) : null}
			</Form>
		</div>
	);
}

function toneWords(group: WorkflowsHomeGroupModel): string[] {
	const words: string[] = [];
	if (group.counts.alert > 0) words.push(`${group.counts.alert} need you`);
	if (group.counts.running > 0) words.push(`${group.counts.running} working`);
	if (group.counts.done > 0) words.push(`${group.counts.done} done`);
	return words;
}

function WorkflowGroup(props: {
	readonly group: WorkflowsHomeGroupModel;
	readonly view: WorkflowsHomeView;
	readonly now: number;
	readonly onOpen: (row: WorkflowsHomeRow) => void;
	readonly onToggle: () => void;
}) {
	const { group, view, now } = props;
	const rows = view.layout === 'rows';
	return (
		<section
			className={`workflows-home__group${rows ? ' workflows-home__group--row' : ''}${
				group.folded ? ' workflows-home__group--folded' : ''
			}`}
			aria-label={group.title}
			data-workflows-home-group={group.title}
		>
			{/* The group's name, above what it holds. */}
			<div className="workflows-home__group-head">
				{group.color === undefined ? null : (
					<span
						className="workflows-home__swatch"
						style={{ background: group.color }}
						aria-hidden="true"
					/>
				)}
				<h3
					className={`workflows-home__group-title${
						view.group === 'workflow' ? ' workflows-home__group-title--mono' : ''
					}`}
				>
					{group.title}
				</h3>
				<span className="workflows-home__group-count">{group.rows.length}</span>
				<span className="workflows-home__group-tones">
					{toneWords(group).map((word) => (
						<span key={word}>{word}</span>
					))}
				</span>
				{group.folded ? (
					<span className="workflows-home__group-dials">
						{group.rows.map((row) => {
							const summary = tabSummary(row.view, now);
							return summary === undefined ? null : (
								<WorkflowDial key={row.key} summary={summary} />
							);
						})}
					</span>
				) : null}
				<Button
					kind="quiet"
					className="workflows-home__fold"
					aria-expanded={!group.folded}
					aria-label={group.folded ? `Unfold ${group.title}` : `Fold ${group.title}`}
					data-workflows-home-fold={group.title}
					onClick={props.onToggle}
				>
					{group.folded ? 'Unfold' : 'Fold'}
				</Button>
			</div>
			{group.folded ? null : (
				<div className={rows ? 'workflows-home__row-scroller' : 'workflows-home__group-columns'}>
					{group.rows.map((row) => (
						<WorkflowColumn key={row.key} row={row} view={view} now={now} onOpen={props.onOpen} />
					))}
				</div>
			)}
		</section>
	);
}

/** The heading's spoken name: what it shows first, then what it does (WCAG 2.5.3), naming the terminal only when the label does not. */
function workflowOpenName(row: WorkflowsHomeRow): string {
	const label = workflowRowLabel(row);
	return label === row.terminalTitle ? `${label}, open terminal` : `${label}, open terminal ${row.terminalTitle}`;
}

function WorkflowColumn(props: {
	readonly row: WorkflowsHomeRow;
	readonly view: WorkflowsHomeView;
	readonly now: number;
	readonly onOpen: (row: WorkflowsHomeRow) => void;
}) {
	const { row, view, now } = props;
	const showProject = view.group !== 'project';
	const context = workflowRowContext(row, view.group);
	const label = workflowRowLabel(row);
	const workflow = row.view.state === 'attached' ? row.view.workflow : undefined;
	// The same arrangement as the panel: brackets from dependencies (ADR-0128).
	const stages = useMemo(
		() =>
			workflow === undefined
				? undefined
				: {
						analysis: analyzeStages(workflow.steps),
						byId: new Map(workflow.steps.map((step) => [step.id, step])),
					},
		[workflow],
	);
	const since = workflow === undefined ? undefined : elapsed(workflow, now);
	const progress =
		workflow === undefined
			? undefined
			: row.tone === 'done'
				? `${row.done} of ${row.total} done · finished`
				: `${row.done} of ${row.total} done${since === undefined ? '' : ` · ${since} elapsed`}`;
	return (
		<article
			className="workflows-home__column"
			data-tone={row.tone}
			data-workflows-home-column={row.terminalTitle}
			aria-label={`${workflowRowSpoken(row)}${row.tone === 'alert' ? ', needs you' : ''}`}
		>
			<header className="workflows-home__column-head">
				<div className="workflows-home__summary">
					<span className="workflow-eyebrow">
						Workflow
						{showProject ? (
							<span className="workflows-home__project">
								<span
									className="workflows-home__swatch"
									style={{ background: row.projectColor }}
									aria-hidden="true"
								/>
								{row.projectTitle}
							</span>
						) : null}
					</span>
					{/* The heading is the column's open control (#839): no separate button takes its width. */}
					<Button
						kind="quiet"
						className="workflows-home__title"
						aria-label={workflowOpenName(row)}
						data-workflows-home-open={row.terminalTitle}
						onClick={() => props.onOpen(row)}
					>
						<span className="workflow-name">{label}</span>
					</Button>
					{context.name === undefined ? null : (
						<span className="workflow-subname">{context.name}</span>
					)}
					{context.terminalTitle === undefined ? null : (
						<span className="workflows-home__terminal">{context.terminalTitle}</span>
					)}
					{progress === undefined ? null : <span className="workflow-progress">{progress}</span>}
					{row.tone === 'alert' ? (
						// Said in words too: the red edge alone would be colour only.
						<span className="workflows-home__needs" aria-hidden="true">
							Needs you
						</span>
					) : null}
				</div>
			</header>
			{workflow === undefined || stages === undefined ? (
				<p className="workflows-home__unrestorable" role="status">
					This terminal’s workflow could not be restored.
				</p>
			) : (
				<>
					{workflow.openingPrompt === '' ? null : (
						<details className="workflow-brief">
							<summary>Brief</summary>
							<p className="workflow-text">{workflow.openingPrompt}</p>
						</details>
					)}
					<ol className="workflow-steps workflows-home__steps">
						{renderStages(stages.analysis.tree, stages.byId, (step) => {
							const highlighted = isHighlighted(step.status);
							const after = unimpliedDependencies(stages.analysis, step.id).flatMap(
								(id) => {
									const title = stages.byId.get(id)?.title;
									return title === undefined ? [] : [title];
								},
							);
							const time = stepTime(step, now);
							const showNote =
								step.note !== '' && (view.notes !== 'current' || highlighted);
							return (
								<li
									key={step.id}
									className={`workflow-step${highlighted ? ' workflow-step--active' : ''}${step.status === 'skipped' ? ' workflow-step--skipped' : ''}`}
									data-status={step.status}
								>
									<WorkflowStepMarker step={step} labelled={false} />
									<div className="workflow-step-body">
										<span className="workflow-step-title">
											{step.title}
											<span className="workflow-visually-hidden">
												{`, ${statusLabel(step.status)}`}
											</span>
										</span>
										{after.length === 0 ? null : (
											<span className="workflow-step-after">
												after {after.join(', ')}
											</span>
										)}
										{showNote ? (
											<span className="workflow-step-note workflow-text workflows-home__note">
												{step.note}
											</span>
										) : null}
									</div>
									{time === undefined ? null : (
										<span className="workflow-step-time">{time}</span>
									)}
								</li>
							);
						})}
					</ol>
				</>
			)}
		</article>
	);
}
