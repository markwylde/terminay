import { Button } from '@terminay/design-system';
import { CircleCheck, CircleDashed, CircleX, GitPullRequest } from 'lucide-react';
import { createContext, type MouseEvent, type ReactElement, useContext } from 'react';
import type { ChecksTone } from '../../components/folders/worktreePropertyPresentation.ts';
import type { WorkflowPullRequestView } from './workflowPullRequestModel.ts';
import './WorkflowPullRequest.css';

const CHECKS_ICON: Readonly<Record<ChecksTone, typeof CircleX>> = {
	failed: CircleX,
	pending: CircleDashed,
	passed: CircleCheck,
};

/**
 * Opens a pull request's URL through the guarded external-link path. Home's
 * Workflows section provides it once for every view it draws.
 */
export const OpenPullRequestContext = createContext<(url: string) => void>(() => {});

/**
 * A workflow's pull request as a link that opens it in the browser, with its
 * checks beside it as plain text. The link never opens the terminal: a press
 * stops here, whatever card or column holds it.
 */
export function WorkflowPullRequest(
	props: Readonly<{
		pullRequest: WorkflowPullRequestView;
	}>,
): ReactElement {
	const { pullRequest } = props;
	const open = useContext(OpenPullRequestContext);
	const checks = pullRequest.checks;
	const Mark = checks === undefined ? undefined : CHECKS_ICON[checks.tone];
	return (
		<span
			className="workflow-pr"
			data-workflow-pull-request={String(pullRequest.number)}
		>
			<Button
				kind="quiet"
				icon={GitPullRequest}
				className="workflow-pr__link"
				aria-label={pullRequest.linkName}
				title={pullRequest.tooltip}
				data-workflow-pull-request-open={String(pullRequest.number)}
				onClick={(event: MouseEvent) => {
					event.stopPropagation();
					open(pullRequest.url);
				}}
			>
				{pullRequest.chip}
				{pullRequest.state === undefined ? null : (
					<span className="workflow-pr__state">{pullRequest.state}</span>
				)}
			</Button>
			{checks === undefined || Mark === undefined ? null : (
				<span
					className={`workflow-pr__checks workflow-pr__checks--${checks.tone}`}
					title={checks.label}
					data-workflow-pull-request-checks={checks.tone}
				>
					<Mark size={12} aria-hidden="true" />
					<span aria-hidden="true">{`${checks.count} ${checks.word}`}</span>
					<span className="workflow-visually-hidden">{checks.label}</span>
				</span>
			)}
		</span>
	);
}
