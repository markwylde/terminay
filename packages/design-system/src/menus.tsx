import { Check } from 'lucide-react';
import {
	Fragment,
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	useCallback,
	useRef,
	useState,
} from 'react';
import { type BareIcon, Button, type ButtonKind, IconButton } from './buttons.tsx';
import { Icon, type LucideIcon } from './icons.tsx';
import { type Join, moveFocus, Popup } from './overlays.tsx';

export type MenuItem = {
	id: string;
	/** Ends in an ellipsis when it asks something first. */
	label: string;
	icon?: LucideIcon;
	detail?: string;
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

function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
	const icons = items.some((item) => item.icon);
	const order = [...items.filter((item) => !item.danger), ...items.filter((item) => item.danger)];
	const firstDanger = order.findIndex((item) => item.danger);
	return (
		<>
			{order.map((item, index) => (
				<Fragment key={item.id}>
					{index > 0 && (index === firstDanger || (item.line && !item.danger)) ? <hr className="tds-item-line" /> : null}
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
							<span className="tds-slot">{item.icon ? <Icon of={item.icon} /> : null}</span>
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
			))}
		</>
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
	const list = useRef<HTMLDivElement>(null);
	const all = () => [...(list.current?.querySelectorAll<HTMLElement>(itemSelector) ?? [])];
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
			<Popup
				open={open}
				onClose={() => setOpen(false)}
				anchor={button}
				title={label}
				width={width}
				focus={() => all().find((item) => item.ariaChecked === 'true') ?? all()[0]}
				onKeyDown={(event) => moveFocus(event, all())}
				onJoin={setJoin}
			>
				<div role="menu" aria-label={label} ref={list}>
					<MenuList items={items} onClose={() => setOpen(false)} />
				</div>
			</Popup>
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

