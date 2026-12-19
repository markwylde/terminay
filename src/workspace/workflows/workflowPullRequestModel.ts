/**
 * The pull request shown beside a workflow: the one its agent named, or the
 * one of the folder holding its terminal, worded as that folder's row words it.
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
	/** Absent when the address an agent gave ends with none. */
	number?: number;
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

/** The number a pull request's address ends with, whatever forge it is on. */
function pullRequestNumber(url: string): number | undefined {
	try {
		const found = /\/(\d{1,9})\/?$/u.exec(new URL(url).pathname)?.[1];
		return found === undefined ? undefined : Number(found);
	} catch {
		return undefined;
	}
}

/** Every pull request the server's folders have, by its address. */
export type PullRequestFacts = ReadonlyMap<
	string,
	WorkspaceInventoryWorktreeFacts
>;

export function pullRequestFacts(
	inventoryByProject: Readonly<
		Record<
			string,
			readonly Readonly<{ worktree?: WorkspaceInventoryWorktreeFacts }>[]
		>
	>,
): PullRequestFacts {
	const facts = new Map<string, WorkspaceInventoryWorktreeFacts>();
	for (const entries of Object.values(inventoryByProject))
		for (const { worktree } of entries)
			if (worktree?.pullRequest !== undefined)
				facts.set(worktree.pullRequest.url, worktree);
	return facts;
}

/**
 * The pull request beside a workflow (ADR-0221): the one its agent named,
 * with its state and checks when a folder on the server has the same one;
 * without a name, the one of its terminal's folder.
 */
export function namedPullRequest(
	url: string,
	known: PullRequestFacts,
	folder?: WorkspaceInventoryWorktreeFacts,
): WorkflowPullRequestView | undefined {
	if (url === '') return workflowPullRequest(folder);
	const facts = known.get(url);
	if (facts !== undefined) return workflowPullRequest(facts);
	const number = pullRequestNumber(url);
	const chip = number === undefined ? 'Pull request' : `PR #${number}`;
	return Object.freeze({
		...(number === undefined ? {} : { number }),
		chip,
		url,
		words: chip,
		linkName: `${number === undefined ? 'Pull request' : `Pull request #${number}`}. Open in browser`,
		tooltip: url,
	});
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
