/**
 * One notification, drawn as the design system's one notification row on
 * every surface that lists them: the header list, the phone's sheet and
 * Home's widget. This is the only place a notification is turned into words,
 * a category and an outcome, so no surface can draw one its own way.
 */

import {
	type MenuItem,
	type NotificationOutcome,
	NotificationRow,
	type NotificationRowCategory,
} from '@terminay/design-system';
import { type ReactNode, useRef, useState } from 'react';
import { openSavedFile, revealSavedFile } from '../host/nativeActions';
import { LiveTerminalTitle } from '../shared/useWorkspaceProjection';
import {
	type TerminalActivityOverviewItem,
	terminalOverviewStateToAgentState,
} from './activityStates';
import { BotAvatar } from './bots/BotAvatar';
import { formatNotificationAge, notificationHeadline } from './notificationText';
import { botNotificationHeadline } from './publishedNotifications';
import {
	openLabel,
	revealLabel,
	revealPlatform,
	SAVED_FILE_HEADLINE,
	type SavedFileNotice,
	savedFileProblemText,
} from './savedFileNotifications';
import { serverUpgradeHeadline } from './serverUpgradeNotifications';
import { savedFileNotifications } from './useSavedFileNotifications';

/** The row's icon and colour for a notification's category and state. */
export function notificationLook(item: TerminalActivityOverviewItem): {
	category: NotificationRowCategory;
	outcome?: NotificationOutcome;
} {
	switch (item.category) {
		case 'run-passed':
			return { category: 'run', outcome: 'done' };
		case 'run-failed':
			return { category: 'run', outcome: 'failed' };
		case 'update':
			return {
				category: 'update',
				outcome: item.serverUpgrade?.tone === 'failure' ? 'failed' : 'done',
			};
		case 'agent':
		case 'terminal': {
			const state = terminalOverviewStateToAgentState(item.state);
			return {
				category: item.category,
				outcome:
					state === 'blocked' || state === 'waiting' ? 'needs-you' : 'done',
			};
		}
		default:
			return { category: item.category };
	}
}

export type NotificationItemRowProps = {
	item: TerminalActivityOverviewItem;
	now: number;
	onActivate: (item: TerminalActivityOverviewItem) => void;
	onDismiss: (item: TerminalActivityOverviewItem) => void;
	/** Home's widget marks its rows for tests apart from the header's. */
	home?: boolean;
};

/** A key that stays with the notification as its place in the list changes. */
export function notificationItemKey(item: TerminalActivityOverviewItem): string {
	return [
		item.bot?.serverId,
		item.bot?.botId,
		item.projectId,
		item.panelId,
		item.sessionId,
		item.notificationId,
	].join(':');
}

export function NotificationItemRow(props: NotificationItemRowProps) {
	const { item, now, onActivate, onDismiss, home } = props;
	if (item.savedFile !== undefined)
		return <SavedFileRow {...props} notice={item.savedFile} />;
	const shared = {
		...notificationLook(item),
		age: formatNotificationAge(item.since, now),
		onDismiss: () => onDismiss(item),
		...(home
			? {
					'data-terminay-home-notification': item.panelId,
					dismissData: {
						'data-terminay-home-dismiss-notification': item.panelId,
					},
				}
			: {}),
	};
	const upgrade = item.serverUpgrade;
	if (upgrade !== undefined)
		// Nothing to go to: the row is the news.
		return (
			<NotificationRow
				{...shared}
				announce={upgrade.tone === 'failure' ? 'alert' : 'status'}
				data-server-upgrade-notice={upgrade.tone}
				headline={serverUpgradeHeadline(upgrade)}
				message={upgrade.text}
			/>
		);
	const { bot, sent } = item;
	if (bot !== undefined)
		return (
			<NotificationRow
				{...shared}
				data-notification-bot={bot.botId}
				headline={botNotificationHeadline(bot.count)}
				message={bot.excerpt}
				name={bot.name}
				onPress={() => onActivate(item)}
				source={
					<>
						<span className="notification-bot-avatar">
							<BotAvatar bot={bot} size="sm" />
						</span>
						{bot.name}
					</>
				}
			/>
		);
	const state = terminalOverviewStateToAgentState(item.state);
	const source: ReactNode = (
		<>
			{item.emoji ? `${item.emoji} ` : ''}
			<LiveTerminalTitle panelId={item.panelId} fallback={item.title} />
			{item.projectTitle === ''
				? ''
				: ` · ${item.projectEmoji ? `${item.projectEmoji} ` : ''}${item.projectTitle}`}
		</>
	);
	return (
		<NotificationRow
			{...shared}
			headline={
				sent?.title ??
				sent?.body ??
				// The list holds no working terminal; a stale one reads as finished.
				notificationHeadline(
					state === 'working' ? 'done' : state,
					item.isAgentStatus,
				)
			}
			message={sent?.title === undefined ? undefined : sent.body}
			name={item.title}
			onPress={() => onActivate(item)}
			source={source}
		/>
	);
}

const platform = revealPlatform(
	typeof navigator === 'undefined' ? '' : navigator.userAgent,
);

/** A file this window saved (ADR-0203), reached through the host's saved-file
 * token (ADR-0202) from its **More** menu. */
function SavedFileRow({
	item,
	notice,
	now,
	onDismiss,
	home,
}: NotificationItemRowProps & { notice: SavedFileNotice }) {
	const [busy, setBusy] = useState(false);
	const running = useRef(false);
	const run = (which: 'reveal' | 'open') => {
		// One action at a time: the other waits for this one's answer.
		if (running.current) return;
		running.current = true;
		setBusy(true);
		void (which === 'reveal' ? revealSavedFile : openSavedFile)(notice.token)
			.then((ok) =>
				savedFileNotifications.setProblem(
					notice.id,
					ok ? undefined : which === 'reveal' ? 'missing' : 'unopenable',
				),
			)
			.finally(() => {
				running.current = false;
				setBusy(false);
			});
	};
	const waiting = busy ? { off: 'Still working on the last one.' } : {};
	const actions: MenuItem[] = [
		{
			id: 'reveal',
			label: revealLabel(platform),
			data: { 'data-terminay-saved-file-reveal': notice.name },
			onSelect: () => run('reveal'),
			...waiting,
		},
	];
	if (notice.openKind !== undefined)
		actions.push({
			id: 'open',
			label: openLabel(notice.openKind),
			data: { 'data-terminay-saved-file-open': notice.name },
			onSelect: () => run('open'),
			...waiting,
		});
	return (
		<NotificationRow
			{...notificationLook(item)}
			{...(home
				? { 'data-terminay-home-saved-file': notice.name }
				: { 'data-terminay-saved-file-notification': notice.name })}
			actions={actions}
			age={formatNotificationAge(notice.savedAt, now)}
			headline={SAVED_FILE_HEADLINE}
			name={notice.name}
			onDismiss={() => onDismiss(item)}
			problem={
				notice.problem === undefined
					? undefined
					: savedFileProblemText(notice.problem)
			}
			source={notice.name}
		/>
	);
}
