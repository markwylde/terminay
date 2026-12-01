import type {
	ProjectStartChoiceDto,
	RecentListResult,
} from '@terminay/client-core';
import {
	Actions,
	Button,
	CardPart,
	Dark,
	Form,
	Icon,
	Page,
	PageHeader,
	Row,
	Search,
	Section,
} from '@terminay/design-system';
import { Folder, FolderOpen, House } from 'lucide-react';
import {
	type CSSProperties,
	type JSX,
	type KeyboardEvent,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import {
	chooserFocusMove,
	commitStartChoice,
	openProjectWithRoot,
	type ProjectStartStore,
	RECENT_FOLDERS_COLLAPSED,
	type RecentFolderRow,
	recentFolderRows,
	recentFoldersSearchable,
	startRefusalMessage,
	visibleRecentFolders,
} from './projectStart';
import { RootFolderBrowser } from './RootFolderBrowser';
import './projectStart.css';

export type ProjectStartChooserProps = Readonly<{
	projectId: string;
	projectTitle: string;
	projectColor: string;
	isActive: boolean;
	isCompact: boolean;
	/** Named when more than one connection is attached. */
	serverLabel?: string;
	store: ProjectStartStore;
	/** Changes whenever the server's recent folders do, so the list is asked
	 * for again, as when another client forgets one. */
	recentFoldersKey: unknown;
	/** The server took this client's choice; the project's first terminal is
	 * the caller's to launch. */
	onStarted: (projectId: string) => void;
	/** The projects this window shows, which a recent folder may already be
	 * the root of. */
	shownProjectIds: readonly string[];
	/** A recent folder is already this project's root: show it, and close
	 * the one awaiting its start. */
	onReuseProject: (existingProjectId: string, projectId: string) => void;
}>;

/**
 * What a project awaiting its start choice shows in place of its panels
 * (ADR-0066): open a folder, work in the home directory with no root folder,
 * or reopen one of the server's recent project folders.
 */
export function ProjectStartChooser({
	projectId,
	projectTitle,
	projectColor,
	isActive,
	isCompact,
	serverLabel,
	store,
	recentFoldersKey,
	onStarted,
	shownProjectIds,
	onReuseProject,
}: ProjectStartChooserProps): JSX.Element {
	const [recent, setRecent] = useState<RecentListResult | null>(null);
	const [recentError, setRecentError] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [isBrowsing, setIsBrowsing] = useState(false);
	const firstActionRef = useRef<HTMLButtonElement | null>(null);
	const browse = useCallback(
		(path?: string) => store.browseRootFolders(path),
		[store],
	);

	// The list, with whether each folder still exists, is asked for when the
	// chooser is shown and when the server's list changes; it is never polled.
	useEffect(() => {
		if (!isActive) return;
		let current = true;
		store.listRecentProjectFolders().then(
			(result) => {
				if (!current) return;
				setRecent(result);
				setRecentError(null);
			},
			(cause: unknown) => {
				if (current) setRecentError(startRefusalMessage(cause));
			},
		);
		return () => {
			current = false;
		};
	}, [isActive, recentFoldersKey, store]);

	// The first start is where a person begins, as a terminal would be.
	useEffect(() => {
		if (isActive) firstActionRef.current?.focus({ preventScroll: true });
	}, [isActive]);

	const choose = useCallback(
		async (choice: ProjectStartChoiceDto) => {
			if (busy) return;
			setBusy(true);
			setError(null);
			const outcome = await commitStartChoice(store, projectId, choice);
			setBusy(false);
			if (outcome.kind === 'started') onStarted(projectId);
			else if (outcome.kind === 'refused') setError(outcome.message);
			// A conflict needs nothing more: the store now shows the project as
			// the server holds it, started by the choice that won.
		},
		[busy, onStarted, projectId, store],
	);

	const forget = useCallback(
		async (path: string) => {
			setError(null);
			try {
				await store.forgetRecentProjectFolder(path);
				setRecent((current) =>
					current === null
						? current
						: {
								...current,
								entries: current.entries.filter((entry) => entry.path !== path),
							},
				);
			} catch (cause) {
				setError(startRefusalMessage(cause));
			}
		},
		[store],
	);

	return (
		<>
			<ProjectStartChooserView
				projectId={projectId}
				projectTitle={projectTitle}
				projectColor={projectColor}
				isActive={isActive}
				isCompact={isCompact}
				{...(serverLabel === undefined ? {} : { serverLabel })}
				recent={recent === null ? null : recentFolderRows(recent)}
				recentError={recentError}
				error={error}
				busy={busy}
				firstActionRef={firstActionRef}
				onOpenFolder={() => {
					setError(null);
					setIsBrowsing(true);
				}}
				onHome={() => void choose({ kind: 'home' })}
				onOpenRecent={(path) => {
					const existing = openProjectWithRoot(
						store.snapshot,
						path,
						projectId,
						shownProjectIds,
					);
					if (existing === undefined) void choose({ kind: 'folder', path });
					else onReuseProject(existing, projectId);
				}}
				onForgetRecent={(path) => void forget(path)}
			/>
			{isBrowsing ? (
				<RootFolderBrowser
					browse={browse}
					{...(serverLabel === undefined ? {} : { serverLabel })}
					onCancel={() => setIsBrowsing(false)}
					onChoose={(path) => {
						setIsBrowsing(false);
						void choose({ kind: 'folder', path });
					}}
				/>
			) : null}
		</>
	);
}

export type ProjectStartChooserViewProps = Readonly<{
	projectId: string;
	projectTitle: string;
	projectColor: string;
	isActive: boolean;
	isCompact: boolean;
	serverLabel?: string;
	/** `null` while the server's list is still being read. */
	recent: readonly RecentFolderRow[] | null;
	recentError: string | null;
	error: string | null;
	busy: boolean;
	firstActionRef?: RefObject<HTMLButtonElement | null>;
	onOpenFolder: () => void;
	onHome: () => void;
	onOpenRecent: (path: string) => void;
	onForgetRecent: (path: string) => void;
}>;

/** Arrow keys move through the starts, the search box, each recent folder's
 * row and Show more, in order; a row's forget control is reached with Tab.
 * Tab and Enter work as they do anywhere. */
function moveFocus(event: KeyboardEvent<HTMLElement>): void {
	// In the search box, sideways keys and Home/End edit the text.
	if (
		event.target instanceof HTMLInputElement &&
		event.key !== 'ArrowUp' &&
		event.key !== 'ArrowDown'
	)
		return;
	const items = [
		...event.currentTarget.querySelectorAll<HTMLElement>(
			'[data-start-chooser-item]',
		),
	];
	const focused = document.activeElement as HTMLElement | null;
	let index = items.indexOf(focused as HTMLElement);
	// A forget control is out of the arrow order: back up returns to its own
	// row's folder, and onward continues from that row.
	if (index < 0 && focused?.dataset.terminayRecentForget !== undefined) {
		const own = focused
			.closest('[data-terminay-recent-folder]')
			?.querySelector<HTMLElement>('[data-terminay-recent-open]');
		index = own === null || own === undefined ? -1 : items.indexOf(own);
		if (index >= 0 && (event.key === 'ArrowUp' || event.key === 'ArrowLeft')) {
			event.preventDefault();
			items[index]?.focus();
			return;
		}
	}
	const next = chooserFocusMove(event.key, index, items.length);
	if (next === null) return;
	event.preventDefault();
	items[next]?.focus();
}

export function ProjectStartChooserView({
	projectId,
	projectTitle,
	projectColor,
	isActive,
	isCompact,
	serverLabel,
	recent,
	recentError,
	error,
	busy,
	firstActionRef,
	onOpenFolder,
	onHome,
	onOpenRecent,
	onForgetRecent,
}: ProjectStartChooserViewProps): JSX.Element {
	const [query, setQuery] = useState('');
	const [expanded, setExpanded] = useState(false);
	const listRef = useRef<HTMLUListElement | null>(null);
	const searchRef = useRef<HTMLInputElement | null>(null);
	const focusRevealed = useRef(false);
	const searchable = recent !== null && recentFoldersSearchable(recent);
	const visible = useMemo(
		() => visibleRecentFolders(recent ?? [], searchable ? query : '', expanded),
		[recent, searchable, query, expanded],
	);
	// Show more leaves with its press, so focus goes to the first folder it
	// revealed rather than to the page.
	useEffect(() => {
		if (!expanded || !focusRevealed.current) return;
		focusRevealed.current = false;
		listRef.current
			?.querySelectorAll<HTMLElement>('[data-terminay-recent-open]')
			[RECENT_FOLDERS_COLLAPSED]?.focus();
	}, [expanded]);
	// With a search box, a new project begins there, so typing finds a folder
	// at once. It takes focus only from the first start or from nowhere, never
	// from where the person has already moved, and never in the compact
	// layout, where a phone's keyboard would cover the chooser.
	useEffect(() => {
		if (!isActive || !searchable || isCompact) return;
		const focused = document.activeElement;
		if (
			focused === null ||
			focused === document.body ||
			(focused instanceof HTMLElement &&
				focused.dataset.terminayStartAction === 'folder' &&
				focused.closest(`[data-terminay-project-id="${projectId}"]`) !== null)
		)
			searchRef.current?.focus({ preventScroll: true });
	}, [isActive, searchable, isCompact, projectId]);
	const openFirstMatch = () => {
		if (busy) return;
		const first = visibleRecentFolders(recent ?? [], query, true).rows.find(
			(row) => row.available,
		);
		if (first !== undefined) onOpenRecent(first.path);
	};
	return (
		<section
			className={`project-workspace project-start${isActive ? ' project-workspace--active' : ''}${isCompact ? ' project-start--compact' : ''}`}
			data-terminay-project-id={projectId}
			data-terminay-start-chooser="true"
			aria-label={`Start ${projectTitle}`}
			aria-busy={busy || undefined}
			style={{ '--project-color': projectColor } as CSSProperties}
		>
			<Dark>
				<Page
					label={`Start ${projectTitle}`}
					header={
						<PageHeader
							title={`Start ${projectTitle}`}
							actions={
								serverLabel === undefined ? undefined : (
									<span
										className="project-start__server"
										data-terminay-start-chooser-server="true"
									>
										On {serverLabel}
									</span>
								)
							}
						/>
					}
				>
					<div className="project-start__panel" onKeyDown={moveFocus}>
						<div className="project-start__actions">
							<button
								ref={firstActionRef}
								type="button"
								className="project-start__action"
								disabled={busy}
								onClick={onOpenFolder}
								data-start-chooser-item=""
								data-terminay-start-action="folder"
							>
								<FolderOpen size={20} aria-hidden="true" />
								<span className="project-start__action-text">
									<strong>Open a folder</strong>
									<small>
										Choose this project&apos;s root folder on the server.
									</small>
								</span>
							</button>
							<button
								type="button"
								className="project-start__action"
								disabled={busy}
								onClick={onHome}
								data-start-chooser-item=""
								data-terminay-start-action="home"
							>
								<House size={20} aria-hidden="true" />
								<span className="project-start__action-text">
									<strong>Home directory</strong>
									<small>
										Work in the home directory, with no root folder.
									</small>
								</span>
							</button>
						</div>
						{error === null ? null : (
							<div
								className="project-start__error"
								role="alert"
								data-terminay-start-chooser-error="true"
							>
								{error}
							</div>
						)}
						<Section title="Recent projects">
							<Form card label="Recent projects">
								{recentError !== null ? (
									<CardPart>
										<p className="project-start__note" role="alert">
											{recentError}
										</p>
									</CardPart>
								) : recent === null ? (
									<CardPart>
										<p className="project-start__note" role="status">
											Loading recent projects…
										</p>
									</CardPart>
								) : recent.length === 0 ? (
									<CardPart>
										<p className="project-start__note">
											No recent projects yet.
										</p>
									</CardPart>
								) : (
									<>
										{searchable ? (
											<Search
												inputRef={searchRef}
												label="Search recent projects"
												hint={`Search ${recent.length} recent projects`}
												value={query}
												onChange={setQuery}
												onKeyDown={(event) => {
													if (event.key === 'Enter') {
														event.preventDefault();
														openFirstMatch();
													}
												}}
												data={{
													'data-start-chooser-item': '',
													'data-terminay-recent-search': 'true',
												}}
											/>
										) : null}
										{visible.matched === 0 ? (
											<CardPart>
												<p className="project-start__note" role="status">
													No recent projects match &ldquo;{query.trim()}
													&rdquo;.
												</p>
											</CardPart>
										) : (
											<ul
												ref={listRef}
												className="project-start__recent"
												aria-label="Recent projects"
												data-terminay-recent-folders="true"
											>
												{visible.rows.map((row) => (
													<li
														key={row.path}
														className="project-start__recent-row"
														data-terminay-recent-folder={row.path}
														data-available={row.available}
													>
														<Row
															mark={<Icon of={Folder} />}
															title={
																<span className="project-start__recent-name">
																	{row.name}
																</span>
															}
															detail={row.path}
															// Still reachable, so a person can hear why it is
															// not offered; it opens nothing.
															{...(row.available
																? {}
																: { off: `Unavailable · ${row.path}` })}
															onPress={() => {
																if (!busy) onOpenRecent(row.path);
															}}
															pressData={{
																'data-start-chooser-item': '',
																'data-terminay-recent-open': 'true',
															}}
															action={
																<Button
																	kind="quiet"
																	aria-label={`Forget ${row.name}`}
																	title={`Forget ${row.path}`}
																	busy={busy}
																	onClick={() => onForgetRecent(row.path)}
																	data-terminay-recent-forget="true"
																>
																	Forget
																</Button>
															}
														/>
													</li>
												))}
											</ul>
										)}
										{visible.hidden > 0 ? (
											<Actions>
												<Button
													kind="quiet"
													onClick={() => {
														focusRevealed.current = true;
														setExpanded(true);
													}}
													data-start-chooser-item=""
													data-terminay-recent-show-more="true"
												>
													Show {visible.hidden} more
												</Button>
											</Actions>
										) : null}
									</>
								)}
							</Form>
						</Section>
					</div>
				</Page>
			</Dark>
		</section>
	);
}
