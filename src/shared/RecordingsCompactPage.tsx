import {
	Button,
	MenuButton,
	Status,
	type StatusName,
} from '@terminay/design-system';
import type { ReactNode } from 'react';
import { Play, RefreshCw, Trash2 } from 'lucide-react';
import { CompactSectionPage } from '../workspace/compact/CompactSectionPage';
import {
	CompactEmpty,
	CompactGroupHeader,
	CompactRow,
} from '../workspace/compact/CompactRow';
import { SheetRow, SheetSelect } from '../workspace/compact/CompactSheet';
import {
	countTabs,
	rowsForTab,
} from '../workspace/compact/compactSectionModel';
import type { TerminalRecordingListItem } from '../types/terminay';
import type {
	RecordingGroup,
	RecordingsServerChoice,
} from './SharedRecordingsLibraryPane';
import { LoadMoreRecordings, type RecordingsPaging } from './LoadMoreRecordings';

export type RecordingsCompactTab = 'all' | 'today' | 'week' | 'problems';

type Row = Readonly<{ date: string; recording: TerminalRecordingListItem }>;

/** Days between a `YYYY-MM-DD` group and today, in local time. */
function daysAgo(date: string, today: Date): number {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
	if (match === null) return Number.POSITIVE_INFINITY;
	const day = new Date(
		Number(match[1]),
		Number(match[2]) - 1,
		Number(match[3]),
	);
	return Math.round((today.getTime() - day.getTime()) / 86_400_000);
}

function tabDefs(today: Date) {
	return [
		{ id: 'all' as RecordingsCompactTab, label: 'All' },
		{
			id: 'today' as RecordingsCompactTab,
			label: 'Today',
			test: (row: Row) => daysAgo(row.date, today) === 0,
		},
		{
			id: 'week' as RecordingsCompactTab,
			label: 'This week',
			test: (row: Row) => daysAgo(row.date, today) < 7,
		},
		{
			id: 'problems' as RecordingsCompactTab,
			label: 'Problems',
			attention: true,
			test: (row: Row) =>
				row.recording.recordingState === 'interrupted' ||
				row.recording.recordingState === 'failed',
		},
	];
}

/**
 * Home › Recordings on a compact workspace: the compact section page. Rows sit
 * under day headers; each offers Replay and Delete from its More control,
 * as the wide timeline does. Deleting offers Undo in the page's toast. The
 * sheet holds the server selector, when there is a choice, and Refresh.
 */
export function RecordingsCompactPage({
	groupedRecordings,
	recordings,
	isLoading,
	query,
	onQueryChange,
	onRefresh,
	onDelete,
	onOpenSettings,
	hasRecordings,
	knownEmpty,
	paging,
	onSelect,
	updatedLabel,
	server,
	titleFor,
	durationFor,
	detailFor,
	statusFor,
	timeFor,
	groupLabel,
	banner,
	tab,
	onTab,
}: Readonly<{
	groupedRecordings: readonly RecordingGroup[];
	recordings: readonly TerminalRecordingListItem[];
	isLoading: boolean;
	query: string;
	onQueryChange: (query: string) => void;
	onRefresh: () => void;
	onDelete?: (recordingId: string) => void;
	/** Open Settings at Recording: the empty page's one action. */
	onOpenSettings?: () => void;
	/** Something to search and refresh: a recording, or a search typed. */
	hasRecordings: boolean;
	/** The server has said it holds none. */
	knownEmpty: boolean;
	/** The server's total and Load more. */
	paging?: RecordingsPaging;
	onSelect: (recordingId: string) => void;
	updatedLabel?: string;
	server?: RecordingsServerChoice;
	titleFor: (recording: TerminalRecordingListItem) => string;
	durationFor: (durationMs: number | null) => string;
	detailFor: (recording: TerminalRecordingListItem) => string;
	/** A recording that did not simply finish, in the shared status words. */
	statusFor: (
		state: TerminalRecordingListItem['recordingState'],
	) => Readonly<{ status: StatusName; detail?: string }> | null;
	timeFor: (startedAt: string) => string;
	groupLabel: (date: string) => string;
	/** A failed read, shown under the header with its next step. */
	banner?: ReactNode;
	tab: RecordingsCompactTab;
	onTab: (tab: RecordingsCompactTab) => void;
}>) {
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	const defs = tabDefs(today);
	const rows: Row[] = groupedRecordings.flatMap(([date, items]) =>
		items.map((recording) => ({ date, recording })),
	);
	const tabs = countTabs(rows, defs);
	const shown = rowsForTab(rows, defs, tab);
	const byDate = new Map<string, TerminalRecordingListItem[]>();
	for (const row of shown) {
		const bucket = byDate.get(row.date);
		if (bucket === undefined) byDate.set(row.date, [row.recording]);
		else bucket.push(row.recording);
	}
	const term = query.trim();

	let body: ReactNode;
	if (
		isLoading &&
		recordings.length === 0 &&
		!(knownEmpty && banner === undefined)
	) {
		body = <CompactEmpty title="Loading recordings…" />;
	} else if (recordings.length === 0 && banner !== undefined) {
		// The banner says the read failed; "none yet" would be untrue.
		body = null;
	} else if (recordings.length === 0 && term !== '' && paging !== undefined) {
		// The server searched every recording, and none matched.
		body = (
			<CompactEmpty
				title="No recordings match."
				action={{
					label: 'Clear search',
					onActivate: () => onQueryChange(''),
				}}
			/>
		);
	} else if (recordings.length === 0) {
		body = (
			<CompactEmpty
				title="No recordings yet"
				{...(onOpenSettings === undefined
					? {}
					: {
							action: {
								label: 'Open Settings › Recording',
								onActivate: onOpenSettings,
							},
						})}
			>
				Start recording from a terminal tab’s menu, or record every new terminal
				from Settings › Recording.
			</CompactEmpty>
		);
	} else if (shown.length === 0) {
		body =
			term === '' ? (
				<CompactEmpty
					title={
						tab === 'problems'
							? 'No recording had a problem'
							: 'No recordings here'
					}
				/>
			) : (
				<CompactEmpty
					title="No recordings match."
					action={{
						label: 'Clear search',
						onActivate: () => onQueryChange(''),
					}}
				/>
			);
	} else {
		body = (
			<div>
				{[...byDate].map(([date, items]) => (
					<section key={date} aria-label={groupLabel(date)}>
						<CompactGroupHeader label={groupLabel(date)} count={items.length} />
						{items.map((recording) => {
							const title = titleFor(recording);
							// The shared status words, as the wide timeline says them.
							const status = statusFor(recording.recordingState);
							return (
								<div key={recording.recordingId}>
									<CompactRow
										lead={
											<span
												className="crow-group__swatch crecording__swatch"
												style={
													recording.projectColor === null
														? undefined
														: { background: recording.projectColor }
												}
												aria-hidden="true"
											/>
										}
										title={title}
										trailing={timeFor(recording.startedAt)}
										detail={[
											detailFor(recording),
											durationFor(recording.durationMs),
										]
											.filter(Boolean)
											.join(' · ')}
										{...(status === null
											? {}
											: { chips: <Status {...status} /> })}
										onActivate={() => onSelect(recording.recordingId)}
										{...(onDelete === undefined
											? {}
											: {
													aside: (
														<MenuButton
															icon="more"
															label={`More for ${title}`}
															items={[
																{
																	id: 'replay',
																	label: 'Replay',
																	icon: Play,
																	onSelect: () => onSelect(recording.recordingId),
																},
																{
																	id: 'delete',
																	label: 'Delete',
																	icon: Trash2,
																	danger: true,
																	onSelect: () => onDelete(recording.recordingId),
																	data: {
																		'data-terminay-recording-delete':
																			recording.recordingId,
																	},
																},
															]}
															data={{ 'data-terminay-recording-more': 'true' }}
														/>
													),
												})}
										rowProps={{
											'data-terminay-recording-row': recording.recordingId,
										}}
									/>
								</div>
							);
						})}
					</section>
				))}
			</div>
		);
	}

	return (
		<CompactSectionPage
			section="recordings"
			title="Recordings"
			{...(recordings.length === 0
				? {}
				: { summary: String(paging?.total ?? recordings.length) })}
			{...(hasRecordings
				? {
						search: {
							value: query,
							onChange: onQueryChange,
							placeholder: 'Search recordings',
							label: 'Search recordings',
						},
					}
				: {})}
			{...(banner === undefined ? {} : { banner })}
			tabs={tabs}
			selectedTab={tab}
			onSelectTab={onTab}
			{...(hasRecordings || server !== undefined
				? {
						sheet: {
							title: 'Recordings',
							canReset: false,
							onReset: () => {},
							content: (
								<>
									{server === undefined ? null : (
										<div data-terminay-recordings-server-selector="true">
											<SheetSelect
												label="Server"
												value={server.value}
												options={server.options}
												onChange={server.onChange}
											/>
										</div>
									)}
									{hasRecordings ? (
										<SheetRow label={updatedLabel ?? 'Not loaded yet'}>
											<Button
												icon={RefreshCw}
												busy={isLoading}
												onClick={onRefresh}
												data-terminay-recordings-refresh="true"
											>
												Refresh
											</Button>
										</SheetRow>
									) : null}
								</>
							),
						},
					}
				: {})}
		>
			{body}
			{/* Whatever the tab shows, older recordings may still be on the server. */}
			{paging?.hasMore && recordings.length > 0 ? (
				<div className="crecordings__more">
					<LoadMoreRecordings paging={paging} bare />
				</div>
			) : null}
		</CompactSectionPage>
	);
}
