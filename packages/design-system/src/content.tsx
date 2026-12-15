import {
	type KeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	type ReactNode,
	type Ref,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';
import { Button } from './buttons.tsx';
import { isImeComposing } from './keys.ts';
import { usePageWide } from './page.tsx';
import { Row } from './rows.tsx';

/** Code scrolls sideways in its own block. The page never does (rule 58). */
export function Code({ children }: { children: string }) {
	return (
		<pre
			className="tds-code"
			// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling block must be reachable by keyboard
			tabIndex={0}
			style={{ marginBlock: 0 }}
		>
			{children}
		</pre>
	);
}

/** Follows new lines only while you are at the bottom (rule 60). */
export function Log({ lines, label }: { lines: string[]; label: string }) {
	const box = useRef<HTMLPreElement>(null);
	const following = useRef(true);
	const seen = useRef(lines.length);
	const [fresh, setFresh] = useState(0);
	useLayoutEffect(() => {
		const element = box.current;
		if (!element) return;
		if (following.current) {
			element.scrollTop = element.scrollHeight;
			seen.current = lines.length;
			setFresh(0);
		} else setFresh(Math.max(0, lines.length - seen.current));
	}, [lines.length]);
	const follow = () => {
		const element = box.current;
		if (!element) return;
		following.current = true;
		seen.current = lines.length;
		element.scrollTop = element.scrollHeight;
		setFresh(0);
	};
	return (
		<div className="tds-log-wrap">
			<pre
				ref={box}
				className="tds-code tds-log"
				role="log"
				aria-label={label}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling block must be reachable by keyboard
				tabIndex={0}
				style={{ marginBlock: 0 }}
				onScroll={(event) => {
					const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
					following.current = scrollHeight - scrollTop - clientHeight < 8;
					if (following.current) {
						seen.current = lines.length;
						setFresh(0);
					}
				}}
			>
				{lines.join('\n')}
			</pre>
			{fresh > 0 ? (
				<Button className="tds-log-new" onClick={follow}>
					{fresh === 1 ? '1 new line' : `${fresh} new lines`}
				</Button>
			) : null}
		</div>
	);
}

/** A message. Yours has a fill that hangs like a row's (rule 59). */
export function Message({ mine, children }: { mine?: boolean; children: ReactNode }) {
	return (
		<div className="tds-say" data-mine={mine ? '' : undefined}>
			{children}
		</div>
	);
}

export type ComposerProps = {
	label: string;
	value: string;
	onChange: (value: string) => void;
	onSend: () => void;
	/** Beside Send, at its start. */
	extras?: ReactNode;
	send?: string;
	inputRef?: Ref<HTMLTextAreaElement>;
};

/** A field at the bottom, growing to six lines. Enter sends and Shift Enter adds a line. */
export function Composer({ label, value, onChange, onSend, extras, send = 'Send', inputRef }: ComposerProps) {
	return (
		<div className="tds-composer">
			<textarea
				className="tds-composer-input"
				ref={inputRef}
				rows={1}
				aria-label={label}
				placeholder={label}
				value={value}
				onChange={(event) => onChange(event.target.value)}
				onKeyDown={(event) => {
					if (event.key !== 'Enter' || event.shiftKey || isImeComposing(event)) return;
					event.preventDefault();
					onSend();
				}}
			/>
			<div className="tds-composer-actions">
				<span className="tds-row-action">{extras}</span>
				<Button kind="primary" onClick={onSend}>
					{send}
				</Button>
			</div>
		</div>
	);
}

export type DiffLine = { kind: 'same' | 'added' | 'removed'; number?: number; text: string };

const SIGN = { same: ' ', added: '+', removed: '-' } as const;

function DiffLines({ lines }: { lines: DiffLine[] }) {
	return lines.map((line, index) => (
		<div className="tds-diff-line" data-kind={line.kind} key={index}>
			<span>{line.number}</span>
			<span>{SIGN[line.kind]}</span>
			<code>{line.text}</code>
		</div>
	));
}

const TWO = 960;

/** One column, or two from 960px. The reader's own choice wins (rule 61). */
export function Diff({ lines, layout }: { lines: DiffLine[]; layout?: 'one' | 'two' }) {
	const box = useRef<HTMLDivElement>(null);
	const [two, setTwo] = useState(false);
	useLayoutEffect(() => {
		const element = box.current;
		if (!element) return;
		const measure = () => setTwo(element.clientWidth >= TWO);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return (
		<div ref={box}>
			{(layout ?? (two ? 'two' : 'one')) === 'two' ? (
				<div className="tds-diff-two">
					<div>
						<DiffLines lines={lines.filter((line) => line.kind !== 'added')} />
					</div>
					<div>
						<DiffLines lines={lines.filter((line) => line.kind !== 'removed')} />
					</div>
				</div>
			) : (
				<DiffLines lines={lines} />
			)}
		</div>
	);
}

export type TableColumn = { key: string; label: string; number?: boolean };

/** Each row becomes a title and one line of details on a phone (rule 62). */
export function Table({
	columns,
	rows,
	title,
	caption,
}: {
	columns: TableColumn[];
	rows: Record<string, string>[];
	/** The column that names a row. Left out for data with no natural title. */
	title?: string;
	caption: string;
}) {
	const wide = usePageWide();
	if (title && !wide) {
		return rows.map((row) => (
			<Row
				key={row[title]}
				title={row[title]}
				detail={columns
					.filter((column) => column.key !== title && row[column.key])
					.map((column) => row[column.key])
					.join(', ')}
			/>
		));
	}
	return (
		<div className="tds-table-wide">
			<table className="tds-table">
				<caption className="tds-sr">{caption}</caption>
				<thead>
					<tr>
						{columns.map((column) => (
							<th key={column.key} scope="col" data-number={column.number ? '' : undefined}>
								{column.label}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row, index) => (
						<tr key={index}>
							{columns.map((column) => (
								<td key={column.key} data-number={column.number ? '' : undefined}>
									{row[column.key]}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

const STEP = 16;

export type DividerProps = {
	label: string;
	value: number;
	min: number;
	max: number;
	/** Called as it moves. */
	onMove: (value: number) => void;
	/** Called once when it is let go, if it moved. */
	onDone?: (value: number) => void;
	/** Divides top from bottom. */
	across?: boolean;
	/** What it sizes comes after it. */
	after?: boolean;
};

/** 1px, with 8px to grab, and moved with the keyboard too (rule 53). */
export function Divider({ label, value, min, max, onMove, onDone, across, after }: DividerProps) {
	const [dragging, setDragging] = useState(false);
	const stop = useRef<(() => void) | null>(null);
	useEffect(() => () => stop.current?.(), []);
	const clamp = (next: number) => Math.min(max, Math.max(min, Math.round(next)));
	const start = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const element = event.currentTarget;
		const { pointerId } = event;
		const from = across ? event.clientY : event.clientX;
		let last = value;
		element.setPointerCapture(pointerId);
		setDragging(true);
		const move = (next: PointerEvent) => {
			const by = (across ? next.clientY : next.clientX) - from;
			last = clamp(value + (after ? -by : by));
			onMove(last);
		};
		const end = (commit: boolean) => {
			element.removeEventListener('pointermove', move);
			element.removeEventListener('pointerup', up);
			element.removeEventListener('pointercancel', cancel);
			stop.current = null;
			setDragging(false);
			if (last === value) return;
			if (commit) onDone?.(last);
			else onMove(value);
		};
		const up = () => end(true);
		const cancel = () => end(false);
		stop.current = cancel;
		element.addEventListener('pointermove', move);
		element.addEventListener('pointerup', up);
		element.addEventListener('pointercancel', cancel);
	};
	const keys = (event: KeyboardEvent) => {
		const sign = after ? -1 : 1;
		const by =
			event.key === (across ? 'ArrowDown' : 'ArrowRight')
				? STEP * sign
				: event.key === (across ? 'ArrowUp' : 'ArrowLeft')
					? -STEP * sign
					: 0;
		if (!by) return;
		event.preventDefault();
		const next = clamp(value + by);
		onMove(next);
		onDone?.(next);
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: an <hr> cannot hold a value
		<div
			className="tds-divider"
			role="separator"
			tabIndex={0}
			aria-label={label}
			aria-orientation={across ? 'horizontal' : 'vertical'}
			aria-valuenow={value}
			aria-valuemin={min}
			aria-valuemax={max}
			data-across={across ? '' : undefined}
			data-dragging={dragging ? '' : undefined}
			onPointerDown={start}
			onKeyDown={keys}
		/>
	);
}

/** One side of a split. The focused side has the accent line; the other keeps its contrast. */
export function SplitPane({ focused, children }: { focused?: boolean; children: ReactNode }) {
	return (
		<div className="tds-split-pane" data-focused={focused ? '' : undefined}>
			{children}
		</div>
	);
}

/** A keyboard shortcut at the end of a start, such as ⌘T beside New terminal. */
export function Shortcut({ keys }: { keys: string }) {
	return <kbd className="tds-shortcut">{keys}</kbd>;
}

export type TerminalKey = { id: string; label: string; pressed?: boolean };

/** The keys a phone keyboard lacks (rule 55). Pressing one keeps the keyboard open. */
export function KeyStrip({ keys, onKey }: { keys: TerminalKey[]; onKey: (id: string) => void }) {
	return (
		<div className="tds-keys" role="toolbar" aria-label="Terminal keys">
			{keys.map((key) => (
				<button
					type="button"
					className="tds-key"
					key={key.id}
					aria-pressed={key.pressed}
					onPointerDown={(event) => event.preventDefault()}
					onClick={() => onKey(key.id)}
				>
					{key.label}
				</button>
			))}
		</div>
	);
}
