/**
 * Pull request and issue views (ADR-0106): the list, the detail pane, and
 * the Start work and Review with agent panels. These draw what they are given;
 * `ForgeHome` fetches and acts.
 */

import {
	Actions,
	Banner,
	Button,
	CardGrid,
	CardPart,
	Choice,
	CollectionBar,
	CollectionCard,
	Dark,
	DisplayMenu,
	EmptyState,
	type FilterChip,
	type FilterGroup,
	FilterMenu,
	Field,
	Form,
	GroupHead,
	IconButton,
	type LucideIcon,
	MenuButton,
	type MenuItem,
	type Option,
	Page,
	PageHeader,
	Placeholder,
	Row,
	Search,
	SearchToggle,
	Section,
	STATUSES,
	type StatusName,
	StatusDot,
	SwitchRow,
} from '@terminay/design-system';
import {
	CircleCheck,
	CircleDot,
	CircleSlash,
	CircleX,
	ExternalLink,
	GitBranch,
	GitBranchPlus,
	GitMerge,
	GitPullRequest,
	GitPullRequestClosed,
	GitPullRequestDraft,
	LayoutGrid,
	List,
	Loader,
	PanelTop,
	RefreshCw,
	Sparkles,
} from 'lucide-react';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
	claimedProjects,
	createForgeClickIntent,
	defaultIssueBranch,
	emptyReason,
	type ForgeAccountOption,
	type ForgeAccountRef,
	type ForgeChecksView,
	type ForgeClaimView,
	type ForgeGroup,
	type ForgeKind,
	type ForgeListItemView,
	type ForgeProjectOption,
	type ForgeReference,
	type ForgeRepositoryFocus,
	type ForgeSectionView,
	type ForgeSourceOutcomeView,
	type ForgeSummaryView,
	type ForgeViewPreferences,
	type ForgeWorktreeMatchView,
	filterForgeItems,
	forgeFilterOptions,
	forgeName,
	groupByRepository,
	itemKey,
	labelColor,
	orderedChecks,
	pressSole,
	pullRequestActions,
	relativeTime,
	reviewPrompt,
	sameAccount,
	soleChoice,
	sortByUpdated,
	startWorkAvailability,
	startWorkPrompt,
	worktreeChipLabel,
	failedSourcesText,
} from './forgeModel.ts';
import { staleNotice } from '../shared/staleContent.ts';
import { startWorkPlanState } from './forgeActions.ts';
import { type ForgeImageUrls, type ForgeRepositoryRef, forgeMarkdownImages, renderForgeMarkdown } from './forgeMarkdown.ts';
import { useForgeImages } from './useForgeImages.ts';
import './forge.css';

// ── What the views act through ─────────────────────────────────────────

export type ForgeTerminalChoice =
	| Readonly<{ kind: 'none' }>
	| Readonly<{ kind: 'shell' }>
	| Readonly<{ kind: 'launcher'; launcherId: string; prompt: string }>;

export type ForgeWorktreeRequest = Readonly<{
	projectId: string;
	repository: Readonly<{ origin: string; owner: string; name: string }>;
	branch: string;
	base: 'default' | 'track';
	remoteBranch?: string;
	reuseExisting?: boolean;
}>;

export type ForgeWorktreePlan = Readonly<{
	path: string | null;
	branchValid: boolean;
	branchExists: boolean;
	checkedOutAt: string | null;
	error?: Readonly<{ code: string; message: string }>;
}>;

export type ForgeActionResult =
	| Readonly<{ ok: true }>
	| Readonly<{ ok: false; message: string; code?: string }>;

export type ForgeWorktreeTarget =
	| Readonly<{ match: ForgeWorktreeMatchView }>
	| Readonly<{ create: ForgeWorktreeRequest }>;

export interface ForgeActions {
	/** Select a matched worktree's project and folder. */
	openWorktree(match: ForgeWorktreeMatchView): void;
	/** Ask the server where a worktree would go, changing nothing. */
	planWorktree(request: ForgeWorktreeRequest): Promise<ForgeWorktreePlan>;
	/**
	 * Use a matched worktree, or create one (using the existing worktree when
	 * the server says the branch is checked out there), select its folder,
	 * and open a terminal in it as chosen.
	 */
	openInWorktree(target: ForgeWorktreeTarget, terminal: ForgeTerminalChoice): Promise<ForgeActionResult>;
	openExternal(url: string): void;
	openSettings(): void;
	/**
	 * One image an item's body or comments show, fetched by its forge source
	 * (ADR-0176). Absent where there is no forge client: images then show as
	 * unavailable.
	 */
	loadImage?(sourceId: string, reference: ForgeReference, url: string, signal: AbortSignal): Promise<Blob>;
}

export type ForgeLauncherOption = Readonly<{ id: string; label: string }>;

export type ForgeEnvironment = Readonly<{
	/** Every open project, in tab order. */
	projects: readonly ForgeProjectOption[];
	/** Each open project's claimed repositories. */
	claims: ReadonlyMap<string, readonly ForgeClaimView[]>;
	/** Launchers that accept an initial prompt. */
	launchers: readonly ForgeLauncherOption[];
	canWrite: boolean;
	displayNames: ReadonlyMap<string, string>;
	actions: ForgeActions;
}>;

// ── Small pieces ───────────────────────────────────────────────────────

export function StateMark({ kind, state }: Readonly<{ kind: ForgeKind; state: ForgeSummaryView['state'] }>) {
	const label = { open: 'Open', draft: 'Draft', merged: 'Merged', closed: 'Closed' }[state];
	const icon =
		kind === 'issue' ? (
			state === 'closed' ? (
				<CircleSlash size={16} aria-hidden="true" />
			) : (
				<CircleDot size={16} aria-hidden="true" />
			)
		) : state === 'merged' ? (
			<GitMerge size={16} aria-hidden="true" />
		) : state === 'draft' ? (
			<GitPullRequestDraft size={16} aria-hidden="true" />
		) : state === 'closed' ? (
			<GitPullRequestClosed size={16} aria-hidden="true" />
		) : (
			<GitPullRequest size={16} aria-hidden="true" />
		);
	return (
		<span className={`forge-state forge-state--${state}`} title={label} role="img" aria-label={label}>
			{icon}
		</span>
	);
}

export function ChecksChip({ checks }: Readonly<{ checks: ForgeChecksView | undefined }>) {
	if (checks === undefined || checks.total === 0) return null;
	const tone = checks.failed > 0 ? 'bad' : checks.pending > 0 ? 'run' : 'ok';
	const text =
		checks.failed > 0
			? `${checks.failed} failed`
			: checks.pending > 0
				? `${checks.pending} working`
				: `${checks.passed}/${checks.total}`;
	const label =
		checks.failed > 0
			? `${checks.failed} of ${checks.total} checks failed`
			: checks.pending > 0
				? `${checks.pending} of ${checks.total} checks running`
				: `${checks.passed} of ${checks.total} checks passed`;
	return (
		<span className={`forge-chip forge-chip--${tone}`} title={label} data-forge-checks={tone}>
			{tone === 'bad' ? (
				<CircleX size={11} aria-hidden="true" />
			) : tone === 'run' ? (
				<Loader size={11} aria-hidden="true" />
			) : (
				<CircleCheck size={11} aria-hidden="true" />
			)}
			{text}
		</span>
	);
}

function Labels({ labels }: Readonly<{ labels: ForgeSummaryView['labels'] }>) {
	return (
		<>
			{labels.map((label) => {
				const color = labelColor(label.color);
				return (
					<span
						key={label.name}
						className="forge-label"
						style={color === undefined ? undefined : { borderColor: `${color}66`, color }}
					>
						{label.name}
					</span>
				);
			})}
		</>
	);
}

/**
 * An item's body or comment as Markdown (issue #877). The markup comes from
 * `renderForgeMarkdown`, which never passes forge-supplied HTML through; a link
 * opens through the guarded external-link path.
 */
export function ForgeMarkdown({
	text,
	repository,
	images,
	onOpenLink,
}: Readonly<{
	text: string;
	repository: ForgeRepositoryRef;
	images?: ForgeImageUrls;
	onOpenLink: (url: string) => void;
}>) {
	const html = useMemo(() => renderForgeMarkdown(text, repository, images), [text, repository, images]);
	return (
		<div
			className="forge-md"
			dangerouslySetInnerHTML={{ __html: html }}
			onClick={(event) => {
				const anchor = (event.target as Element | null)?.closest?.('a[href]');
				if (anchor === null || anchor === undefined) return;
				event.preventDefault();
				const href = anchor.getAttribute('href');
				if (href !== null) onOpenLink(href);
			}}
		/>
	);
}

const GROUP_OPTIONS: readonly Option[] = [
	{ value: 'repo', label: 'Repo' },
	{ value: 'none', label: 'None' },
];

/** What the Account filter offers: All accounts, then each account that serves this list, by its place. */
export function accountChoices(options: readonly ForgeAccountOption[]): Option[] {
	return [
		{ value: 'all', label: 'All accounts' },
		...options.map((option, position) => ({ value: String(position), label: option.label })),
	];
}

/** The place of the account the list is narrowed to, or 'all'. */
function chosenAccountValue(options: readonly ForgeAccountOption[], account: ForgeAccountRef | null | undefined): string {
	if (account === null || account === undefined) return 'all';
	const index = options.findIndex((option) => sameAccount(option.account, account));
	return index === -1 ? 'all' : String(index);
}

export type ForgeFilterProps = Readonly<{
	kind: ForgeKind;
	preferences: ForgeViewPreferences;
	onPreferencesChange: (next: ForgeViewPreferences) => void;
	/** The accounts the list can be narrowed to; the filter offers them with two or more. */
	accountOptions?: readonly ForgeAccountOption[];
	/** The account the list is narrowed to now; null is All accounts. */
	account?: ForgeAccountRef | null;
	onAccountChange?: (account: ForgeAccountRef | null) => void;
}>;

/**
 * The Filter menu's groups: Scope, State and, with two or more, Account. Each
 * asks the server one thing, so each holds one choice, and none is All.
 */
export function forgeFilterGroups(props: ForgeFilterProps): FilterGroup[] {
	const { kind, preferences, onPreferencesChange } = props;
	const { scopes, states } = forgeFilterOptions(kind);
	const accountOptions = props.accountOptions ?? [];
	const groups: FilterGroup[] = [
		{
			id: 'scope',
			label: 'Scope',
			value: soleChoice(preferences.scope),
			onToggle: (scope) => onPreferencesChange({ ...preferences, scope: pressSole(preferences.scope, scope) }),
			options: scopes.map((scope) => ({ value: scope.id, label: scope.label, data: { 'data-forge-scope': scope.id } })),
		},
		{
			id: 'state',
			label: 'State',
			value: soleChoice(preferences.state),
			onToggle: (state) => onPreferencesChange({ ...preferences, state: pressSole(preferences.state, state) }),
			options: states.map((state) => ({ value: state.id, label: state.label, data: { 'data-forge-state': state.id } })),
		},
	];
	if (accountOptions.length >= 2 && props.onAccountChange !== undefined) {
		const onAccountChange = props.onAccountChange;
		const chosen = chosenAccountValue(accountOptions, props.account);
		groups.push({
			id: 'account',
			label: 'Account',
			value: soleChoice(chosen),
			onToggle: (value) => {
				const next = pressSole(chosen, value);
				onAccountChange(next === 'all' ? null : (accountOptions[Number(next)]?.account ?? null));
			},
			options: accountOptions.map((option, position) => ({
				value: String(position),
				label: option.label,
				data: { 'data-forge-account-option': String(position) },
			})),
		});
	}
	return groups;
}

/**
 * The header's controls for a forge list: Search, Filter and Display. Search
 * opens the row under the header; Display holds the layout and grouping.
 */
export function ForgeListControls(
	props: ForgeFilterProps &
		Readonly<{
			/** Whether the search row shows. */
			searchOpen: boolean;
			onSearchToggle: () => void;
		}>,
) {
	const { preferences, onPreferencesChange } = props;
	return (
		<>
			<SearchToggle open={props.searchOpen} onToggle={props.onSearchToggle} data={{ 'data-forge-search-toggle': 'true' }} />
			<FilterMenu groups={forgeFilterGroups(props)} data={{ 'data-forge-filter-menu': 'true' }} />
			<DisplayMenu
				views={{
					label: 'View',
					value: preferences.view,
					options: [...VIEW_OPTIONS],
					onChange: (view) => onPreferencesChange({ ...preferences, view: view === 'grid' ? 'grid' : 'list' }),
				}}
				data={{ 'data-forge-display': 'true' }}
			>
				<Choice
					label="Group"
					value={preferences.group}
					options={[...GROUP_OPTIONS]}
					onChange={(group) => onPreferencesChange({ ...preferences, group: group === 'none' ? 'none' : 'repo' })}
					data={{ 'data-forge-view': 'group' }}
				/>
			</DisplayMenu>
		</>
	);
}

/** The filters that are on, each a chip that takes it off. */
export function forgeFilterChips(
	props: ForgeFilterProps &
		Readonly<{ repositoryFilter?: ForgeRepositoryFocus; onClearRepositoryFilter?: () => void }>,
): FilterChip[] {
	const { kind, preferences, onPreferencesChange } = props;
	const { scopes, states } = forgeFilterOptions(kind);
	const chips: FilterChip[] = [];
	const scope = scopes.find((option) => option.id === preferences.scope);
	if (scope !== undefined)
		chips.push({
			id: 'scope',
			label: scope.label,
			onRemove: () => onPreferencesChange({ ...preferences, scope: 'all' }),
			data: { 'data-forge-chip': `scope:${scope.id}` },
		});
	const state = states.find((option) => option.id === preferences.state);
	if (state !== undefined)
		chips.push({
			id: 'state',
			label: state.label,
			onRemove: () => onPreferencesChange({ ...preferences, state: 'all' }),
			data: { 'data-forge-chip': `state:${state.id}` },
		});
	const accountOptions = props.accountOptions ?? [];
	const chosen = chosenAccountValue(accountOptions, props.account);
	const onAccountChange = props.onAccountChange;
	if (chosen !== 'all' && onAccountChange !== undefined)
		chips.push({
			id: 'account',
			label: accountOptions[Number(chosen)]?.label ?? 'Account',
			onRemove: () => onAccountChange(null),
			data: { 'data-forge-chip': 'account', 'data-forge-account-chip': chosen },
		});
	const repository = props.repositoryFilter;
	const onClearRepository = props.onClearRepositoryFilter;
	if (repository !== undefined && onClearRepository !== undefined)
		chips.push({
			id: 'repository',
			label: `${repository.owner}/${repository.name}`,
			onRemove: onClearRepository,
			data: { 'data-forge-chip': 'repository', 'data-forge-repository-filter': 'true' },
		});
	return chips;
}

// ── The list ───────────────────────────────────────────────────────────

export type ForgeListPaneProps = Readonly<{
	kind: ForgeKind;
	preferences: ForgeViewPreferences;
	onPreferencesChange: (next: ForgeViewPreferences) => void;
	items: readonly ForgeListItemView[];
	sources: readonly ForgeSourceOutcomeView[];
	noAccounts: boolean;
	loading: boolean;
	settled: boolean;
	error?: string;
	fetchedAt?: number;
	/** When the items on show were loaded, while a refresh could not replace them. */
	staleSince?: number;
	nextCursor?: string;
	loadingMore?: boolean;
	now: number;
	selectedKey?: string;
	onSelect: (entry: ForgeListItemView) => void;
	/** Double-clicking a row: open its item as a tab. */
	onOpen?: (entry: ForgeListItemView) => void;
	onRefresh: () => void;
	onLoadMore: () => void;
	onOpenSettings: () => void;
	/** Shown under All when some source reaches only its owners. */
	ownersReachNote?: string;
	repositoryFilter?: ForgeRepositoryFocus;
	onClearRepositoryFilter?: () => void;
	/** The accounts the list can be narrowed to; the control shows with two or more. */
	accountOptions?: readonly ForgeAccountOption[];
	/** The account the list is narrowed to now; null is All accounts. */
	account?: ForgeAccountRef | null;
	onAccountChange?: (account: ForgeAccountRef | null) => void;
	/** The text filter over the loaded items. Never remembered. */
	filterText?: string;
	onFilterTextChange?: (text: string) => void;
	/** Whether the header's Search has opened the search row. */
	searchOpen?: boolean;
	onSearchOpenChange?: (open: boolean) => void;
	projectTitle: (projectId: string) => string | undefined;
	projectOrder: readonly string[];
	displayNames: ReadonlyMap<string, string>;
}>;

const VIEW_OPTIONS = [
	{ value: 'list', label: 'List', icon: List, data: { 'data-forge-section-view': 'list' } },
	{ value: 'grid', label: 'Grid', icon: LayoutGrid, data: { 'data-forge-section-view': 'grid' } },
] as const satisfies ReadonlyArray<{ value: ForgeSectionView; label: string; icon: LucideIcon; data: Record<`data-${string}`, string> }>;

export function ForgeListPane(props: ForgeListPaneProps) {
	const { kind, preferences, onPreferencesChange, items, now } = props;
	const noun = kind === 'pullRequest' ? 'pull requests' : 'issues';
	const text = props.filterText ?? '';
	const onFilterTextChange = props.onFilterTextChange ?? (() => {});
	// The row shows while Search is open, or while it still holds text.
	const searchShown = props.searchOpen === true || text !== '';
	const searchInput = useRef<HTMLInputElement>(null);
	// Opened, the search takes the focus so typing goes straight in.
	useEffect(() => {
		if (props.searchOpen) searchInput.current?.focus();
	}, [props.searchOpen]);
	const chips = forgeFilterChips(props);
	// The text filter narrows what scope, state and account loaded, in every view.
	const shown = filterForgeItems(items, text);
	const filteredOut = items.length > 0 && shown.length === 0;
	const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
	const fold = (key: string) =>
		setFolded((previous) => {
			const next = new Set(previous);
			if (!next.delete(key)) next.add(key);
			return next;
		});
	const reason = props.settled ? emptyReason(items.length, props.noAccounts ? 0 : 1, props.sources) : undefined;
	const groups: ForgeGroup[] =
		preferences.group === 'repo'
			? groupByRepository(shown)
			: [{ key: 'all', sourceId: '', origin: '', owner: '', name: '', items: sortByUpdated(shown) }];
	const grid = preferences.view === 'grid';
	const accountOptions = props.accountOptions ?? [];
	const chosenAccount =
		props.account === null || props.account === undefined
			? undefined
			: accountOptions.find((option) => sameAccount(option.account, props.account));
	const failedSources = reason?.kind === 'failed' ? failedSourcesText(reason.sources, props.displayNames) : undefined;
	// Rule 44: what was loaded stays on show, and the list says how old it is.
	const stale =
		props.staleSince === undefined || items.length === 0
			? undefined
			: staleNotice({ what: noun, loadedAt: props.staleSince, now, reason: failedSources ?? props.error });
	const failedNote =
		stale !== undefined ? (
			<Banner
				role="status"
				data={{ 'data-forge-stale': 'true' }}
				title={stale.title}
				detail={stale.detail}
				action={{ label: 'Retry', onPress: props.onRefresh }}
			/>
		) : failedSources !== undefined ? (
			<Banner
				role="alert"
				data={{ 'data-forge-failure': 'true' }}
				title={failedSources}
				detail={items.length > 0 ? `The ${noun} from the other sources are below.` : undefined}
				action={{ label: 'Retry', onPress: props.onRefresh }}
			/>
		) : null;
	const empty = (id: string, text: string, action?: { label: string; onPress: () => void }) => (
		<div data-forge-empty={id}>
			<Form card label={noun}>
				<EmptyState text={text} {...(action === undefined ? {} : { action: { ...action, kind: 'outlined' as const } })} />
			</Form>
		</div>
	);
	return (
		<div className="forge-list tds-pane" data-forge-list={kind} data-forge-list-view={preferences.view}>
			<div className="forge-list__filters">
				<CollectionBar
					label={`Search and filter ${noun}`}
					search={
						searchShown ? (
							<Search
								label={`Filter ${noun}`}
								value={text}
								onChange={onFilterTextChange}
								{...(text.trim() === '' ? {} : { count: shown.length })}
								inputRef={searchInput}
								onKeyDown={(event) => {
									// Escape in an empty field closes it; Search clears text first.
									if (event.key === 'Escape') {
										event.preventDefault();
										props.onSearchOpenChange?.(false);
									}
								}}
								data={{ 'data-forge-filter': 'true' }}
							/>
						) : null
					}
					chips={chips}
					onClear={() => {
						onPreferencesChange({ ...preferences, scope: 'all', state: 'all' });
						if (props.account !== null && props.account !== undefined) props.onAccountChange?.(null);
						props.onClearRepositoryFilter?.();
					}}
					data={{ 'data-forge-bar': 'true' }}
				/>
				{preferences.scope === 'all' && props.ownersReachNote !== undefined ? (
					<Form card label={`About these ${noun}`}>
						<CardPart className="forge-note" data={{ 'data-forge-owners-note': 'true' }}>
							{props.ownersReachNote}
						</CardPart>
					</Form>
				) : null}
			</div>
			<div className="forge-list__body" aria-busy={props.loading}>
				{items.length > 0 ? failedNote : null}
				{props.error !== undefined && items.length === 0 ? (
					<Banner
						role="alert"
						title={`Could not load ${noun}`}
						detail={props.error}
						action={{ label: 'Retry', onPress: props.onRefresh }}
					/>
				) : reason?.kind === 'noAccounts' ? (
					empty(
						'noAccounts',
						'No forge account is set up. Sign in to Gitea or GitHub, or add an account in Settings › Extensions.',
						{ label: 'Open Settings › Extensions', onPress: props.onOpenSettings },
					)
				) : reason?.kind === 'failed' && items.length === 0 ? (
					<div data-forge-empty="failed">{failedNote}</div>
				) : reason?.kind === 'noMatches' && chosenAccount !== undefined ? (
					empty('noMatchesForAccount', `No ${noun} for ${chosenAccount.login} on ${chosenAccount.host}.`, {
						label: 'Show all accounts',
						onPress: () => props.onAccountChange?.(null),
					})
				) : reason?.kind === 'noMatches' ? (
					empty('noMatches', `No ${noun} match this scope.`)
				) : filteredOut ? (
					empty('noFilterMatches', `No loaded ${noun} match.`, {
						label: 'Clear filter',
						onPress: () => onFilterTextChange(''),
					})
				) : !props.settled && props.loading ? (
					<Form card label={noun}>
						<Placeholder mark two waitingFor={`Loading ${noun}`} />
					</Form>
				) : null}
				{groups.map((group) => {
					if (group.items.length === 0) return null;
					const name = group.key === 'all' ? noun : `${group.owner}/${group.name}`;
					const open = group.key === 'all' || !folded.has(group.key);
					const showRepository = group.key === 'all';
					return (
						<section key={group.key} className="forge-group" aria-label={name}>
							{group.key === 'all' ? null : (
								<GroupHead
									kind="Repo"
									name={name}
									count={group.items.length}
									summary={<span className="forge-group__forge">{forgeName(group.sourceId, props.displayNames)}</span>}
									expanded={open}
									onFold={() => fold(group.key)}
									data={{ 'data-forge-group': name }}
								/>
							)}
							{!open ? null : grid ? (
								<CardGrid label={name} data={{ 'data-forge-grid': name }}>
									{group.items.map((entry) => (
										<ForgeCard
											key={itemKey(entry.item.reference)}
											entry={entry}
											showRepository={showRepository}
											selected={props.selectedKey === itemKey(entry.item.reference)}
											now={now}
											onSelect={props.onSelect}
											projectTitle={props.projectTitle}
											projectOrder={props.projectOrder}
										/>
									))}
								</CardGrid>
							) : (
								<Form card label={name}>
									{group.items.map((entry) => (
										<ForgeRow
											key={itemKey(entry.item.reference)}
											entry={entry}
											showRepository={showRepository}
											selected={props.selectedKey === itemKey(entry.item.reference)}
											now={now}
											onSelect={props.onSelect}
											{...(props.onOpen === undefined ? {} : { onOpen: props.onOpen })}
											projectTitle={props.projectTitle}
											projectOrder={props.projectOrder}
										/>
									))}
								</Form>
							)}
						</section>
					);
				})}
				{props.nextCursor === undefined ? null : (
					<Actions>
						<Button busy={props.loadingMore} onClick={props.onLoadMore}>
							Load more
						</Button>
					</Actions>
				)}
			</div>
		</div>
	);
}

export function ForgeRow({
	entry,
	showRepository,
	selected,
	now,
	onSelect,
	onOpen,
	projectTitle,
	projectOrder,
}: Readonly<{
	entry: ForgeListItemView;
	showRepository: boolean;
	selected: boolean;
	now: number;
	onSelect: (entry: ForgeListItemView) => void;
	onOpen?: (entry: ForgeListItemView) => void;
	projectTitle: (projectId: string) => string | undefined;
	projectOrder: readonly string[];
}>) {
	const { item } = entry;
	const chip = worktreeChipLabel(entry.worktrees, projectTitle, projectOrder);
	return (
		<Row
			className="forge-row"
			mark={<StateMark kind={item.reference.kind} state={item.state} />}
			title={item.title}
			detail={
				<span className="forge-row__meta">
					<span className="forge-mono">#{item.reference.number}</span>
					{showRepository ? (
						<span>
							{item.reference.owner}/{item.reference.name}
						</span>
					) : null}
					<span>{item.author}</span>
					{chip === undefined ? null : (
						<span className="forge-chip forge-chip--worktree" data-forge-worktree-chip="true">
							<GitBranch size={11} aria-hidden="true" />
							{chip}
						</span>
					)}
					<Labels labels={item.labels} />
				</span>
			}
			value={
				<span className="forge-row__end">
					<ChecksChip checks={item.pullRequest?.checks} />
					<span>{relativeTime(item.updatedAt, now)}</span>
				</span>
			}
			selected={selected}
			onPress={() => onSelect(entry)}
			data-forge-row={item.reference.number}
			// The first click has already selected the row; the second opens it.
			{...(onOpen === undefined ? {} : { onDoubleClick: () => onOpen(entry) })}
		/>
	);
}

/** An item as a card, for the Grid view: pressing it selects it as its row does. */
export function ForgeCard({
	entry,
	showRepository,
	selected,
	now,
	onSelect,
	projectTitle,
	projectOrder,
}: Readonly<{
	entry: ForgeListItemView;
	showRepository: boolean;
	selected: boolean;
	now: number;
	onSelect: (entry: ForgeListItemView) => void;
	projectTitle: (projectId: string) => string | undefined;
	projectOrder: readonly string[];
}>) {
	const { item } = entry;
	const chip = worktreeChipLabel(entry.worktrees, projectTitle, projectOrder);
	const checks = item.pullRequest?.checks;
	const hasChecks = checks !== undefined && checks.total > 0;
	const ago = relativeTime(item.updatedAt, now);
	return (
		<CollectionCard
			className="forge-card"
			mark={<StateMark kind={item.reference.kind} state={item.state} />}
			title={item.title}
			detail={[
				<span key="who" className="forge-row__meta">
					<span className="forge-mono">#{item.reference.number}</span>
					<span>{item.author}</span>
				</span>,
				showRepository ? (
					<span key="repo">
						{item.reference.owner}/{item.reference.name}
					</span>
				) : null,
				hasChecks || chip !== undefined || item.labels.length > 0 ? (
					<span key="chips" className="forge-row__meta">
						{hasChecks ? <ChecksChip checks={checks} /> : null}
						{chip === undefined ? null : (
							<span className="forge-chip forge-chip--worktree" data-forge-worktree-chip="true">
								<GitBranch size={11} aria-hidden="true" />
								{chip}
							</span>
						)}
						<Labels labels={item.labels} />
					</span>
				) : null,
				ago === '' ? null : <span key="ago">{`Updated ${ago}`}</span>,
			]}
			selected={selected}
			onPress={() => onSelect(entry)}
			pressData={{ 'data-forge-card-press': String(item.reference.number) }}
			data={{ 'data-forge-card': String(item.reference.number) }}
		/>
	);
}

/** A checks summary as one icon, for a sidebar row. */
function ChecksMark({ checks }: Readonly<{ checks: ForgeChecksView | undefined }>) {
	if (checks === undefined || checks.total === 0) return null;
	const tone = checks.failed > 0 ? 'bad' : checks.pending > 0 ? 'run' : 'ok';
	const label =
		checks.failed > 0
			? `${checks.failed} of ${checks.total} checks failed`
			: checks.pending > 0
				? `${checks.pending} of ${checks.total} checks running`
				: `${checks.passed} of ${checks.total} checks passed`;
	return (
		<span className={`forge-side-row__checks forge-side-row__checks--${tone}`} title={label} data-forge-checks={tone}>
			{tone === 'bad' ? (
				<CircleX size={12} aria-hidden="true" />
			) : tone === 'run' ? (
				<Loader size={12} aria-hidden="true" />
			) : (
				<CircleCheck size={12} aria-hidden="true" />
			)}
			{tone === 'bad' ? <span>{checks.failed}</span> : null}
		</span>
	);
}

/**
 * A row in a project's Git tab: one line, in the style of the sidebar's other
 * panes. The head branch and where it is checked out are in its tooltip.
 */
export function ForgeSidebarRow({
	entry,
	showRepository,
	selected,
	onSelect,
	onOpen,
	projectTitle,
	projectOrder,
}: Readonly<{
	entry: ForgeListItemView;
	showRepository: boolean;
	selected: boolean;
	onSelect: (entry: ForgeListItemView) => void;
	/** Double-clicking the row: open its item as a tab. A single click then
	 * waits to be sure it is not the first of two, since it leaves the list. */
	onOpen?: (entry: ForgeListItemView) => void;
	projectTitle: (projectId: string) => string | undefined;
	projectOrder: readonly string[];
}>) {
	const { item } = entry;
	const chip = worktreeChipLabel(entry.worktrees, projectTitle, projectOrder);
	const latest = useRef({ entry, onSelect, onOpen });
	latest.current = { entry, onSelect, onOpen };
	const intent = useMemo(
		() =>
			createForgeClickIntent(
				() => latest.current.onSelect(latest.current.entry),
				() => latest.current.onOpen?.(latest.current.entry),
			),
		[],
	);
	useEffect(() => intent.cancel, [intent]);
	const tooltip = [
		`#${item.reference.number} ${item.title}`,
		showRepository ? `${item.reference.owner}/${item.reference.name}` : undefined,
		item.pullRequest === undefined ? undefined : `${item.pullRequest.headBranch} → ${item.pullRequest.baseBranch}`,
		chip === undefined ? undefined : `Checked out in ${chip}`,
		`by ${item.author}`,
	]
		.filter((part) => part !== undefined)
		.join('\n');
	return (
		<li>
			<button
				type="button"
				className={`forge-side-row${selected ? ' forge-side-row--selected' : ''}`}
				aria-current={selected ? 'true' : undefined}
				title={tooltip}
				data-forge-row={item.reference.number}
				onClick={(event) => (onOpen === undefined ? onSelect(entry) : intent.click(event.detail))}
			>
				<StateMark kind={item.reference.kind} state={item.state} />
				<span className="forge-side-row__title">{item.title}</span>
				<span className="forge-side-row__number">#{item.reference.number}</span>
				{chip === undefined ? null : (
					<span className="forge-side-row__worktree" data-forge-worktree-chip="true" role="img" aria-label={`Checked out in ${chip}`}>
						<GitBranch size={12} aria-hidden="true" />
					</span>
				)}
				<ChecksMark checks={item.pullRequest?.checks} />
			</button>
		</li>
	);
}

// ── The detail pane ────────────────────────────────────────────────────

export type ForgeDetailPaneProps = Readonly<{
	entry: ForgeListItemView;
	body?: string;
	comments?: ReadonlyArray<Readonly<{ author: string; createdAt: string; body: string }>>;
	/** Images already loaded, by canonical URL; left out, the pane loads them through `loadImage`. */
	images?: ForgeImageUrls;
	loading: boolean;
	error?: string;
	environment: ForgeEnvironment;
	now: number;
	onReload?: () => void;
	onClose?: () => void;
	/** Open this item as a tab of its own. */
	onOpenInTab?: () => void;
	/** A page of its own, with its own header; left out, a pane beside a list in someone else's page. */
	page?: boolean;
	/** On a page: the one step back, by the parent's name. */
	back?: Readonly<{ label: string; onPress: () => void }>;
}>;

/** What a check's state is called in the shared status words. */
const CHECK_STATUS: Readonly<Record<string, StatusName>> = {
	passed: 'done',
	failed: 'failed',
	pending: 'working',
	skipped: 'stopped',
};

/** The projects a worktree can go in, as choices. */
export function projectChoices(projects: readonly ForgeProjectOption[]): Option[] {
	return projects.map((project) => ({ value: project.projectId, label: project.title }));
}

/** The matched worktrees, as choices: each by its project and branch. */
export function worktreeChoices(
	worktrees: readonly ForgeWorktreeMatchView[],
	projectTitle: (projectId: string) => string | undefined,
): Option[] {
	return worktrees.map((candidate, index) => ({
		value: String(index),
		label: `${projectTitle(candidate.projectId) ?? candidate.projectId} · ${candidate.branch}`,
	}));
}

const SHELL_ONLY = '';

/** The launchers that take a prompt, as choices; Start work also offers a plain shell, last. */
export function launcherChoices(launchers: readonly ForgeLauncherOption[], shell = false): Option[] {
	return [
		...launchers.map((launcher) => ({ value: launcher.id, label: launcher.label })),
		...(shell ? [{ value: SHELL_ONLY, label: 'Shell only' }] : []),
	];
}

export function ForgeDetailPane({
	entry,
	body,
	comments,
	images,
	loading,
	error,
	environment,
	now,
	onReload,
	onClose,
	onOpenInTab,
	page,
	back,
}: ForgeDetailPaneProps) {
	const { item } = entry;
	const kind = item.reference.kind;
	const forge = forgeName(entry.sourceId, environment.displayNames);
	const projects = claimedProjects(item.reference, environment.projects, environment.claims);
	const projectTitle = (projectId: string) =>
		environment.projects.find((project) => project.projectId === projectId)?.title;
	const [panel, setPanel] = useState<'none' | 'review' | 'startWork'>('none');
	const [busy, setBusy] = useState(false);
	const [actionError, setActionError] = useState<string>();
	const [projectId, setProjectId] = useState<string | undefined>(projects[0]?.projectId);
	const [matchIndex, setMatchIndex] = useState(0);
	const referenceKey = itemKey(item.reference);
	const { origin, owner, name } = item.reference;
	const repository = useMemo(() => ({ origin, owner, name }), [origin, owner, name]);
	const imageUrls = useMemo(
		() => forgeMarkdownImages([body ?? '', ...(comments ?? []).map((comment) => comment.body)], repository),
		[body, comments, repository],
	);
	const loadImage = environment.actions.loadImage;
	const loaded = useForgeImages(
		`${entry.sourceId}\u0000${referenceKey}`,
		images === undefined ? imageUrls : [],
		loadImage === undefined ? undefined : (url, signal) => loadImage(entry.sourceId, item.reference, url, signal),
	);
	const shownImages = images ?? loaded;
	useEffect(() => {
		setPanel('none');
		setActionError(undefined);
		setMatchIndex(0);
	}, [referenceKey]);
	useEffect(() => {
		if (projectId === undefined || !projects.some((project) => project.projectId === projectId))
			setProjectId(projects[0]?.projectId);
	}, [projectId, projects]);

	const run = async (work: () => Promise<{ ok: boolean; message?: string } | undefined>) => {
		setBusy(true);
		setActionError(undefined);
		try {
			const result = await work();
			if (result !== undefined && !result.ok) setActionError(result.message ?? 'That did not work.');
		} catch (cause) {
			setActionError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setBusy(false);
		}
	};
	const match = entry.worktrees[matchIndex] ?? entry.worktrees[0];
	const chooser =
		projects.length > 1 ? (
			<Choice
				label="Project"
				value={projectId ?? null}
				options={projectChoices(projects)}
				onChange={setProjectId}
				data={{ 'data-forge-project': 'true' }}
			/>
		) : null;
	const matchChooser =
		entry.worktrees.length > 1 ? (
			<Choice
				label="Worktree"
				value={String(matchIndex)}
				options={worktreeChoices(entry.worktrees, projectTitle)}
				onChange={(next) => setMatchIndex(Number(next))}
				data={{ 'data-forge-worktree': 'true' }}
			/>
		) : null;
	const openOnForge = (
		<ActionButton
			icon={ExternalLink}
			label={`Open on ${forge}`}
			state={{ enabled: true }}
			onClick={() => environment.actions.openExternal(item.url)}
		/>
	);

	let buttons: ReactNode;
	let opened: ReactNode = null;
	if (kind === 'pullRequest') {
		const state = pullRequestActions(entry, projects, environment.canWrite, environment.launchers.length > 0);
		buttons = (
			<>
				{entry.worktrees.length > 0 ? (
					<ActionButton
						primary={panel === 'none'}
						icon={GitBranch}
						label="Open worktree"
						state={state.openWorktree}
						disabled={busy}
						onClick={() => match !== undefined && environment.actions.openWorktree(match)}
					/>
				) : (
					<ActionButton
						primary={panel === 'none'}
						icon={GitBranchPlus}
						label="Check out in new worktree"
						state={state.checkOut}
						disabled={busy || projectId === undefined}
						onClick={() =>
							void run(() =>
								environment.actions.openInWorktree(
									{
										create: {
											projectId: projectId as string,
											repository,
											branch: item.pullRequest?.headBranch ?? '',
											base: 'track',
											remoteBranch: item.pullRequest?.headBranch ?? '',
											reuseExisting: true,
										},
									},
									{ kind: 'none' },
								),
							)
						}
					/>
				)}
				<ActionButton
					icon={Sparkles}
					label="Review with agent"
					state={state.review}
					disabled={busy}
					pressed={panel === 'review'}
					onClick={() => setPanel(panel === 'review' ? 'none' : 'review')}
				/>
				{openOnForge}
			</>
		);
		if (panel === 'review')
			opened = (
				<ReviewPanel
					item={item}
					launchers={environment.launchers}
					busy={busy}
					onCancel={() => setPanel('none')}
					onConfirm={(launcherId, prompt) =>
						void run(async () => {
							const result = await environment.actions.openInWorktree(
								match !== undefined
									? { match }
									: {
											create: {
												projectId: projectId as string,
												repository,
												branch: item.pullRequest?.headBranch ?? '',
												base: 'track',
												remoteBranch: item.pullRequest?.headBranch ?? '',
												reuseExisting: true,
											},
										},
								{ kind: 'launcher', launcherId, prompt },
							);
							if (result.ok) setPanel('none');
							return result;
						})
					}
				/>
			);
	} else {
		const availability = startWorkAvailability(projects, environment.canWrite);
		buttons = (
			<>
				<ActionButton
					primary={panel === 'none'}
					icon={GitBranchPlus}
					label="Start work"
					state={availability}
					disabled={busy}
					pressed={panel === 'startWork'}
					onClick={() => setPanel(panel === 'startWork' ? 'none' : 'startWork')}
				/>
				{openOnForge}
			</>
		);
		if (panel === 'startWork' && availability.enabled)
			opened = (
				<StartWorkPanel
					item={item}
					body={body ?? ''}
					projects={projects}
					launchers={environment.launchers}
					actions={environment.actions}
					onDone={() => setPanel('none')}
					onCancel={() => setPanel('none')}
				/>
			);
	}

	const facts = item.pullRequest;
	const noun = kind === 'pullRequest' ? 'Pull request' : 'Issue';
	const label = `${noun} #${item.reference.number}`;
	// Beside a back link there is room for one action, so Open in tab joins Reload under More.
	const more: MenuItem[] = [
		...(onOpenInTab === undefined || back === undefined
			? []
			: [
					{
						id: 'tab',
						label: 'Open in tab',
						icon: PanelTop,
						onSelect: onOpenInTab,
						data: { 'data-forge-open-in-tab': 'true' as const },
					},
				]),
		...(onReload === undefined
			? []
			: [{ id: 'reload', label: 'Reload', icon: RefreshCw, onSelect: onReload, data: { 'data-forge-reload': 'true' as const } }]),
	];
	const header = (
		<PageHeader
			title={
				<span className="forge-detail__name">
					<StateMark kind={kind} state={item.state} />
					<span className="tds-cut">
						{item.reference.owner}/{item.reference.name}
					</span>
					<span className="forge-mono forge-detail__number">#{item.reference.number}</span>
				</span>
			}
			{...(back === undefined ? {} : { back })}
			actions={
				<>
					{onOpenInTab === undefined || back !== undefined ? null : (
						<Button data-forge-open-in-tab="true" onClick={onOpenInTab}>
							Open in tab
						</Button>
					)}
					{more.length === 0 ? null : (
						<MenuButton icon="more" label="More" data={{ 'data-forge-more': 'true' }} items={more} />
					)}
					{onClose === undefined ? null : <IconButton icon="close" label="Close" onClick={onClose} />}
				</>
			}
		/>
	);
	const content = (
		<>
			{actionError === undefined ? null : <Banner role="alert" title={actionError} />}
			{error === undefined ? null : (
				<Banner
					role="alert"
					title="Could not load the description"
					detail={error}
					{...(onReload === undefined ? {} : { action: { label: 'Retry', onPress: onReload } })}
				/>
			)}
			<Section title={noun}>
				<Form card label={noun}>
					<Row className="forge-detail__title" title={item.title} wrap />
					{facts === undefined ? null : (
						<Row
							title="Branch"
							detail={
								<span className="forge-mono">
									{facts.headOwner.toLowerCase() === item.reference.owner.toLowerCase() ? '' : `${facts.headOwner}:`}
									{facts.headBranch} → {facts.baseBranch}
								</span>
							}
						/>
					)}
					<Row title="Author" value={item.author} />
					<Row title="Updated" value={relativeTime(item.updatedAt, now)} />
					{item.labels.length === 0 ? null : (
						<Row
							title="Labels"
							detail={
								<span className="forge-wrap">
									<Labels labels={item.labels} />
								</span>
							}
						/>
					)}
					{kind === 'pullRequest' ? (
						<Row
							title="Worktree"
							value={
								entry.worktrees.length === 0 ? (
									'Not checked out'
								) : (
									<span className="forge-chip forge-chip--worktree">
										<GitBranch size={11} aria-hidden="true" />
										{worktreeChipLabel(entry.worktrees, projectTitle, environment.projects.map((project) => project.projectId))}
									</span>
								)
							}
						/>
					) : null}
				</Form>
			</Section>
			{facts?.checks === undefined || facts.checks.total === 0 ? null : (
				<Section title="Checks">
					<div data-forge-checks-list="true">
						<Form card label="Checks">
							{orderedChecks(facts.checks).map((check) => {
								const status = CHECK_STATUS[check.state] ?? 'idle';
								return (
									<Row
										key={check.name}
										className={`forge-check forge-check--${check.state}`}
										data-forge-check={check.state}
										mark={<StatusDot status={status} />}
										title={
											check.url === undefined ? (
												check.name
											) : (
												<a
													href={check.url}
													onClick={(event) => {
														event.preventDefault();
														environment.actions.openExternal(check.url as string);
													}}
												>
													{check.name}
												</a>
											)
										}
										value={STATUSES[status]}
									/>
								);
							})}
							{(facts.checks.items?.length ?? 0) === 0 ? (
								<Row
									title="Summary"
									value={`${facts.checks.passed} done · ${facts.checks.failed} failed · ${facts.checks.pending} working`}
								/>
							) : null}
						</Form>
					</div>
				</Section>
			)}
			<Section title="Actions">
				<Form card label="Actions">
					{matchChooser}
					{entry.worktrees.length === 0 && kind === 'pullRequest' ? chooser : null}
					<CardPart className="forge-acts">{buttons}</CardPart>
				</Form>
			</Section>
			{opened}
			{error !== undefined || (body === undefined && !loading) ? null : (
				<Section title="Description">
					<Form card label="Description">
						{body === undefined ? (
							<Placeholder rows={3} waitingFor="Loading the description" />
						) : body.trim().length === 0 ? (
							<EmptyState text="No description." />
						) : (
							<CardPart className="forge-body" data={{ 'data-forge-body': 'true' }}>
								<ForgeMarkdown
									text={body}
									repository={repository}
									images={shownImages}
									onOpenLink={environment.actions.openExternal}
								/>
							</CardPart>
						)}
					</Form>
				</Section>
			)}
			{comments === undefined || comments.length === 0 ? null : (
				<Section title="Recent comments">
					<Form card label="Recent comments">
						{comments.map((comment, index) => (
							<CardPart key={index} className="forge-comment">
								<div className="forge-comment__by">
									<b>{comment.author}</b> · {relativeTime(comment.createdAt, now)}
								</div>
								<div className="forge-body">
									<ForgeMarkdown
										text={comment.body}
										repository={repository}
										images={shownImages}
										onOpenLink={environment.actions.openExternal}
									/>
								</div>
							</CardPart>
						))}
					</Form>
				</Section>
			)}
		</>
	);
	if (page)
		return (
			<Dark>
				<div className="forge-detail-page">
					<Page label={label} data={{ 'data-forge-detail': String(item.reference.number) }} header={header}>
						{content}
					</Page>
				</div>
			</Dark>
		);
	return (
		<aside className="forge-detail tds-pane" aria-label={label} data-forge-detail={item.reference.number}>
			<div className="tds-header">{header}</div>
			{content}
		</aside>
	);
}

function ActionButton({
	icon,
	label,
	state,
	primary = false,
	disabled = false,
	pressed,
	onClick,
}: Readonly<{
	icon: LucideIcon;
	label: string;
	state: { enabled: boolean; reason?: string };
	primary?: boolean;
	disabled?: boolean;
	/** It opens a panel below, and whether that panel is open. */
	pressed?: boolean;
	onClick: () => void;
}>) {
	const reasonId = useId();
	return (
		<span className="forge-action">
			<Button
				kind={primary && state.enabled ? 'primary' : 'outlined'}
				icon={icon}
				off={!state.enabled || disabled}
				aria-describedby={state.reason === undefined ? undefined : reasonId}
				aria-expanded={pressed}
				data-forge-action={label}
				onClick={onClick}
			>
				{label}
			</Button>
			{state.enabled || state.reason === undefined ? null : (
				<span id={reasonId} className="forge-reason" data-forge-reason={label}>
					{state.reason}
				</span>
			)}
		</span>
	);
}

// ── Review with agent ──────────────────────────────────────────────────

export function ReviewPanel({
	item,
	launchers,
	busy,
	onConfirm,
	onCancel,
}: Readonly<{
	item: ForgeSummaryView;
	launchers: readonly ForgeLauncherOption[];
	busy: boolean;
	onConfirm: (launcherId: string, prompt: string) => void;
	onCancel: () => void;
}>) {
	const [launcherId, setLauncherId] = useState(launchers[0]?.id ?? '');
	const [prompt, setPrompt] = useState(() => reviewPrompt(item));
	const [pressed, setPressed] = useState(false);
	const noPrompt = prompt.trim().length === 0;
	return (
		<Section title="Review with agent">
			<div data-forge-panel="review">
				<Form
					card
					label="Review with agent"
					onSubmit={() => {
						if (busy) return undefined;
						setPressed(true);
						if (launcherId === '') return undefined;
						if (noPrompt) return 'prompt';
						onConfirm(launcherId, prompt);
						return undefined;
					}}
				>
					<Choice
						label="Agent"
						value={launcherId === '' ? null : launcherId}
						options={launcherChoices(launchers)}
						onChange={setLauncherId}
						error={pressed && launcherId === '' ? 'Choose an agent.' : undefined}
						data={{ 'data-forge-launcher': 'true' }}
					/>
					<Field
						label="Prompt"
						name="prompt"
						rows={5}
						value={prompt}
						onChange={setPrompt}
						error={pressed && noPrompt ? 'Write what the agent should review.' : undefined}
					/>
					<Actions>
						<Button kind="primary" type="submit" busy={busy}>
							Start review
						</Button>
						<Button onClick={onCancel}>Cancel</Button>
					</Actions>
				</Form>
			</div>
		</Section>
	);
}

// ── Start work ─────────────────────────────────────────────────────────

export function StartWorkPanel({
	item,
	body,
	projects,
	launchers,
	actions,
	onDone,
	onCancel,
}: Readonly<{
	item: ForgeSummaryView;
	body: string;
	projects: readonly ForgeProjectOption[];
	launchers: readonly ForgeLauncherOption[];
	actions: Pick<ForgeActions, 'planWorktree' | 'openInWorktree'>;
	onDone: () => void;
	onCancel: () => void;
}>) {
	const [projectId, setProjectId] = useState(projects[0]?.projectId ?? '');
	const [branch, setBranch] = useState(() => defaultIssueBranch(item.reference.number, item.title));
	const [launcherId, setLauncherId] = useState(launchers[0]?.id ?? SHELL_ONLY);
	const [prompt, setPrompt] = useState(() => startWorkPrompt(item, body));
	const [plan, setPlan] = useState<ForgeWorktreePlan>();
	const [planFor, setPlanFor] = useState('');
	const [useExisting, setUseExisting] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const [pressed, setPressed] = useState(false);
	const repository = { origin: item.reference.origin, owner: item.reference.owner, name: item.reference.name };
	const request = (reuseExisting: boolean): ForgeWorktreeRequest => ({
		projectId,
		repository,
		branch: branch.trim(),
		base: 'default',
		...(reuseExisting ? { reuseExisting: true } : {}),
	});
	const planKey = `${projectId}\u0000${branch.trim()}`;
	// Ask where the worktree goes when the panel opens and when the branch or
	// project settles; the answer for an older name is dropped.
	useEffect(() => {
		if (projectId === '' || branch.trim().length === 0) return;
		let current = true;
		const key = planKey;
		void actions
			.planWorktree(request(false))
			.then((next) => {
				if (!current) return;
				setPlan(next);
				setPlanFor(key);
				setUseExisting(false);
			})
			.catch(() => undefined);
		return () => {
			current = false;
		};
	}, [actions, planKey]);
	const shownPlan = planFor === planKey ? plan : undefined;
	const planState = startWorkPlanState(shownPlan, useExisting);
	const branchInvalid = shownPlan !== undefined && !shownPlan.branchValid;
	const noBranch = branch.trim().length === 0;
	const noPrompt = launcherId !== SHELL_ONLY && prompt.trim().length === 0;
	// What is wrong with the branch, said once Start work has been pressed or the server refused the name.
	const branchError = noBranch
		? pressed
			? 'Enter a branch name.'
			: undefined
		: branchInvalid
			? planState.note
			: pressed && planState.blocked
				? `Branch ${branch.trim()} already exists. Turn on Use the existing branch, or choose another name.`
				: undefined;

	const confirm = async () => {
		setBusy(true);
		setError(undefined);
		try {
			const terminal: ForgeTerminalChoice =
				launcherId === SHELL_ONLY ? { kind: 'shell' } : { kind: 'launcher', launcherId, prompt };
			const result = await actions.openInWorktree({ create: request(planState.reuseExisting) }, terminal);
			if (result.ok) onDone();
			else {
				setError(result.message);
				if (result.code === 'branchExists') setPlan((previous) => (previous === undefined ? previous : { ...previous, branchExists: true }));
			}
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Section title="Start work">
			<div data-forge-panel="startWork">
				{error === undefined ? null : (
					<Banner role="alert" title="Work could not be started" detail={error} data={{ 'data-forge-start-error': 'true' }} />
				)}
				<Form
					card
					label="Start work"
					onSubmit={() => {
						if (busy) return undefined;
						setPressed(true);
						if (projectId === '' || noBranch || planState.blocked) return 'branch';
						if (noPrompt) return 'prompt';
						void confirm();
						return undefined;
					}}
				>
					{projects.length > 1 ? (
						<Choice
							label="Project"
							value={projectId}
							options={projectChoices(projects)}
							onChange={setProjectId}
							data={{ 'data-forge-project': 'true' }}
						/>
					) : null}
					<Field
						label="Branch"
						name="branch"
						mono
						value={branch}
						spellCheck={false}
						onChange={setBranch}
						data={{ 'data-forge-branch': 'true' }}
						{...(branchError === undefined
							? { help: <span data-forge-planned-path="true">{planState.note}</span> }
							: { error: <span data-forge-planned-path="true">{branchError}</span> })}
					/>
					{planState.offerExisting ? (
						<SwitchRow
							label="Use the existing branch"
							detail={`Branch ${branch.trim()} already exists.`}
							checked={useExisting}
							onChange={setUseExisting}
							data={{ 'data-forge-existing-branch': 'true' }}
						/>
					) : null}
					<Choice
						label="Open with"
						value={launcherId}
						options={launcherChoices(launchers, true)}
						onChange={setLauncherId}
						data={{ 'data-forge-launcher': 'true' }}
					/>
					{launcherId === SHELL_ONLY ? null : (
						<Field
							label="Prompt"
							name="prompt"
							rows={6}
							value={prompt}
							onChange={setPrompt}
							error={pressed && noPrompt ? 'Write what the agent should do.' : undefined}
						/>
					)}
					<Actions>
						<Button kind="primary" type="submit" busy={busy}>
							{error === undefined ? 'Start work' : 'Retry'}
						</Button>
						<Button onClick={onCancel}>Cancel</Button>
					</Actions>
				</Form>
			</div>
		</Section>
	);
}

/** Display names for sources, from `forge.sources`. */
export function displayNamesOf(
	sources: ReadonlyArray<Readonly<{ sourceId: string; displayName: string }>>,
): Map<string, string> {
	return new Map(sources.map((source) => [source.sourceId, source.displayName]));
}

export function referenceOf(entry: ForgeListItemView): ForgeReference {
	return entry.item.reference;
}
