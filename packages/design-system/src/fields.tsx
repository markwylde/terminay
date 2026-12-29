import { Check, ChevronDown, Search as SearchIcon } from 'lucide-react';
import {
	type CSSProperties,
	type InputHTMLAttributes,
	type KeyboardEvent,
	type ReactNode,
	type Ref,
	type TextareaHTMLAttributes,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';
import { Button, IconButton } from './buttons.tsx';
import { Icon } from './icons.tsx';
import { isImeComposing } from './keys.ts';
import { type Join, moveFocus, Popup } from './overlays.tsx';

type Data = Record<`data-${string}`, string | undefined>;

type FieldNote = {
	/** Said under the field, on the ruler. */
	help?: ReactNode;
	/** Replaces the line and the help. Say what is wrong and what to do. */
	error?: ReactNode;
	/** With an error, offers this beside it. */
	retry?: () => void;
	/** The one action that goes with the words, beside them: the fix for a reason. */
	action?: { label: string; onClick: () => void; busy?: boolean };
};

/** The words under a field, and the action that goes with them. `id` names the words alone. */
function Note({
	id,
	help,
	off,
	error,
	retry,
	action = error && retry ? { label: 'Try again', onClick: retry } : undefined,
}: FieldNote & { id: string; off?: string }) {
	const button = action ? (
		<Button kind="quiet" busy={action.busy} onClick={action.onClick}>
			{action.label}
		</Button>
	) : null;
	if (error && !off)
		return (
			<div className="tds-msg" role="alert">
				<span id={id}>{error}</span>
				{button}
			</div>
		);
	const words = off || help;
	return words ? (
		<div className="tds-help" data-action={button ? '' : undefined}>
			{/* Pressing the action changes the words, so they are said again. */}
			<div id={id} role={button ? 'status' : undefined}>
				{words}
			</div>
			{button}
		</div>
	) : null;
}

export type FieldProps = FieldNote & {
	label: string;
	value: string;
	onChange: (value: string) => void;
	/** Lines shown at rest. One is a single-line input. It grows as it is typed in. */
	rows?: number;
	mono?: boolean;
	/** A number with known ends: its number box, and a slider beside it. */
	range?: { min: number; max: number; step?: number };
	data?: Data;
	inputRef?: Ref<HTMLInputElement & HTMLTextAreaElement>;
} & Omit<
		InputHTMLAttributes<HTMLInputElement> & TextareaHTMLAttributes<HTMLTextAreaElement>,
		'value' | 'onChange' | 'rows' | 'disabled'
	>;

/** Text under its label, at every width (rule 16). */
export function Field({
	label,
	value,
	onChange,
	rows = 1,
	mono,
	range,
	help,
	error,
	retry,
	action,
	data,
	inputRef,
	...rest
}: FieldProps) {
	const id = useId();
	const note = `${id}-note`;
	const shared = {
		...rest,
		...data,
		id,
		className: 'tds-input',
		value,
		'data-mono': mono || undefined,
		'aria-invalid': error ? true : undefined,
		'aria-describedby': error || help ? note : undefined,
	};
	return (
		<div className="tds-field">
			<label className="tds-label" htmlFor={id}>
				{label}
			</label>
			{rows > 1 ? (
				<textarea
					{...shared}
					ref={inputRef}
					style={{ '--tds-rows': rows } as CSSProperties}
					onChange={(event) => onChange(event.target.value)}
				/>
			) : range ? (
				<div className="tds-ranged">
					<input
						{...shared}
						type="number"
						min={range.min}
						max={range.max}
						step={range.step}
						ref={inputRef}
						onChange={(event) => onChange(event.target.value)}
					/>
					<input
						className="tds-range"
						type="range"
						aria-label={label}
						min={range.min}
						max={range.max}
						step={range.step}
						value={value}
						onChange={(event) => onChange(event.target.value)}
					/>
				</div>
			) : (
				<input {...shared} ref={inputRef} onChange={(event) => onChange(event.target.value)} />
			)}
			<Note id={note} help={help} error={error} retry={retry} action={action} />
		</div>
	);
}

export type Option = {
	value: string;
	label: string;
	detail?: string;
	group?: string;
	/** Why it cannot be chosen. */
	off?: string;
	mark?: ReactNode;
};

export type ChoiceProps = FieldNote & {
	label: string;
	value: string | null;
	options: Option[];
	onChange: (value: string) => void;
	/** Shown when nothing is chosen. */
	placeholder?: string;
	/**
	 * Why it cannot be used, and how to fix it. Takes the place of the help, and
	 * is never an error (rule 9). `true` is only for a moment with no reason to
	 * give, and for a bare choice, whose row says why.
	 */
	off?: boolean | string;
	/**
	 * Only its box, for a place inside a sentence or a row of the product's own.
	 * The label is spoken, not shown. `'mark'` shows the chosen option's mark
	 * without its words.
	 */
	bare?: boolean | 'mark';
	/** Searches even a short list: a lookup of names the product does not know. */
	search?: boolean;
	data?: Data;
};

const SEARCH_FROM = 8;

/** A row with its value on a phone, and a box under its label from 600px (rule 28). */
export function Choice({
	label,
	value,
	options,
	onChange,
	placeholder = 'Choose',
	off,
	help,
	error: wrong,
	retry,
	action,
	bare,
	search,
	data,
}: ChoiceProps) {
	const reason = typeof off === 'string' && off ? off : undefined;
	// What nobody can change is not invalid.
	const error = reason ? undefined : wrong;
	const id = useId();
	const button = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const [join, setJoin] = useState<Join | null>(null);
	// One turned off while it is open closes, and stays closed.
	if (off && open) setOpen(false);
	const current = options.find((option) => option.value === value);
	const close = () => setOpen(false);
	const searches = search || options.length >= SEARCH_FROM;
	const popup = (
		<OptionPopup
			id={`${id}-list`}
			open={open}
			onClose={close}
			anchor={button}
			label={label}
			value={value}
			options={options}
			searches={searches}
			fit={bare ? 'content' : 'box'}
			onJoin={setJoin}
			onPick={(next) => {
				close();
				if (next !== value) onChange(next);
			}}
		/>
	);
	const opens = {
		type: 'button' as const,
		ref: button,
		role: 'combobox',
		'aria-haspopup': 'listbox' as const,
		'aria-expanded': open,
		'aria-controls': open ? `${id}-list` : undefined,
		'aria-disabled': off ? true : undefined,
		'data-value': value ?? '',
		'data-open': join ?? undefined,
		...data,
		onClick: () => !off && setOpen((now) => !now),
		onKeyDown: (event: KeyboardEvent) => {
			if (off || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
			event.preventDefault();
			setOpen(true);
		},
	};
	if (bare)
		return (
			<>
				<button
					{...opens}
					className="tds-choice-bare tds-joined"
					aria-label={label}
					data-bare={bare === 'mark' ? 'mark' : ''}
				>
					{current?.mark || bare === 'mark' ? (
						<span className="tds-slot">{current?.mark}</span>
					) : null}
					{bare === 'mark' ? null : (
						<span className="tds-cut">{current?.label ?? value ?? placeholder}</span>
					)}
					<Icon of={ChevronDown} />
				</button>
				{popup}
			</>
		);
	return (
		<div className="tds-choice-field">
			<div className="tds-choice">
				<span className="tds-choice-label" id={`${id}-label`}>
					{label}
				</span>
				<button
					{...opens}
					className="tds-choice-box tds-joined"
					aria-labelledby={`${id}-label`}
					aria-describedby={reason || error || help ? `${id}-note` : undefined}
					aria-invalid={error ? true : undefined}
				>
					{current?.mark ? <span className="tds-slot">{current.mark}</span> : null}
					<span className="tds-cut">{current?.label ?? value ?? placeholder}</span>
					<Icon of={ChevronDown} />
				</button>
			</div>
			<Note id={`${id}-note`} help={help} off={reason} error={error} retry={retry} action={action} />
			{popup}
		</div>
	);
}

type OptionPopupProps = {
	id: string;
	open: boolean;
	onClose: () => void;
	anchor: React.RefObject<HTMLElement | null>;
	label: string;
	value: string | null;
	options: Option[];
	searches: boolean;
	fit: 'box' | 'content';
	onPick: (value: string) => void;
	onJoin: (join: Join | null) => void;
};

function OptionPopup({
	id,
	open,
	onClose,
	anchor,
	label,
	value,
	options,
	searches,
	fit,
	onPick,
	onJoin,
}: OptionPopupProps) {
	const list = useRef<HTMLDivElement>(null);
	const search = useRef<HTMLInputElement>(null);
	const [text, setText] = useState('');
	useLayoutEffect(() => {
		if (!open) setText('');
	}, [open]);
	const found = filterOptions(options, text);
	const all = () => [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
	const marks = options.some((option) => option.mark);
	let group: string | undefined;

	const keys = (event: KeyboardEvent) => {
		// While an input method composes in the search, its keys are its own.
		if (isImeComposing(event)) return;
		if (event.key === 'Escape' && text) {
			// What was typed is cleared before anything closes.
			event.preventDefault();
			setText('');
			search.current?.focus();
			return;
		}
		if (event.target === search.current) {
			if (event.key === 'Enter') {
				event.preventDefault();
				const first = found.find((option) => !option.off);
				if (first) onPick(first.value);
			} else if (event.key === 'ArrowDown') {
				event.preventDefault();
				all()[0]?.focus();
			}
			return;
		}
		if (searches && event.key === 'ArrowUp' && event.target === all()[0]) {
			event.preventDefault();
			search.current?.focus();
			return;
		}
		moveFocus(event, all());
	};
	const focus = () =>
		search.current ?? all().find((item) => item.ariaSelected === 'true') ?? all()[0];
	const content = (
		<>
			{searches ? (
				<div className="tds-find">
					<span className="tds-slot">
						<Icon of={SearchIcon} />
					</span>
					<input
						className="tds-find-input"
						ref={search}
						type="search"
						aria-label={`Search ${label.toLowerCase()}`}
						placeholder="Search"
						value={text}
						onChange={(event) => setText(event.target.value)}
					/>
				</div>
			) : null}
			<div role="listbox" id={id} aria-label={label} ref={list}>
				{found.map((option) => {
					const heading = option.group && option.group !== group ? option.group : null;
					group = option.group;
					return [
						heading ? (
							<div className="tds-group" role="presentation" key={`group-${heading}`}>
								{heading}
							</div>
						) : null,
						<button
							type="button"
							role="option"
							key={option.value}
							className="tds-item"
							tabIndex={-1}
							aria-selected={option.value === value}
							aria-disabled={option.off ? true : undefined}
							data-value={option.value}
							onClick={() => !option.off && onPick(option.value)}
						>
							{marks ? <span className="tds-slot">{option.mark}</span> : null}
							<span className="tds-item-text">
								<span className="tds-item-label">{option.label}</span>
								{option.off || option.detail ? (
									<span className="tds-item-detail">{option.off ?? option.detail}</span>
								) : null}
							</span>
							{option.value === value ? <Icon of={Check} /> : null}
						</button>,
					];
				})}
				{found.length === 0 ? <div className="tds-none">Nothing matches.</div> : null}
			</div>
		</>
	);
	return (
		<Popup
			open={open}
			onClose={onClose}
			anchor={anchor}
			title={label}
			fit={fit}
			focus={focus}
			onKeyDown={keys}
			onJoin={onJoin}
		>
			{content}
		</Popup>
	);
}

/** Matches what was typed anywhere in an option's name or the words under it. */
export function filterOptions(options: Option[], text: string): Option[] {
	const wanted = text.trim().toLowerCase();
	if (!wanted) return options;
	return options.filter((option) =>
		`${option.label} ${option.group ?? ''} ${typeof option.detail === 'string' ? option.detail : ''}`
			.toLowerCase()
			.includes(wanted),
	);
}

export type SwitchRowProps = {
	label: string;
	detail?: ReactNode;
	checked: boolean;
	onChange: (checked: boolean) => void;
	/** The saved value, then why it did not change. The switch has gone back. */
	error?: ReactNode;
	/** Why it cannot be used. */
	off?: string;
	mark?: ReactNode;
	data?: Data;
};

/** Changes something now. Pressing anywhere on the row flips it. */
export function SwitchRow({ label, detail, checked, onChange, error, off, mark, data }: SwitchRowProps) {
	const id = useId();
	const words = error ?? off ?? detail;
	return (
		<div
			className="tds-row"
			data-switch=""
			data-two={words ? '' : undefined}
			data-off={off ? '' : undefined}
		>
			{mark ? <span className="tds-slot">{mark}</span> : null}
			<span className="tds-row-text">
				<button
					type="button"
					role="switch"
					className="tds-row-title tds-row-press"
					data-wrap=""
					aria-checked={checked}
					aria-disabled={off ? true : undefined}
					aria-describedby={words ? id : undefined}
					{...data}
					onClick={() => !off && onChange(!checked)}
				>
					{label}
				</button>
				{words ? (
					<span
						className="tds-row-detail"
						id={id}
						data-error={error ? '' : undefined}
						role={error ? 'alert' : undefined}
					>
						{words}
					</span>
				) : null}
			</span>
			<span className="tds-switch" aria-hidden="true" />
		</div>
	);
}

export type SwitchProps = {
	/** What it turns on, spoken: the row beside it shows the words. */
	label: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
	/** It cannot be changed. Say why in the row. */
	off?: boolean;
	data?: Data;
};

/**
 * A switch on its own, at the end of a row that also opens a page (rule 8):
 * pressing the switch changes it, and the rest of the row opens.
 */
export function Switch({ label, checked, onChange, off, data }: SwitchProps) {
	return (
		<button
			type="button"
			role="switch"
			className="tds-switch-button"
			aria-label={label}
			aria-checked={checked}
			aria-disabled={off ? true : undefined}
			{...data}
			onClick={() => !off && onChange(!checked)}
		>
			<span className="tds-switch" aria-hidden="true" />
		</button>
	);
}

export type SearchProps = {
	label: string;
	/** What the empty field shows, when its label is too long to fit. */
	hint?: string;
	value: string;
	onChange: (value: string) => void;
	/** Offers a Close search button when search can be dismissed. */
	onClose?: () => void;
	/** How many match. Shown while something is typed. */
	count?: number;
	onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
	inputRef?: Ref<HTMLInputElement>;
	data?: Data;
};

/** The first row of the list it searches (rule 36). */
export function Search({ label, hint, value, onChange, onClose, count, onKeyDown, inputRef, data }: SearchProps) {
	return (
		<search className="tds-find">
			<span className="tds-slot">
				<Icon of={SearchIcon} />
			</span>
			<input
				className="tds-find-input"
				type="search"
				ref={inputRef}
				aria-label={label}
				placeholder={hint ?? label}
				value={value}
				{...data}
				onChange={(event) => onChange(event.target.value)}
				onKeyDown={(event) => {
					// An input method composing here owns its keys: its Escape cancels
					// the conversion. Neither the caller nor anything behind sees them.
					if (isImeComposing(event)) {
						event.stopPropagation();
						return;
					}
					if (event.key === 'Escape' && value) {
						event.preventDefault();
						event.stopPropagation();
						onChange('');
						return;
					}
					onKeyDown?.(event);
				}}
			/>
			<span className="tds-find-count" role="status">
				{value && count !== undefined ? (count === 1 ? '1 match' : `${count} matches`) : ''}
			</span>
			{onClose ? <IconButton icon="close" label="Close search" onClick={onClose} /> : null}
		</search>
	);
}

export type FilterStripProps = {
	label: string;
	value: string;
	/** `data` goes on the option's button, for a test or a hook to find it. */
	options: { value: string; label: string; count?: number; data?: Data }[];
	onChange: (value: string) => void;
};

/** Changes which rows show. Folds into a choice when it does not fit (rule 14). */
export function FilterStrip({ label, value, options, onChange }: FilterStripProps) {
	const measured = useRef<HTMLDivElement>(null);
	const [fits, setFits] = useState(true);
	useLayoutEffect(() => {
		const element = measured.current;
		if (!element) return;
		const check = () => setFits(element.scrollWidth <= element.clientWidth);
		check();
		const observer = new ResizeObserver(check);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return (
		<div style={{ position: 'relative' }}>
			<div className="tds-filters" data-measure="" ref={measured} aria-hidden="true">
				{options.map((option) => (
					<span className="tds-filter" key={option.value}>
						{option.label}
						{option.count !== undefined ? <span className="tds-filter-count"> {option.count}</span> : null}
					</span>
				))}
			</div>
			{fits ? (
				<fieldset className="tds-filters" aria-label={label}>
					{options.map((option) => (
						<button
							type="button"
							className="tds-filter"
							key={option.value}
							{...option.data}
							aria-pressed={option.value === value}
							onClick={() => onChange(option.value)}
						>
							{option.label}
							{option.count !== undefined ? <span className="tds-filter-count"> {option.count}</span> : null}
						</button>
					))}
				</fieldset>
			) : (
				<Choice
					label={label}
					value={value}
					options={options.map(({ value: id, label: name, count }) => ({
						value: id,
						label: count === undefined ? name : `${name} (${count})`,
					}))}
					onChange={onChange}
				/>
			)}
		</div>
	);
}
