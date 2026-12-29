import {
	ChevronLeft,
	Ellipsis,
	PanelLeft,
	PanelRight,
	Paperclip,
	Plus,
	Search,
	Settings,
	X,
} from 'lucide-react';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode, Ref } from 'react';
import { Icon, type LucideIcon } from './icons.tsx';

export type ButtonKind = 'primary' | 'outlined' | 'quiet' | 'danger' | 'danger-filled';

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> & {
	kind?: ButtonKind;
	icon?: LucideIcon;
	/** Still focusable, so its reason can be read. Say the reason beside it. */
	off?: boolean;
	/** Keeps its label and width while its work runs, and cannot run twice. */
	busy?: boolean;
	/** One of a few views of the same thing, and whether it is the one shown. */
	pressed?: boolean;
	children: ReactNode;
	ref?: Ref<HTMLButtonElement>;
};

/** One of the four kinds of button (rule 30). `danger-filled` is only for a confirmation. */
export function Button({
	kind = 'outlined',
	icon,
	off,
	busy,
	pressed,
	children,
	className,
	onClick,
	...rest
}: ButtonProps) {
	return (
		<button
			type="button"
			{...rest}
			className={`tds-button${className ? ` ${className}` : ''}`}
			data-kind={kind}
			aria-disabled={off || busy ? true : undefined}
			aria-busy={busy || undefined}
			aria-pressed={pressed}
			onClick={(event) => {
				if (off || busy) event.preventDefault();
				else onClick?.(event);
			}}
		>
			{icon ? <Icon of={icon} /> : null}
			{children}
		</button>
	);
}

/**
 * The only actions that may be a bare icon (rule 35), and the space after their
 * ink. `settings` is only a bot's menu in its header, and `attach` only Attach
 * in a bot's composer: the two exceptions rule 35 lists.
 */
export const BARE_ICONS = {
	back: { glyph: ChevronLeft, end: 6.7 },
	close: { glyph: X, end: 4.2 },
	add: { glyph: Plus, end: 3.4 },
	search: { glyph: Search, end: 1.8 },
	more: { glyph: Ellipsis, end: 2.5 },
	settings: { glyph: Settings, end: 2 },
	attach: { glyph: Paperclip, end: 2.4 },
} as const;

export type BareIcon = keyof typeof BARE_ICONS;

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
	icon: BareIcon;
	kind?: 'primary';
	/** What it does, for people who cannot see the icon. */
	label: string;
	/** Added to the tooltip. Never the only place a shortcut can be learned. */
	shortcut?: string;
	ref?: Ref<HTMLButtonElement>;
	children?: ReactNode;
};

export function IconButton({
	icon,
	kind,
	label,
	shortcut,
	className,
	children,
	style,
	...rest
}: IconButtonProps) {
	const { glyph, end } = BARE_ICONS[icon];
	return (
		<button
			type="button"
			title={shortcut ? `${label} (${shortcut})` : label}
			data-kind={kind}
			{...rest}
			aria-label={label}
			className={`tds-icon-button${className ? ` ${className}` : ''}`}
			style={{ '--tds-ink-end': `${end}px`, ...style } as CSSProperties}
		>
			<Icon of={glyph} />
			{children}
		</button>
	);
}

export type SidebarToggleProps = Omit<
	ButtonHTMLAttributes<HTMLButtonElement>,
	'children' | 'aria-pressed' | 'aria-label'
> & {
	/** Whether the sidebar it answers for is shown. */
	open: boolean;
	/** The side its sidebar is on, which its panel icon draws. */
	side?: 'leading' | 'trailing';
	/** What it does, for people who cannot see the icon. */
	label?: string;
	ref?: Ref<HTMLButtonElement>;
};

/**
 * Shows or hides the sidebar beside it: a bare icon rule 35 allows
 * besides Back, Close, Add, Search and More. Pressed while the sidebar shows.
 */
export function SidebarToggle({
	open,
	side = 'trailing',
	label = 'Toggle sidebar',
	className,
	...rest
}: SidebarToggleProps) {
	return (
		<button
			type="button"
			title={label}
			{...rest}
			aria-label={label}
			aria-pressed={open}
			className={`tds-sidebar-toggle${className ? ` ${className}` : ''}`}
		>
			<Icon of={side === 'trailing' ? PanelRight : PanelLeft} />
		</button>
	);
}
