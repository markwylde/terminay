import type { SessionWorkflow } from '@terminay/client-core';
import type { StatusName } from '@terminay/design-system';
import { isFinished } from './workflowPanelModel.ts';

/**
 * A workflow's state in one of the eight shared words. One that has ended
 * never asks for the user: nothing there can answer.
 */
export function workflowViewStatus(view: SessionWorkflow): StatusName {
	if (view.state !== 'attached') 
		return view.endedAt === null ? 'needs-you' : 'stopped';
	const { steps } = view.workflow;
	if (isFinished(view.workflow)) return 'done';
	if (view.endedAt !== null) return 'stopped';
	if (steps.some((step) => step.status === 'needs_input')) return 'needs-you';
	if (steps.some((step) => step.status === 'failed')) return 'failed';
	if (steps.some((step) => step.status === 'running')) return 'working';
	return 'idle';
}
