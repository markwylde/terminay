import { isImeComposing, Popup } from '@terminay/design-system';
import { ChevronRight } from 'lucide-react';
import {
	type KeyboardEvent as ReactKeyboardEvent,
	type ReactNode,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';
import { createPortal } from 'react-dom';
import { arrangeContextMenuItems } from './contextMenuItems';

export type ContextMenuTrailingAction = {
	icon: ReactNode;
	label: string;
	onClick: () => void;
	disabled?: boolean;
};

export type ContextMenuItem = {
	label: string;
	onClick?: () => void;
	icon?: ReactNode;
	/** The keys that do the same thing, drawn at the end of the row. */
	shortcut?: string;
	/** It opens another menu: a mark ends the row. */
	submenu?: boolean;
	/** Destructive. Drawn last, after a line, wherever it is listed. */
	danger?: boolean;
	disabled?: boolean;
	separator?: boolean;
	heading?: boolean;
	key?: string;
	/** Optional secondary action rendered as a button on the right edge of the row. */
	trailingAction?: ContextMenuTrailingAction;
};

/**
 * Opt-in keyboard mode: menu roles, Up/Down/Home/End between enabled items,
 * and, with `autoFocus`, focus on the first enabled item when the menu opens.
 * Without it the menu renders and behaves as it always has.
 */
export type ContextMenuKeyboard = {
	autoFocus: boolean;
};

type ContextMenuProps = {
	/** Where a right-click or long press was. Unused when `anchor` is given. */
	x: number;
	y: number;
	/**
	 * The button that opened it. Given, the menu opens joined to that button
	 * as one shape (rule 27) instead of at a point.
	 */
	anchor?: RefObject<HTMLElement | null>;
	items: ContextMenuItem[];
	onClose: () => void;
	portalContainer?: HTMLElement;
	keyboard?: ContextMenuKeyboard;
	/** Accessible name for the menu in keyboard mode. */
	label?: string;
};

const ENABLED_ITEM = '.context-menu__item:not(:disabled)';

export function ContextMenu({
	x,
	y,
	items: givenItems,
	onClose,
	portalContainer,
	keyboard: keyboardOption,
	label,
	anchor,
}: ContextMenuProps) {
	const items: ContextMenuItem[] = arrangeContextMenuItems(givenItems);
	const hasIcons = items.some((item) => item.icon);
	const menuRef = useRef<HTMLDivElement>(null);
	const ownerWindow = portalContainer?.ownerDocument.defaultView ?? window;
	// A menu joined to its button is always a keyboard menu; the popup moves
	// focus into it.
	const keyboard = anchor ? { autoFocus: false } : keyboardOption;
	const autoFocus = keyboard?.autoFocus === true;

	useEffect(() => {
		if (!autoFocus) {
			return;
		}
		menuRef.current?.querySelector<HTMLButtonElement>(ENABLED_ITEM)?.focus();
	}, [autoFocus]);

	const moveFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		const menu = menuRef.current;
		if (!keyboard || !menu) {
			return;
		}
		const enabled = [...menu.querySelectorAll<HTMLButtonElement>(ENABLED_ITEM)];
		if (enabled.length === 0) {
			return;
		}
		const at = enabled.indexOf(event.target as HTMLButtonElement);
		let next: number | undefined;
		if (event.key === 'ArrowDown')
			next = at < 0 ? 0 : (at + 1) % enabled.length;
		else if (event.key === 'ArrowUp')
			next =
				at < 0
					? enabled.length - 1
					: (at - 1 + enabled.length) % enabled.length;
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = enabled.length - 1;
		if (next === undefined) {
			return;
		}
		event.preventDefault();
		enabled[next].focus();
	};

	const getItemKey = (item: ContextMenuItem, index: number) => {
		if (item.key) {
			return item.key;
		}

		if (item.heading) {
			return `heading-${item.label}`;
		}

		if (!item.separator) {
			return item.label;
		}

		const previousLabel = items[index - 1]?.label ?? 'start';
		const nextLabel = items[index + 1]?.label ?? 'end';
		return `${previousLabel}-separator-${nextLabel}`;
	};

	useEffect(() => {
		// A joined menu's popup closes it on a press outside and on Escape.
		if (anchor) return;
		const handleClickOutside = (event: globalThis.MouseEvent) => {
			if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
				onClose();
			}
		};

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event)) return;
			// A pointer menu leaves focus where it was. Consume Escape before
			// the terminal behind the menu can send it to the running program.
			event.preventDefault();
			event.stopPropagation();
			onClose();
		};

		ownerWindow.addEventListener('mousedown', handleClickOutside);
		ownerWindow.addEventListener('keydown', handleKeyDown, true);
		return () => {
			ownerWindow.removeEventListener('mousedown', handleClickOutside);
			ownerWindow.removeEventListener('keydown', handleKeyDown, true);
		};
	}, [onClose, ownerWindow, anchor]);

	// Kept inside the window by its measured size: a guess until it is drawn,
	// then what it really takes, so a wide menu on a narrow window is whole.
	const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
	const itemCount = items.length;
	// Measured again when the rows or the anchor change.
	useLayoutEffect(() => {
		const menu = menuRef.current;
		if (menu === null) return;
		const { width, height } = menu.getBoundingClientRect();
		setMeasured((current) =>
			current !== null && current.width === width && current.height === height
				? current
				: { width, height },
		);
	}, [itemCount, x, y]);
	const menuWidth = measured?.width ?? 200;
	const menuHeight = measured?.height ?? itemCount * 32;
	const adjustedX = Math.max(0, Math.min(x, ownerWindow.innerWidth - menuWidth - 10));
	const adjustedY = Math.max(0, Math.min(y, ownerWindow.innerHeight - menuHeight - 10));

	const rows = items.map((item, index) => (
				<div key={getItemKey(item, index)}>
					{item.separator ? (
						<div
							className="context-menu__separator"
							role={keyboard ? 'separator' : undefined}
						/>
					) : item.heading ? (
						<div className="context-menu__heading">{item.label}</div>
					) : (
						<div
							className={`context-menu__row${item.trailingAction ? ' context-menu__row--has-trailing' : ''}`}
						>
							<button
								type="button"
								className={`context-menu__item${item.danger ? ' context-menu__item--danger' : ''}`}
								role={keyboard ? 'menuitem' : undefined}
								aria-haspopup={item.submenu ? 'menu' : undefined}
								disabled={item.disabled}
								onClick={() => {
									if (item.disabled) {
										return;
									}
									item.onClick?.();
									onClose();
								}}
							>
								{hasIcons && (
									<span className="context-menu__icon">{item.icon}</span>
								)}
								<span className="context-menu__label">{item.label}</span>
								{item.shortcut && (
									<span className="context-menu__shortcut">
										{item.shortcut}
									</span>
								)}
								{item.submenu && (
									<span className="context-menu__submenu" aria-hidden="true">
										<ChevronRight size={14} />
									</span>
								)}
							</button>
							{item.trailingAction && (
								<button
									type="button"
									className="context-menu__trailing"
									disabled={item.trailingAction.disabled}
									aria-label={item.trailingAction.label}
									title={item.trailingAction.label}
									onClick={(event) => {
										event.stopPropagation();
										if (item.trailingAction?.disabled) {
											return;
										}
										item.trailingAction?.onClick();
										onClose();
									}}
								>
									{item.trailingAction.icon}
								</button>
							)}
						</div>
					)}
				</div>
			));

	if (anchor) {
		return (
			<Popup
					open
					anchor={anchor}
					onClose={onClose}
					title={label ?? 'Actions'}
					focus={() => menuRef.current?.querySelector<HTMLButtonElement>(ENABLED_ITEM)}
				>
					<div
						ref={menuRef}
						className="context-menu context-menu--joined"
						role="menu"
						aria-label={label ?? 'Actions'}
						onKeyDown={moveFocus}
					>
						{rows}
					</div>
				</Popup>
		);
	}

	return createPortal(
		// biome-ignore lint/a11y/useAriaPropsSupportedByRole: The role is `menu` whenever aria-label is set; Biome cannot resolve the expression.
		<div
			ref={menuRef}
			className="context-menu"
			role={keyboard ? 'menu' : undefined}
			aria-label={keyboard ? label : undefined}
			onKeyDown={keyboard ? moveFocus : undefined}
			style={{
				position: 'fixed',
				left: adjustedX,
				top: adjustedY,
				zIndex: 10000,
			}}
		>
			{rows}
		</div>,
		portalContainer ?? document.body,
	);
}
