/**
 * A terminal's several workflows (ADR-0221), as pure functions: which one its
 * panel opens, and the one picture its dial and narrow rows draw of them all.
 */

import type { SessionWorkflow, WorkflowOwner } from '@terminay/client-core';
import { workflowHeading } from './workflowPanelModel.ts';

type Attached = Extract<SessionWorkflow, { state: 'attached' }>;

/** A server's workflows that are on a terminal now, by session, oldest first. */
export function workflowsByTerminal(
	all: readonly SessionWorkflow[],
): ReadonlyMap<string, readonly SessionWorkflow[]> {
	const map = new Map<string, SessionWorkflow[]>();
	for (const view of all) {
		if (view.owner.kind !== 'terminal' || view.endedAt !== null) continue;
		const list = map.get(view.sessionId);
		if (list === undefined) map.set(view.sessionId, [view]);
		else list.push(view);
	}
	for (const list of map.values())
		list.sort((a, b) => createdAt(a) - createdAt(b));
	return map;
}

function createdAt(view: SessionWorkflow): number {
	return view.state === 'attached' ? view.workflow.createdAt : 0;
}

/**
 * The workflow a panel opens: the chosen one while it is there, else the
 * newest unfinished, else the newest.
 */
export function openWorkflow(
	views: readonly SessionWorkflow[],
	chosen?: string,
): SessionWorkflow | undefined {
	return (
		views.find((view) => view.id === chosen) ??
		views.filter((view) => view.state === 'attached' && view.unfinished).at(-1) ??
		views.at(-1)
	);
}

/**
 * Every step of a terminal's workflows as one view, for its dial and its line
 * in a narrow row. With one workflow it is that workflow.
 */
export function mergedWorkflow(
	views: readonly SessionWorkflow[],
): SessionWorkflow | undefined {
	const attached = views.filter(
		(view): view is Attached => view.state === 'attached',
	);
	const main = openWorkflow(attached) as Attached | undefined;
	if (main === undefined || attached.length === 1) return main ?? views[0];
	return Object.freeze({
		...main,
		workflow: Object.freeze({
			...main.workflow,
			id: attached.map((view) => view.id).join('+'),
			steps: Object.freeze(attached.flatMap((view) => view.workflow.steps)),
		}),
		readyStepIds: Object.freeze(
			attached.flatMap((view) => view.readyStepIds),
		),
		unfinished: attached.some((view) => view.unfinished),
	});
}

/** What an entry in a list of workflows calls it. */
export function workflowEntryLabel(view: SessionWorkflow): string {
	return view.state === 'attached'
		? workflowHeading(view.workflow)
		: 'Workflow could not be restored';
}

export function ownerKeyOf(owner: WorkflowOwner): string {
	return owner.kind === 'terminal'
		? `terminal:${owner.sessionId}`
		: `bot:${owner.botId}`;
}
