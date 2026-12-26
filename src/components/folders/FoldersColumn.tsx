import {
	EmptyState,
	IconButton,
	isImeComposing,
	Search,
} from '@terminay/design-system';
import { Ellipsis } from 'lucide-react';
import {
	type KeyboardEvent,
	type ReactNode,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';
import { TerminalTitleStoreContext } from '../../shared/useWorkspaceProjection';
import type { FoldersColumnTabId } from '../../types/settings';
import {
	type FolderTreePanelRow,
	filterFolderTreeRows,
	folderTreeFilterNeedle,
} from '../../workspace/folderTreeModel';
import { SidebarGroupTabs } from '../sidebar/SidebarGroupTabs';
import { isTerminalSearchShortcut } from '../terminalSearchInteraction';
import { FOLDERS_COLUMN_TABS } from './foldersColumnTabs';
import {
	type FoldersColumnMemory,
	keepScrollPositions,
} from './foldersColumnMemory';
import { FoldersTree, type FoldersTreeProps } from './FoldersTree';
import './foldersTree.css';

/** The Tabs list's search: whether its field is open, and what it holds. */
export type FoldersColumnSearch = Readonly<{ open: boolean; query: string }>;

export const CLOSED_FOLDERS_COLUMN_SEARCH: FoldersColumnSearch = Object.freeze({
	open: false,
	query: '',
});

const NO_COLLAPSED_FOLDERS: ReadonlySet<string> = new Set();

/** Command+F on a Mac, Ctrl+F elsewhere: the same test the terminal makes. */
function isMacPlatform(): boolean {
	return (
		typeof navigator !== 'undefined' &&
		navigator.platform.toLowerCase().includes('mac')
	);
}

/**
 * A project's left column: the Folders tree, the project's agents, and, when
 * a forge source claims its remote, its Git tab of issues and pull requests,
 * one at a time, chosen from icon tabs.
 *
 * The band that holds the tabs is the project chrome, the same band the panel
 * tab strip and the sidebar's group tabs draw, so the colour runs unbroken
 * across all three columns. Both lists stay mounted and laid out, so the one
 * that is not shown keeps its scroll position and its open rows.
 *
 * The Tabs list can be narrowed by a search whose state the caller holds: the
 * column is drawn afresh for each folder of a project, and the search belongs
 * to the project.
 */
export function FoldersColumn({
	agents,
	git,
	footer,
	idPrefix,
	isMenuOpen = false,
	memory,
	onOpenMenu,
	onSelectTab,
	selectedTab,
	search = CLOSED_FOLDERS_COLUMN_SEARCH,
	onSearchChange,
	...tree
}: FoldersTreeProps & {
	/** The Agents list, or undefined when the project presents no agents. */
	agents?: ReactNode;
	/** The Git tab's panes, when a forge source claims the project's remote. */
	git?: ReactNode;
	/** Pinned beneath the lists. */
	footer?: ReactNode;
	/** Distinguishes this column's tab and panel ids from another project's. */
	idPrefix: string;
	isMenuOpen?: boolean;
	/** Where the project's last column left its lists. */
	memory?: FoldersColumnMemory;
	/** Opens the menu of what is done to the folders as a list, joined to its ⋯ button. */
	onOpenMenu?: (button: HTMLElement) => void;
	onSelectTab: (tabId: FoldersColumnTabId) => void;
	selectedTab: FoldersColumnTabId;
	/** The Tabs list's search. Closed when absent. */
	search?: FoldersColumnSearch;
	/** Offers the Tabs list's search. Without it there is none. */
	onSearchChange?: (search: FoldersColumnSearch) => void;
}) {
	// Only the lists this project has get a tab. With one list there is
	// nothing to choose between. A stored selection whose list is gone is
	// left as it is for when it comes back.
	const present: Readonly<Record<FoldersColumnTabId, boolean>> = {
		tabs: true,
		agents: agents !== undefined,
		git: git !== undefined,
	};
	const tabs = FOLDERS_COLUMN_TABS.filter((tab) => present[tab.id]);
	const hasTabs = tabs.length > 1;
	const shownTab: FoldersColumnTabId = present[selectedTab]
		? selectedTab
		: 'tabs';
	const panelId = (tabId: FoldersColumnTabId) => `${idPrefix}-panel-${tabId}`;
	const panelProps = (tabId: FoldersColumnTabId) => ({
		id: panelId(tabId),
		className: `folders-column__panel${shownTab === tabId ? '' : ' folders-column__panel--hidden'}`,
		'data-folders-column-panel': tabId,
		'aria-hidden': shownTab !== tabId,
		...(!hasTabs
			? {}
			: {
					role: 'tabpanel',
					'aria-labelledby': `${idPrefix}-tab-${tabId}`,
				}),
	});

	const columnRef = useRef<HTMLDivElement>(null);
	// Before the column is painted, so it is never seen at the top first.
	useLayoutEffect(() => {
		if (memory === undefined || columnRef.current === null) return;
		return keepScrollPositions(columnRef.current, memory);
	}, [memory]);

	const searchInputRef = useRef<HTMLInputElement>(null);
	const searchToggleRef = useRef<HTMLButtonElement>(null);
	const hasSearch = onSearchChange !== undefined;
	const isSearchOpen = hasSearch && search.open;
	const needle = isSearchOpen ? folderTreeFilterNeedle(search.query) : '';
	const isFiltering = needle.length > 0;

	// A title a program sets is live server state and never reaches the rows
	// (ADR-0058). While a filter looks at titles, read each one as the tree
	// shows it, and filter again whenever one changes; with no filter, hear
	// nothing.
	const titleStore = useContext(TerminalTitleStoreContext);
	const [, setTitleRevision] = useState(0);
	const isFilterShown = isFiltering && shownTab === 'tabs';
	useEffect(() => {
		if (!isFilterShown || titleStore === undefined) return;
		return titleStore.subscribeAny(() =>
			setTitleRevision((revision) => revision + 1),
		);
	}, [isFilterShown, titleStore]);
	const titleOf = (panel: FolderTreePanelRow) =>
		(panel.kind === 'terminal' ? titleStore?.title(panel.panelId) : undefined) ??
		panel.title;
	const filtered = isFiltering
		? filterFolderTreeRows(tree.folders, search.query, titleOf)
		: undefined;

	/** Focus the field once it is drawn, with what it holds selected. */
	const focusSearchField = () =>
		window.requestAnimationFrame(() => {
			const input = searchInputRef.current;
			if (input === null) return;
			input.focus();
			input.select();
		});
	const openSearch = () => {
		if (onSearchChange === undefined) return;
		if (shownTab !== 'tabs') onSelectTab('tabs');
		if (!search.open) onSearchChange({ open: true, query: search.query });
		focusSearchField();
	};
	const closeSearch = () => onSearchChange?.(CLOSED_FOLDERS_COLUMN_SEARCH);

	// The find chord opens the search of what holds focus: anywhere in the
	// column, the band included, so it is heard on the way down. A row's rename
	// field keeps its keys, and a terminal is not in the column at all.
	const handleKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
		if (!hasSearch || !isTerminalSearchShortcut(event, { isMac: isMacPlatform() }))
			return;
		const target = event.target;
		// A menu or tooltip a row opens is portalled outside the column but
		// still bubbles through it; only what is really inside counts.
		if (!(target instanceof Node) || !event.currentTarget.contains(target))
			return;
		if (isImeComposing(event)) return;
		const isEditable =
			target instanceof HTMLTextAreaElement ||
			(target instanceof HTMLInputElement && target !== searchInputRef.current) ||
			(target instanceof HTMLElement && target.isContentEditable);
		if (isEditable) return;
		event.preventDefault();
		event.stopPropagation();
		openSearch();
	};

	// While filtered, the tree shows matches only: every folder open, none to
	// fold, reorder or add to, and nothing stored about folding changes.
	const {
		onToggleFolderCollapsed: _fold,
		onNewTerminal: _newTerminal,
		onCreateFolder: _newFolder,
		onReorderFolders: _reorder,
		collapsedFolderIds: _collapsed,
		...treeRest
	} = tree;
	const treeProps: FoldersTreeProps =
		filtered === undefined
			? tree
			: {
					...treeRest,
					folders: filtered.folders,
					collapsedFolderIds: NO_COLLAPSED_FOLDERS,
				};
	const showsTabsActions = shownTab === 'tabs';

	return (
		<div
			ref={columnRef}
			className="folders-column"
			data-terminay-folders-column="true"
			onKeyDownCapture={handleKeyDownCapture}
		>
			<div className="folders-column__header">
				{!hasTabs ? null : (
					<SidebarGroupTabs
						className="folders-column__tabs"
						activeTab={shownTab}
						tabs={tabs}
						idPrefix={idPrefix}
						label="Left column"
						panelId={panelId}
						onSelect={onSelectTab}
					/>
				)}
				{!showsTabsActions || (!hasSearch && onOpenMenu === undefined) ? null : (
					<div className="folders-column__actions">
						{!hasSearch ? null : (
							<IconButton
								ref={searchToggleRef}
								icon="search"
								label="Search tabs"
								className="folders-column__search-toggle"
								aria-pressed={isSearchOpen}
								data-folders-column-search-toggle="true"
								onClick={() => (isSearchOpen ? closeSearch() : openSearch())}
							/>
						)}
						{onOpenMenu === undefined ? null : (
							<button
								type="button"
								className={`folders-column__menu${isMenuOpen ? ' folders-column__menu--active' : ''}`}
								aria-label="Tabs actions"
								aria-haspopup="menu"
								aria-expanded={isMenuOpen}
								title="Tabs actions"
								onClick={(event) => onOpenMenu(event.currentTarget)}
							>
								<Ellipsis size={14} aria-hidden="true" />
							</button>
						)}
					</div>
				)}
			</div>
			<div className="folders-column__body">
				<div {...panelProps('tabs')}>
					{!isSearchOpen ? null : (
						<div className="folders-column__search">
							<Search
								label="Search tabs"
								hint="Search tabs and folders"
								value={search.query}
								onChange={(query) => onSearchChange?.({ open: true, query })}
								{...(filtered === undefined
									? {}
									: { count: filtered.matchCount })}
								inputRef={searchInputRef}
								data={{ 'data-folders-column-search': 'true' }}
								onKeyDown={(event) => {
									// The field clears itself on Escape while it holds text;
									// empty, Escape closes it and goes back to the control.
									if (event.key !== 'Escape') return;
									event.preventDefault();
									event.stopPropagation();
									closeSearch();
									window.requestAnimationFrame(() =>
										searchToggleRef.current?.focus(),
									);
								}}
							/>
						</div>
					)}
					{filtered !== undefined && filtered.folders.length === 0 ? (
						<div
							className="folders-column__no-match"
							data-folders-column-no-match="true"
						>
							<EmptyState
								text={`No tabs match “${search.query.trim()}”.`}
								action={{
									label: 'Clear search',
									kind: 'outlined',
									onPress: () => {
										onSearchChange?.({ open: true, query: '' });
										focusSearchField();
									},
								}}
							/>
						</div>
					) : (
						<FoldersTree
							{...treeProps}
							{...(memory === undefined
								? {}
								: {
										keptOpenChecks: memory.openChecks,
										keptChecks: memory.checks,
									})}
						/>
					)}
				</div>
				{agents === undefined ? null : (
					<div {...panelProps('agents')}>{agents}</div>
				)}
				{git === undefined ? null : <div {...panelProps('git')}>{git}</div>}
			</div>
			{footer}
		</div>
	);
}
