/**
 * One thread beside Chat: its root, its replies and a composer that posts
 * into it. It follows the bot's message events itself, applying each change
 * to the one message it names, so loaded history and the reading position
 * survive live updates.
 */
import type { BotIoTransport, BotMessagesClient } from '@terminay/client-core';
import { IconButton, isImeComposing, PageHeader } from '@terminay/design-system';
import type { BotMessage, BotProfile } from '@terminay/protocol';
import {
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { BotComposer } from './BotComposer';
import { type ScrollSeen, scrolledUp } from './scrollIntent';
import type { RevealAction } from './BotActionRow';
import { BotHistoryEdge } from './BotHistoryEdge';
import { BotOutgoing } from './BotOutgoing';
import { BotStartFailures } from './BotStartFailures';
import {
	BotTranscript,
	type MessageMenuRequest,
	type OpenAttachment,
} from './BotTranscript';
import type { OutboxEntry } from './outboxModel';
import {
	bannerOrigins,
	fullMessage,
	fullMessages,
	isNotFound,
	messageItem,
	threadCountLabel,
	visibleStartFailures,
} from './threadModel';
import { useToolCallsShown } from './toolCallsShown';
import {
	useDragSelectGuard,
	useToolbarFollowsScroll,
} from './transcriptChrome';
import type { OutgoingMessage } from './useBotOutbox';
import { useOlderHistory } from './useOlderHistory';
import { refusalText } from './useServerBots';

export function BotThreadPanel({
	client,
	bot,
	transport,
	onOpenAttachment,
	rootId,
	initialRoot,
	draft,
	onDraftChange,
	outgoing,
	onSend,
	onRetry,
	onDiscard,
	onSeen,
	postedReply,
	notice,
	inputRef,
	escapeDisabled,
	separator,
	onClose,
	onRootGone,
	onObserved,
	onActionsObserved,
	onMessageMenu,
	onRevealAction,
	onSignIn,
	bots,
	menuOpenKey,
	bookmarks,
	focusReply,
	onReplyFocused,
}: Readonly<{
	/** Each bookmarked message's mark label, by message id (bot-bookmarks). */
	bookmarks?: ReadonlyMap<string, string>;
	/** A reply to load, scroll into view and highlight; cleared once done. */
	focusReply?: Readonly<{ id: string; nonce: number }>;
	onReplyFocused?: () => void;
	/** The message whose menu is open. */
	menuOpenKey?: string;
	client: BotMessagesClient;
	bot: BotProfile;
	/** The server's bots, to name guest authors; undefined until listed. */
	bots?: readonly BotProfile[];
	transport: BotIoTransport | undefined;
	/** Open an attachment's preview tab (ADR-0201). */
	onOpenAttachment?: OpenAttachment;
	rootId: string;
	/** The root as the main stream last showed it, until the panel reads it. */
	initialRoot: BotMessage | undefined;
	draft: string;
	onDraftChange: (value: string) => void;
	/** This thread's sent replies the server has not stored yet. */
	outgoing: readonly OutboxEntry[];
	onSend: (message: OutgoingMessage) => void;
	onRetry: (key: string) => void;
	onDiscard: (key: string) => void;
	/** The replies the panel shows, so a stored reply shows only once. */
	onSeen: (messages: Iterable<BotMessage>, rootId: string) => void;
	/** The latest answered reply, shown before its event arrives. */
	postedReply?: BotMessage;
	/** A notice about this thread's last accepted reply. */
	notice?: string;
	inputRef?: (element: HTMLTextAreaElement | null) => void;
	escapeDisabled?: boolean;
	/** The panel's resize separator, where it can be resized. */
	separator?: ReactNode;
	onClose: () => void;
	/** The root was deleted or the chat cleared. */
	onRootGone: () => void;
	/** The newest sequence the panel shows, so acknowledgement covers it. */
	onObserved: (sequence: number) => void;
	/** The thread's latest action, read on this device but not acknowledged. */
	onActionsObserved: (sequence: number) => void;
	onMessageMenu: (request: MessageMenuRequest, message: BotMessage) => void;
	/** Show what a recorded action touched. */
	onRevealAction: RevealAction;
	onSignIn: () => void;
}>) {
	// Chat starts the panel over when this changes, so its pages match it.
	const showToolCalls = useToolCallsShown();
	const [root, setRoot] = useState(initialRoot);
	const [replies, setReplies] = useState<ReadonlyMap<string, BotMessage>>(
		new Map(),
	);
	const [older, setOlder] = useState<string | null>(null),
		[loading, setLoading] = useState(true),
		[error, setError] = useState<string>(),
		[recovering, setRecovering] = useState<string>();
	const scroller = useRef<HTMLDivElement>(null),
		outgoingRows = useRef<HTMLDivElement>(null),
		sentinel = useRef<HTMLDivElement>(null),
		panel = useRef<HTMLElement>(null),
		separatorFocused = useRef(false),
		// The scroller's width as last followed, so a scroll a resize caused is not
		// taken for the reader leaving the end.
		followedWidth = useRef<number>(undefined),
		pinned = useRef(true),
		seen = useRef<ScrollSeen>({ top: 0, height: 0, width: 0 }),
		// Bumped whenever the panel starts over; late responses are dropped.
		generation = useRef(0),
		// The events cursor read so far. A new client for this thread (a
		// reconnect) catches up from it, keeping the replies, older pages and
		// scroll on show, rather than starting over (#1063).
		resumeFrom = useRef<string | undefined>(undefined);
	const gone = useRef(onRootGone);
	gone.current = onRootGone;
	const upsert = useCallback((message: BotMessage) => {
		setReplies((current) =>
			(current.get(message.id)?.revision ?? 0) > message.revision
				? current
				: new Map(current).set(message.id, message),
		);
	}, []);
	useEffect(() => {
		let live = true,
			busy = false,
			again = false,
			cursor: string | undefined = resumeFrom.current;
		const view = ++generation.current;
		const current = () => live && view === generation.current;
		setError(undefined);
		if (cursor === undefined) {
			setReplies(new Map());
			setOlder(null);
			setLoading(true);
			pinned.current = true;
		}
		const refreshRoot = async () => {
			try {
				const message = await fullMessage(client, bot.id, rootId);
				if (current()) setRoot(message);
			} catch (cause) {
				if (!current()) return;
				// Only a confirmed deletion closes the thread; a failed read keeps
				// it open with the error shown.
				if (isNotFound(cause)) gone.current();
				else setError(refusalText(cause));
			}
		};
		const load = async () => {
			const [rootMessage, page] = await Promise.all([
				fullMessage(client, bot.id, rootId),
				client.list(bot.id, {
					threadId: rootId,
					limit: 25,
					...(showToolCalls ? {} : { actions: false }),
				}),
			]);
			const details = await fullMessages(
				client,
				bot.id,
				page.items.map((m) => m.id),
			);
			if (!current()) return;
			setRoot(rootMessage);
			setReplies(new Map(details.map((m) => [m.id, m])));
			setOlder(page.nextCursor);
			cursor = page.eventsCursor;
			resumeFrom.current = cursor;
		};
		const read = async () => {
			if (busy) {
				again = true;
				return;
			}
			busy = true;
			try {
				if (cursor === undefined) await load();
				let more = cursor !== undefined;
				while (more && current()) {
					const page = await client.events(bot.id, { cursor, limit: 25 });
					if (!current()) return;
					if (page.items.some((e) => e.type === 'messages.cleared')) {
						gone.current();
						return;
					}
					if (page.gap) {
						// Start over from the first page.
						cursor = undefined;
						resumeFrom.current = undefined;
						again = true;
						break;
					}
					for (const event of page.items) {
						const id = event.subjectId;
						if (event.type === 'message.deleted') {
							if (id === rootId) {
								gone.current();
								return;
							}
							setReplies((now) => {
								if (!now.has(id)) return now;
								const next = new Map(now);
								next.delete(id);
								return next;
							});
						} else if (id === rootId) {
							if (
								[
									'message.edited',
									'message.dispatch',
									'message.thread',
								].includes(event.type)
							)
								await refreshRoot();
						} else if (
							[
								'message.posted',
								'message.edited',
								'message.dispatch',
								...(showToolCalls ? ['action.recorded'] : []),
							].includes(event.type)
						) {
							try {
								const message = await fullMessage(client, bot.id, id);
								if (current() && message.threadId === rootId) upsert(message);
							} catch (error) {
								// Deleted since: its own event follows.
								if (!isNotFound(error)) throw error;
							}
						}
					}
					cursor = page.nextCursor;
					if (current()) resumeFrom.current = cursor;
					more = page.hasMore;
				}
				if (current()) setLoading(false);
			} catch (cause) {
				if (!current()) return;
				if (isNotFound(cause)) gone.current();
				else {
					setError(refusalText(cause));
					setLoading(false);
				}
			} finally {
				busy = false;
				if (again && current()) {
					again = false;
					void read();
				}
			}
		};
		const unwatch = client.watch(bot.id, () => void read());
		void read();
		return () => {
			live = false;
			unwatch();
		};
	}, [client, bot.id, rootId, upsert, showToolCalls]);
	// Opening a thread focuses the panel, never a text field: that would raise a
	// touch device's keyboard over the thread. Escape and Tab work from here.
	useEffect(() => {
		panel.current?.focus({ preventScroll: true });
	}, [rootId]);
	const ordered = useMemo(
		() => [...replies.values()].sort((a, b) => a.sequence - b.sequence),
		[replies],
	);
	const posts = useMemo(
		() => ordered.filter((m) => m.activity === undefined),
		[ordered],
	);
	const items = useMemo(
		() =>
			(showToolCalls ? ordered : posts).map(messageItem),
		[ordered, posts, showToolCalls],
	);
	// Posts alone: Chat acknowledges this to the server (see actionsThrough).
	const shown = posts.at(-1)?.sequence ?? root?.sequence;
	useEffect(() => {
		if (shown !== undefined) onObserved(shown);
	}, [shown, onObserved]);
	const acted = root?.thread?.actions?.lastSequence;
	useEffect(() => {
		if (acted !== undefined && showToolCalls) onActionsObserved(acted);
	}, [acted, onActionsObserved, showToolCalls]);
	const rootItems = useMemo(() => (root ? [messageItem(root)] : []), [root]);
	const rootFromBanner = useMemo(
		() => bannerOrigins(root ? [root] : []),
		[root],
	);
	const rootMeta = useMemo(
		() => new Map(root ? [[root.id, root] as const] : []),
		[root],
	);
	const times = useMemo(
		() =>
			new Map(
				[...(root ? [root] : []), ...ordered].map((m) => [m.id, m.createdAt]),
			),
		[root, ordered],
	);
	const failures = useMemo(() => visibleStartFailures(ordered), [ordered]);
	useLayoutEffect(() => {
		const viewport = scroller.current;
		if (viewport && pinned.current) viewport.scrollTop = viewport.scrollHeight;
	}, [items, rootItems, failures, outgoing]);
	// Resizing the panel rewraps its replies; a reader at the end stays there.
	useEffect(() => {
		const viewport = scroller.current;
		if (!viewport || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => {
			followedWidth.current = viewport.clientWidth;
			if (pinned.current) viewport.scrollTop = viewport.scrollHeight;
		});
		observer.observe(viewport);
		if (outgoingRows.current) observer.observe(outgoingRows.current);
		return () => observer.disconnect();
	}, []);
	// Images and MDX take their height after their message is drawn.
	useEffect(() => {
		const viewport = scroller.current;
		if (!viewport || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => {
			if (pinned.current) viewport.scrollTop = viewport.scrollHeight;
		});
		for (const child of viewport.children) observer.observe(child);
		return () => observer.disconnect();
	}, [items, rootItems]);
	// Older replies arrive as the reader scrolls up; see useOlderHistory.
	const fetchOlder = useCallback(
		async (next: string) => {
			const page = await client.list(bot.id, {
				threadId: rootId,
				cursor: next,
				limit: 25,
				...(showToolCalls ? {} : { actions: false }),
			});
			const details = await fullMessages(
				client,
				bot.id,
				page.items.map((m) => m.id),
			);
			return { details, next: page.nextCursor };
		},
		[client, bot.id, rootId, showToolCalls],
	);
	const applyOlder = useCallback(
		({ details, next }: { details: BotMessage[]; next: string | null }) => {
			for (const m of details) upsert(m);
			setOlder(next);
		},
		[upsert],
	);
	// Bring a requested reply into view: load older pages until one holds it,
	// stop following the end, then centre and highlight it (bot-bookmarks).
	const replyDone = useRef(onReplyFocused);
	replyDone.current = onReplyFocused;
	const loadedReplies = useRef(replies);
	loadedReplies.current = replies;
	const olderReplies = useRef(older);
	olderReplies.current = older;
	const [revealReply, setRevealReply] = useState<string>();
	useEffect(() => {
		if (focusReply === undefined || loading) return;
		const id = focusReply.id;
		let live = true;
		pinned.current = false;
		(async () => {
			let cursor = olderReplies.current;
			while (!loadedReplies.current.has(id) && cursor) {
				const page = await fetchOlder(cursor);
				if (!live) return;
				applyOlder(page);
				if (page.details.some((m) => m.id === id)) break;
				cursor = page.next;
			}
			if (live) setRevealReply(id);
		})().catch((cause: unknown) => {
			if (!live) return;
			setError(refusalText(cause));
			replyDone.current?.();
		});
		return () => {
			live = false;
		};
	}, [focusReply, loading, fetchOlder, applyOlder]);
	useEffect(() => {
		if (revealReply === undefined) return;
		setRevealReply(undefined);
		const element = scroller.current?.querySelector(
			`[data-terminay-message-key="${CSS.escape(revealReply)}"]`,
		);
		if (element) {
			pinned.current = false;
			element.scrollIntoView({ block: 'center' });
			element.classList.add('bots-msg--focus');
			setTimeout(() => element.classList.remove('bots-msg--focus'), 2000);
		} else setError('That message no longer exists.');
		replyDone.current?.();
	}, [revealReply]);
	const history = useOlderHistory({
		scroller,
		sentinel,
		cursor: older,
		generation,
		enabled: !loading,
		pinned,
		fetchPage: fetchOlder,
		apply: applyOlder,
	});
	const recover = async (message: BotMessage, action: 'retry' | 'dismiss') => {
		if (recovering) return;
		const view = generation.current,
			attempt = message.dispatch?.attempt ?? 1;
		setRecovering(message.id);
		setError(undefined);
		try {
			const updated =
				action === 'retry'
					? (await client.retry(bot.id, message.id, message.revision, attempt))
							.message
					: await client.dismiss(bot.id, message.id, message.revision, attempt);
			if (view === generation.current) upsert(updated);
		} catch (cause) {
			if (view === generation.current) setError(refusalText(cause));
		} finally {
			setRecovering(undefined);
		}
	};
	// A separator that leaves with focus, because the panel now covers the chat,
	// hands it to the panel, where Escape still closes the thread.
	useLayoutEffect(() => {
		if (!separatorFocused.current) return;
		if (panel.current?.querySelector('.bots-thread__separator')) return;
		separatorFocused.current = false;
		panel.current?.focus({ preventScroll: true });
	});
	useEffect(() => {
		if (!loading) onSeen(replies.values(), rootId);
	}, [replies, loading, onSeen, rootId]);
	// Before paint, so an answered reply never blinks out between its sending
	// row leaving and its stored copy arriving.
	useLayoutEffect(() => {
		if (postedReply?.threadId !== rootId) return;
		pinned.current = true;
		upsert(postedReply);
	}, [postedReply, rootId, upsert]);
	useDragSelectGuard(scroller);
	useToolbarFollowsScroll(scroller);
	const count = root?.thread?.replyCount ?? posts.length;
	const actionCount = showToolCalls ? (root?.thread?.actions?.count ?? 0) : 0;
	return (
		<aside
			ref={panel}
			tabIndex={-1}
			className="bots-thread"
			aria-label="Thread"
			data-terminay-bot-thread={rootId}
			onFocus={(event) => {
				separatorFocused.current = event.target.classList.contains(
					'bots-thread__separator',
				);
			}}
			onBlur={() => {
				separatorFocused.current = false;
			}}
			onKeyDown={(event) => {
				if (
					event.key !== 'Escape' ||
					isImeComposing(event) ||
					event.defaultPrevented ||
					escapeDisabled
				)
					return;
				event.preventDefault();
				onClose();
			}}
		>
			<header className="bots-thread__head">
				{/* One header row on the rulers, its Close under the bot menu (rules 3, 15). */}
				<PageHeader
					title={
						<span className="bots-thread__title">
							<span>Thread</span>{' '}
							<span className="bots-thread__name tds-cut">{bot.name}</span>
						</span>
					}
					actions={
						<IconButton
							icon="close"
							label="Close thread"
							data-terminay-bot-thread-close="true"
							onClick={onClose}
						/>
					}
				/>
			</header>
			<div
				className="bots-scroll bots-thread__body"
				ref={scroller}
				onScroll={(event) => {
					const el = event.currentTarget;
					if (
						followedWidth.current !== undefined &&
						followedWidth.current !== el.clientWidth
					)
						return;
					// Only the reader leaves the end: a frame that grew after the last jump
					// to it leaves the end further away, and is followed.
					const up = scrolledUp(el, seen.current);
					if (el.scrollHeight - el.scrollTop - el.clientHeight < 80)
						pinned.current = true;
					else if (up) pinned.current = false;
				}}
			>
				{root ? (
					<div className="bots-thread__root">
						<BotTranscript
							bookmarks={bookmarks}
							items={rootItems}
							messageTimes={times}
							fromBanner={rootFromBanner}
							meta={rootMeta}
							bots={bots}
							bot={bot}
							transport={transport}
							{...(onOpenAttachment ? { onOpenAttachment } : {})}
							onMessageMenu={(request) => onMessageMenu(request, root)}
							menuOpenKey={menuOpenKey}
						/>
					</div>
				) : null}
				<div
					className="bots-thread__divider"
					data-terminay-bot-thread-count={count}
				>
					<span>{threadCountLabel(count, actionCount)}</span>
				</div>
				<BotHistoryEdge
					sentinel={sentinel}
					more={!!older}
					loading={history.loading}
					error={history.error}
					onRetry={history.retry}
					noun="replies"
					start={false}
				/>
				{loading && !replies.size && count + actionCount > 0 ? (
					<p className="bots-faint">Loading replies…</p>
				) : null}
				<BotTranscript
					bookmarks={bookmarks}
					items={items}
					messageTimes={times}
					meta={replies}
					onRevealAction={onRevealAction}
					bots={bots}
					bot={bot}
					transport={transport}
					{...(onOpenAttachment ? { onOpenAttachment } : {})}
					onMessageMenu={(request) => {
						const message = replies.get(request.key);
						if (message) onMessageMenu(request, message);
					}}
					menuOpenKey={menuOpenKey}
				/>
				<BotOutgoing
					containerRef={outgoingRows}
					entries={outgoing}
					onRetry={onRetry}
					onDiscard={onDiscard}
					onSignIn={onSignIn}
				/>
				<BotStartFailures
					failures={failures}
					recovering={recovering}
					onRecover={(m, action) => void recover(m, action)}
				/>
				{error ? (
					<p className="bots-note bots-note--error" role="alert">
						{error}
					</p>
				) : null}
			</div>
			<BotComposer
				key={rootId}
				botId={bot.id}
				mentionBots={bots}
				threadId={rootId}
				draft={draft}
				onDraftChange={onDraftChange}
				label={`Reply in thread to ${bot.name}`}
				placeholder="Reply in thread…"
				inputRef={inputRef}
				onSend={(message) => {
					pinned.current = true;
					onSend(message);
				}}
				notice={notice}
				onSignIn={onSignIn}
			/>
			{/* Last, so Tab from the opened panel reaches its header first. */}
			{separator}
		</aside>
	);
}
