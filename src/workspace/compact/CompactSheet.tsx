/**
 * The View options sheet (ADR-0125): a compact drawer from the bottom edge,
 * drawn through `CompactEdgeDrawer`. Options apply as they change; Done only
 * closes. The building blocks below keep every section's sheet alike, and are
 * the design system's where it has the part: its buttons, its switch row and
 * its choice.
 */

import { Button, Choice, SwitchRow } from '@terminay/design-system';
import { Check, ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { CompactEdgeDrawer } from '../CompactEdgeDrawer';

/**
 * A choice opens its options in the window's overlay layer, above the sheet.
 * While one is open the dismiss key is its own: it closes the options and
 * leaves the sheet, which closes on the next press.
 */
const noChoiceOpen = () =>
	document.querySelector('.tds-layer .tds-sheet, .tds-layer .tds-menu-wrap') ===
	null;

/**
 * From this many options a choice searches, in a field the sheet's shell does
 * not count as a layer of its own: focus would be taken back from it. Longer
 * lists keep the device's own picker.
 */
const CHOICE_SEARCHES_FROM = 8;

export function CompactSheet({
	title,
	canReset,
	onReset,
	onClose,
	children,
}: Readonly<{
	title: string;
	canReset: boolean;
	onReset: () => void;
	onClose: () => void;
	children: ReactNode;
}>) {
	return (
		<CompactEdgeDrawer
			edge="bottom"
			label={title}
			onPressOutside={onClose}
			isEscapeEnabled={noChoiceOpen}
			scrimClassName="csheet-scrim"
			className="csheet"
			drawerProps={{ 'data-compact-sheet': 'true' }}
		>
			<div className="csheet__head">
				<h2 className="csheet__title">{title}</h2>
				{canReset ? (
					<Button
						kind="quiet"
						className="csheet__reset"
						onClick={onReset}
						data-compact-sheet-reset="true"
					>
						Reset
					</Button>
				) : null}
			</div>
			<div className="csheet__body">{children}</div>
			<div className="csheet__foot">
				<Button
					kind="primary"
					className="csheet__done"
					onClick={onClose}
					data-compact-sheet-done="true"
				>
					Done
				</Button>
			</div>
		</CompactEdgeDrawer>
	);
}

export function SheetSection({
	label,
	children,
}: Readonly<{ label: string; children: ReactNode }>) {
	return (
		<section className="csheet__section" aria-label={label}>
			<h3 className="csheet__label">{label}</h3>
			{children}
		</section>
	);
}

export function SheetSegment<V extends string>({
	label,
	options,
	value,
	onChange,
}: Readonly<{
	label: string;
	options: readonly Readonly<{ value: V; label: string }>[];
	value: V;
	onChange: (value: V) => void;
}>) {
	return (
		<SheetSection label={label}>
			<fieldset className="csheet__segment" aria-label={label}>
				{options.map((option) => (
					<Button
						key={option.value}
						pressed={option.value === value}
						onClick={() => onChange(option.value)}
						data-compact-sheet-option={`${label}:${option.value}`}
					>
						{option.label}
					</Button>
				))}
			</fieldset>
		</SheetSection>
	);
}

export function SheetToggle({
	label,
	hint,
	checked,
	onChange,
}: Readonly<{
	label: string;
	hint?: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}>) {
	return (
		<SwitchRow
			label={label}
			detail={hint}
			checked={checked}
			onChange={onChange}
		/>
	);
}

export function SheetSelect<V extends string>({
	label,
	value,
	options,
	onChange,
}: Readonly<{
	label: string;
	value: V;
	options: readonly Readonly<{ value: V; label: string }>[];
	onChange: (value: V) => void;
}>) {
	if (options.length < CHOICE_SEARCHES_FROM)
		return (
			<Choice
				label={label}
				value={value}
				options={options.map((option) => ({ ...option }))}
				onChange={(next) => onChange(next as V)}
			/>
		);
	return (
		<label className="csheet__row csheet__row--select">
			<span className="csheet__row-label">{label}</span>
			<span className="csheet__select">
				<select
					value={value}
					onChange={(event) => onChange(event.target.value as V)}
					aria-label={label}
				>
					{options.map((option) => (
						<option key={option.value} value={option.value}>
							{option.label}
						</option>
					))}
				</select>
				<ChevronDown size={15} aria-hidden="true" />
			</span>
		</label>
	);
}

export function SheetChecklist({
	label,
	items,
	onToggle,
	onAll,
}: Readonly<{
	label: string;
	items: readonly Readonly<{
		id: string;
		label: string;
		color?: string;
		count?: number;
		checked: boolean;
	}>[];
	onToggle: (id: string, checked: boolean) => void;
	onAll?: Readonly<{ label: string; onActivate: () => void }>;
}>) {
	return (
		<SheetSection label={label}>
			{onAll === undefined ? null : (
				<Button kind="quiet" className="csheet__all" onClick={onAll.onActivate}>
					{onAll.label}
				</Button>
			)}
			<ul className="csheet__list">
				{items.map((item) => (
					<li key={item.id}>
						<label className="csheet__row">
							<input
								type="checkbox"
								className="csheet__check-input"
								checked={item.checked}
								onChange={(event) => onToggle(item.id, event.target.checked)}
								data-compact-sheet-check={item.id}
							/>
							<span className="csheet__check" aria-hidden="true">
								<Check size={14} />
							</span>
							{item.color === undefined ? null : (
								<span
									className="csheet__swatch"
									style={{ background: item.color }}
									aria-hidden="true"
								/>
							)}
							<span className="csheet__row-label">{item.label}</span>
							{item.count === undefined ? null : (
								<span className="csheet__count">{item.count}</span>
							)}
						</label>
					</li>
				))}
			</ul>
		</SheetSection>
	);
}

/** A plain row in the sheet: a label and whatever sits at its end. */
export function SheetRow({
	label,
	children,
}: Readonly<{ label: ReactNode; children?: ReactNode }>) {
	return (
		<div className="csheet__row">
			<span className="csheet__row-label">{label}</span>
			{children}
		</div>
	);
}
