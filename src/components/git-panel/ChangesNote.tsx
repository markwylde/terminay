import { EmptyState, Placeholder } from '@terminay/design-system';
import type { JSX } from 'react';

/** One sentence where the changes would be: why there are none to list. */
export function ChangesNote({ text }: { text: string }): JSX.Element {
	return (
		<div className="git-panel__message">
			<EmptyState text={text} />
		</div>
	);
}

/** Rows where the changes will be, said to a screen reader as Loading. */
export function ChangesLoading(): JSX.Element {
	return (
		<div className="git-panel__message">
			<Placeholder rows={3} waitingFor="Loading changes" />
		</div>
	);
}
