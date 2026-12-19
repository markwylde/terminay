import {
	composeWorkflowGoal,
	flattenTypedText,
	WORKFLOW_LAUNCH_INSTRUCTION,
	WORKFLOW_RESUME_INSTRUCTION,
} from '@terminay/protocol';
import { WorkflowServiceError } from './errors.js';
import { WORKFLOW_LIMITS } from './types.js';

/**
 * The only text a workflow ever causes Terminay to type (ADR-0097), built
 * here, server-side, from fixed words; a client names a template or a
 * terminal, never the text. It is typed as one line (`typedWorkflowGoal`).
 */

function compose(openingPrompt: string, instruction: string): string {
	const text = composeWorkflowGoal(openingPrompt, instruction);
	const bytes = Buffer.byteLength(text, 'utf8');
	if (bytes > WORKFLOW_LIMITS.maxLaunchTextBytes)
		throw new WorkflowServiceError(
			'invalid_workflow',
			`the text to type is ${bytes} bytes; the limit is ${WORKFLOW_LIMITS.maxLaunchTextBytes}`,
			{ field: 'launchText', size: bytes, limit: WORKFLOW_LIMITS.maxLaunchTextBytes },
		);
	// Bounded as composed, so a text that fits only once flattened is refused.
	return flattenTypedText(text);
}

export { WORKFLOW_LAUNCH_INSTRUCTION, WORKFLOW_RESUME_INSTRUCTION };

/**
 * `workflowId` is given when the terminal has other unfinished workflows, so
 * the agent knows which one is meant. The id is the server's own.
 */
function naming(instruction: string, workflowId: string | undefined): string {
	return workflowId === undefined
		? instruction
		: `${instruction} This terminal has several workflows: work on the one with the id ${workflowId}, and pass it as workflow_id.`;
}

export function workflowLaunchText(
	openingPrompt: string,
	workflowId?: string,
): string {
	return compose(
		openingPrompt,
		naming(WORKFLOW_LAUNCH_INSTRUCTION, workflowId),
	);
}

export function workflowResumeText(
	openingPrompt: string,
	workflowId?: string,
): string {
	return compose(
		openingPrompt,
		naming(WORKFLOW_RESUME_INSTRUCTION, workflowId),
	);
}
