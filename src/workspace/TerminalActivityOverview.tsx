import { Dark } from '@terminay/design-system';
import { Bell } from 'lucide-react';
import { type RefObject, useEffect, useRef } from 'react';
import { activityCountDigits, formatActivityCount } from './activityCountBadge';
import {
	type TerminalActivityOverviewItem,
	type TerminalActivityOverviewState,
	terminalOverviewStateToAgentState,
} from './activityStates';
import { HeaderPopup } from './HeaderPopup';
import { NotificationItemRow, notificationItemKey } from './NotificationItemRow';
import './bots/bots.css';

export type {
	TerminalActivityOverviewItem,
	TerminalActivityOverviewState,
	TerminalPresentationActivityState,
} from './activityStates';
export { terminalOverviewStateToAgentState } from './activityStates';

/**
 * Splits the notable terminals into what the user can act on and clear —
 * attention and finished — and what is merely in progress. Only the first is
 * a notification; a working terminal is not news and cannot be dismissed, so
 * it is neither listed nor counted.
 */
export function buildTerminalActivityOverview(
	items: TerminalActivityOverviewItem[],
) {
	const priority = (state: TerminalActivityOverviewState) => {
		const canonical = terminalOverviewStateToAgentState(state);
		if (canonical === 'blocked' || canonical === 'waiting') return 0;
		if (canonical === 'working') return 1;
		return 2;
	};
	const sortedItems = [...items].sort(
		(a, b) =>
			priority(a.state) - priority(b.state) ||
			// Newest first, so the list reads like a feed.
			(b.since ?? 0) - (a.since ?? 0) ||
			a.projectTitle.localeCompare(b.projectTitle) ||
			a.title.localeCompare(b.title),
	);
	const isWorking = (item: TerminalActivityOverviewItem) =>
		terminalOverviewStateToAgentState(item.state) === 'working';
	const notifications = sortedItems.filter((item) => !isWorking(item));
	return {
		items: sortedItems,
		notifications,
		notificationCount: notifications.length,
	};
}

export function notificationsButtonLabel(count: number): string {
	if (count <= 0) return 'Notifications';
	return `Notifications, ${count} ${count === 1 ? 'notification' : 'notifications'}`;
}

function ActivityRows({
	items,
	now,
	onActivate,
	onDismiss,
}: {
	items: TerminalActivityOverviewItem[];
	now: number;
	onActivate: (item: TerminalActivityOverviewItem) => void;
	onDismiss: (item: TerminalActivityOverviewItem) => void;
}) {
	return (
		<>
			{items.map((item) =>
				terminalOverviewStateToAgentState(item.state) === 'working' ? null : (
					<NotificationItemRow
						item={item}
						key={notificationItemKey(item)}
						now={now}
						onActivate={onActivate}
						onDismiss={onDismiss}
					/>
				),
			)}
		</>
	);
}

export function TerminalActivityOverview({
	activityMenuRef,
	isOpen,
	notifications,
	onActivate,
	onDismiss,
	onDismissAll,
	onToggle,
	onClose,
}: {
	activityMenuRef: RefObject<HTMLDivElement | null>;
	isOpen: boolean;
	notifications: TerminalActivityOverviewItem[];
	onActivate: (item: TerminalActivityOverviewItem) => void;
	onDismiss: (item: TerminalActivityOverviewItem) => void;
	onDismissAll: () => void;
	onToggle: () => void;
	/** Escape or a press outside it. */
	onClose: () => void;
}) {
	const count = notifications.length;
	// Ages are read when the list renders; it is open only briefly, so there
	// is no timer keeping them fresh.
	const now = Date.now();
	const countLabel = formatActivityCount(count);
	return (
		<div
			ref={activityMenuRef}
			className={`terminal-activity-status${isOpen ? ' terminal-activity-status--open' : ''}`}
		>
			<button
				type="button"
				className="terminal-activity-button"
				onClick={onToggle}
				title="Notifications"
				aria-label={notificationsButtonLabel(count)}
				aria-haspopup="menu"
				aria-expanded={isOpen}
			>
				<Bell size={15} aria-hidden="true" />
				{count > 0 ? (
					<span
						className="notifications-count"
						data-digits={activityCountDigits(countLabel)}
						aria-hidden="true"
					>
						{countLabel}
					</span>
				) : null}
			</button>
			<HeaderPopup
				anchor={activityMenuRef}
				open={isOpen}
				onClose={onClose}
				title="Notifications"
				width={376}
			>
				<div
					className="terminal-activity-menu"
					role="menu"
					aria-label="Notifications"
				>
					<div className="terminal-activity-menu__header">
						<span className="terminal-activity-menu__section-label">
							Notifications
						</span>
						{count > 0 ? (
							<button
								type="button"
								className="terminal-activity-menu__clear-all"
								onClick={onDismissAll}
							>
								Clear all
							</button>
						) : null}
					</div>
					{count === 0 ? (
						<div className="terminal-activity-menu__empty">
							No notifications
						</div>
					) : (
						<ActivityRows
							items={notifications}
							now={now}
							onActivate={onActivate}
							onDismiss={onDismiss}
						/>
					)}
				</div>
			</HeaderPopup>
		</div>
	);
}

/**
 * The same list at phone width, where the header has room for a bell and not
 * for a popover beside it: a sheet from the bottom edge, as the terminal
 * switcher is. Each row goes to its terminal or is dismissed, and the sheet
 * stays open while there is more to deal with.
 */
export function CompactNotifications({
	notifications,
	onActivate,
	onDismiss,
	onDismissAll,
	onClose,
}: {
	notifications: TerminalActivityOverviewItem[];
	onActivate: (item: TerminalActivityOverviewItem) => void;
	onDismiss: (item: TerminalActivityOverviewItem) => void;
	onDismissAll: () => void;
	onClose: () => void;
}) {
	const sheet = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			// A row's open menu is on top of the sheet, and closes first.
			if (
				sheet.current?.querySelector(
					'[aria-haspopup="menu"][aria-expanded="true"]',
				)
			)
				return;
			event.stopPropagation();
			onClose();
		};
		window.addEventListener('keydown', onKeyDown, { capture: true });
		return () =>
			window.removeEventListener('keydown', onKeyDown, { capture: true });
	}, [onClose]);
	const count = notifications.length;
	const now = Date.now();
	return (
		<div
			className="compact-switcher-scrim"
			data-compact-notifications="true"
			onPointerDown={(event) => {
				if (event.target !== event.currentTarget) return;
				// Keep focus from falling to the body as the sheet goes away.
				event.preventDefault();
				onClose();
			}}
		>
			<div
				ref={sheet}
				className="compact-switcher compact-notifications"
				role="dialog"
				aria-modal="true"
				aria-label="Notifications"
			>
				<div className="compact-notifications__header">
					<span className="compact-switcher__grab" aria-hidden="true" />
					<span className="compact-notifications__title">Notifications</span>
					{count > 0 ? (
						<button
							type="button"
							className="compact-notifications__clear-all"
							onClick={onDismissAll}
						>
							Clear all
						</button>
					) : null}
				</div>
				<div className="compact-notifications__body">
					{count === 0 ? (
						<p className="compact-notifications__empty" role="status">
							No notifications
						</p>
					) : (
						// The sheet is dark whatever the system's setting.
						<Dark>
							<ActivityRows
								items={notifications}
								now={now}
								onActivate={onActivate}
								onDismiss={onDismiss}
							/>
						</Dark>
					)}
				</div>
			</div>
		</div>
	);
}
