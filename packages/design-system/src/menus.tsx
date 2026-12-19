import { Check, Search as SearchIcon } from 'lucide-react';
import {
	Fragment,
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	type RefObject,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';
import { type BareIcon, Button, type ButtonKind, IconButton } from './buttons.tsx';
import { Icon, type LucideIcon } from './icons.tsx';
import { isImeComposing } from './keys.ts';
import { type Join, moveFocus, Popup } from './overlays.tsx';

export type MenuItem = {
	id: string;
	/** Ends in an ellipsis when it asks something first. */
	label: string;
	icon?: LucideIcon;
	/** A mark of the item's own, such as a profile's icon, drawn in the icon slot. */
	mark?: ReactNode;
	detail?: string;
	/** The heading it sits under when the menu is long enough to search (rule 29). */
	group?: string;
	shortcut?: string;
	/** Deletes. Sorted last, after a line. */
	danger?: boolean;
	/** Why it cannot be used. Shown under its label. */
	off?: string;
	/** Draws a line above it. Ignored on a destructive item: those share one line. */
	line?: boolean;
	/** One of a set of which exactly one is chosen: a tick ends the chosen one. */
	checked?: boolean;
	onSelect: () => void;
	/** Passed to the element, for tests and analytics. */
	data?: Record<`data-${string}`, string>;
};

const itemSelector = '[role^="menuitem"]';

function MenuList({ items, onClose, groups = false }: { items: MenuItem[]; onClose: () => void; groups?: boolean }) {
	const icons = items.some((item) => item.icon || item.mark);
	const order = [...items.filter((item) => !item.danger), ...items.filter((item) => item.danger)];
	const firstDanger = order.findIndex((item) => item.danger);
	let group: string | undefined;
	return (
		<>
			{order.map((item, index) => {
				const heading = groups && item.group && item.group !== group ? item.group : null;
				if (groups) group = item.group;
				return (
					<Fragment key={item.id}>
						{heading ? (
							<div className="tds-group" role="presentation">
								{heading}
							</div>
						) : index > 0 && (index === firstDanger || (item.line && !item.danger)) ? (
							<hr className="tds-item-line" />
						) : null}
						<button
							type="button"
							{...(item.checked === undefined
								? { role: 'menuitem' }
								: { role: 'menuitemradio', 'aria-checked': item.checked })}
							className="tds-item"
							tabIndex={-1}
							data-danger={item.danger || undefined}
							aria-disabled={item.off ? true : undefined}
							{...item.data}
							onClick={() => {
								if (item.off) return;
								// Closed first, so nothing it opens stacks on the menu.
								onClose();
								item.onSelect();
							}}
						>
							{icons ? (
								<span className="tds-slot">{item.icon ? <Icon of={item.icon} /> : (item.mark ?? null)}</span>
							) : null}
							<span className="tds-item-text">
								<span className="tds-item-label">{item.label}</span>
								{item.off || item.detail ? (
									<span className="tds-item-detail">{item.off ?? item.detail}</span>
								) : null}
							</span>
							{item.shortcut ? <span className="tds-item-end">{item.shortcut}</span> : null}
							{item.checked ? <Icon of={Check} /> : null}
						</button>
					</Fragment>
				);
			})}
		</>
	);
}

/** More than seven items get a search field and group headings (rule 29), as a choice does. */
const SEARCH_FROM = 8;

/** Matches what was typed anywhere in an item's label, detail or group. */
export function filterMenuItems(items: MenuItem[], text: string): MenuItem[] {
	const wanted = text.trim().toLowerCase();
	if (!wanted) return items;
	return items.filter((item) =>
		`${item.label} ${item.detail ?? ''} ${item.group ?? ''}`.toLowerCase().includes(wanted),
	);
}

/** Whether a menu of these items starts with a search field. */
export function menuSearches(items: MenuItem[]): boolean {
	return items.length >= SEARCH_FROM;
}

export type MenuProps = {
	open: boolean;
	onClose: () => void;
	/** The button it grows out of: any element, drawn by this package or not. */
	anchor?: RefObject<HTMLElement | null>;
	/** A point to open at instead, when there is no button. */
	at?: { x: number; y: number } | null;
	/** What the menu is for. The sheet's title and the menu's spoken name. */
	label: string;
	items: MenuItem[];
	width?: number;
	/** Says how the menu met its button, so the button can match it. */
	onJoin?: (join: Join | null) => void;
};

/** A menu joined to the button it grows out of (rule 27); a long one searches (rule 29). */
export function Menu({ open, onClose, anchor, at, label, items, width, onJoin }: MenuProps) {
	const list = useRef<HTMLDivElement>(null);
	const search = useRef<HTMLInputElement>(null);
	const [text, setText] = useState('');
	useLayoutEffect(() => {
		if (!open) setText('');
	}, [open]);
	const searches = menuSearches(items);
	const found = searches ? filterMenuItems(items, text) : items;
	const all = () => [...(list.current?.querySelectorAll<HTMLElement>(itemSelector) ?? [])];
	const keys = (event: KeyboardEvent) => {
		// While an input method composes in the search, its keys are its own.
		if (isImeComposing(event)) return;
		if (searches && event.key === 'Escape' && text) {
			// What was typed is cleared before anything closes.
			event.preventDefault();
			setText('');
			search.current?.focus();
			return;
		}
		if (searches && event.target === search.current) {
			if (event.key === 'Enter') {
				event.preventDefault();
				// The first usable item as drawn: deleting items are drawn last.
				const first = [...found.filter((item) => !item.danger), ...found.filter((item) => item.danger)].find(
					(item) => !item.off,
				);
				if (first) {
					onClose();
					first.onSelect();
				}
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
	return (
		<Popup
			open={open}
			onClose={onClose}
			anchor={anchor}
			at={at}
			title={label}
			width={width}
			focus={() => search.current ?? all().find((item) => item.ariaChecked === 'true') ?? all()[0]}
			onKeyDown={keys}
			onJoin={onJoin}
		>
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
			<div role="menu" aria-label={label} ref={list}>
				<MenuList items={found} onClose={onClose} groups={searches} />
				{found.length === 0 ? <div className="tds-none">Nothing matches.</div> : null}
			</div>
		</Popup>
	);
}

export type MenuButtonProps = {
	items: MenuItem[];
	/** What the menu is for. The sheet's title and the button's spoken name. */
	label: string;
	/** A bare icon, or words when left out. */
	icon?: BareIcon;
	kind?: ButtonKind;
	children?: ReactNode;
	width?: number;
	data?: Record<`data-${string}`, string>;
};

/** A button and the menu that grows out of it, as one shape (rule 27). */
export function MenuButton({ items, label, icon, kind, children, width, data }: MenuButtonProps) {
	const [open, setOpen] = useState(false);
	const [join, setJoin] = useState<Join | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const shared = {
		ref: button,
		className: 'tds-joined',
		'aria-haspopup': 'menu' as const,
		'aria-expanded': open,
		'data-open': join ?? undefined,
		onClick: () => setOpen((now) => !now),
		...data,
	};
	return (
		<>
			{icon ? (
				<IconButton icon={icon} label={label} {...shared} />
			) : (
				<Button kind={kind} {...shared}>
					{children ?? label}
				</Button>
			)}
			<Menu
				open={open}
				onClose={() => setOpen(false)}
				anchor={button}
				label={label}
				items={items}
				width={width}
				onJoin={setJoin}
			/>
		</>
	);
}

export type ContextMenuProps = {
	/** Where it was asked for, or null when closed. */
	at: { x: number; y: number } | null;
	items: MenuItem[];
	label: string;
	onClose: () => void;
	width?: number;
};

/** The same menu, at a right-click or long press. */
export function ContextMenu({ at, items, label, onClose, width }: ContextMenuProps) {
	const list = useRef<HTMLDivElement>(null);
	const all = () => [...(list.current?.querySelectorAll<HTMLElement>(itemSelector) ?? [])];
	return (
		<Popup
			open={at !== null}
			at={at}
			onClose={onClose}
			title={label}
			width={width}
			focus={() => all()[0]}
			onKeyDown={(event) => moveFocus(event, all())}
		>
			<div role="menu" aria-label={label} ref={list}>
				<MenuList items={items} onClose={onClose} />
			</div>
		</Popup>
	);
}

const PRESS = 500;
const SLIP = 8;

/** Opens on right-click, the menu key, or a long press. Spread `handlers` on the row. */
export function useContextMenu() {
	const [at, setAt] = useState<{ x: number; y: number } | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const from = useRef({ x: 0, y: 0 });
	const pressed = useRef(false);
	const stop = useCallback(() => clearTimeout(timer.current), []);
	const close = useCallback(() => setAt(null), []);
	return {
		at,
		close,
		handlers: {
			onContextMenu: (event: MouseEvent) => {
				event.preventDefault();
				const box = event.currentTarget.getBoundingClientRect();
				// The menu key reports no position.
				const key = event.clientX === 0 && event.clientY === 0;
				setAt(key ? { x: box.left + 24, y: box.bottom } : { x: event.clientX, y: event.clientY });
			},
			onPointerDown: (event: PointerEvent) => {
				pressed.current = false;
				if (event.pointerType !== 'touch') return;
				from.current = { x: event.clientX, y: event.clientY };
				timer.current = setTimeout(() => {
					pressed.current = true;
					setAt(from.current);
				}, PRESS);
			},
			onPointerMove: (event: PointerEvent) => {
				const { x, y } = from.current;
				if (Math.hypot(event.clientX - x, event.clientY - y) > SLIP) stop();
			},
			onPointerUp: stop,
			onPointerCancel: stop,
			onClickCapture: (event: MouseEvent) => {
				if (!pressed.current) return;
				pressed.current = false;
				event.preventDefault();
				event.stopPropagation();
			},
		},
	};
}

