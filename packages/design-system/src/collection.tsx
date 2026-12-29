import { Check, ChevronDown, ChevronRight, ListFilter, SlidersHorizontal, X } from 'lucide-react';
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { Button, IconButton } from './buttons.tsx';
import { Icon, type LucideIcon } from './icons.tsx';
import { type Join, moveFocus, Popup } from './overlays.tsx';

type Data = Record<`data-${string}`, string>;

export type ViewOption<V extends string = string> = {
	value: V;
	label: string;
	icon: LucideIcon;
	data?: Data;
};

export type ViewSwitchProps<V extends string = string> = {
	/** What the views arrange. Spoken as the group's name. */
	label?: string;
	value: V;
	options: ViewOption<V>[];
	onChange: (value: V) => void;
};

/**
 * The few views of a collection, each a word and an icon, the shown one
 * pressed. A page with one view shows none.
 */
export function ViewSwitch<V extends string>({ label = 'View', value, options, onChange }: ViewSwitchProps<V>) {
	if (options.length < 2) return null;
	return (
		<fieldset className="tds-views" aria-label={label}>
			{options.map((option) => (
				<Button
					key={option.value}
					icon={option.icon}
					pressed={option.value === value}
					{...option.data}
					onClick={() => onChange(option.value)}
				>
					{option.label}
				</Button>
			))}
		</fieldset>
	);
}

export type FilterOption = {
	value: string;
	label: string;
	/** How many it would show, when known. A filter with none is still offered. */
	count?: number;
	data?: Data;
};

export type FilterGroup = {
	id: string;
	/** The group's name in the panel, such as Status or Project. */
	label: string;
	options: FilterOption[];
	/** The ones that are on. Any number may be. */
	value: string[];
	onToggle: (value: string) => void;
};

export type CollectionPanelSource = {
	anchor: RefObject<HTMLButtonElement | null>;
	onClose: () => void;
};

export type FilterMenuProps = {
	groups: FilterGroup[];
	/** Mounts the open panel from an existing button, such as More. */
	from?: CollectionPanelSource;
	label?: string;
	width?: number;
	data?: Data;
};

const controlSelector = 'button:not([aria-disabled="true"]), input, [tabindex="0"]';

/** A panel joined to its button, kept open while its controls change. */
function usePanel(from?: CollectionPanelSource) {
	const [open, setOpen] = useState(false);
	const [join, setJoin] = useState<Join | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const all = () => [...(panel.current?.querySelectorAll<HTMLElement>(controlSelector) ?? [])];
	return {
		open: from !== undefined || open,
		close: from?.onClose ?? (() => setOpen(false)),
		toggle: () => setOpen((now) => !now),
		join,
		setJoin,
		button: from?.anchor ?? button,
		panel,
		all,
	};
}

function PanelPopup({
	state,
	label,
	width,
	children,
}: {
	state: ReturnType<typeof usePanel>;
	label: string;
	width: number;
	children: ReactNode;
}) {
	if (!state.open) return null;
	return (
		<Popup
			open
			onClose={state.close}
			anchor={state.button}
			title={label}
			kind="panel"
			width={width}
			focus={() => state.all()[0]}
			onKeyDown={(event) => {
				// A choice inside opens its own options on these keys.
				if (event.defaultPrevented) return;
				if (event.key === 'ArrowDown' || event.key === 'ArrowUp') moveFocus(event, state.all());
			}}
			onJoin={state.setJoin}
		>
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own frame inside the panel. */}
			<div className="tds-card tds-display" ref={state.panel} role="group" aria-label={label}>
				{children}
			</div>
		</Popup>
	);
}

/**
 * Filter: a button whose panel narrows what the page shows, each choice with
 * how many it would show. The button says how many filters are on.
 */
export function FilterMenu({ groups, from, label = 'Filter', width = 280, data }: FilterMenuProps) {
	const state = usePanel(from);
	const on = groups.reduce((sum, group) => sum + group.value.length, 0);
	return (
		<>
			{from ? null : (
				<Button
					ref={state.button}
					icon={ListFilter}
					className="tds-joined"
					aria-haspopup="dialog"
					aria-expanded={state.open}
					data-open={state.open ? (state.join ?? undefined) : undefined}
					data-active={on > 0 ? '' : undefined}
					{...data}
					onClick={state.toggle}
				>
					{label}
					{on > 0 ? <span className="tds-filter-on">{on}</span> : null}
				</Button>
			)}
			<PanelPopup state={state} label={label} width={width}>
				{groups.map((group) => (
					<fieldset className="tds-filter-group" key={group.id} aria-label={group.label}>
						<legend className="tds-filter-legend">{group.label}</legend>
						{group.options.map((option) => {
							const checked = group.value.includes(option.value);
							return (
								<button
									type="button"
									className="tds-filter-option"
									key={option.value}
									aria-pressed={checked}
									{...option.data}
									onClick={() => group.onToggle(option.value)}
								>
									<span className="tds-slot">{checked ? <Icon of={Check} /> : null}</span>
									<span className="tds-cut">{option.label}</span>
									{option.count !== undefined ? (
										<span className="tds-filter-count"> {option.count}</span>
									) : null}
								</button>
							);
						})}
					</fieldset>
				))}
			</PanelPopup>
		</>
	);
}

export type FilterChip = {
	id: string;
	label: string;
	onRemove: () => void;
	data?: Data;
};

export type CollectionBarProps = {
	/** The page's `Search`, while it is open. */
	search?: ReactNode;
	/** The filters that are on, each removable. */
	chips?: FilterChip[];
	/** Takes every filter off. Offered with two or more. */
	onClear?: () => void;
	label?: string;
	data?: Data;
};

/**
 * The row under a collection page's header, drawn only while it has
 * something to say: the search once it is opened, and the filters that are on.
 */
export function CollectionBar({ search, chips = [], onClear, label = 'Search and filters', data }: CollectionBarProps) {
	if (!search && chips.length === 0) return null;
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own frame inside the card.
		<div className="tds-card tds-coll-bar" role="group" aria-label={label} {...data}>
			{search ? <div className="tds-coll-find">{search}</div> : null}
			{chips.length > 0 ? (
				<div className="tds-coll-chips">
					{chips.map((chip) => (
						<button
							type="button"
							className="tds-chip"
							key={chip.id}
							aria-label={`Remove filter: ${chip.label}`}
							{...chip.data}
							onClick={chip.onRemove}
						>
							<span className="tds-cut">{chip.label}</span>
							<Icon of={X} />
						</button>
					))}
					{onClear && chips.length > 1 ? (
						<button type="button" className="tds-chip-clear" onClick={onClear}>
							Clear
						</button>
					) : null}
				</div>
			) : null}
		</div>
	);
}

/** Registers the collection's search shortcut while its header trigger is visible. */
export function useCollectionSearchShortcut(
	button: RefObject<HTMLButtonElement | null>,
	open: boolean,
	onToggle: () => void,
	suspended = false,
) {
	const latest = useRef({ open, onToggle, suspended });
	latest.current = { open, onToggle, suspended };
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (latest.current.suspended || event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
			const own = button.current;
			if (!own?.isConnected || own.offsetParent === null) return;
			const target = event.target as HTMLElement | null;
			if (target?.closest('input, textarea, select, [contenteditable="true"], .xterm, [role="dialog"]')) return;
			event.preventDefault();
			if (!latest.current.open) latest.current.onToggle();
			else own.closest('.tds-page, main, body')?.querySelector<HTMLInputElement>('.tds-coll-bar input')?.focus();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [button]);
}

/**
 * The bare Search button in a collection page's header. It opens the search
 * row; `/` does too while focus is not in a field or a terminal.
 */
export function SearchToggle({
	open,
	onToggle,
	label = 'Search',
	data,
}: {
	open: boolean;
	onToggle: () => void;
	label?: string;
	data?: Data;
}) {
	const button = useRef<HTMLButtonElement>(null);
	useCollectionSearchShortcut(button, open, onToggle);
	return (
		<IconButton
			ref={button}
			icon="search"
			label={label}
			shortcut="/"
			aria-expanded={open}
			data-active={open ? '' : undefined}
			{...data}
			onClick={onToggle}
		/>
	);
}

/**
 * A collection's count for its header's note, and what needs the reader, if
 * anything does, as a button that shows just those.
 */
export function CollectionCount({
	total,
	alert,
}: {
	/** How many, such as 3, or 30+ when more are to load. */
	total: number | string;
	alert?: { label: string; onPress: () => void; data?: Data } | null;
}) {
	return (
		<>
			{total}
			{alert ? (
				<>
					<span className="tds-hd-sep" aria-hidden="true">
						·
					</span>
					<button type="button" className="tds-hd-alert" {...alert.data} onClick={alert.onPress}>
						{alert.label}
					</button>
				</>
			) : null}
		</>
	);
}

export type DisplayMenuProps = {
	/** Mounts the open panel from an existing button, such as More. */
	from?: CollectionPanelSource;
	/** Layout first: the page's views, when it has more than one. */
	views?: ViewSwitchProps;
	/** `Choice`s then `SwitchRow`s: grouping, order and what each item shows. */
	children?: ReactNode;
	/** An action that ends the panel, such as Reset view. */
	foot?: ReactNode;
	label?: string;
	width?: number;
	data?: Data;
};

/**
 * Display: a button whose panel holds everything about how the items are
 * drawn: layout, grouping, order and what each shows. It stays open while
 * they change, and never hides an item.
 */
export function DisplayMenu({ views, children, foot, from, label = 'Display', width = 320, data }: DisplayMenuProps) {
	const state = usePanel(from);
	return (
		<>
			{from ? null : (
				<Button
					ref={state.button}
					icon={SlidersHorizontal}
					className="tds-joined"
					aria-haspopup="dialog"
					aria-expanded={state.open}
					data-open={state.open ? (state.join ?? undefined) : undefined}
					{...data}
					onClick={state.toggle}
				>
					{label}
				</Button>
			)}
			<PanelPopup state={state} label={label} width={width}>
				{views && views.options.length > 1 ? (
					<div className="tds-display-views">
						<span className="tds-display-views-label">Layout</span>
						<ViewSwitch {...views} />
					</div>
				) : null}
				{children}
				{foot ? <div className="tds-display-foot">{foot}</div> : null}
			</PanelPopup>
		</>
	);
}

export type GroupHeadProps = {
	name: ReactNode;
	/** What kind of group it is, such as Project or Repo. */
	kind?: string;
	/** A swatch drawn before it, such as a project's colour. */
	swatch?: ReactNode;
	count?: number;
	/** Anything more the page says of the group, after its count. */
	summary?: ReactNode;
	/** Leave out for a group that does not fold. */
	expanded?: boolean;
	onFold?: () => void;
	data?: Data;
};

/** The heading of a group on a collection page, with its fold control. */
export function GroupHead({ name, kind, swatch, count, summary, expanded = true, onFold, data }: GroupHeadProps) {
	const words = (
		<>
			{swatch ? <span className="tds-group-swatch">{swatch}</span> : null}
			{kind ? <span className="tds-group-kind">{kind}</span> : null}
			<span className="tds-group-name tds-cut">{name}</span>
			{count !== undefined ? <span className="tds-group-count">{count}</span> : null}
		</>
	);
	return (
		<h3 className="tds-group-head" data-folded={expanded ? undefined : ''} {...data}>
			{onFold ? (
				<button type="button" className="tds-group-fold" aria-expanded={expanded} onClick={onFold}>
					<Icon of={expanded ? ChevronDown : ChevronRight} />
					{words}
				</button>
			) : (
				<span className="tds-group-fold">{words}</span>
			)}
			{summary ? <span className="tds-group-summary">{summary}</span> : null}
		</h3>
	);
}

/**
 * Cards of at least 280px filling the pane's width, never scrolling sideways.
 * `stack` sets them one above another, each as wide as the pane. The grid
 * owns the cards' inset, so their words start on the page's edge.
 */
export function CardGrid({
	children,
	label,
	stack,
	data,
}: {
	children: ReactNode;
	label?: string;
	stack?: boolean;
	data?: Data;
}) {
	return (
		<ul className="tds-card-grid" data-stack={stack ? '' : undefined} aria-label={label} {...data}>
			{children}
		</ul>
	);
}

export type CollectionCardProps = {
	title: ReactNode;
	mark?: ReactNode;
	/** Lines under the title. */
	detail?: ReactNode[];
	/** Its status in words, such as a `Status`. */
	status?: ReactNode;
	/** Pressing its title. */
	onPress?: () => void;
	pressLabel?: string;
	pressData?: Data;
	/** Its own controls. Pressing one never presses the card. */
	controls?: ReactNode;
	/** Anything wide at its end, such as a workflow's step map. */
	children?: ReactNode;
	selected?: boolean;
	className?: string;
	style?: CSSProperties;
	data?: Data;
};

/** One thing of a collection, as a card: mark, title, lines, status, then its own controls. */
export function CollectionCard({
	title,
	mark,
	detail,
	status,
	onPress,
	pressLabel,
	pressData,
	controls,
	children,
	selected,
	className,
	style,
	data,
}: CollectionCardProps) {
	return (
		<li
			className={`tds-coll-card${className ? ` ${className}` : ''}`}
			data-selected={selected ? '' : undefined}
			data-press={onPress ? '' : undefined}
			style={style}
			{...data}
		>
			<div className="tds-coll-card-top">
				{mark !== undefined ? <span className="tds-slot">{mark}</span> : null}
				<span className="tds-coll-card-text">
					{onPress ? (
						<button
							type="button"
							className="tds-coll-card-title tds-coll-card-press"
							aria-current={selected || undefined}
							aria-label={pressLabel}
							{...pressData}
							onClick={onPress}
						>
							{title}
						</button>
					) : (
						<span className="tds-coll-card-title">{title}</span>
					)}
					{detail?.filter(Boolean).map((line, index) => (
						<span className="tds-coll-card-detail tds-cut" key={index}>
							{line}
						</span>
					))}
				</span>
				{status ? <span className="tds-coll-card-status">{status}</span> : null}
			</div>
			{children ? <div className="tds-coll-card-body">{children}</div> : null}
			{controls ? <div className="tds-coll-card-controls">{controls}</div> : null}
		</li>
	);
}
