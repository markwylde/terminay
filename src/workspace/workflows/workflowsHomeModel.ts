/**
 * What Home's Workflows section shows, as pure functions.
 *
 * A row is a workflow joined to its owner: the dashboard's row for its
 * terminal, which names its project and is what activation acts on, or its
 * bot. An open workflow whose terminal the dashboard does not list is never
 * shown, so the section cannot name or open a terminal outside the window's
 * reach. Rows are keyed by server, so ids are never compared across servers.
 */

import type { SessionWorkflow, WorkflowStepStatus } from '@terminay/client-core';
import type { DashboardServerSource } from '../crossServerRows.ts';
import { buildDashboardGroups, type DashboardPanelRow } from '../dashboardRows.ts';
import { doneCount, isCurrentStep, isFinished } from './workflowPanelModel.ts';
import { workflowsByTerminal } from './workflowOwnership.ts';
import {
	namedPullRequest,
	pullRequestFacts,
	type WorkflowPullRequestView,
} from './workflowPullRequestModel.ts';
import type {
	WorkflowsHomeSort,
	WorkflowsHomeStatus,
	WorkflowsHomeView,
} from './workflowsHomeView.ts';

export type WorkflowsHomeTone = 'alert' | 'running' | 'done' | 'idle';

export const UNRESTORABLE_WORKFLOW_NAME = 'Workflow could not be restored';

export type WorkflowsHomeRow = Readonly<{
	key: string;
	serverId: string;
	sessionId: string;
	view: SessionWorkflow;
	/** The workflow's name, or what an unrestorable one is called. */
	name: string;
	/** The workflow's title; empty for none. */
	title: string;
	/** Whose it is; `ended` is a terminal's workflow that is over. */
	owner: 'terminal' | 'bot' | 'ended';
	/** The terminal's title, the bot's name, or that it has ended when no
	 * terminal is left to name. */
	ownerTitle: string;
	/** The project, or for a bot's workflow the bot, which groups as one. */
	projectKey: string;
	projectId: string;
	projectTitle: string;
	projectColor: string;
	/** The dashboard's row for the terminal: what activation is given. */
	panel?: DashboardPanelRow;
	botId?: string;
	pullRequest?: WorkflowPullRequestView;
	tone: WorkflowsHomeTone;
	done: number;
	total: number;
	/** Share of steps done, 0 to 1. */
	fraction: number;
	/** Latest start or end time of any step, or null before any. */
	lastChange: number | null;
}>;

/** The workflows a client holds, by server. */
export type WorkflowsByServer = ReadonlyMap<
	string,
	Readonly<{ all: readonly SessionWorkflow[] }>
>;

/** Highlighted in a column, and kept by Current only: the panel's rule. */
export function isHighlighted(status: WorkflowStepStatus): boolean {
	return isCurrentStep(status);
}

export function workflowTone(view: SessionWorkflow): WorkflowsHomeTone {
	if (view.state === 'unrestorable')
		return view.endedAt === null ? 'alert' : 'idle';
	const { steps } = view.workflow;
	if (isFinished(view.workflow)) return 'done';
	// Nobody is left to answer in a terminal whose session has ended.
	if (view.endedAt !== null) return 'idle';
	if (steps.some((step) => step.status === 'failed' || step.status === 'needs_input'))
		return 'alert';
	if (steps.some((step) => step.status === 'running')) return 'running';
	return 'idle';
}

function lastChangeOf(view: SessionWorkflow): number | null {
	if (view.state !== 'attached') return null;
	let latest: number | null = null;
	for (const step of view.workflow.steps) {
		for (const time of [step.startedAt, step.endedAt]) {
			if (time !== null && (latest === null || time > latest)) latest = time;
		}
	}
	return latest;
}

const projectKeyOf = (serverId: string, projectId: string) => `${serverId}:${projectId}`;

/** A bot as Home names it. */
export type WorkflowsHomeBot = Readonly<{
	serverId: string;
	bot: Readonly<{ id: string; name: string; colour: string }>;
}>;

/** What a row says of a workflow that is over before it was finished. */
export const WORKFLOW_ENDED = 'Ended';
const DAY_MS = 24 * 60 * 60 * 1000;

/** When a finished workflow's last step ended; null while unfinished. */
function finishedAt(view: SessionWorkflow): number | null {
	return view.state === 'attached' && isFinished(view.workflow)
		? lastChangeOf(view)
		: null;
}

/**
 * Every workflow Home lists (ADR-0221): those on a terminal the dashboard
 * lists, in dashboard order, then the bots', then those that have ended in a
 * project it lists. The last two leave after a day.
 */
export function buildWorkflowRows(
	sources: readonly DashboardServerSource[],
	workflows: WorkflowsByServer,
	bots: readonly WorkflowsHomeBot[] = [],
	now: number = Date.now(),
): readonly WorkflowsHomeRow[] {
	const rows: WorkflowsHomeRow[] = [];
	for (const source of sources) {
		const { serverId } = source;
		const server = workflows.get(serverId);
		if (server === undefined || server.all.length === 0) continue;
		const known = pullRequestFacts(source.inventoryByProject);
		const add = (
			view: SessionWorkflow,
			owner: Pick<
				WorkflowsHomeRow,
				| 'owner'
				| 'ownerTitle'
				| 'projectKey'
				| 'projectId'
				| 'projectTitle'
				| 'projectColor'
				| 'panel'
				| 'botId'
			>,
		) => {
			const attached = view.state === 'attached';
			const total = attached ? view.workflow.steps.length : 0;
			const done = attached ? doneCount(view.workflow) : 0;
			const pullRequest = attached
				? namedPullRequest(
						view.workflow.pullRequestUrl,
						known,
						owner.panel?.worktree,
					)
				: undefined;
			rows.push(
				Object.freeze({
					...owner,
					key: `${serverId}:${view.id}`,
					serverId,
					sessionId: view.sessionId,
					view,
					name: attached ? view.workflow.name : UNRESTORABLE_WORKFLOW_NAME,
					title: attached ? view.workflow.title : '',
					...(pullRequest === undefined ? {} : { pullRequest }),
					tone: workflowTone(view),
					done,
					total,
					fraction: total === 0 ? 0 : done / total,
					lastChange: lastChangeOf(view),
				}),
			);
		};
		const byTerminal = workflowsByTerminal(server.all);
		const panels = new Map<
			string,
			{ panel: DashboardPanelRow; projectId: string }
		>();
		for (const group of buildDashboardGroups(
			source.projects,
			source.inventoryByProject,
		))
			for (const panel of group.panels) {
				if (panel.sessionId !== undefined)
					panels.set(panel.sessionId, {
						panel,
						projectId: group.project.projectId,
					});
				for (const view of byTerminal.get(panel.sessionId ?? '') ?? [])
					add(view, {
						owner: 'terminal',
						ownerTitle: panel.title,
						projectKey: projectKeyOf(serverId, group.project.projectId),
						projectId: group.project.projectId,
						projectTitle: group.project.title,
						projectColor: group.project.color,
						panel,
					});
			}
		for (const view of server.all) {
			if (view.owner.kind === 'bot') {
				const { botId } = view.owner;
				const bot = bots.find(
					(entry) => entry.serverId === serverId && entry.bot.id === botId,
				)?.bot;
				const finished = finishedAt(view);
				if (bot === undefined || (finished !== null && finished < now - DAY_MS))
					continue;
				add(view, {
					owner: 'bot',
					ownerTitle: bot.name,
					projectKey: `${serverId}:bot:${botId}`,
					projectId: '',
					projectTitle: bot.name,
					projectColor: bot.colour,
					botId,
				});
			} else if (view.endedAt !== null && view.endedAt >= now - DAY_MS) {
				// Its tab may have moved since the workflow was read.
				const place = panels.get(view.sessionId);
				const projectId = place?.projectId ?? view.projectId;
				const project = source.projects.find((each) => each.id === projectId);
				if (project === undefined) continue;
				const panel = place?.panel;
				add(view, {
					owner: 'ended',
					ownerTitle: panel?.title ?? WORKFLOW_ENDED,
					projectKey: projectKeyOf(serverId, project.id),
					projectId: project.id,
					projectTitle: project.title,
					projectColor: project.color,
					...(panel === undefined ? {} : { panel }),
				});
			}
		}
	}
	return Object.freeze(rows);
}

/**
 * What Home calls a workflow: its title, or its terminal's title. The name
 * says only which routine it is, and many workflows share one, so it serves
 * only where there is no terminal to name.
 */
export function homeWorkflowLabel(
	workflow: Readonly<{
		title: string;
		name: string;
		ownerTitle: string;
		owner: WorkflowsHomeRow['owner'];
	}>,
): string {
	if (workflow.title !== '') return workflow.title;
	return workflow.owner === 'bot' ||
		(workflow.owner === 'ended' && workflow.ownerTitle === WORKFLOW_ENDED)
		? workflow.name
		: workflow.ownerTitle;
}

/** A row's label; an unrestorable workflow keeps saying so. */
export function workflowRowLabel(row: WorkflowsHomeRow): string {
	return row.view.state === 'attached' ? homeWorkflowLabel(row) : row.name;
}

/** The name and terminal title, without what the label or a group already says. */
export function workflowRowContext(
	row: WorkflowsHomeRow,
	group: WorkflowsHomeView['group'],
): Readonly<{ name?: string; ownerTitle?: string }> {
	const label = workflowRowLabel(row);
	return {
		...(group === 'workflow' || row.name === label ? {} : { name: row.name }),
		// A bot stands where a project does, so grouping by that names it.
		...(row.ownerTitle === label ||
		(row.owner === 'bot' && group === 'project')
			? {}
			: { ownerTitle: row.ownerTitle }),
	};
}

/** The row in one accessible phrase: its label, and its terminal if not that. */
export function workflowRowSpoken(row: WorkflowsHomeRow): string {
	const label = workflowRowLabel(row);
	return row.ownerTitle === label ? label : `${label}, ${row.ownerTitle}`;
}

/** How many rows need the user, whatever the section's filters. */
export function needsYouCount(rows: readonly WorkflowsHomeRow[]): number {
	return rows.filter((row) => row.tone === 'alert').length;
}

const TONE_RANK: Readonly<Record<WorkflowsHomeTone, number>> = {
	alert: 0,
	running: 1,
	idle: 2,
	done: 3,
};

const newestFirst = (a: number | null, b: number | null) => {
	if (a === b) return 0;
	if (a === null) return 1;
	if (b === null) return -1;
	return b - a;
};

export function compareWorkflowRows(
	sort: WorkflowsHomeSort,
): (a: WorkflowsHomeRow, b: WorkflowsHomeRow) => number {
	const tieBreak = (a: WorkflowsHomeRow, b: WorkflowsHomeRow) =>
		a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
	switch (sort) {
		case 'recent':
			return (a, b) => newestFirst(a.lastChange, b.lastChange) || tieBreak(a, b);
		case 'progress':
			return (a, b) => b.fraction - a.fraction || tieBreak(a, b);
		case 'name':
			return (a, b) =>
				workflowRowLabel(a).localeCompare(workflowRowLabel(b)) ||
				a.name.localeCompare(b.name) ||
				a.ownerTitle.localeCompare(b.ownerTitle) ||
				tieBreak(a, b);
		default:
			return (a, b) =>
				TONE_RANK[a.tone] - TONE_RANK[b.tone] ||
				newestFirst(a.lastChange, b.lastChange) ||
				tieBreak(a, b);
	}
}

export type WorkflowsHomeProject = Readonly<{
	key: string;
	title: string;
	color: string;
	count: number;
	included: boolean;
}>;

export type WorkflowsHomeGroupModel = Readonly<{
	key: string;
	title: string;
	/** Set when grouped by project. */
	color?: string;
	rows: readonly WorkflowsHomeRow[];
	counts: Readonly<Record<WorkflowsHomeStatus, number>>;
	folded: boolean;
}>;

export type WorkflowsHomeModel = Readonly<{
	/** Every row there is. */
	total: number;
	/** The rows shown, in order. */
	shown: readonly WorkflowsHomeRow[];
	/** Set while grouped. */
	groups?: readonly WorkflowsHomeGroupModel[];
	/** Per status, over the included projects. */
	statusCounts: Readonly<Record<WorkflowsHomeStatus, number>>;
	projects: readonly WorkflowsHomeProject[];
}>;

function countTones(rows: readonly WorkflowsHomeRow[]) {
	return Object.freeze({
		alert: rows.filter((row) => row.tone === 'alert').length,
		running: rows.filter((row) => row.tone === 'running').length,
		done: rows.filter((row) => row.tone === 'done').length,
	});
}

function matchesText(row: WorkflowsHomeRow, text: string): boolean {
	const needle = text.trim().toLocaleLowerCase();
	if (needle === '') return true;
	return [row.title, row.name, row.ownerTitle, row.projectTitle].some((field) =>
		field.toLocaleLowerCase().includes(needle),
	);
}

/** The rows a view shows, sorted, grouped, and counted. */
export function applyWorkflowsHomeView(
	rows: readonly WorkflowsHomeRow[],
	view: WorkflowsHomeView,
): WorkflowsHomeModel {
	const excluded = new Set(view.excludedProjects);
	const projectsByKey = new Map<string, { title: string; color: string; count: number }>();
	for (const row of rows) {
		const project = projectsByKey.get(row.projectKey);
		if (project === undefined)
			projectsByKey.set(row.projectKey, {
				title: row.projectTitle,
				color: row.projectColor,
				count: 1,
			});
		else project.count += 1;
	}
	const projects = [...projectsByKey].map(([key, project]) =>
		Object.freeze({ key, ...project, included: !excluded.has(key) }),
	);
	const included = rows.filter((row) => !excluded.has(row.projectKey));
	const statusCounts = countTones(included);
	const statuses = new Set<WorkflowsHomeTone>(view.statuses);
	const shown = included
		.filter((row) => view.showFinished || row.tone !== 'done')
		.filter((row) => statuses.size === 0 || statuses.has(row.tone))
		.filter((row) => matchesText(row, view.text))
		.sort(compareWorkflowRows(view.sort));

	let groups: WorkflowsHomeGroupModel[] | undefined;
	if (view.group !== 'none') {
		const folded = new Set(view.folded);
		const byKey = new Map<string, WorkflowsHomeRow[]>();
		for (const row of shown) {
			const key = view.group === 'project' ? row.projectKey : `workflow:${row.name}`;
			const bucket = byKey.get(key);
			if (bucket === undefined) byKey.set(key, [row]);
			else bucket.push(row);
		}
		// `shown` is sorted, so each group is placed by its first member.
		groups = [...byKey].map(([key, members]) => {
			const first = members[0] as WorkflowsHomeRow;
			return Object.freeze({
				key,
				title: view.group === 'project' ? first.projectTitle : first.name,
				...(view.group === 'project' ? { color: first.projectColor } : {}),
				rows: Object.freeze(members),
				counts: countTones(members),
				folded: folded.has(key),
			});
		});
	}

	return Object.freeze({
		total: rows.length,
		shown: Object.freeze(shown),
		...(groups === undefined ? {} : { groups: Object.freeze(groups) }),
		statusCounts,
		projects: Object.freeze(projects),
	});
}
