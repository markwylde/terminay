/**
 * The pull request Home shows beside a workflow (issue #1093): the one of the
 * folder holding the workflow's terminal, worded as that folder's row words it.
 *
 * The facts are the worktree properties a forge extension published for the
 * folder; Home neither asks a forge nor holds a credential. A folder without a
 * pull request gives nothing, so a workflow there looks as it does without
 * any forge extension.
 */

import {
	type ChecksTone,
	checksChip,
	checksTone,
	pullRequestAccessibleName,
	pullRequestChip,
	pullRequestTitle,
} from '../../components/folders/worktreePropertyPresentation.ts';
import type { WorkspaceInventoryWorktreeFacts } from '../workspaceInventory.ts';

export type WorkflowPullRequestChecks = Readonly<{
	/** `2`, with `word` after it: `2 failed`, `3 running`, `12 passed`. */
	count: number;
	word: string;
	tone: ChecksTone;
	/** Every count in words, for a tooltip and assistive technology. */
	label: string;
}>;

export type WorkflowPullRequestView = Readonly<{
	number: number;
	/** `PR #285`. */
	chip: string;
	/** Absent while the pull request is open. */
	state?: string;
	url: string;
	checks?: WorkflowPullRequestChecks;
	/** `PR #285 merged · 2 failed`: what a row that is one control says. */
	words: string;
	/** The link's accessible name: number, state, title, and where it opens. */
	linkName: string;
	/** The link's tooltip: number, title, state, and any merge conflict. */
	tooltip: string;
}>;

function checksLabel(
	checks: NonNullable<WorkspaceInventoryWorktreeFacts['checks']>,
): string {
	const parts = [
		`${checks.failed} failed`,
		`${checks.passed} passed`,
		`${checks.pending} pending`,
	];
	if (checks.skipped > 0) parts.push(`${checks.skipped} skipped`);
	return `Checks: ${parts.join(', ')}`;
}

/** What Home shows for a folder's pull request, or nothing without one. */
export function workflowPullRequest(
	facts: WorkspaceInventoryWorktreeFacts | undefined,
): WorkflowPullRequestView | undefined {
	const pullRequest = facts?.pullRequest;
	if (pullRequest === undefined) return undefined;
	const chip = pullRequestChip(pullRequest);
	const raw = facts?.checks;
	// Only checks that ran are shown: every one skipped, or none, says nothing.
	const checks =
		raw === undefined || raw.failed + raw.pending + raw.passed === 0
			? undefined
			: Object.freeze({
					...checksChip(raw),
					tone: checksTone(raw),
					label: checksLabel(raw),
				});
	const head = `${chip.prefix} ${chip.number}${chip.state === undefined ? '' : ` ${chip.state}`}`;
	return Object.freeze({
		number: pullRequest.number,
		chip: `${chip.prefix} ${chip.number}`,
		...(chip.state === undefined ? {} : { state: chip.state }),
		url: pullRequest.url,
		...(checks === undefined ? {} : { checks }),
		words:
			checks === undefined ? head : `${head} · ${checks.count} ${checks.word}`,
		linkName: pullRequestAccessibleName(pullRequest),
		tooltip: pullRequestTitle(pullRequest),
	});
}
