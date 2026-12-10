import type { FileViewerMode } from '../../types/fileViewer';

/** Where the panel's last Git query for its file stands. */
export type DiffQueryStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface DiffAvailabilityInput {
	/** The repository answer's own verdict, when a query succeeded. */
	readonly repoCanDiff?: boolean;
	/** False only when the server reported that Git is missing. */
	readonly gitAvailable?: boolean;
	readonly isTracked?: boolean;
	readonly status: DiffQueryStatus;
}

export interface DiffAvailability {
	readonly canDiff: boolean;
	/** Why Diff cannot be selected; absent when it can. */
	readonly unavailableReason?: string;
}

/**
 * Whether the Diff view can be selected. A failed Git query keeps Diff
 * selectable, so the Diff view shows the query's real error and selecting it
 * asks Git again. A failed query never yields the "not tracked" reason; before
 * the first query (`idle`) Diff stays unavailable, as it always has.
 */
export function diffAvailability(
	input: DiffAvailabilityInput,
): DiffAvailability {
	if (
		input.repoCanDiff === true ||
		input.isTracked === true ||
		input.status === 'loading' ||
		input.status === 'error'
	)
		return { canDiff: true };
	if (input.gitAvailable === false)
		return {
			canDiff: false,
			unavailableReason: 'Diff needs Git, which is not available here.',
		};
	return {
		canDiff: false,
		unavailableReason: 'Nothing to compare: this file is not tracked by Git.',
	};
}

/**
 * Whether a change to the file should ask Git again: always while Diff or
 * Tasks is showing, and in any view after the last query failed, so a
 * transient failure does not leave Diff stale.
 */
export function shouldRefreshDiffAfterChange(
	mode: FileViewerMode,
	status: DiffQueryStatus,
): boolean {
	return mode === 'diff' || mode === 'tasks' || status === 'error';
}
