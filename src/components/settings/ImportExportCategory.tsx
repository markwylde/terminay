import {
	Banner,
	Button,
	Choice,
	Form,
	Row,
	Search,
	Section,
	SwitchRow,
	useConfirm,
} from '@terminay/design-system';
import {
	type ChangeEvent,
	Fragment,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { saveImportExportBundle } from '../../host/nativeActions';
import {
	BundleError,
	decodeBundle,
	encodeBundle,
	withDependencies,
} from '../../importExport/bundle';
import { reviewWarnings } from '../../importExport/kinds';
import {
	buildMatrix,
	type CellState,
	cellText,
	filterRows,
	kindCounts,
	type MatrixColumn,
	type MatrixRow,
	retainSelection,
	reviewStillValid,
	defaultSourceId,
} from '../../importExport/matrix';
import {
	canonicalJson,
	ITEM_KIND_LABELS,
	ITEM_KINDS,
	type ItemKind,
	type JsonObject,
	type ServerItem,
} from '../../importExport/model';
import {
	type ApplyResult,
	applyPlan,
	buildPlan,
	type Decision,
	nodeNeedsPick,
	OUTCOME_TEXT,
	type Plan,
	type PlanNode,
	planIsDecided,
	undecidedCount,
} from '../../importExport/plan';
import { useImportExportColumns } from '../../importExport/useImportExportColumns';
import './ImportExportCategory.css';

const DECISION_TEXT: Readonly<Record<Decision, string>> = Object.freeze({
	replace: 'Replace',
	keepBoth: 'Keep both',
	skip: 'Skip',
});

const KIND_GROUP_TEXT: Readonly<Record<ItemKind, string>> = Object.freeze({
	macro: 'Macros',
	workflowTemplate: 'Workflows',
	shellProfile: 'Shell profiles',
	automation: 'Automations',
	settingsCategory: 'Settings',
});

type View =
	| Readonly<{ kind: 'matrix' }>
	| Readonly<{ kind: 'review'; plan: Plan; targetIds: readonly string[] }>
	| Readonly<{
			kind: 'results';
			plan: Plan;
			running: boolean;
			results: readonly ApplyResult[];
	  }>;

function Cell({ state, column }: Readonly<{ state: CellState; column: MatrixColumn }>) {
	const text = cellText(state, column);
	// These words name the column already, and a long name is cut to fit.
	const namesColumn = state === 'present';
	return (
		<>
			{namesColumn ? null : <span className="tds-sr">{column.label}: </span>}
			<span
				className={`import-export__cell import-export__cell--${state}`}
				title={namesColumn ? text.words : undefined}
			>
				<span aria-hidden="true" className="import-export__glyph">
					{text.glyph}
				</span>
				<span className="import-export__words">{text.words}</span>
			</span>
		</>
	);
}

/** The top-level fields that differ between two items' content. */
function differingFields(a: JsonObject, b: JsonObject): string[] {
	const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
	return [...keys]
		.filter((key) => canonicalJson(a[key]) !== canonicalJson(b[key]))
		.sort();
}

function preview(value: unknown): string {
	const text = value === undefined ? '(none)' : JSON.stringify(value, null, 2);
	return text.length > 1200 ? `${text.slice(0, 1200)}…` : text;
}

function bundleFilename(label: string, now = new Date()): string {
	const stamp = now.toISOString().slice(0, 10);
	const slug = label
		.toLowerCase()
		.replace(/[^a-z0-9]+/gu, '-')
		.replace(/^-|-$/gu, '');
	return `terminay-${slug || 'export'}-${stamp}.json`;
}

export function ImportExportCategory() {
	const {
		columns,
		activeColumnId,
		primaryColumnId,
		clientsFor,
		refresh,
		attach,
		setBundle,
	} = useImportExportColumns();

	// ---- Source, targets, rows -------------------------------------------
	const [chosenSource, setChosenSource] = useState<string>();
	const sourceId = useMemo(() => {
		const chosen = columns.find((column) => column.id === chosenSource);
		if (chosen?.ready) return chosen.id;
		return defaultSourceId(columns, activeColumnId, primaryColumnId);
	}, [activeColumnId, chosenSource, columns, primaryColumnId]);
	const sourceColumn = columns.find((column) => column.id === sourceId);

	const [tickedTargets, setTickedTargets] = useState<ReadonlySet<string>>(() => new Set());
	const targetIds = useMemo(
		() =>
			columns
				.filter(
					(column) =>
						tickedTargets.has(column.id) &&
						column.ready &&
						!column.readOnly &&
						column.id !== sourceId,
				)
				.map((column) => column.id),
		[columns, sourceId, tickedTargets],
	);

	const rows = useMemo(() => buildMatrix(columns, sourceId), [columns, sourceId]);
	const [rawSelection, setSelection] = useState<ReadonlySet<string>>(() => new Set());
	const selection = useMemo(() => retainSelection(rawSelection, rows), [rawSelection, rows]);

	// A new source starts a new selection.
	const lastSource = useRef(sourceId);
	useEffect(() => {
		if (lastSource.current === sourceId) return;
		lastSource.current = sourceId;
		setSelection(new Set());
	}, [sourceId]);

	// ---- Filters -----------------------------------------------------------
	const [kinds, setKinds] = useState<ReadonlySet<ItemKind>>(() => new Set());
	const [text, setText] = useState('');
	const [onlyDifferences, setOnlyDifferences] = useState(false);
	const counts = useMemo(() => kindCounts(rows), [rows]);
	const visibleRows = useMemo(
		() => filterRows(rows, { kinds, text, onlyDifferences }, sourceId),
		[kinds, onlyDifferences, rows, sourceId, text],
	);
	const toggleKind = (kind: ItemKind) =>
		setKinds((current) => {
			const next = new Set(current);
			if (next.has(kind)) next.delete(kind);
			else next.add(kind);
			return next;
		});

	const toggleRow = (key: string) =>
		setSelection((current) => {
			const next = new Set(retainSelection(current, rows));
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
	const selectableVisible = visibleRows.filter((row) => row.sourceItem !== undefined);
	const allVisibleSelected =
		selectableVisible.length > 0 && selectableVisible.every((row) => selection.has(row.key));
	const toggleAllVisible = () =>
		setSelection((current) => {
			const next = new Set(retainSelection(current, rows));
			for (const row of selectableVisible) {
				if (allVisibleSelected) next.delete(row.key);
				else next.add(row.key);
			}
			return next;
		});

	const selectedRows = rows.filter((row) => selection.has(row.key));
	const differingTargets = selectedRows.reduce(
		(count, row) =>
			count +
			targetIds.filter((id) => {
				const state = row.cells[id]?.state;
				return state === 'differs' || state === 'duplicate';
			}).length,
		0,
	);
	const changeCount = selectedRows.reduce(
		(count, row) =>
			count + targetIds.filter((id) => row.cells[id]?.state !== 'same').length,
		0,
	);

	// ---- Views -------------------------------------------------------------
	const [view, setView] = useState<View>({ kind: 'matrix' });
	const [notice, setNotice] = useState<string>();
	const [decisions, setDecisions] = useState<ReadonlyMap<string, Decision>>(() => new Map());
	const [picks, setPicks] = useState<ReadonlyMap<string, string>>(() => new Map());
	const [warnings, setWarnings] = useState<ReadonlyMap<string, readonly string[]>>(
		() => new Map(),
	);

	/** Review was pressed with nothing to review: say what is missing (rule 34). */
	const [reviewAsked, setReviewAsked] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const startReview = () => {
		if (selection.size === 0 || targetIds.length === 0) {
			setReviewAsked(true);
			// The first tick box of what is missing: an item, or a target server.
			root.current
				?.querySelector<HTMLElement>(
					selection.size === 0
						? '.import-export__matrix input[type="checkbox"]:not(:disabled)'
						: '.import-export__column-controls input[type="checkbox"]:not(:disabled)',
				)
				?.focus();
			return;
		}
		setReviewAsked(false);
		if (sourceColumn?.snapshot === undefined || sourceId === undefined) return;
		const plan = buildPlan({
			sourceId,
			source: sourceColumn.snapshot,
			rows,
			selectedKeys: selection,
			targets: targetIds.flatMap((id) => {
				const snapshot = columns.find((column) => column.id === id)?.snapshot;
				return snapshot === undefined ? [] : [{ id, snapshot }];
			}),
		});
		setDecisions(new Map());
		setPicks(new Map());
		setWarnings(new Map());
		setNotice(undefined);
		setView({ kind: 'review', plan, targetIds });
	};

	// Warnings come from each target; they load while review is open.
	useEffect(() => {
		if (view.kind !== 'review') return undefined;
		let cancelled = false;
		for (const target of view.plan.targets) {
			const clients = clientsFor(target.targetId);
			if (clients === undefined) continue;
			for (const node of target.nodes) {
				if (node.status === 'upToDate' || node.status === 'blocked') continue;
				void reviewWarnings(clients, node.source.portable).then((list) => {
					if (!cancelled && list.length > 0)
						setWarnings((current) => new Map(current).set(node.id, list));
				});
			}
		}
		return () => {
			cancelled = true;
		};
	}, [clientsFor, view]);

	// A review whose source or target stops being ready is discarded.
	useEffect(() => {
		if (view.kind !== 'review') return;
		if (reviewStillValid(columns, view.plan.sourceId, view.targetIds)) return;
		setView({ kind: 'matrix' });
		setNotice('Review closed because a server in it stopped being ready. Nothing was written.');
	}, [columns, view]);

	const apply = async () => {
		if (view.kind !== 'review') return;
		const plan = view.plan;
		setView({ kind: 'results', plan, running: true, results: [] });
		const results = await applyPlan(plan, decisions, picks, clientsFor, (result) =>
			setView((current) =>
				current.kind === 'results'
					? { ...current, results: [...current.results, result] }
					: current,
			),
		);
		setView({ kind: 'results', plan, running: false, results });
		refresh();
	};

	// ---- Export and import -------------------------------------------------
	const confirm = useConfirm();
	const [importError, setImportError] = useState<string>();
	const fileInput = useRef<HTMLInputElement>(null);

	const exportSelected = async () => {
		if (sourceColumn?.snapshot === undefined) return;
		const count = selection.size;
		const yes = await confirm({
			title: `Export ${count} ${count === 1 ? 'item' : 'items'} from ${sourceColumn.label}?`,
			body: 'The file holds item content as plain text, including scripts, prompts, field defaults and shell-profile environment values. Vault secrets are never included.',
			verb: 'Save…',
			danger: false,
		});
		if (!yes) return;
		const all: ServerItem[] = [];
		for (const kind of ITEM_KINDS) {
			const data = sourceColumn.snapshot[kind];
			if (data.state === 'ok') all.push(...data.items);
		}
		const chosen = selectedRows.flatMap((row) => (row.sourceItem ? [row.sourceItem] : []));
		try {
			const textOut = encodeBundle(withDependencies(chosen, all), sourceColumn.label);
			const saved = await saveImportExportBundle({
				text: textOut,
				filename: bundleFilename(sourceColumn.label),
			});
			if (saved) setNotice('Exported.');
		} catch (error) {
			setNotice(error instanceof Error ? error.message : 'The export failed.');
		}
	};

	const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = '';
		if (file === undefined) return;
		try {
			const decoded = decodeBundle(await file.text());
			setImportError(undefined);
			setBundle({ bundle: decoded, fileName: file.name });
		} catch (error) {
			setImportError(
				`${file.name} was not imported. ${error instanceof BundleError ? error.message : 'The file could not be read.'}`,
			);
		}
	};

	const labelOf = useCallback(
		(id: string) => columns.find((column) => column.id === id)?.label ?? id,
		[columns],
	);

	// ---- Rendering ---------------------------------------------------------
	if (view.kind === 'review') {
		return (
			<ReviewView
				plan={view.plan}
				labelOf={labelOf}
				decisions={decisions}
				picks={picks}
				warnings={warnings}
				onDecide={(nodeId, decision) =>
					setDecisions((current) => new Map(current).set(nodeId, decision))
				}
				onPick={(nodeId, id) => setPicks((current) => new Map(current).set(nodeId, id))}
				onBack={() => setView({ kind: 'matrix' })}
				onApply={() => void apply()}
			/>
		);
	}
	if (view.kind === 'results') {
		return (
			<ResultsView
				view={view}
				labelOf={labelOf}
				onDone={() => {
					setSelection(new Set());
					setView({ kind: 'matrix' });
				}}
			/>
		);
	}

	const gridTemplate = `calc(var(--tds-g) + 28px) minmax(180px, 1fr) repeat(${columns.length}, minmax(132px, 160px))`;
	const groups = ITEM_KINDS.map((kind) => ({
		kind,
		rows: visibleRows.filter((row) => row.kind === kind),
	})).filter((group) => group.rows.length > 0);
	const canExport = selection.size > 0 && sourceColumn !== undefined;
	const canReview = selection.size > 0 && targetIds.length > 0;

	return (
		<div className="import-export" ref={root}>
			{reviewAsked && !canReview ? (
				<Banner
					role="alert"
					title="There is nothing to review yet"
					detail={
						selection.size === 0
							? 'Tick the items to copy first.'
							: 'Tick the server to copy them to.'
					}
					data={{ 'data-import-export-review-missing': 'true' }}
				/>
			) : null}
			{importError ? (
				<Banner role="alert" title="The file was not imported" detail={importError} />
			) : null}
			{notice ? <Banner role="status" title={notice} /> : null}

			<Section title="Items across servers">
				<Form card label="Items across servers">
					<Row
						wrap
						title="Copy between servers"
						detail="Copy macros, workflows, shell profiles, automations and settings between your servers, or to and from a file."
					/>
					<Search
						label="Filter items by name"
						hint="Filter by name"
						value={text}
						onChange={setText}
						count={visibleRows.length}
					/>
					<div className="tds-card-part import-export__kinds">
						<fieldset className="tds-filters import-export__chips" aria-label="Kinds">
							<button
								type="button"
								className="tds-filter"
								aria-pressed={kinds.size === 0}
								onClick={() => setKinds(new Set())}
							>
								All
							</button>
							{ITEM_KINDS.map((kind) => (
								<button
									key={kind}
									type="button"
									className="tds-filter"
									aria-pressed={kinds.has(kind)}
									onClick={() => toggleKind(kind)}
								>
									{KIND_GROUP_TEXT[kind]} <span className="import-export__count">{counts[kind]}</span>
								</button>
							))}
						</fieldset>
					</div>
					<SwitchRow
						label="Only differences"
						detail="Hide items that are the same on every server."
						checked={onlyDifferences}
						onChange={setOnlyDifferences}
					/>
					{/* biome-ignore lint/a11y/useSemanticElements: the matrix is one part of its card, not a section of the page. */}
					<div className="tds-card-part import-export__matrix" role="group" aria-label="Items">
						<div
							className="import-export__row import-export__row--head"
							style={{ gridTemplateColumns: gridTemplate }}
						>
							<div className="import-export__check">
								<input
									type="checkbox"
									className="import-export__tick"
									aria-label="Select every shown item"
									checked={allVisibleSelected}
									disabled={selectableVisible.length === 0}
									onChange={toggleAllVisible}
								/>
							</div>
							<div className="import-export__item-head">Item</div>
							{columns.map((column) => (
								<ColumnHeader
									key={column.id}
									column={column}
									isSource={column.id === sourceId}
									isTarget={targetIds.includes(column.id)}
									onSource={() => setChosenSource(column.id)}
									onTarget={(ticked) =>
										setTickedTargets((current) => {
											const next = new Set(current);
											if (ticked) next.add(column.id);
											else next.delete(column.id);
											return next;
										})
									}
									{...(column.attachable ? { onAttach: () => attach(column.id) } : {})}
									{...(column.readOnly
										? {
												onRemove: () => {
													if (sourceId === column.id) setChosenSource(undefined);
													setBundle(undefined);
												},
											}
										: {})}
								/>
							))}
						</div>
						{groups.length === 0 && (
							<p className="import-export__empty">
								{rows.length === 0 ? 'No items yet.' : 'No items match.'}
							</p>
						)}
						{groups.map((group) => (
							<Fragment key={group.kind}>
								<div className="import-export__group">
									<span>{KIND_GROUP_TEXT[group.kind]}</span>
								</div>
								{group.rows.map((row) => (
									<MatrixRowView
										key={row.key}
										row={row}
										columns={columns}
										sourceId={sourceId}
										selected={selection.has(row.key)}
										gridTemplate={gridTemplate}
										onToggle={() => toggleRow(row.key)}
									/>
								))}
							</Fragment>
						))}
					</div>
					<Row
						wrap
						title={
							<span data-testid="import-export-summary">
								{selection.size === 0 ? (
									'Select items to copy'
								) : targetIds.length === 0 ? (
									<>
										{selection.size} {selection.size === 1 ? 'item' : 'items'} from{' '}
										{sourceColumn?.label}. Tick a target server.
									</>
								) : (
									<>
										{selection.size} {selection.size === 1 ? 'item' : 'items'} from{' '}
										{sourceColumn?.label} → {targetIds.map(labelOf).join(', ')}
										{differingTargets > 0
											? ` · ${differingTargets} ${differingTargets === 1 ? 'differs' : 'differ'} on a target`
											: ''}
									</>
								)}
							</span>
						}
						detail="● same  ◐ differs  ○ missing"
						action={
							<Button kind="primary" onClick={startReview}>
								{changeCount > 0
									? `Review ${changeCount} ${changeCount === 1 ? 'change' : 'changes'}`
									: 'Review'}
							</Button>
						}
					/>
				</Form>
			</Section>

			<Section title="Files">
				<Form card label="Files">
					<Row
						wrap
						title="Import a file"
						detail="The file joins the servers above as a column you can copy from."
						action={<Button onClick={() => fileInput.current?.click()}>Import file…</Button>}
					/>
					<Row
						wrap
						title="Export selected items"
						detail={
							canExport
								? `${selection.size} ${selection.size === 1 ? 'item' : 'items'} from ${sourceColumn?.label}, as plain text.`
								: 'Tick items above to export them.'
						}
						action={
							<Button off={!canExport} onClick={() => void exportSelected()}>
								Export selected…
							</Button>
						}
					/>
					<input
						ref={fileInput}
						type="file"
						accept=".json,application/json"
						hidden
						aria-label="Bundle file to import"
						data-testid="import-export-file-input"
						onChange={(event) => void importFile(event)}
					/>
				</Form>
			</Section>
		</div>
	);
}

function ColumnHeader({
	column,
	isSource,
	isTarget,
	onSource,
	onTarget,
	onRemove,
	onAttach,
}: Readonly<{
	column: MatrixColumn;
	isSource: boolean;
	isTarget: boolean;
	onSource: () => void;
	onTarget: (ticked: boolean) => void;
	onRemove?: () => void;
	onAttach?: () => void;
}>) {
	return (
		<div
			className={`import-export__column${isSource ? ' import-export__column--source' : ''}`}
			data-testid={`import-export-column-${column.label}`}
		>
			<div className="import-export__column-label" title={column.label}>
				{column.label}
			</div>
			{!column.ready && <div className="import-export__column-phase">{column.phase}</div>}
			<div className="import-export__column-controls">
				<label>
					<input
						type="radio"
						className="import-export__tick"
						name="import-export-source"
						checked={isSource}
						disabled={!column.ready}
						onChange={onSource}
					/>
					Source
				</label>
				{!column.readOnly && (
					<label>
						<input
							type="checkbox"
							className="import-export__tick"
							checked={isTarget}
							disabled={!column.ready || isSource}
							onChange={(event) => onTarget(event.target.checked)}
						/>
						Target
					</label>
				)}
			</div>
			{onAttach && (
				<Button kind="quiet" onClick={onAttach}>
					Attach
				</Button>
			)}
			{onRemove && (
				<Button kind="quiet" onClick={onRemove}>
					Remove
				</Button>
			)}
		</div>
	);
}

function MatrixRowView({
	row,
	columns,
	sourceId,
	selected,
	gridTemplate,
	onToggle,
}: Readonly<{
	row: MatrixRow;
	columns: readonly MatrixColumn[];
	sourceId: string | undefined;
	selected: boolean;
	gridTemplate: string;
	onToggle: () => void;
}>) {
	const selectable = row.sourceItem !== undefined;
	const sourceCell = sourceId === undefined ? undefined : row.cells[sourceId];
	const note =
		row.kind === 'automation' && selectable
			? 'arrives disabled'
			: row.sourceItem?.dangling
				? 'names a missing item'
				: undefined;
	return (
		<div
			className={`import-export__row${selected ? ' import-export__row--selected' : ''}`}
			style={{ gridTemplateColumns: gridTemplate }}
			data-testid={`import-export-row-${row.kind}-${row.name}`}
		>
			<div className="import-export__check">
				<input
					type="checkbox"
					className="import-export__tick"
					aria-label={`Select ${row.label}`}
					checked={selected}
					disabled={!selectable}
					title={
						selectable
							? undefined
							: sourceCell?.state === 'duplicate'
								? 'The source has more than one item with this name.'
								: 'Not on the source.'
					}
					onChange={onToggle}
				/>
			</div>
			<div className="import-export__name">
				<span className="import-export__name-text">{row.label}</span>
				{note && <span className="import-export__badge">{note}</span>}
			</div>
			{columns.map((column) => (
				<div
					key={column.id}
					className={`import-export__state${column.id === sourceId ? ' import-export__source-cell' : ''}`}
					data-column={column.label}
				>
					<Cell state={row.cells[column.id]?.state ?? 'notReady'} column={column} />
				</div>
			))}
		</div>
	);
}

function ReviewView({
	plan,
	labelOf,
	decisions,
	picks,
	warnings,
	onDecide,
	onPick,
	onBack,
	onApply,
}: Readonly<{
	plan: Plan;
	labelOf: (id: string) => string;
	decisions: ReadonlyMap<string, Decision>;
	picks: ReadonlyMap<string, string>;
	warnings: ReadonlyMap<string, readonly string[]>;
	onDecide: (nodeId: string, decision: Decision) => void;
	onPick: (nodeId: string, id: string) => void;
	onBack: () => void;
	onApply: () => void;
}>) {
	const remaining = undecidedCount(plan, decisions, picks);
	const decided = planIsDecided(plan, decisions, picks);
	return (
		<div className="import-export import-export--review">
			{plan.targets.map((target) => (
				<Section key={target.targetId} title={`To ${labelOf(target.targetId)}`}>
					<Form card label={`To ${labelOf(target.targetId)}`}>
						{target.nodes.map((node) => (
							<ReviewNode
								key={node.id}
								node={node}
								decision={decisions.get(node.id)}
								pick={picks.get(node.id)}
								warnings={warnings.get(node.id) ?? []}
								labelOf={labelOf}
								onDecide={(decision) => onDecide(node.id, decision)}
								onPick={(id) => onPick(node.id, id)}
							/>
						))}
					</Form>
				</Section>
			))}
			<Section title="Apply changes">
				<Form card label="Apply changes">
					<Row
						wrap
						title={
							<span role="status">
								{decided
									? 'Every item has a decision'
									: `${remaining} ${remaining === 1 ? 'item needs' : 'items need'} a decision`}
							</span>
						}
						detail={`Review what will be written from ${labelOf(plan.sourceId)}. Nothing is written until you apply.`}
						action={
							<>
								<Button kind="primary" off={!decided} onClick={onApply}>
									Apply
								</Button>
								<Button onClick={onBack}>Back</Button>
							</>
						}
					/>
				</Form>
			</Section>
		</div>
	);
}

function ReviewNode({
	node,
	decision,
	pick,
	warnings,
	labelOf,
	onDecide,
	onPick,
}: Readonly<{
	node: PlanNode;
	decision: Decision | undefined;
	pick: string | undefined;
	warnings: readonly string[];
	labelOf: (id: string) => string;
	onDecide: (decision: Decision) => void;
	onPick: (id: string) => void;
}>) {
	const status =
		node.status === 'add'
			? 'Will be added'
			: node.status === 'upToDate'
				? 'Up to date'
				: node.status === 'blocked'
					? `Blocked: ${node.blockedReason ?? 'it cannot be copied.'}`
					: node.existing.length > 1
						? `${node.existing.length} items have this name on ${labelOf(node.targetId)}`
						: 'Differs on this server';
	const existing = node.existing[0];
	const fields =
		node.status === 'clash' && existing
			? differingFields(node.source.portable.content, existing.portable.content)
			: [];
	return (
		<div
			className={`import-export__node import-export__node--${node.status}`}
			data-testid={`import-export-node-${node.kind}-${node.name}`}
		>
			<Row
				wrap
				title={node.label}
				detail={
					<>
						{ITEM_KIND_LABELS[node.kind].one} · {status}
						{node.dependency ? (
							<span className="import-export__line">
								Included because a selected automation runs it.
							</span>
						) : null}
						{warnings.map((warning) => (
							<span key={warning} className="import-export__line import-export__line--warning">
								{warning}
							</span>
						))}
					</>
				}
			/>
			{node.status === 'clash' && node.existing.length === 1 && fields.length > 0 && (
				<details className="tds-card-part import-export__diff">
					<summary>Differs in {fields.join(', ')}</summary>
					{fields.map((field) => (
						<div key={field} className="import-export__diff-field">
							<div className="import-export__diff-label">{field}</div>
							<div className="import-export__diff-sides">
								<div>
									<div className="import-export__diff-side">Source</div>
									<pre>{preview(node.source.portable.content[field])}</pre>
								</div>
								<div>
									<div className="import-export__diff-side">This server</div>
									<pre>{preview(existing?.portable.content[field])}</pre>
								</div>
							</div>
						</div>
					))}
				</details>
			)}
			{node.status === 'clash' && (
				<Choice
					label={`What happens to ${node.label}`}
					help={`It already exists on ${labelOf(node.targetId)}.`}
					value={decision ?? null}
					options={node.choices.map((choice) => ({
						value: choice,
						label: DECISION_TEXT[choice],
					}))}
					onChange={(next) => onDecide(next as Decision)}
				/>
			)}
			{node.status === 'clash' && nodeNeedsPick(node, decision) && (
				<Choice
					label="Replace which one"
					value={pick || null}
					options={node.existing.map((item, index) => ({
						value: item.id ?? '',
						label: `${item.portable.name} (${index + 1} of ${node.existing.length})`,
					}))}
					onChange={onPick}
				/>
			)}
		</div>
	);
}

function ResultsView({
	view,
	labelOf,
	onDone,
}: Readonly<{
	view: Extract<View, { kind: 'results' }>;
	labelOf: (id: string) => string;
	onDone: () => void;
}>) {
	return (
		<div className="import-export import-export--results">
			{view.plan.targets.map((target) => {
				const results = view.results.filter((result) => result.targetId === target.targetId);
				const title = `Results for ${labelOf(target.targetId)}`;
				return (
					<Section key={target.targetId} title={title}>
						<Form card label={title}>
							{results.length === 0 ? (
								<Row title={view.running ? 'Copying…' : 'Nothing was written'} />
							) : null}
							{results.map((result) => (
								<Row
									key={result.nodeId}
									data-testid={`import-export-result-${result.kind}-${result.name}`}
									data-outcome={result.outcome}
									wrap
									title={result.label}
									detail={
										<>
											{ITEM_KIND_LABELS[result.kind].one}
											{result.message ? (
												<span className="import-export__line import-export__line--failed">
													{result.message}
												</span>
											) : null}
										</>
									}
									value={OUTCOME_TEXT[result.outcome]}
								/>
							))}
						</Form>
					</Section>
				);
			})}
			<Section title="Finish">
				<Form card label="Finish">
					<Row
						wrap
						title={
							<span role="status">
								{view.running ? 'Copying…' : 'Finished. Nothing was rolled back.'}
							</span>
						}
						action={
							<Button kind="primary" busy={view.running} onClick={onDone}>
								Done
							</Button>
						}
					/>
				</Form>
			</Section>
		</div>
	);
}
