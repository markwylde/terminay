/**
 * Home's sidebar roster: every bot under a "Bots" heading, each with its
 * colour, initial and activity dot. Choosing one opens (or brings forward)
 * its tab; + opens the Bots section to make a new one.
 *
 * Each server's bots are listed in that server's order and can be reordered
 * by dragging a row with a mouse or pen, or with Alt+Arrow Up/Down on a
 * focused row. A bot moves only among its own server's bots (ADR-0180).
 */

import { Plus } from 'lucide-react';
import type {
	KeyboardEvent as ReactKeyboardEvent,
	PointerEvent as ReactPointerEvent,
	RefObject,
} from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatActivityCount } from '../activityCountBadge';
import { moveItem } from '../gripReorderModel';
import {
	type BotUnreadCounts,
	botUnreadLabel,
} from '../publishedNotifications';
import { useGripReorder } from '../useGripReorder';
import { BotAvatar } from './BotAvatar';
import {
	type BotEntry,
	botActivity,
	botStatusLabel,
	shortAge,
} from './botsModel';
import type { BotTabTarget } from './botTabHost';
import { useNow } from './useNow';
import { botEntries, type ServerBots } from './useServerBots';
import './bots.css';

type SidebarProps = Readonly<{
	servers: ReadonlyMap<string, ServerBots>;
	activeBot: Readonly<{ serverId: string; botId: string }> | undefined;
	onOpenBot: (target: BotTabTarget) => void;
	onNewBot: () => void;
	/** Unread posts per bot, on the server that counted them. */
	unread?: BotUnreadCounts | undefined;
}>;

export function BotsSidebarList({
	servers,
	activeBot,
	onOpenBot,
	onNewBot,
	unread,
}: SidebarProps) {
	const entries = botEntries(servers);
	const multipleServers = servers.size > 1;
	const now = useNow(60_000);
	const rootRef = useRef<HTMLDivElement>(null);
	const [announcement, setAnnouncement] = useState('');
	// A live region reads a change, so the same words twice are cleared first.
	const announce = useCallback((message: string) => {
		setAnnouncement('');
		requestAnimationFrame(() => setAnnouncement(message));
	}, []);
	const [refused, setRefused] = useState(false);
	// The bot a keyboard move was made on, to keep focus on its row once the
	// list re-renders in the new order.
	const focusAfterMove = useRef<string | undefined>(undefined);
	useEffect(() => {
		const key = focusAfterMove.current;
		if (key === undefined) return;
		focusAfterMove.current = undefined;
		const row = rootRef.current?.querySelector<HTMLElement>(
			`[data-terminay-home-sidebar-bot-key="${CSS.escape(key)}"]`,
		);
		if (row === null || row === undefined) return;
		if (document.activeElement !== row) row.focus({ preventScroll: true });
		// A row moved past the sidebar's edge is brought into view.
		row.scrollIntoView({ block: 'nearest' });
	});
	const reorder = useCallback((server: ServerBots, botIds: string[]) => {
		const save = server.reorder;
		if (save === undefined) return;
		save(botIds).then(
			() => setRefused(false),
			() => setRefused(true),
		);
	}, []);
	const groups: { server: ServerBots; entries: BotEntry[] }[] = [];
	for (const entry of entries) {
		const last = groups.at(-1);
		if (last !== undefined && last.server.serverId === entry.serverId)
			last.entries.push(entry);
		else {
			const server = servers.get(entry.serverId);
			if (server !== undefined) groups.push({ server, entries: [entry] });
		}
	}
	return (
		<div
			ref={rootRef}
			className="home-sidebar__bots"
			data-terminay-home-sidebar-bots="true"
		>
			<div className="home-sidebar__heading">
				<span>Bots</span>
				<button
					type="button"
					aria-label="New bot"
					title="New bot"
					onClick={onNewBot}
					data-terminay-home-sidebar-new-bot="true"
				>
					<Plus size={13} aria-hidden="true" />
				</button>
			</div>
			{refused ? (
				<p
					className="home-sidebar__error"
					role="alert"
					data-terminay-home-sidebar-bots-refused="true"
				>
					Could not save the new order. Try again.
				</p>
			) : null}
			{entries.length === 0 ? (
				<p className="home-sidebar__empty">No bots yet.</p>
			) : (
				groups.map((group) => (
					<BotGroup
						key={group.server.serverId}
						server={group.server}
						entries={group.entries}
						scrollRef={rootRef}
						activeBot={activeBot}
						onOpenBot={onOpenBot}
						unread={unread}
						multipleServers={multipleServers}
						now={now}
						onAnnounce={announce}
						onReorder={(botIds) => reorder(group.server, botIds)}
						onMoved={(key) => {
							focusAfterMove.current = key;
						}}
					/>
				))
			)}
			<span className="home-sidebar__live" aria-live="polite">
				{announcement}
			</span>
		</div>
	);
}

/** One server's bots: the unit a drag or a keyboard move stays within. */
function BotGroup({
	server,
	entries,
	scrollRef,
	activeBot,
	onOpenBot,
	unread,
	multipleServers,
	now,
	onAnnounce,
	onReorder,
	onMoved,
}: Readonly<{
	server: ServerBots;
	entries: readonly BotEntry[];
	scrollRef: RefObject<HTMLDivElement | null>;
	activeBot: SidebarProps['activeBot'];
	onOpenBot: SidebarProps['onOpenBot'];
	unread: SidebarProps['unread'];
	multipleServers: boolean;
	now: number;
	onAnnounce: (message: string) => void;
	onReorder: (botIds: string[]) => void;
	/** Names the row a move was made on, to keep focus on it. */
	onMoved: (key: string) => void;
}>) {
	const listRef = useRef<HTMLDivElement>(null);
	// The bots as they stood when a drag began. The drag's positions are
	// counted in them, so a list that changes mid-drag cannot move another bot.
	const dragStart = useRef<readonly BotEntry[] | undefined>(undefined);
	const movable =
		server.orderSupported === true &&
		server.reorder !== undefined &&
		entries.length > 1;
	const grip = useGripReorder({
		listRef,
		scrollRef,
		onCommit: (from, to) => {
			const start = dragStart.current ?? entries;
			dragStart.current = undefined;
			const ids = start.map((entry) => entry.bot.id);
			const current = new Set(entries.map((entry) => entry.bot.id));
			// The bots changed while the row was held: drop the move.
			if (ids.length !== current.size || ids.some((id) => !current.has(id)))
				return;
			const moved = start[from];
			if (moved !== undefined) onMoved(`${moved.serverId}/${moved.bot.id}`);
			onReorder(moveItem(ids, from, to));
		},
		onAnnounce,
		describe: (index) => entries[index]?.bot.name ?? 'Bot',
	});
	return (
		<div
			ref={listRef}
			className="home-sidebar__bot-group"
			aria-busy={server.orderSaving === true}
		>
			{entries.map((entry, index) => {
				const activity = botActivity(entry.sessions, entry.environment);
				const active =
					activeBot?.serverId === entry.serverId &&
					activeBot?.botId === entry.bot.id;
				const unreadCount =
					unread?.serverId === entry.serverId
						? (unread.byBot.get(entry.bot.id) ?? 0)
						: 0;
				const key = `${entry.serverId}/${entry.bot.id}`;
				const handlers = grip.gripProps(index, entries.length);
				const style = movable ? grip.itemStyle(index) : undefined;
				const dragging = movable && grip.draggingIndex === index;
				return (
					<button
						key={key}
						type="button"
						className={`home-sidebar__section home-sidebar__bot${active ? ' home-sidebar__section--active' : ''}${dragging ? ' home-sidebar__bot--dragging' : ''}`}
						title={`${entry.bot.name} · ${botStatusLabel(entry.bot, activity)}`}
						{...(unreadCount > 0
							? {
									'aria-label': `${entry.bot.name}, ${botUnreadLabel(unreadCount)}`,
								}
							: {})}
						{...(movable
							? {
									'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown',
									'data-grip-item': 'true',
									onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
										// A touch drag scrolls the sidebar instead.
										if (event.pointerType === 'touch') return;
										dragStart.current = entries;
										// The press stays a press: it focuses the row and reaches
										// whatever closes on a press outside it, such as a menu.
										// The row's text is not selectable, so a drag selects nothing.
										handlers.onPointerDown({
											button: event.button,
											clientY: event.clientY,
											pointerId: event.pointerId,
											preventDefault: () => {},
											stopPropagation: () => {},
										} as ReactPointerEvent<HTMLElement>);
									},
									onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
										if (
											!event.altKey ||
											event.ctrlKey ||
											event.metaKey ||
											event.shiftKey
										)
											return;
										dragStart.current = undefined;
										handlers.onKeyDown(event);
									},
								}
							: {})}
						{...(style === undefined ? {} : { style })}
						onClick={() => {
							if (grip.consumeDragClick()) return;
							onOpenBot({ serverId: entry.serverId, botId: entry.bot.id });
						}}
						data-terminay-home-sidebar-bot={entry.bot.id}
						data-terminay-home-sidebar-bot-key={key}
					>
						<BotAvatar bot={entry.bot} activity={activity} size="sm" />
						<span className="home-sidebar__label">{entry.bot.name}</span>
						{(() => {
							// How long the current turn has run, as in the mockup.
							const live = entry.sessions.find(
								(s) => s.state === 'running' || s.state === 'needs-you',
							);
							const meta = [
								multipleServers ? entry.serverLabel : '',
								live === undefined ? '' : shortAge(live.startedAt, now),
							]
								.filter(Boolean)
								.join(' · ');
							return meta ? (
								<span className="home-sidebar__meta">{meta}</span>
							) : null;
						})()}
						{unreadCount > 0 ? (
							<span
								className="home-sidebar__badge"
								aria-hidden="true"
								data-terminay-home-sidebar-bot-unread={entry.bot.id}
							>
								{formatActivityCount(unreadCount)}
							</span>
						) : null}
					</button>
				);
			})}
		</div>
	);
}

/** A bot tab's icon: the bot's initial on its colour, with its activity dot. */
export function BotTabIcon({
	servers,
	target,
}: Readonly<{
	servers: ReadonlyMap<string, ServerBots>;
	target: Readonly<{ serverId: string; botId: string }>;
}>) {
	const server = servers.get(target.serverId);
	const bot = server?.bots.find((candidate) => candidate.id === target.botId);
	if (server === undefined || bot === undefined) return null;
	const activity = botActivity(
		server.sessions.get(bot.id) ?? [],
		server.environments.get(bot.id) ?? 'unknown',
	);
	return (
		<span className="home-tab__bot">
			<BotAvatar bot={bot} activity={activity} size="sm" />
		</span>
	);
}
