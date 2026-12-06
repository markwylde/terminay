import { ChevronDown, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { type CSSProperties, type ReactNode, useRef, useState } from 'react';
import { Button } from './buttons.tsx';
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

export type QuickFilter = {
	value: string;
	label: string;
	/** How many it would show, when known. */
	count?: number;
	data?: Data;
};

export type QuickFiltersProps = {
	label: string;
	options: QuickFilter[];
	/** The ones that are on. Any number may be. */
	value: string[];
	onToggle: (value: string) => void;
};

/**
 * Filled filters of which any number may be on, each saying how many it
 * would show. They wrap rather than fold. One of a set is `FilterStrip`.
 */
export function QuickFilters({ label, options, value, onToggle }: QuickFiltersProps) {
	return (
		<fieldset className="tds-filters" data-wrap="" aria-label={label}>
			{options.map((option) => (
				<button
					type="button"
					className="tds-filter"
					key={option.value}
					{...option.data}
					aria-pressed={value.includes(option.value)}
					onClick={() => onToggle(option.value)}
				>
					{option.label}
					{option.count !== undefined ? <span className="tds-filter-count"> {option.count}</span> : null}
				</button>
			))}
		</fieldset>
	);
}

export type CollectionBarProps = {
	/** The page's `Search`. */
	search: ReactNode;
	/** A `ViewSwitch`, at the search's end. */
	views?: ReactNode;
	/** Quick filters, at the start of the filter row. */
	filters?: ReactNode;
	/** Menus, then `DisplayMenu`, at the end of the filter row. */
	menus?: ReactNode;
	label?: string;
	data?: Data;
};

/**
 * The card under a collection page's header: its search and view switch,
 * then a filter row. A filter row with nothing in it is not drawn.
 */
export function CollectionBar({ search, views, filters, menus, label = 'Search and filters', data }: CollectionBarProps) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own frame inside the card.
		<div className="tds-card tds-coll-bar" role="group" aria-label={label} {...data}>
			<div className="tds-coll-find">
				{search}
				{views ? <div className="tds-coll-views">{views}</div> : null}
			</div>
			{filters || menus ? (
				<div className="tds-coll-filters">
					{filters ? <div className="tds-coll-quick">{filters}</div> : null}
					{menus ? <div className="tds-coll-menus">{menus}</div> : null}
				</div>
			) : null}
		</div>
	);
}

export type DisplayMenuProps = {
	/** `SwitchRow`s and `Choice`s: how the items are drawn. */
	children: ReactNode;
	label?: string;
	width?: number;
	data?: Data;
};

const controlSelector = 'button:not([aria-disabled="true"]), input, [tabindex="0"]';

/**
 * A button that opens a panel joined to it, holding the options that change
 * how a collection's items are drawn. It stays open while they change.
 */
export function DisplayMenu({ children, label = 'Display', width = 300, data }: DisplayMenuProps) {
	const [open, setOpen] = useState(false);
	const [join, setJoin] = useState<Join | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const all = () => [...(panel.current?.querySelectorAll<HTMLElement>(controlSelector) ?? [])];
	return (
		<>
			<Button
				ref={button}
				icon={SlidersHorizontal}
				className="tds-joined"
				aria-haspopup="dialog"
				aria-expanded={open}
				data-open={open ? (join ?? undefined) : undefined}
				{...data}
				onClick={() => setOpen((now) => !now)}
			>
				{label}
			</Button>
			{open ? (
				<Popup
					open={open}
					onClose={() => setOpen(false)}
					anchor={button}
					title={label}
					kind="panel"
					width={width}
					focus={() => all()[0]}
					onKeyDown={(event) => {
						// A choice inside opens its own options on these keys.
						if (event.defaultPrevented) return;
						if (event.key === 'ArrowDown' || event.key === 'ArrowUp') moveFocus(event, all());
					}}
					onJoin={setJoin}
				>
					{/* biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own frame inside the panel. */}
					<div className="tds-card tds-display" ref={panel} role="group" aria-label={label}>
						{children}
					</div>
				</Popup>
			) : null}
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
