import { Bell, CircleAlert, CircleCheck, X } from 'lucide-react';
import { type RefObject, useEffect } from 'react';
import { AgentStatusIndicator } from '../components/AgentStatusIndicator';
import { LiveTerminalTitle } from '../shared/useWorkspaceProjection';
import { activityCountDigits, formatActivityCount } from './activityCountBadge';
import {
	type TerminalActivityOverviewItem,
	type TerminalActivityOverviewState,
	terminalOverviewStateToAgentState,
} from './activityStates';
import { BotAvatar } from './bots/BotAvatar';
import { HeaderPopup } from './HeaderPopup';
import {
	formatNotificationAge,
	notificationHeadline,
} from './notificationText';
import { botNotificationHeadline } from './publishedNotifications';
import { SavedFileNotificationRow } from './SavedFileNotificationRow';
import { SERVER_UPGRADE_NOTIFICATION_SOURCE } from './serverUpgradeNotifications';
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
			{items.map((item) => {
				const state = terminalOverviewStateToAgentState(item.state);
				if (state === 'working') return null;
				const age = formatNotificationAge(item.since, now);
				if (item.savedFile !== undefined)
					return (
						<SavedFileNotificationRow
							key={`saved-file:${item.savedFile.id}`}
							item={item}
							notice={item.savedFile}
							age={age}
							onDismiss={onDismiss}
						/>
					);
				const upgrade = item.serverUpgrade;
				if (upgrade !== undefined)
					return (
						<div
							key={`server-upgrade:${upgrade.id}`}
							className="terminal-activity-menu__row"
							data-server-upgrade-notice={upgrade.tone}
						>
							{/* Nothing to go to: the row is the news, so it is not a button. */}
							<div
								className="terminal-activity-menu__item terminal-activity-menu__item--static"
								role={upgrade.tone === 'failure' ? 'alert' : 'status'}
							>
								<span
									className={`terminal-activity-menu__upgrade-icon terminal-activity-menu__upgrade-icon--${upgrade.tone}`}
									aria-hidden="true"
								>
									{upgrade.tone === 'failure' ? (
										<CircleAlert size={14} />
									) : (
										<CircleCheck size={14} />
									)}
								</span>
								<span className="terminal-activity-menu__text">
									<span className="terminal-activity-menu__title terminal-activity-menu__title--wrap">
										{upgrade.text}
									</span>
									<span className="terminal-activity-menu__source">
										<span className="terminal-activity-menu__terminal">
											{SERVER_UPGRADE_NOTIFICATION_SOURCE}
										</span>
									</span>
									{age === null ? null : (
										<span className="terminal-activity-menu__age">{age}</span>
									)}
								</span>
							</div>
							<button
								type="button"
								className="terminal-activity-menu__dismiss"
								onClick={() => onDismiss(item)}
								aria-label="Dismiss"
								title="Dismiss"
							>
								<X size={12} aria-hidden="true" />
							</button>
						</div>
					);
				const bot = item.bot;
				if (bot !== undefined)
					return (
						<div
							key={`bot:${bot.serverId}:${bot.botId}:${item.notificationId ?? ''}`}
							className="terminal-activity-menu__row"
							data-notification-bot={bot.botId}
						>
							<button
								type="button"
								className="terminal-activity-menu__item"
								onClick={() => onActivate(item)}
							>
								<BotAvatar
									bot={{
										name: bot.name,
										avatar: bot.avatar,
										avatarStyle: bot.avatarStyle,
										colour: bot.colour,
									}}
									size="sm"
								/>
								<span className="terminal-activity-menu__text">
									<span className="terminal-activity-menu__title">
										{botNotificationHeadline(bot.count)}
									</span>
									<span className="terminal-activity-menu__body terminal-activity-menu__body--excerpt">
										{bot.excerpt}
									</span>
									<span className="terminal-activity-menu__source">
										<span className="terminal-activity-menu__terminal">
											{bot.name}
										</span>
									</span>
									{age === null ? null : (
										<span className="terminal-activity-menu__age">{age}</span>
									)}
								</span>
							</button>
							<button
								type="button"
								className="terminal-activity-menu__dismiss"
								onClick={() => onDismiss(item)}
								aria-label={`Dismiss ${bot.name}`}
								title="Dismiss"
							>
								<X size={12} aria-hidden="true" />
							</button>
						</div>
					);
				return (
					<div
						key={`${item.projectId}:${item.panelId}:${item.sessionId}:${item.notificationId ?? ''}`}
						className="terminal-activity-menu__row"
					>
						<button
							type="button"
							className="terminal-activity-menu__item"
							onClick={() => onActivate(item)}
						>
							<AgentStatusIndicator
								state={state}
								label={item.isAgentStatus ? undefined : `Terminal ${state}`}
							/>
							<span className="terminal-activity-menu__text">
								<span className="terminal-activity-menu__title">
									{item.sent === undefined
										? notificationHeadline(state, item.isAgentStatus)
										: (item.sent.title ?? item.sent.body)}
								</span>
								{item.sent?.title === undefined ? null : (
									<span className="terminal-activity-menu__body">
										{item.sent.body}
									</span>
								)}
								<span className="terminal-activity-menu__source">
									<span className="terminal-activity-menu__terminal">
										{item.emoji ? `${item.emoji} ` : ''}
										<LiveTerminalTitle
											panelId={item.panelId}
											fallback={item.title}
										/>
									</span>
									<span className="terminal-activity-menu__project">
										{item.projectEmoji ? `${item.projectEmoji} ` : ''}
										{item.projectTitle}
									</span>
								</span>
								{age === null ? null : (
									<span className="terminal-activity-menu__age">{age}</span>
								)}
							</span>
						</button>
						<button
							type="button"
							className="terminal-activity-menu__dismiss"
							onClick={() => onDismiss(item)}
							aria-label={`Dismiss ${item.title}`}
							title="Dismiss"
						>
							<X size={12} aria-hidden="true" />
						</button>
					</div>
				);
			})}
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
				width={300}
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
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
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
						<ActivityRows
							items={notifications}
							now={now}
							onActivate={onActivate}
							onDismiss={onDismiss}
						/>
					)}
				</div>
			</div>
		</div>
	);
}
