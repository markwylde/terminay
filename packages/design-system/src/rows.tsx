import { ChevronDown, ChevronRight } from 'lucide-react';
import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from 'react';
import { Icon } from './icons.tsx';

type Data = Record<`data-${string}`, string | undefined>;

/**
 * A named group. Leave the title out when the page's own title already names
 * it: the group then stands off the header by itself, so a name is never
 * stated twice.
 */
export function Section({ title, children }: { title?: string; children: ReactNode }) {
	return (
		<section aria-label={title} className={title ? undefined : 'tds-unnamed'}>
			{title ? <h3 className="tds-sec">{title}</h3> : null}
			{children}
		</section>
	);
}

export type RowColumn = { value: ReactNode; number?: boolean };

export type RowProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
	title: ReactNode;
	detail?: ReactNode;
	/** A dot, icon or avatar, in the 20px slot. */
	mark?: ReactNode;
	value?: ReactNode;
	/** `next` opens a page, `choose` opens choices. Left out, nothing is drawn. */
	end?: 'next' | 'choose';
	onPress?: () => void;
	selected?: boolean;
	/** Why it cannot be used, said in place of the detail. */
	off?: string;
	/** Controls of their own, pressed apart from the row. */
	action?: ReactNode;
	/** Shown beside the title when the list is 560px wide. The detail says the same below that. */
	columns?: RowColumn[];
	/** CSS grid columns, matching `ColumnHeads`. */
	grid?: string;
	wrap?: boolean;
	pressData?: Data;
	pressLabel?: string;
	/** The press button, to focus it, as a page that starts there does. */
	pressRef?: Ref<HTMLButtonElement>;
	/** Unavailable for now, as while a choice is being made: out of the tab order and with no hover. Unlike `off`, it keeps the second line. */
	disabled?: boolean;
};

/** Text stays on the ruler; its background hangs past it (rule 5). */
export function Row({
	title,
	detail,
	mark,
	value,
	end,
	onPress,
	selected,
	off,
	action,
	columns,
	grid,
	wrap,
	pressData,
	pressLabel,
	pressRef,
	disabled,
	className,
	style,
	...rest
}: RowProps) {
	const words = off ?? detail;
	return (
		<div
			{...rest}
			className={`tds-row${className ? ` ${className}` : ''}`}
			data-two={words ? '' : undefined}
			data-off={off || disabled ? '' : undefined}
			data-selected={selected ? '' : undefined}
			data-cols={columns ? '' : undefined}
			style={grid ? ({ '--tds-grid': grid, ...style } as CSSProperties) : style}
		>
			{mark !== undefined ? <span className="tds-slot">{mark}</span> : null}
			<span className="tds-row-text">
				{onPress ? (
					<button
						ref={pressRef}
						type="button"
						className="tds-row-title tds-row-press"
						data-wrap={wrap ? '' : undefined}
						aria-current={selected || undefined}
						aria-disabled={off ? true : undefined}
						disabled={disabled}
						aria-label={pressLabel}
						{...pressData}
						onClick={() => !off && !disabled && onPress()}
					>
						{title}
					</button>
				) : (
					<span className="tds-row-title" data-wrap={wrap ? '' : undefined}>
						{title}
					</span>
				)}
				{words ? <span className="tds-row-detail">{words}</span> : null}
			</span>
			{columns ? (
				<span className="tds-cols">
					{columns.map((column, index) => (
						<span className="tds-col tds-cut" data-number={column.number ? '' : undefined} key={index}>
							{column.value}
						</span>
					))}
				</span>
			) : null}
			{value !== undefined ? <span className="tds-row-value tds-cut">{value}</span> : null}
			{action ? <span className="tds-row-action">{action}</span> : null}
			{end === 'next' ? <Icon of={ChevronRight} className="tds-end-next" /> : null}
			{end === 'choose' ? <Icon of={ChevronDown} className="tds-end-down" /> : null}
		</div>
	);
}

export type ColumnHeadsProps = {
	title: string;
	columns: { label: string; number?: boolean }[];
	grid: string;
	/** The rows have a mark. */
	mark?: boolean;
	end?: 'next';
	/** The rows end in a control of their own this many pixels wide, such as a switch. It is never narrower than a touch target. */
	action?: number;
};

/** Quiet headings over a list's columns. Hidden when the list is under 560px. */
export function ColumnHeads({ title, columns, grid, mark, end, action }: ColumnHeadsProps) {
	return (
		<div
			className="tds-col-heads"
			data-mark={mark ? '' : undefined}
			data-end={end}
			style={{ '--tds-grid': grid, '--tds-heads-action': action ? `calc(max(${action}px, var(--tds-hit)) + 12px)` : undefined } as CSSProperties}
			aria-hidden="true"
		>
			<span>{title}</span>
			{columns.map((column) => (
				<span className="tds-col" data-number={column.number ? '' : undefined} key={column.label}>
					{column.label}
				</span>
			))}
		</div>
	);
}

export type TreeRowProps = {
	level: number;
	label: ReactNode;
	icon?: ReactNode;
	/** Left out for something with nothing inside. */
	expanded?: boolean;
	onToggle?: () => void;
	onPress?: () => void;
	selected?: boolean;
	value?: ReactNode;
	action?: ReactNode;
	data?: Data;
} & Omit<HTMLAttributes<HTMLDivElement>, 'children'>;

/** A chevron slot on the ruler, an icon, then the label. 16px a level (rule 52). */
export function TreeRow({
	level,
	label,
	icon,
	expanded,
	onToggle,
	onPress,
	selected,
	value,
	action,
	data,
	...rest
}: TreeRowProps) {
	return (
		<div
			{...rest}
			className="tds-row tds-tree-row"
			role="treeitem"
			tabIndex={-1}
			aria-level={level + 1}
			aria-expanded={expanded}
			aria-selected={selected ?? false}
			data-selected={selected ? '' : undefined}
			style={{ '--tds-level': level } as CSSProperties}
		>
			{expanded === undefined ? (
				<span className="tds-slot" />
			) : (
				<button
					type="button"
					className="tds-tree-toggle"
					tabIndex={-1}
					aria-label={expanded ? 'Collapse' : 'Expand'}
					aria-expanded={expanded}
					onClick={onToggle}
				>
					<Icon of={ChevronRight} />
				</button>
			)}
			{icon ? <span className="tds-slot">{icon}</span> : null}
			<span className="tds-row-text">
				{onPress ? (
					<button type="button" className="tds-row-title tds-row-press" {...data} onClick={onPress}>
						{label}
					</button>
				) : (
					<span className="tds-row-title">{label}</span>
				)}
			</span>
			{value !== undefined ? <span className="tds-row-value tds-cut">{value}</span> : null}
			{action ? <span className="tds-row-action">{action}</span> : null}
		</div>
	);
}
