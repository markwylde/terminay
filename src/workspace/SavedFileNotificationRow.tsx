/**
 * A file this window saved from a message attachment, as a row of the header
 * Notifications list and of Home's Notifications widget (ADR-0203). The row
 * goes nowhere when pressed; its two actions reveal or open the file through
 * the host's saved-file token (ADR-0202), and a refusal is said on the row.
 */

import { Button, formatAgo, IconButton, Row } from '@terminay/design-system';
import { FileText, X } from 'lucide-react';
import { useState } from 'react';
import { openSavedFile, revealSavedFile } from '../host/nativeActions';
import type { TerminalActivityOverviewItem } from './activityStates';
import {
	openLabel,
	revealLabel,
	revealPlatform,
	SAVED_FILE_HEADLINE,
	type SavedFileNotice,
	savedFileProblemText,
} from './savedFileNotifications';
import { savedFileNotifications } from './useSavedFileNotifications';

const platform = revealPlatform(
	typeof navigator === 'undefined' ? '' : navigator.userAgent,
);

function SavedFileActions({ notice }: { notice: SavedFileNotice }) {
	const [busy, setBusy] = useState<'reveal' | 'open'>();
	const run = (which: 'reveal' | 'open') => {
		// One action at a time: the other waits for this one's answer.
		if (busy !== undefined) return;
		setBusy(which);
		void (which === 'reveal' ? revealSavedFile : openSavedFile)(notice.token)
			.then((ok) =>
				savedFileNotifications.setProblem(
					notice.id,
					ok ? undefined : which === 'reveal' ? 'missing' : 'unopenable',
				),
			)
			.finally(() => setBusy(undefined));
	};
	return (
		<span className="saved-file-notification__actions">
			<Button
				kind="quiet"
				busy={busy === 'reveal'}
				off={busy === 'open'}
				data-terminay-saved-file-reveal={notice.name}
				onClick={() => run('reveal')}
			>
				{revealLabel(platform)}
			</Button>
			{notice.openKind === undefined ? null : (
				<Button
					kind="quiet"
					busy={busy === 'open'}
					off={busy === 'reveal'}
					data-terminay-saved-file-open={notice.name}
					onClick={() => run('open')}
				>
					{openLabel(notice.openKind)}
				</Button>
			)}
		</span>
	);
}

/** The header Notifications list's row. */
export function SavedFileNotificationRow({
	item,
	notice,
	age,
	onDismiss,
}: {
	item: TerminalActivityOverviewItem;
	notice: SavedFileNotice;
	age: string | null;
	onDismiss: (item: TerminalActivityOverviewItem) => void;
}) {
	return (
		<div
			className="terminal-activity-menu__row"
			data-terminay-saved-file-notification={notice.name}
		>
			{/* Nothing to go to: the file is reached through its own actions. */}
			<div className="terminal-activity-menu__item terminal-activity-menu__item--static">
				<span className="saved-file-notification__icon" aria-hidden="true">
					<FileText size={14} />
				</span>
				<span className="terminal-activity-menu__text">
					<span className="terminal-activity-menu__title">
						{SAVED_FILE_HEADLINE}
					</span>
					<span className="terminal-activity-menu__source">
						<span className="terminal-activity-menu__terminal">
							{notice.name}
						</span>
					</span>
					{age === null ? null : (
						<span className="terminal-activity-menu__age">{age}</span>
					)}
					{notice.problem === undefined ? null : (
						<span className="saved-file-notification__problem" role="status">
							{savedFileProblemText(notice.problem)}
						</span>
					)}
					<SavedFileActions notice={notice} />
				</span>
			</div>
			<button
				type="button"
				className="terminal-activity-menu__dismiss"
				onClick={() => onDismiss(item)}
				aria-label={`Dismiss ${notice.name}`}
				title="Dismiss"
			>
				<X size={12} aria-hidden="true" />
			</button>
		</div>
	);
}

/** Home's Notifications widget row. */
export function SavedFileWidgetRow({
	item,
	notice,
	now,
	onDismiss,
}: {
	item: TerminalActivityOverviewItem;
	notice: SavedFileNotice;
	now: number;
	onDismiss: (item: TerminalActivityOverviewItem) => void;
}) {
	return (
		<Row
			className="home-widget__row"
			data-terminay-home-saved-file={notice.name}
			mark={<FileText size={14} aria-hidden="true" />}
			title={SAVED_FILE_HEADLINE}
			detail={
				<>
					{notice.name} · {formatAgo(notice.savedAt, { now })}
					{notice.problem === undefined ? null : (
						<span className="saved-file-notification__problem" role="status">
							{' '}
							· {savedFileProblemText(notice.problem)}
						</span>
					)}
					<SavedFileActions notice={notice} />
				</>
			}
			action={
				<IconButton
					icon="close"
					label={`Dismiss ${notice.name}`}
					onClick={() => onDismiss(item)}
				/>
			}
		/>
	);
}
