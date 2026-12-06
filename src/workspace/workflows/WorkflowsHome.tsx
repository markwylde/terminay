/**
 * Home's Workflows section: every workflow on a terminal the dashboard lists,
 * with filters, grouping, sort and density. Wide, it is a collection page:
 * the shared search card and filter row, then Stack (a long card per
 * workflow, with its terminal's workflow bar), Columns (tall columns that
 * scroll sideways) or List (rows). At 600px or less it is compact: Columns
 * stack and scroll with the page, and most options fold behind View options.
 * The page, its header, the cards and every control are the design system's;
 * the columns are the section's own tiles.
 *
 * Read-only (ADR-0097): it never changes a step and never types into a
 * terminal. Its one action opens a workflow's terminal through the
 * dashboard's own activation. Every piece of workflow text is a text node.
 */

import {
	Button,
	CardPart,
	Choice,
	CollectionBar,
	CardGrid,
	CollectionCard,
	ColumnHeads,
	Dark,
	DisplayMenu,
	EmptyState,
	Form,
	GroupHead,
	Icon,
	MenuButton,
	Page,
	PageHeader,
	Placeholder,
	QuickFilters,
	Row,
	Search,
	Section,
	STATUSES,
	Status,
	type StatusName,
	SwitchRow,
	type ViewOption,
	ViewSwitch,
} from '@terminay/design-system';
import { ChevronDown, ChevronUp, Columns3, List, Rows3, SlidersHorizontal } from 'lucide-react';
import { type ReactElement, type RefObject, useContext, useEffect, useMemo, useRef, useState, useId } from 'react';
import { TerminalTitleStoreContext } from '../../shared/useWorkspaceProjection';
import { useCompactHome } from '../compact/CompactHomeContext';
import { WorkflowMap, WorkflowStripSummary } from './WorkflowDrawer';
import { renderStages } from './WorkflowPanel';
import { WorkflowsCompactPage, type WorkflowsCompactTab } from './WorkflowsCompactPage';
import { WORKFLOW_DIAL_TICK_MS, WorkflowDial } from './WorkflowTabBadge';
import { analyzeStages, unimpliedDependencies } from './workflowGraph';
import { WorkflowStepMarker } from './workflowIcons';
import { elapsed, statusLabel, stepTime, stripWords, tabSummary } from './workflowPanelModel';
import {
	applyWorkflowsHomeView,
	isHighlighted,
	type WorkflowsHomeGroupModel,
	type WorkflowsHomeRow,
	workflowRowContext,
	workflowRowLabel,
	workflowRowSpoken,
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
	type WorkflowsHomeViewMode,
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
	/** For tests: whether the section starts narrow, before it is measured. */
	initialCompact?: boolean;
	/** For tests: the Stack cards that start expanded, by row key. */
	initialExpanded?: readonly string[];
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
function useCompact(ref: RefObject<HTMLElement | null>, initial = false): boolean {
	const [compact, setCompact] = useState(initial);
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
	const compact = useCompact(root, props.initialCompact);
	const rows = useLiveTitles(props.rows);
	const model = useMemo(() => applyWorkflowsHomeView(rows, view), [rows, view]);
	const now = useSectionNow(model.shown, props.now);
	const projectCount = new Set(model.shown.map((row) => row.projectKey)).size;
	// A phone's page: its tab and open workflow live here, above the branch,
	// so a round trip to another Home tab or across the breakpoint keeps them.
	const compactHome = useCompactHome();
	const [compactTab, setCompactTab] = useState<WorkflowsCompactTab>('all');
	const [detailKey, setDetailKey] = useState<string>();
	// Which Stack cards show their full step map. Never stored (a reload collapses them).
	const [expanded, setExpanded] = useState<ReadonlySet<string>>(
		() => new Set(props.initialExpanded),
	);
	const expand = (key: string) =>
		setExpanded((current) => {
			const next = new Set(current);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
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
	// Narrow, the section always shows Columns, whatever view it remembers.
	const mode: WorkflowsHomeViewMode = compact ? 'columns' : view.view;
	const toggle = (key: string) =>
		update({
			folded: view.folded.includes(key)
				? view.folded.filter((candidate) => candidate !== key)
				: [...view.folded, key],
		});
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
	} else if (mode !== 'columns') {
		const draw = (members: readonly WorkflowsHomeRow[]) =>
			mode === 'stack' ? (
				<WorkflowStack
					rows={members}
					view={view}
					now={now}
					expanded={expanded}
					onExpand={expand}
					onOpen={props.onOpen}
				/>
			) : (
				<WorkflowList rows={members} view={view} now={now} onOpen={props.onOpen} />
			);
		body = (
			<div className="workflows-home__flow" data-workflows-home-layout={mode}>
				{model.groups === undefined
					? draw(model.shown)
					: model.groups.map((group) => (
							<section
								key={group.key}
								className="workflows-home__group"
								aria-label={group.title}
								data-workflows-home-group={group.title}
							>
								<WorkflowGroupHead
									group={group}
									view={view}
									now={now}
									onToggle={() => toggle(group.key)}
								/>
								{group.folded ? null : draw(group.rows)}
							</section>
						))}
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

	const count = `${model.shown.length} of ${model.total} ${
		model.total === 1 ? 'workflow' : 'workflows'
	}${
		model.shown.length > 0
			? ` · ${projectCount} ${projectCount === 1 ? 'project' : 'projects'}`
			: ''
	}`;
	const hasRows = props.rows.length > 0;
	return (
		<Dark>
			<div
				ref={root}
				className={`home-section workflows-home workflows-home--board workflows-home--notes-${view.notes}${
					view.narrow ? ' workflows-home--narrow' : ''
				}${compact ? ' workflows-home--compact' : ''}${mode === 'columns' ? '' : ' workflows-home--flow'}`}
				data-terminay-home-workflows
				data-workflows-home-compact={compact ? 'true' : 'false'}
				data-workflows-home-view={mode}
			>
				{/* Columns scroll, not the page; Stack, List and narrow, the page is the one scroll area. */}
				<Page
					label="Workflows"
					panes={!compact && mode === 'columns'}
					data={{ 'data-entity': '' }}
					header={
						<PageHeader
							title="Workflows"
							note={
								hasRows && !compact ? <span data-workflows-home-count>{count}</span> : undefined
							}
							actions={
								changed && !compact ? <Button onClick={reset}>Reset view</Button> : undefined
							}
						/>
					}
				>
					{!hasRows ? null : compact ? (
						<WorkflowsCompactToolbar
							view={view}
							model={model}
							changed={changed}
							count={count}
							onChange={update}
							onReset={reset}
						/>
					) : (
						<WorkflowsBar view={view} model={model} onChange={update} />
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
	/** Why it does not apply now: it is dimmed, with this said under it. */
	readonly off?: string | undefined;
	readonly onChange: (value: T) => void;
}) {
	return (
		<Choice
			label={props.label}
			value={props.value}
			options={props.options.map(([value, label]) => ({ value, label }))}
			onChange={(value) => props.onChange(value as T)}
			off={props.off !== undefined}
			{...(props.off === undefined ? {} : { help: props.off })}
			data={{
				'data-workflows-home-menu': props.id,
				'data-workflows-home-off': props.off === undefined ? undefined : 'true',
			}}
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

const VIEW_OPTIONS: ViewOption<WorkflowsHomeViewMode>[] = [
	{ value: 'stack', label: 'Stack', icon: Rows3, data: { 'data-workflows-home-view-option': 'stack' } },
	{ value: 'columns', label: 'Columns', icon: Columns3, data: { 'data-workflows-home-view-option': 'columns' } },
	{ value: 'list', label: 'List', icon: List, data: { 'data-workflows-home-view-option': 'list' } },
];

/** Said under an option of Display that only Columns draws. */
const COLUMNS_ONLY = 'Applies to Columns';

/** Including or leaving out projects, shared by both toolbars. */
function useProjectChoice(view: WorkflowsHomeView, model: ViewModel, onChange: ViewChange) {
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
	return { all, setIncluded, setAll };
}

function toggledStatus(view: WorkflowsHomeView, status: WorkflowsHomeStatus) {
	return view.statuses.includes(status)
		? view.statuses.filter((candidate) => candidate !== status)
		: [...view.statuses, status];
}

/**
 * The wide toolbar: the collection frame. Search and the view switch, then
 * the status filters, Projects, Group, Sort and Display.
 */
function WorkflowsBar(props: {
	readonly view: WorkflowsHomeView;
	readonly model: ViewModel;
	readonly onChange: ViewChange;
}) {
	const { view, model, onChange } = props;
	const { all, setIncluded, setAll } = useProjectChoice(view, model, onChange);
	return (
		<div className="workflows-home__toolbar">
			<CollectionBar
				label="Filter workflows"
				search={
					<Search
						label="Filter workflows"
						hint="Filter by title, name or terminal"
						value={view.text}
						onChange={(text) => onChange({ text: text.slice(0, 200) })}
					/>
				}
				views={
					<ViewSwitch
						label="Workflows view"
						value={view.view}
						options={VIEW_OPTIONS}
						onChange={(next) => onChange({ view: next })}
					/>
				}
				filters={
					<QuickFilters
						label="Status"
						value={[...view.statuses]}
						onToggle={(status) =>
							onChange({ statuses: toggledStatus(view, status as WorkflowsHomeStatus) })
						}
						options={STATUS_OPTIONS.map(([status, label]) => ({
							value: status,
							label,
							count: model.statusCounts[status],
							data: { 'data-workflows-home-status': status },
						}))}
					/>
				}
				menus={
					<>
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
									label: all ? 'Leave out all' : 'Include all',
									line: true,
									onSelect: setAll,
									data: { 'data-workflows-home-projects-all': 'true' },
								},
							]}
						>
							{`Projects: ${projectsLabel(model)}`}
							<Icon of={ChevronDown} />
						</MenuButton>
						<ViewMenu
							id="group"
							label="Group"
							options={GROUP_OPTIONS}
							value={view.group}
							onChange={(group) => onChange({ group })}
						/>
						<ViewMenu
							id="sort"
							label="Sort"
							options={SORT_OPTIONS}
							value={view.sort}
							onChange={(sort) => onChange({ sort })}
						/>
						<DisplayMenu data={{ 'data-workflows-home-display': 'true' }}>
							<WorkflowsDisplayOptions view={view} onChange={onChange} />
						</DisplayMenu>
					</>
				}
			/>
		</div>
	);
}

/**
 * What Display holds: Layout and Notes as choices, Show finished and Narrow
 * columns as switches. Those only Columns draws are dimmed off Columns.
 */
export function WorkflowsDisplayOptions(props: {
	readonly view: WorkflowsHomeView;
	readonly onChange: ViewChange;
}) {
	const { view, onChange } = props;
	const columns = view.view === 'columns';
	const layoutOff = !columns
		? COLUMNS_ONLY
		: view.group === 'none'
			? 'Applies when grouped'
			: undefined;
	return (
		<>
			<ViewChoice
				id="layout"
				label="Layout"
				options={LAYOUT_OPTIONS}
				value={view.layout}
				off={layoutOff}
				onChange={(layout) => onChange({ layout })}
			/>
			<ViewChoice
				id="notes"
				label="Notes"
				options={NOTES_OPTIONS}
				value={view.notes}
				off={columns ? undefined : COLUMNS_ONLY}
				onChange={(notes) => onChange({ notes })}
			/>
			<SwitchRow
				label="Show finished"
				checked={view.showFinished}
				onChange={(showFinished) => onChange({ showFinished })}
				data={{ 'data-workflows-home-toggle': 'finished' }}
			/>
			<SwitchRow
				label="Narrow columns"
				checked={view.narrow}
				off={columns ? undefined : COLUMNS_ONLY}
				onChange={(narrow) => onChange({ narrow })}
				data={{ 'data-workflows-home-toggle': 'narrow' }}
			/>
		</>
	);
}

/** The narrow toolbar: search, status, the count, and View options. */
function WorkflowsCompactToolbar(props: {
	readonly view: WorkflowsHomeView;
	readonly model: ViewModel;
	readonly changed: boolean;
	readonly count: string;
	readonly onChange: ViewChange;
	readonly onReset: () => void;
}) {
	const { view, model, changed, onChange } = props;
	const [optionsOpen, setOptionsOpen] = useState(false);
	const { all, setIncluded, setAll } = useProjectChoice(view, model, onChange);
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
						{STATUS_OPTIONS.map(([status, label]) => (
							<Button
								key={status}
								className={`workflows-home__status workflows-home__status--${status}`}
								data-workflows-home-status={status}
								pressed={view.statuses.includes(status)}
								onClick={() => onChange({ statuses: toggledStatus(view, status) })}
							>
								<span className="workflows-home__dot" aria-hidden="true" />
								{label}
								<span className="workflows-home__chip-count">{model.statusCounts[status]}</span>
							</Button>
						))}
					</fieldset>
					<span className="workflows-home__count" data-workflows-home-count>
						{props.count}
					</span>
				</CardPart>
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
				{optionsOpen ? (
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

/** A group's heading in every view: its name and count, then its tones, and its dials while folded. */
function WorkflowGroupHead(props: {
	readonly group: WorkflowsHomeGroupModel;
	readonly view: WorkflowsHomeView;
	readonly now: number;
	readonly onToggle: () => void;
}) {
	const { group, view, now } = props;
	return (
		<GroupHead
			kind={view.group === 'workflow' ? 'Workflow' : 'Project'}
			swatch={
				group.color === undefined ? undefined : (
					<span
						className="workflows-home__swatch"
						style={{ background: group.color }}
						aria-hidden="true"
					/>
				)
			}
			name={
				view.group === 'workflow' ? (
					<span className="workflows-home__group-title--mono">{group.title}</span>
				) : (
					group.title
				)
			}
			count={group.rows.length}
			summary={
				<>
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
				</>
			}
			expanded={!group.folded}
			onFold={props.onToggle}
			data={{ 'data-workflows-home-fold': group.title }}
		/>
	);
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
			<WorkflowGroupHead group={group} view={view} now={now} onToggle={props.onToggle} />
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

/** A workflow's status in one of the eight words. */
function workflowStatus(row: WorkflowsHomeRow): StatusName {
	if (row.view.state !== 'attached') return 'needs-you';
	const { steps } = row.view.workflow;
	if (steps.some((step) => step.status === 'needs_input')) return 'needs-you';
	if (steps.some((step) => step.status === 'failed')) return 'failed';
	if (row.tone === 'running') return 'working';
	if (row.tone === 'done') return 'done';
	return 'idle';
}

/** What the workflow is doing now, in words, as the terminal's strip says it. */
function currentWords(row: WorkflowsHomeRow): string {
	if (row.view.state !== 'attached') return 'Could not be restored';
	const words = stripWords(row.view.workflow.steps);
	if (typeof words === 'string') return words;
	return words.map((word) => (word.needsYou ? `${word.title} needs you` : word.title)).join(' · ');
}

function elapsedWords(row: WorkflowsHomeRow, now: number): string | undefined {
	if (row.view.state !== 'attached') return undefined;
	return elapsed(row.view.workflow, now);
}

/** Stack: one long card per workflow, its terminal's workflow bar at its foot. */
function WorkflowStack(props: {
	readonly rows: readonly WorkflowsHomeRow[];
	readonly view: WorkflowsHomeView;
	readonly now: number;
	readonly expanded: ReadonlySet<string>;
	readonly onExpand: (key: string) => void;
	readonly onOpen: (row: WorkflowsHomeRow) => void;
}) {
	return (
		<CardGrid stack label="Workflows" data={{ 'data-workflows-home-stack': 'true' }}>
			{props.rows.map((row) => (
				<WorkflowCard
					key={row.key}
					row={row}
					view={props.view}
					now={props.now}
					expanded={props.expanded.has(row.key)}
					onExpand={() => props.onExpand(row.key)}
					onOpen={props.onOpen}
				/>
			))}
		</CardGrid>
	);
}

function WorkflowCard(props: {
	readonly row: WorkflowsHomeRow;
	readonly view: WorkflowsHomeView;
	readonly now: number;
	readonly expanded: boolean;
	readonly onExpand: () => void;
	readonly onOpen: (row: WorkflowsHomeRow) => void;
}) {
	const { row, view, now, expanded } = props;
	const label = workflowRowLabel(row);
	const workflow = row.view.state === 'attached' ? row.view.workflow : undefined;
	const since = elapsedWords(row, now);
	const mapId = `workflows-home-map-${useId()}`;
	const which = [row.name === label ? undefined : row.name, row.terminalTitle === label ? undefined : row.terminalTitle]
		.filter((part) => part !== undefined)
		.join(' · ');
	const where = [
		view.group === 'project' ? undefined : row.projectTitle,
		workflow === undefined ? undefined : row.tone === 'done' ? `finished in ${since ?? '0s'}` : since === undefined ? 'not started' : `${since} elapsed`,
	]
		.filter((part) => part !== undefined)
		.join(' · ');
	return (
		<CollectionCard
			className="workflows-home__card"
			title={label}
			mark={
				view.group === 'project' ? undefined : (
					<span
						className="workflows-home__swatch"
						style={{ background: row.projectColor }}
						aria-hidden="true"
					/>
				)
			}
			detail={[which, where].filter((line) => line !== '')}
			status={<Status status={workflowStatus(row)} />}
			onPress={() => props.onOpen(row)}
			pressLabel={workflowOpenName(row)}
			pressData={{ 'data-workflows-home-open': row.terminalTitle }}
			data={{ 'data-workflows-home-card': row.terminalTitle, 'data-tone': row.tone }}
			controls={
				workflow === undefined ? undefined : (
					<Button
						kind="quiet"
						icon={expanded ? ChevronUp : ChevronDown}
						aria-expanded={expanded}
						aria-controls={mapId}
						data-workflows-home-expand={row.terminalTitle}
						onClick={props.onExpand}
					>
						{expanded ? 'Hide steps' : 'Show steps'}
					</Button>
				)
			}
		>
			<div className="workflow-strip workflows-home__strip" data-workflows-home-strip>
				<WorkflowStripSummary view={row.view} />
			</div>
			{workflow === undefined ? (
				<p className="workflows-home__unrestorable" role="status">
					This terminal’s workflow could not be restored.
				</p>
			) : expanded ? (
				<div className="workflows-home__map" id={mapId} data-workflows-home-map>
					<WorkflowMap workflow={workflow} />
				</div>
			) : null}
		</CollectionCard>
	);
}

/** The List view's columns, after the workflow's name. */
const LIST_GRID = 'minmax(0, 120px) minmax(0, 80px) minmax(0, 220px) minmax(0, 80px)';

/** List: one row per workflow under Workflow, Status, Progress, Current step and Elapsed. */
function WorkflowList(props: {
	readonly rows: readonly WorkflowsHomeRow[];
	readonly view: WorkflowsHomeView;
	readonly now: number;
	readonly onOpen: (row: WorkflowsHomeRow) => void;
}) {
	const { view, now } = props;
	return (
		<Section>
			<Form card label="Workflows">
				<ColumnHeads
					title="Workflow"
					columns={[
						{ label: 'Status' },
						{ label: 'Progress', number: true },
						{ label: 'Current step' },
						{ label: 'Elapsed', number: true },
					]}
					grid={LIST_GRID}
					mark={view.group !== 'project'}
				/>
				{props.rows.map((row) => {
					const attached = row.view.state === 'attached';
					const progress = attached ? `${row.done}/${row.total}` : '—';
					const current = currentWords(row);
					const since = elapsedWords(row, now) ?? '—';
					const context = workflowRowContext(row, view.group);
					const status = workflowStatus(row);
					return (
						<Row
							key={row.key}
							data-workflows-home-list-row={row.terminalTitle}
							data-tone={row.tone}
							{...(view.group === 'project'
								? {}
								: {
										mark: (
											<span
												className="workflows-home__swatch"
												style={{ background: row.projectColor }}
												aria-hidden="true"
											/>
										),
									})}
							title={workflowRowLabel(row)}
							detail={[
								statusWord(status),
								attached ? `${row.done} of ${row.total} done` : undefined,
								current,
								context.terminalTitle,
							]
								.filter((part) => part !== undefined)
								.join(' · ')}
							onPress={() => props.onOpen(row)}
							pressLabel={workflowOpenName(row)}
							pressData={{ 'data-workflows-home-open': row.terminalTitle }}
							grid={LIST_GRID}
							columns={[
								{ value: <Status status={status} /> },
								{ value: progress, number: true },
								{ value: current },
								{ value: since, number: true },
							]}
						/>
					);
				})}
			</Form>
		</Section>
	);
}

function statusWord(status: StatusName): string {
	return STATUSES[status];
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
