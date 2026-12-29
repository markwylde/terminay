/** Shared communication log. Provider output lives exclusively in execution details. */
import { BotMessagesClient } from '@terminay/client-core';
import { Button, DialogActions, isImeComposing, useConfirm } from '@terminay/design-system';
import {
	type BotActionTarget,
	type BotBookmark,
	type BotMessage,
	type BotProfile,
	type BotSessionSummary,
	botAttachmentOnlyExcerpt,
	botBookmarkExcerpt,
} from '@terminay/protocol';
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ContextMenu } from '../../components/ContextMenu';
import { UndoToast, useHeldRemovals } from '../../shared/useUndoableRemovals';
import { recallBotChatRead, rememberBotChatRead } from '../localViewState';
import { BotBookmarkDialog } from './BotBookmarkDialog';
import { type ScrollSeen, scrolledUp } from './scrollIntent';
import { BotComposer, type BotPostResult } from './BotComposer';
import { BotContextRail } from './BotContextRail';
import type { BotEnvironmentSubTab } from './BotEnvironmentPanel';
import { BotHistoryEdge } from './BotHistoryEdge';
import { BotOutgoing } from './BotOutgoing';
import { BotPaneSeparator } from './BotPaneSeparator';
import { BotStartFailures } from './BotStartFailures';
import type { BotChatActions, BotConfigTab } from './BotTab';
import { BotThreadPanel } from './BotThreadPanel';
import {
	BotTranscript,
	type MessageMenuRequest,
	type OpenAttachment,
	type TranscriptThread,
} from './BotTranscript';
import {
	bookmarkClient,
	removeBookmarkWithUndo,
	saveBookmark,
} from './bookmarkActions';
import { bookmarkMarkLabel, bookmarkUndoScope } from './bookmarksModel';
import type { BotActionReveal } from './botActions';
import { listedBots } from './botsModel';
import { highestSequence, needsSignIn, outboxShown } from './outboxModel';
import { appendQuote, quoteMessage } from './quoteMessage';
import {
	actionsThrough,
	bannerOrigins,
	deleteLabel,
	fullMessage,
	fullMessages,
	isNotFound,
	messageItem,
	observedThrough,
	shownThread,
	threadActionsNew,
	threadIsNew,
	visibleStartFailures,
} from './threadModel';
import { useToolCallsShown } from './toolCallsShown';
import {
	pinMetrics,
	stackHeight,
	updatePinStuck,
	useDragSelectGuard,
	useToolbarFollowsScroll,
} from './transcriptChrome';
import type {
	BotOutbox,
	OutboxHandlers,
	OutgoingMessage,
} from './useBotOutbox';
import {
	botPaneStyle,
	useBotPaneRow,
	useBotPaneWidth,
} from './useBotPaneWidth';
import { useOlderHistory } from './useOlderHistory';
import { refusalText, type ServerBots } from './useServerBots';

export function BotChat({
	server,
	bot,
	sessions,
	environment,
	onOpenSession,
	draft,
	onDraftChange,
	outbox,
	onConfigure,
	onOpenMemoryIndex,
	focusMessageId,
	focusOpenThread = false,
	focusNonce,
	onMessageFocused,
	bookmarks,
	visible,
	railVisible,
	onThreadOpen,
	interaction,
	onRevealAction,
	onActions,
	onOpenAttachment,
}: Readonly<{
	/** Open a message attachment's preview tab (ADR-0201). Without it,
	 * attachments only save. */
	onOpenAttachment?: OpenAttachment;
	/** Reveal what a recorded Terminay action touched (ADR-0134); a trigger is
	 * handled here. Without it, action rows offer no other link. */
	onRevealAction?: (target: BotActionTarget) => Promise<BotActionReveal>;
	server: ServerBots;
	bot: BotProfile;
	sessions: readonly BotSessionSummary[];
	environment: string;
	/** Show one of the bot's sessions in its settings. */
	onOpenSession: (id: string) => void;
	draft: string;
	onDraftChange: (value: string) => void;
	/** Messages sent from this chat that the server has not stored yet; the
	 * bot's tab owns it so it outlives Chat. */
	outbox: BotOutbox;
	onConfigure: (tab: BotConfigTab, sub?: BotEnvironmentSubTab) => void;
	/** Open the Memories tab with the memory index selected. */
	onOpenMemoryIndex?: () => void;
	/** A message to bring into view, or open the thread of; cleared once done. */
	focusMessageId?: string;
	/** With a top-level focus message, open its thread too (a thread bookmark). */
	focusOpenThread?: boolean;
	/** Changes with every request, so the same message can be asked for again. */
	focusNonce?: number;
	onMessageFocused?: () => void;
	/** This bot's bookmarks by message id; undefined when the server keeps
	 * none, so no bookmark controls are offered (bot-bookmarks). */
	bookmarks?: ReadonlyMap<string, BotBookmark>;
	visible: boolean;
	/** Whether the context rail is chosen to be shown; a thread shows regardless. */
	railVisible: boolean;
	/** Told whether a thread's panel is open, and that none is once Chat goes. */
	onThreadOpen?: (open: boolean) => void;
	/** Counts what the user has done with this bot; see `BotTab`. */
	interaction: number;
	/** Told what the header's bot menu can do in this chat, as it changes. */
	onActions?: (actions: BotChatActions | undefined) => void;
}>) {
	const row = useBotPaneRow();
	const rail = useBotPaneWidth('botsRail', row);
	const threadPane = useBotPaneWidth('botThread', row);
	const client = useMemo(
		() => new BotMessagesClient(server.transport as never),
		[server.transport],
	);
	// Top-level messages only; replies live in their thread's panel.
	const [messages, setMessages] = useState<ReadonlyMap<string, BotMessage>>(
		new Map(),
	);
	const [older, setOlder] = useState<string | null>(null),
		// The oldest sequence on the first page; anything below arrived by
		// scrolling back.
		[floor, setFloor] = useState<number>(),
		[loading, setLoading] = useState(true),
		[error, setError] = useState<string>(),
		[eventReadError, setEventReadError] = useState<string>(),
		[mutating, setMutating] = useState(false),
		[recovering, setRecovering] = useState<string>();
	// The open thread's root, and each thread's draft while this tab lives.
	const [thread, setThread] = useState<string>(),
		[threadDrafts, setThreadDrafts] = useState<ReadonlyMap<string, string>>(
			new Map(),
		);
	// The header hides the rail's toggle while a thread's panel is open.
	const threadOpenRef = useRef(onThreadOpen);
	threadOpenRef.current = onThreadOpen;
	// Before paint, so the header never shows the toggle beside a thread.
	useLayoutEffect(() => {
		threadOpenRef.current?.(thread !== undefined);
	}, [thread]);
	useLayoutEffect(() => () => threadOpenRef.current?.(false), []);
	// The newest reply the thread panel has shown: the main stream may not
	// have refreshed that thread's summary yet.
	const [panelSeen, setPanelSeen] = useState<number>();
	// The latest action the thread panel has shown, for the read position.
	const [panelActions, setPanelActions] = useState(0);
	const observePanel = useCallback(
		(sequence: number) =>
			setPanelSeen((now) =>
				now === undefined || sequence > now ? sequence : now,
			),
		[],
	);
	const observePanelActions = useCallback(
		(sequence: number) => setPanelActions((now) => Math.max(now, sequence)),
		[],
	);
	const threadRef = useRef(thread);
	threadRef.current = thread;
	// Forgets unsent messages when the chat is cleared or a root deleted; set
	// once the outbox exists, below.
	const forgetSent = useRef<
		(threadId: string | undefined, at?: number) => void
	>(() => {});
	// When this view cleared the chat: its own cleared event forgets only
	// what was sent before that, not what was sent since.
	const clearedHere = useRef<number | undefined>(undefined);
	const [menu, setMenu] = useState<{
		id: string;
		element: HTMLElement;
		/** The full stored text, which Edit message edits. */
		text: string;
		/** The formatted quote (of the selection, or else of `text`); '' when there is nothing to quote. */
		quote: string;
		revision: number;
		/** The thread the message is shown in, for a reply or the open root. */
		inThread: string | undefined;
		/** Reply in thread is offered for a top-level message. */
		topLevel: boolean;
		/** A post, not a recorded action: it can be bookmarked. */
		bookmarkable: boolean;
		/** The message's excerpt, the bookmark dialog's placeholder. */
		excerpt: string;
		deleteLabel: string;
		x: number;
		y: number;
		keyboard: boolean;
		/** The toolbar's More: the menu opens joined to it (rule 27). */
		anchor?: { readonly current: HTMLElement };
	}>();
	const composer = useRef<HTMLTextAreaElement | null>(null),
		threadComposer = useRef<HTMLTextAreaElement | null>(null),
		// Which composer a quote just went into, to focus it after render.
		caretPending = useRef<'main' | 'thread' | undefined>(undefined),
		menuFor = useRef<HTMLElement | undefined>(undefined);
	const bookmarks$ = useMemo(() => bookmarkClient(server), [server]);
	// A removal the server refused brings the bookmark back; say why.
	const bookmarkRemovals = useHeldRemovals(
		bookmarks$ ? bookmarkUndoScope(server.serverId, bot.id, 'chat') : undefined,
	);
	const refusedRemoval = bookmarkRemovals.failure;
	const clearRefusedRemoval = bookmarkRemovals.clearFailure;
	useEffect(() => {
		if (refusedRemoval === undefined) return;
		setError(`${refusedRemoval.title}. ${refusedRemoval.detail}`);
		clearRefusedRemoval();
	}, [refusedRemoval, clearRefusedRemoval]);
	const [bookmarking, setBookmarking] = useState<{
		messageId: string;
		rename: boolean;
		name: string;
		placeholder: string;
	}>();
	// A reply to bring into view in the thread panel, once it is open.
	const [replyFocus, setReplyFocus] = useState<{
		id: string;
		thread: string;
		nonce: number;
	}>();
	// A request for a reply belongs to its thread: closing or changing the
	// thread drops it, so no other thread goes looking for that reply.
	useEffect(() => {
		setReplyFocus((now) => (now && now.thread !== thread ? undefined : now));
	}, [thread]);
	const bookmarkLabels = useMemo(
		() =>
			bookmarks === undefined
				? undefined
				: new Map(
						[...bookmarks].map(([id, bookmark]) => [
							id,
							bookmarkMarkLabel(bookmark),
						]),
					),
		[bookmarks],
	);
	const [editing, setEditing] = useState<{
		id: string;
		revision: number;
		text: string;
	}>();
	const confirm = useConfirm();
	const scroller = useRef<HTMLDivElement>(null),
		outgoingRows = useRef<HTMLDivElement>(null),
		transcript = useRef<HTMLDivElement>(null),
		divider = useRef<HTMLDivElement>(null),
		sentinel = useRef<HTMLDivElement>(null),
		jumpPending = useRef(false),
		pinned = useRef(true),
		seen = useRef<ScrollSeen>({ top: 0, height: 0, width: 0 }),
		cursor = useRef<string | undefined>(undefined),
		reload = useRef<() => void>(() => {});
	const generation = useRef(0),
		draftRef = useRef(draft),
		threadDraftsRef = useRef(threadDrafts);
	draftRef.current = draft;
	threadDraftsRef.current = threadDrafts;
	const mainComposerRef = useCallback((element: HTMLTextAreaElement | null) => {
			composer.current = element;
		}, []),
		threadComposerRef = useCallback((element: HTMLTextAreaElement | null) => {
			threadComposer.current = element;
		}, []);
	const full = useCallback(
		(id: string) => fullMessage(client, bot.id, id),
		[client, bot.id],
	);
	// The server and bot whose messages are on show, so a new client for the
	// same bot catches up in place rather than starting over.
	const shownBot = useRef<string | undefined>(undefined);
	useEffect(() => {
		let live = true,
			busy = false,
			again = false,
			initialized = false;
		const read = async () => {
			if (busy) {
				again = true;
				return;
			}
			busy = true;
			try {
				if (!initialized) {
					const page = await client.list(bot.id, { limit: 25 });
					const details = await Promise.all(page.items.map((m) => full(m.id)));
					if (!live) return;
					setMessages(new Map(details.map((m) => [m.id, m])));
					setOlder(page.nextCursor);
					setFloor(
						details.length
							? Math.min(...details.map((m) => m.sequence))
							: undefined,
					);
					cursor.current = page.eventsCursor;
					initialized = true;
				}
				let more = true;
				while (more && live) {
					const page = await client.events(bot.id, {
						...(cursor.current ? { cursor: cursor.current } : {}),
						limit: 25,
					});
					if (!live) return;
					if (page.gap) {
						generation.current++;
						initialized = false;
						again = true;
						break;
					}
					if (page.items.some((e) => e.type === 'messages.cleared')) {
						generation.current++;
						setMessages(new Map());
						setOlder(null);
						setFloor(undefined);
						setThread(undefined);
						setPanelSeen(undefined);
						setPanelActions(0);
						// This view's own clear forgets only what was sent before it.
						forgetSent.current(undefined, clearedHere.current);
						clearedHere.current = undefined;
						initialized = false;
						again = true;
						break;
					}
					for (const event of page.items) {
						if (
							!event.type.startsWith('message.') &&
							event.type !== 'action.recorded'
						)
							continue;
						if (event.type === 'message.deleted') {
							generation.current++;
							if (event.subjectId === threadRef.current) setThread(undefined);
							forgetSent.current(event.subjectId);
							setMessages((current) => {
								if (!current.has(event.subjectId)) return current;
								const next = new Map(current);
								next.delete(event.subjectId);
								return next;
							});
							continue;
						}
						// A reply changed a root's summary; refresh it if it is shown.
						const known = event.type === 'message.thread';
						if (
							known ||
							[
								'message.posted',
								'message.edited',
								'message.dispatch',
								'action.recorded',
							].includes(event.type)
						) {
							try {
								const message = await full(event.subjectId);
								if (!live) return;
								setMessages((current) =>
									message.threadId || (known && !current.has(message.id))
										? current
										: new Map(current).set(message.id, message),
								);
							} catch (error) {
								if (!live) return;
								// Keep the last row and replay this page on the next read.
								if (!isNotFound(error)) {
									setEventReadError(refusalText(error));
									setLoading(false);
									return;
								}
								setMessages((current) => {
									if (!current.has(event.subjectId)) return current;
									const next = new Map(current);
									next.delete(event.subjectId);
									return next;
								});
							}
						}
					}
					cursor.current = page.nextCursor;
					more = page.hasMore;
				}
				if (live) {
					setLoading(false);
					setEventReadError(undefined);
				}
			} catch (cause) {
				if (live) {
					setError(refusalText(cause));
					setLoading(false);
				}
			} finally {
				busy = false;
				if (again && live) {
					again = false;
					void read();
				}
			}
		};
		generation.current++;
		// Another bot starts from nothing. The same bot over a new connection
		// keeps its messages, older pages, open thread and scroll, and catches
		// up from the events cursor it holds, so a reconnect does not blank or
		// shorten the chat (#1063). A cursor the server no longer has answers
		// with a gap, which reads the newest page again.
		const showing = `${server.serverId}/${bot.id}`;
		// What a read cut off by a dropped connection said no longer holds.
		setError(undefined);
		setEventReadError(undefined);
		if (shownBot.current === showing && cursor.current !== undefined)
			initialized = true;
		else {
			cursor.current = undefined;
			shownBot.current = showing;
			setMessages(new Map());
			setOlder(null);
			setFloor(undefined);
			setLoading(true);
			setThread(undefined);
			// Another bot's sequences say nothing about this one's.
			setPanelSeen(undefined);
			setPanelActions(0);
			pinned.current = true;
		}
		const unwatch = client.watch(bot.id, () => {
			void read();
		});
		reload.current = () => {
			generation.current++;
			initialized = false;
			void read();
		};
		void read();
		return () => {
			generation.current++;
			live = false;
			unwatch();
		};
	}, [client, server.serverId, bot.id, full]);
	const ordered = useMemo(
		() => [...messages.values()].sort((a, b) => a.sequence - b.sequence),
		[messages],
	);
	// A start failure stays visible until it is dismissed or a later user
	// message has started an execution. Replies' failures show in their thread.
	const startFailures = useMemo(() => visibleStartFailures(ordered), [ordered]);
	// What this view has observed: top-level messages and, through their
	// summaries, the replies in their threads.
	const latest = useMemo(() => {
		const main = observedThrough(ordered, floor);
		if (panelSeen === undefined) return main;
		return main === undefined ? panelSeen : Math.max(main, panelSeen);
	}, [ordered, floor, panelSeen]);
	const showToolCalls = useToolCallsShown();
	// What this device has read also covers the actions in those threads, unless
	// tool calls are hidden: those were never shown.
	const position = useMemo(
		() =>
			latest === undefined
				? undefined
				: showToolCalls
					? Math.max(latest, panelActions, actionsThrough(ordered, floor))
					: latest,
		[latest, panelActions, ordered, floor, showToolCalls],
	);
	const positionRef = useRef(position);
	positionRef.current = position;
	// Read position: snapshotted when Chat is entered so the divider stays put
	// while the user reads; written back when they leave.
	const [readThrough, setReadThrough] = useState<number>();
	// Threads opened since Chat was entered: no longer new on this device.
	const [openedThreads, setOpenedThreads] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	useEffect(() => {
		if (thread === undefined) return;
		setOpenedThreads((current) =>
			current.has(thread) ? current : new Set(current).add(thread),
		);
	}, [thread]);
	const [shown, setShown] = useState(
		() => document.visibilityState !== 'hidden',
	);
	useEffect(() => {
		const sync = () => setShown(document.visibilityState !== 'hidden');
		document.addEventListener('visibilitychange', sync);
		return () => document.removeEventListener('visibilitychange', sync);
	}, []);
	// The user is on this screen: Chat is showing and the window is not hidden.
	const here = visible && shown;
	// Layout timing, so the divider exists before the first scroll decision.
	useLayoutEffect(() => {
		if (!here) return;
		const id = bot.id;
		setReadThrough(recallBotChatRead(id));
		// A thread already open beside Chat stays read.
		setOpenedThreads(
			new Set(threadRef.current === undefined ? [] : [threadRef.current]),
		);
		jumpPending.current = true;
		return () => {
			if (positionRef.current !== undefined)
				rememberBotChatRead(id, positionRef.current);
			setReadThrough(undefined);
		};
	}, [here, bot.id]);
	useEffect(() => {
		// A bot never shown on this device starts read, so old history gets no
		// divider; record that once the first page has loaded.
		if (here && !loading && readThrough === undefined && position !== undefined)
			if (recallBotChatRead(bot.id) === undefined) {
				rememberBotChatRead(bot.id, position);
				setReadThrough(position);
			}
	}, [here, loading, readThrough, position, bot.id]);
	// Something the user does in Chat acknowledges the bot's posts for every
	// client, so its notification clears everywhere. Being on screen does not:
	// a reply that lands while they are in another application, or while they
	// sit watching, waits for their next action, as an agent's terminal does.
	// Only what this client has loaded is acknowledged: a post still on its way
	// keeps its notification. An action taken before history loads counts once
	// it has. The per-device read position above is separate.
	const handledInteraction = useRef(0);
	const acknowledged = useRef<{ botId: string; through: number } | undefined>(
		undefined,
	);
	useEffect(() => {
		if (interaction <= handledInteraction.current) return;
		if (!here || loading || latest === undefined) return;
		handledInteraction.current = interaction;
		const last = acknowledged.current;
		if (last?.botId === bot.id && last.through >= latest) return;
		acknowledged.current = { botId: bot.id, through: latest };
		void client.acknowledge(bot.id, latest).catch(() => {
			// The next action tries again rather than leave it acknowledged here.
			if (acknowledged.current?.through === latest) acknowledged.current = last;
		});
	}, [interaction, here, loading, latest, bot.id, client]);
	const seenPosition = useRef<number | undefined>(undefined);
	useEffect(() => {
		// A reply arriving while the user is reading at the bottom is seen, not
		// new; a divider marks only what arrived while they were away.
		const before = seenPosition.current;
		seenPosition.current = position;
		if (
			!here ||
			position === undefined ||
			before === undefined ||
			readThrough === undefined ||
			position <= before
		)
			return;
		const divided = ordered.some(
			(m) =>
				m.sequence > readThrough &&
				m.sequence <= before &&
				m.author !== 'user' &&
				m.activity === undefined,
		);
		if (!divided && pinned.current && document.hasFocus())
			setReadThrough(position);
	}, [here, position, readThrough, ordered]);
	const unread = useMemo(() => {
		if (readThrough === undefined) return undefined;
		const fresh = ordered.filter(
			(m) =>
				m.sequence > readThrough &&
				m.author !== 'user' &&
				m.activity === undefined,
		);
		return fresh[0] ? { key: fresh[0].id, count: fresh.length } : undefined;
	}, [ordered, readThrough]);
	const times = useMemo(
		() => new Map(ordered.map((m) => [m.id, m.createdAt])),
		[ordered],
	);
	const fromBanner = useMemo(() => bannerOrigins(ordered), [ordered]);
	const items = useMemo(
		() =>
			(showToolCalls
				? ordered
				: ordered.filter((m) => m.activity === undefined)
			).map(messageItem),
		[ordered, showToolCalls],
	);
	// Guest authors and mentions are named once the bot list has loaded.
	// The mention picker breaks ties by the order the sidebar shows.
	const otherBots =
		server.loadedAt === undefined
			? undefined
			: listedBots(server.bots, server.orderSupported === true);
	const threads = useMemo(() => {
		const found = new Map<string, TranscriptThread>();
		for (const m of ordered) {
			const summary = shownThread(m.thread, showToolCalls);
			if (!summary) continue;
			const opened = openedThreads.has(m.id);
			found.set(m.id, {
				summary,
				isNew: !opened && threadIsNew(summary, readThrough),
				actionsNew: !opened && threadActionsNew(summary, readThrough),
			});
		}
		return found;
	}, [ordered, readThrough, openedThreads, showToolCalls]);
	// Roots of threads with replies this device has not read, oldest first.
	const newThreads = useMemo(
		() => [...threads].filter(([, each]) => each.isNew).map(([root]) => root),
		[threads],
	);
	useLayoutEffect(() => {
		const viewport = scroller.current;
		if (!visible || !viewport) return;
		// Wait for the entry snapshot so the divider is in place before deciding.
		const snapshotPending =
			readThrough === undefined && recallBotChatRead(bot.id) !== undefined;
		if (jumpPending.current && !loading && !snapshotPending) {
			jumpPending.current = false;
			const line = divider.current;
			if (line) {
				const top =
					line.getBoundingClientRect().top -
					viewport.getBoundingClientRect().top +
					viewport.scrollTop;
				// New threads above the divider will be pinned over the top.
				const band = stackHeight(
					[...viewport.querySelectorAll('.bots-pin')].filter(
						(pin) =>
							pin.compareDocumentPosition(line) &
							Node.DOCUMENT_POSITION_FOLLOWING,
					).length,
					pinMetrics(viewport),
				);
				// Open at the divider only when the unread run would not fit.
				if (viewport.scrollHeight - top > viewport.clientHeight - band) {
					pinned.current = false;
					viewport.scrollTop = Math.max(0, top - 16 - band);
					return;
				}
			}
		}
		if (pinned.current) viewport.scrollTop = viewport.scrollHeight;
	}, [items, visible, loading, readThrough, unread?.key, bot.id]);
	useLayoutEffect(() => {
		const viewport = scroller.current,
			content = transcript.current;
		if (!visible || !viewport || !content) return;
		pinned.current = true;
		const follow = () => {
			if (pinned.current) viewport.scrollTop = viewport.scrollHeight;
		};
		follow();
		// Images decode after message rendering; observe their resulting layout,
		// rather than guessing when loading has finished or animating the scroll.
		const observer = new ResizeObserver(follow);
		observer.observe(content);
		observer.observe(viewport);
		if (outgoingRows.current) observer.observe(outgoingRows.current);
		return () => observer.disconnect();
	}, [visible]);
	const act = async (work: () => Promise<unknown>) => {
		setMutating(true);
		setError(undefined);
		try {
			await work();
			setEditing(undefined);
		} catch (cause) {
			setError(refusalText(cause));
		} finally {
			setMutating(false);
		}
	};
	const clearChat = async () => {
		const yes = await confirm({
			title: 'Clear chat history?',
			body: 'The shared message log is cleared and active sessions stop. Files and memories remain.',
			verb: 'Clear chat',
		});
		if (!yes) return;
		const at = Date.now();
		clearedHere.current = at;
		await act(() =>
			client.clear(bot.id).then(() => {
				setThread(undefined);
				setThreadDrafts(new Map());
				setPanelSeen(undefined);
				setPanelActions(0);
				forgetSent.current(undefined, at);
			}),
		);
	};
	// Everything this view has observed becomes read on this device, and the
	// bot's posts through it are acknowledged for every client.
	const clearUnreads = () => {
		if (latest === undefined) return;
		// Through every reply Chat counts as new, including those under roots
		// loaded by scrolling back, which `latest` leaves out.
		const through = ordered.reduce(
			(most, m) => Math.max(most, m.thread?.lastBotReplySequence ?? 0),
			latest,
		);
		const read = Math.max(through, actionsThrough(ordered));
		setReadThrough(read);
		rememberBotChatRead(bot.id, read);
		const last = acknowledged.current;
		if (last?.botId === bot.id && last.through >= through) return;
		acknowledged.current = { botId: bot.id, through };
		void client.acknowledge(bot.id, through).catch(() => {
			if (acknowledged.current?.through === through)
				acknowledged.current = last;
		});
	};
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
			if (view === generation.current)
				setMessages((current) => new Map(current).set(updated.id, updated));
			if (action === 'retry') server.refreshBot(bot.id);
		} catch (cause) {
			if (view === generation.current) setError(refusalText(cause));
		} finally {
			setRecovering(undefined);
		}
	};
	// Replying means the user has caught up.
	const posted = (result: BotPostResult) => {
		const message = result.message;
		if (!message.threadId) {
			setMessages((current) => new Map(current).set(message.id, message));
			pinned.current = true;
		}
		rememberBotChatRead(bot.id, message.sequence);
		setReadThrough(message.sequence);
		server.refreshBot(bot.id);
	};
	const setThreadDraft = useCallback((root: string, value: string) => {
		setThreadDrafts((current) => {
			if ((current.get(root) ?? '') === value) return current;
			const next = new Map(current);
			if (value) next.set(root, value);
			else next.delete(root);
			return next;
		});
	}, []);
	// The highest sequence the chat knows, replies included: a sent message's
	// stored copy is the first of the user's above it (see outboxModel).
	const highest = useRef(0);
	highest.current = highestSequence(
		messages.values(),
		Math.max(highest.current, panelSeen ?? 0),
	);
	// A notice about the last accepted post, for the composer it came from.
	const [notice, setNotice] = useState<{ thread?: string; text: string }>();
	// The thread panel shows a reply's stored copy as soon as it is answered.
	const [postedReply, setPostedReply] = useState<BotMessage>();
	// Which threads' replies the panel has loaded, so a reply's stored copy is
	// matched only above what is already there.
	const loadedThreads = useRef(new Set<string>()),
		loadingRef = useRef(loading);
	loadingRef.current = loading;
	const outboxHandlers: OutboxHandlers = {
		highest: (threadId) =>
			threadId === undefined
				? loadingRef.current
					? undefined
					: highest.current
				: loadedThreads.current.has(threadId) || messages.has(threadId)
					? highest.current
					: undefined,
		onAnswered: (result) => {
			highest.current = Math.max(highest.current, result.message.sequence);
			if (result.message.threadId) setPostedReply(result.message);
			posted(result);
			// A start failure shows as the message's warning with Retry and
			// Dismiss; only a missing sign-in also needs the composer's link.
			if (
				result.error &&
				(result.message.dispatch?.state !== 'failed' ||
					needsSignIn(result.error))
			)
				setNotice({
					...(result.message.threadId
						? { thread: result.message.threadId }
						: {}),
					text: result.error,
				});
		},
	};
	const bindOutbox = outbox.bind;
	useLayoutEffect(() => bindOutbox(outboxHandlers));
	useEffect(() => () => bindOutbox(undefined), [bindOutbox]);
	forgetSent.current = (threadId, at) => {
		outbox.forget(threadId, at ?? Date.now());
		// What the cleared place told the user goes with it.
		setNotice((current) =>
			threadId === undefined || current?.thread === threadId
				? undefined
				: current,
		);
		setPostedReply((current) =>
			threadId === undefined || current?.threadId === threadId
				? undefined
				: current,
		);
	};
	const seenSent = outbox.seen;
	useEffect(() => seenSent(messages.values()), [messages, seenSent]);
	// The panel's replies also raise the sequence a new reply must be above.
	const seenReplies = useCallback(
		(replies: Iterable<BotMessage>, root: string) => {
			loadedThreads.current.add(root);
			const list = [...replies];
			highest.current = highestSequence(list, highest.current);
			seenSent(list);
		},
		[seenSent],
	);
	const sendMessage = (message: OutgoingMessage) => {
		if (!message.threadId) pinned.current = true;
		setNotice((current) =>
			current?.thread === message.threadId ? undefined : current,
		);
		outbox.send(message);
	};
	const outgoing = outboxShown(outbox.entries, undefined);
	// A message just sent comes into view at the end of the log.
	useLayoutEffect(() => {
		const viewport = scroller.current;
		if (outgoing.length && viewport && pinned.current)
			viewport.scrollTop = viewport.scrollHeight;
	}, [outgoing.length]);
	const openThread = useCallback((root: string) => setThread(root), []);
	useDragSelectGuard(scroller);
	useToolbarFollowsScroll(scroller);
	// Pins follow scrolling and layout without rendering; see transcriptChrome.
	// A render that changes what is shown re-checks them before paint.
	useLayoutEffect(() => {
		if (scroller.current) updatePinStuck(scroller.current);
	}, [items, threads, visible]);
	useEffect(() => {
		const viewport = scroller.current,
			content = transcript.current;
		if (!visible || !viewport || !content) return;
		let frame = 0;
		const schedule = () => {
			if (frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				updatePinStuck(viewport);
			});
		};
		viewport.addEventListener('scroll', schedule, { passive: true });
		const observer = new ResizeObserver(schedule);
		observer.observe(viewport);
		observer.observe(content);
		return () => {
			cancelAnimationFrame(frame);
			viewport.removeEventListener('scroll', schedule);
			observer.disconnect();
		};
	}, [visible]);
	// A stuck pin's root to bring into view once its thread has opened and
	// its pin has gone back into it as a plain reply bar.
	const revealRoot = useRef<string | undefined>(undefined);
	const openPin = useCallback(
		(root: string, pin: HTMLElement) => {
			// Its thread is already open beside Chat: it is read now.
			if (root === threadRef.current) {
				setOpenedThreads((current) => new Set(current).add(root));
				return;
			}
			if (pin.dataset.stuck) {
				revealRoot.current = root;
				pinned.current = false;
			}
			openThread(root);
		},
		[openThread],
	);
	useLayoutEffect(() => {
		const root = revealRoot.current,
			viewport = scroller.current;
		if (root === undefined || !viewport) return;
		const row = viewport.querySelector<HTMLElement>(
			`[data-terminay-bot-row="${CSS.escape(root)}"]`,
		);
		if (row?.nextElementSibling?.classList.contains('bots-pin')) return;
		revealRoot.current = undefined;
		if (!row) return;
		updatePinStuck(viewport);
		const metrics = pinMetrics(viewport);
		const pins = [...viewport.querySelectorAll('.bots-pin')];
		const before = pins.filter(
			(pin) =>
				row.compareDocumentPosition(pin) & Node.DOCUMENT_POSITION_PRECEDING,
		).length;
		const view = viewport.getBoundingClientRect(),
			box = row.getBoundingClientRect();
		// Clear of the pins that stay stuck at either edge.
		const top = view.top + stackHeight(before, metrics),
			bottom = view.bottom - stackHeight(pins.length - before, metrics);
		if (box.top < top) viewport.scrollTop -= top - box.top;
		else if (box.bottom > bottom)
			viewport.scrollTop += Math.min(box.bottom - bottom, box.top - top);
	});
	// Closing hands focus back to the root in the main stream.
	const closeThread = useCallback(() => {
		const root = threadRef.current;
		setThread(undefined);
		if (!root) return;
		requestAnimationFrame(() =>
			transcript.current
				?.querySelector<HTMLElement>(
					`[data-terminay-message-key="${CSS.escape(root)}"][tabindex]`,
				)
				?.focus(),
		);
	}, []);
	// Older history arrives as the reader scrolls up; see useOlderHistory.
	const fetchOlder = useCallback(
		async (next: string) => {
			const page = await client.list(bot.id, { cursor: next, limit: 25 });
			const details = await fullMessages(
				client,
				bot.id,
				page.items.map((m) => m.id),
			);
			return { details, next: page.nextCursor };
		},
		[client, bot.id],
	);
	const applyOlder = useCallback(
		({ details, next }: { details: BotMessage[]; next: string | null }) => {
			setMessages((current) => {
				const map = new Map(current);
				for (const m of details)
					if ((map.get(m.id)?.revision ?? 0) <= m.revision) map.set(m.id, m);
				return map;
			});
			setOlder(next);
		},
		[],
	);
	// Bring a requested message into view once the first page has loaded:
	// a reply opens its thread, a top-level message scrolls into view. One
	// older than the loaded history is loaded through, page by page, first.
	const focusDone = useRef(onMessageFocused);
	focusDone.current = onMessageFocused;
	const loadedMessages = useRef(messages);
	loadedMessages.current = messages;
	const olderCursor = useRef(older);
	olderCursor.current = older;
	/** A top-level message to reveal once the render holding it is done. */
	const [revealing, setRevealing] = useState<string>();
	const revealTopLevel = useCallback((id: string) => {
		const element = scroller.current?.querySelector(
			`[data-terminay-message-key="${CSS.escape(id)}"]`,
		);
		if (element) {
			jumpPending.current = false;
			pinned.current = false;
			element.scrollIntoView({ block: 'center' });
			element.classList.add('bots-msg--focus');
			setTimeout(() => element.classList.remove('bots-msg--focus'), 2000);
		}
		focusDone.current?.();
	}, []);
	useEffect(() => {
		if (revealing === undefined) return;
		setRevealing(undefined);
		revealTopLevel(revealing);
	}, [revealing, revealTopLevel]);
	useEffect(() => {
		if (focusMessageId === undefined || loading) return;
		const id = focusMessageId;
		let live = true;
		if (loadedMessages.current.has(id)) {
			revealTopLevel(id);
			if (focusOpenThread) setThread(id);
			return;
		}
		const view = generation.current;
		const current = () => live && view === generation.current;
		let found = false;
		(async () => {
			const detail = await client.get(bot.id, id);
			found = true;
			if (!current()) return;
			if (detail.message.threadId) {
				setThread(detail.message.threadId);
				// The panel brings the reply into view once it has loaded it.
				setReplyFocus({
					id,
					thread: detail.message.threadId,
					nonce: Date.now(),
				});
				focusDone.current?.();
				return;
			}
			// Load older pages until one holds the message or none are left.
			let cursor = olderCursor.current;
			while (cursor) {
				const page = await fetchOlder(cursor);
				if (!current()) return;
				applyOlder(page);
				if (page.details.some((m) => m.id === id)) break;
				cursor = page.next;
			}
			setRevealing(id);
			if (focusOpenThread) setThread(id);
		})().catch(() => {
			if (!live) return;
			setError(
				found
					? 'Older messages could not be loaded.'
					: 'That message no longer exists.',
			);
			focusDone.current?.();
		});
		return () => {
			live = false;
		};
	}, [
		focusMessageId,
		focusOpenThread,
		focusNonce,
		loading,
		client,
		bot.id,
		fetchOlder,
		applyOlder,
		revealTopLevel,
	]);
	const history = useOlderHistory({
		scroller,
		sentinel,
		cursor: older,
		generation,
		enabled: visible && !loading && messages.size > 0,
		pinned,
		fetchPage: fetchOlder,
		apply: applyOlder,
	});
	useEffect(() => {
		const onEscape = (event: globalThis.KeyboardEvent) => {
			if (event.key === 'Escape' && !mutating && !isImeComposing(event))
				setEditing(undefined);
		};
		window.addEventListener('keydown', onEscape);
		return () => window.removeEventListener('keydown', onEscape);
	}, [mutating]);
	// A quote leaves its composer focused with the caret after it.
	useLayoutEffect(() => {
		const target = caretPending.current;
		const input =
			target === 'thread' ? threadComposer.current : composer.current;
		if (!target || !input) return;
		caretPending.current = undefined;
		input.focus();
		input.setSelectionRange(input.value.length, input.value.length);
		input.scrollTop = input.scrollHeight;
	}, [draft, threadDrafts]);
	// A menu closed without moving focus elsewhere (Escape) hands it back to its message.
	useEffect(() => {
		if (menu) {
			menuFor.current = menu.element;
			return;
		}
		const element = menuFor.current;
		menuFor.current = undefined;
		const focused = document.activeElement;
		if (!element || editing || bookmarking) return;
		if (focused && focused !== document.body && focused.isConnected) return;
		if (element.isConnected) element.focus();
	}, [menu, editing, bookmarking]);
	const revealAction = useCallback(
		async (target: BotActionTarget): Promise<BotActionReveal> => {
			if (target.kind === 'trigger') {
				const { triggers } = await server.client.triggers(bot.id);
				if (!triggers.some((t) => t.id === target.triggerId)) return 'missing';
				onConfigure('triggers');
				return 'shown';
			}
			// A Remembered entry's index is always this bot's own.
			if (target.kind === 'memory') {
				if (!onOpenMemoryIndex) return 'elsewhere';
				onOpenMemoryIndex();
				return 'shown';
			}
			return onRevealAction ? onRevealAction(target) : 'elsewhere';
		},
		[server.client, bot.id, onConfigure, onOpenMemoryIndex, onRevealAction],
	);
	const quote = (text: string, inThread: string | undefined) => {
		if (inThread) {
			caretPending.current = 'thread';
			setThreadDraft(
				inThread,
				appendQuote(threadDraftsRef.current.get(inThread) ?? '', text),
			);
			return;
		}
		caretPending.current = 'main';
		onDraftChange(appendQuote(draftRef.current, text));
	};
	const openMenu = (
		{
			key,
			element,
			x,
			y,
			keyboard,
			selection,
			anchor,
			intent,
		}: MessageMenuRequest,
		message: BotMessage,
		inThread: string | undefined,
	) => {
		if (intent === 'quote') {
			const text = quoteMessage(selection ?? message.text);
			if (text) quote(text, inThread);
			return;
		}
		setMenu({
			anchor: anchor ? { current: anchor } : undefined,
			id: key,
			element,
			text: message.text,
			quote: quoteMessage(selection ?? message.text),
			revision: message.revision,
			inThread,
			topLevel: !message.threadId && !inThread,
			bookmarkable: message.activity === undefined,
			excerpt: message.text.trim()
				? botBookmarkExcerpt(message.text)
				: message.attachments.length
					? botAttachmentOnlyExcerpt(message.attachments.map((a) => a.mime))
					: '',
			deleteLabel: deleteLabel(message),
			x,
			y,
			keyboard,
		});
	};
	const signIn = () => onConfigure('agent');
	// The header's bot menu reads these; its handlers always call this
	// render's functions, and it is told again only when what it shows changes.
	const handlers = useRef({ clearUnreads, clearChat });
	handlers.current = { clearUnreads, clearChat };
	const hasUnread = unread !== undefined || newThreads.length > 0;
	const clearable = messages.size > 0;
	useEffect(() => {
		onActions?.({
			unread: hasUnread,
			clearUnreads: () => handlers.current.clearUnreads(),
			clearable,
			busy: mutating,
			clearChat: () => void handlers.current.clearChat(),
		});
	}, [onActions, hasUnread, clearable, mutating]);
	useEffect(() => () => onActions?.(undefined), [onActions]);
	return (
		<div
			className={
				thread ? 'bots-chatwrap bots-chatwrap--thread' : 'bots-chatwrap'
			}
			ref={row.rowRef}
			style={botPaneStyle({ botsRail: rail, botThread: threadPane })}
		>
			{menu ? (
				<ContextMenu
					key={`${menu.id}:${menu.x}:${menu.y}`}
					x={menu.x}
					y={menu.y}
					anchor={menu.anchor}
					keyboard={{ autoFocus: menu.keyboard }}
					label="Message actions"
					onClose={() => setMenu(undefined)}
					items={[
						...(menu.quote
							? [
									{
										label: 'Quote',
										onClick: () => quote(menu.quote, menu.inThread),
									},
								]
							: []),
						...(menu.topLevel
							? [
									{
										label: 'Reply in thread',
										onClick: () => openThread(menu.id),
									},
								]
							: []),
						...(bookmarks$ && bookmarks && menu.bookmarkable
							? bookmarks.has(menu.id)
								? [
										{
											label: 'Rename bookmark…',
											onClick: () =>
												setBookmarking({
													messageId: menu.id,
													rename: true,
													name: bookmarks.get(menu.id)?.name ?? '',
													placeholder: menu.excerpt,
												}),
										},
										{
											label: 'Remove bookmark',
											onClick: () => {
												const bookmark = bookmarks.get(menu.id);
												if (bookmark)
													removeBookmarkWithUndo(
														bookmarkUndoScope(server.serverId, bot.id, 'chat'),
														bookmarks$,
														bookmark,
													);
											},
										},
									]
								: [
										{
											label: 'Bookmark…',
											onClick: () =>
												setBookmarking({
													messageId: menu.id,
													rename: false,
													name: '',
													placeholder: menu.excerpt,
												}),
										},
									]
							: []),
						{
							label: 'Edit message',
							disabled: mutating,
							onClick: () =>
								setEditing({
									id: menu.id,
									revision: menu.revision,
									text: menu.text,
								}),
						},
						{
							label: menu.deleteLabel,
							danger: true,
							disabled: mutating,
							onClick: () =>
								void act(() => client.remove(bot.id, menu.id, menu.revision)),
						},
					]}
				/>
			) : null}
			{bookmarking && bookmarks$ ? (
				<BotBookmarkDialog
					key={bookmarking.messageId}
					rename={bookmarking.rename}
					initialName={bookmarking.name}
					placeholder={bookmarking.placeholder}
					onCancel={() => setBookmarking(undefined)}
					onSave={async (name) => {
						await saveBookmark(
							server.serverId,
							bookmarks$,
							bot.id,
							bookmarking.messageId,
							name,
						);
						setBookmarking(undefined);
					}}
				/>
			) : null}
			{bookmarks$ ? (
				<UndoToast scope={bookmarkUndoScope(server.serverId, bot.id, 'chat')} />
			) : null}
			{createPortal(
				<div className="bots-ui bots-chat-overlays">
					{editing ? (
						<div className="bots-modal bots-chat-modal">
							<div
								className="bots-dialog bots-message-editor"
								role="dialog"
								aria-modal="true"
								aria-label="Edit message"
							>
								<h2>Edit message</h2>
								{error ? (
									<p role="alert" className="bots-note bots-note--error">
										{error}
									</p>
								) : null}
								<textarea
									aria-label="Message text"
									value={editing.text}
									disabled={mutating}
									onChange={(event) =>
										setEditing({ ...editing, text: event.target.value })
									}
								/>
								<p className="bots-faint">
									This changes the shared message log. Executions can discover
									the revision through events; actions already performed remain.
								</p>
								<DialogActions>
									<Button off={mutating} onClick={() => setEditing(undefined)}>
										Cancel
									</Button>
									<Button
										kind="primary"
										off={mutating || !editing.text.trim()}
										onClick={() =>
											void act(() =>
												client.edit(
													bot.id,
													editing.id,
													editing.revision,
													editing.text,
												),
											)
										}
									>
										Save message
									</Button>
								</DialogActions>
							</div>
						</div>
					) : null}
				</div>,
				document.body,
			)}
			<div className="bots-chatcol">
				{/* Each new thread is pinned in place; this says how many there are. */}
				<div
					className="bots-visually-hidden"
					role="status"
					data-terminay-bot-unread-threads={newThreads.length}
				>
					{newThreads.length === 0
						? ''
						: newThreads.length === 1
							? '1 thread with new replies'
							: `${newThreads.length} threads with new replies`}
				</div>
				<div
					className="bots-scroll bots-msgs"
					ref={scroller}
					onWheel={(event) => {
						if (event.deltaY < 0) pinned.current = false;
					}}
					onTouchMove={() => {
						pinned.current = false;
					}}
					onPointerDown={(event) => {
						const el = event.currentTarget;
						if (
							event.clientX >=
							el.getBoundingClientRect().right -
								Math.max(16, el.offsetWidth - el.clientWidth)
						)
							pinned.current = false;
					}}
					onKeyDown={(event) => {
						if (['ArrowUp', 'PageUp', 'Home'].includes(event.key))
							pinned.current = false;
					}}
					onScroll={(event) => {
						const el = event.currentTarget;
						// Layout, anchoring and our own jumps also emit scroll events.
						// Only a user gesture above unpins; reaching the end resumes following.
						const up = scrolledUp(el, seen.current);
						if (el.scrollHeight - el.scrollTop - el.clientHeight < 80)
							pinned.current = true;
						// A gesture over a message's frame scrolls Chat but is not heard here.
						else if (up && el.querySelector('.bots-mdx__frame'))
							pinned.current = false;
					}}
				>
					<BotHistoryEdge
						sentinel={sentinel}
						more={!!older}
						loading={history.loading}
						error={history.error}
						onRetry={history.retry}
						noun="messages"
						start={!loading && messages.size > 0}
					/>
					{loading && messages.size === 0 ? (
						<p className="bots-faint">Loading messages…</p>
					) : null}
					{!loading && messages.size === 0 && !outgoing.length ? (
						<div className="bots-emptychat" data-terminay-bot-chat="empty">
							<b>Message {bot.name}</b>
							<span>
								Each message starts a fresh session. Replies appear here when
								the bot posts them.
							</span>
						</div>
					) : null}
					<BotTranscript
						containerRef={transcript}
						bookmarks={bookmarkLabels}
						items={items}
						messageTimes={times}
						fromBanner={fromBanner}
						meta={messages}
						bots={otherBots}
						unread={unread ? { ...unread, ref: divider } : undefined}
						bot={bot}
						transport={server.transport}
						{...(onOpenAttachment ? { onOpenAttachment } : {})}
						threads={threads}
						onRevealAction={revealAction}
						onOpenThread={openThread}
						onOpenPin={openPin}
						menuOpenKey={menu && !menu.inThread ? menu.id : undefined}
						threadOpenKey={thread}
						onMessageMenu={(request) => {
							const message = messages.get(request.key);
							if (message) openMenu(request, message, undefined);
						}}
					/>
					<BotOutgoing
						containerRef={outgoingRows}
						entries={outgoing}
						onRetry={outbox.retry}
						onDiscard={outbox.discard}
						onSignIn={signIn}
					/>
					<BotStartFailures
						failures={startFailures}
						recovering={recovering}
						onRecover={(m, action) => void recover(m, action)}
					/>
				</div>
				{(error ?? eventReadError) && !editing ? (
					<div
						className="bots-note bots-note--error bots-chat-error"
						role="alert"
						data-terminay-bot-chat-error="true"
					>
						<span>{error ?? eventReadError}</span>
						<Button
							kind="quiet"
							onClick={() => {
								setError(undefined);
								setEventReadError(undefined);
								reload.current();
							}}
						>
							Reload messages
						</Button>
					</div>
				) : null}
				<BotComposer
					botId={bot.id}
					mentionBots={otherBots}
					draft={draft}
					onDraftChange={onDraftChange}
					label={`Message ${bot.name}`}
					placeholder={`Message ${bot.name} · Enter to send`}
					inputRef={mainComposerRef}
					onSend={sendMessage}
					notice={notice && !notice.thread ? notice.text : undefined}
					onSignIn={signIn}
				/>
			</div>
			{thread ? (
				<BotThreadPanel
					key={`${server.serverId}/${bot.id}/${thread}/${showToolCalls}`}
					separator={<BotPaneSeparator pane="botThread" width={threadPane} />}
					client={client}
					bot={bot}
					transport={server.transport}
					{...(onOpenAttachment ? { onOpenAttachment } : {})}
					rootId={thread}
					bots={otherBots}
					initialRoot={messages.get(thread)}
					draft={threadDrafts.get(thread) ?? ''}
					onDraftChange={(value) => setThreadDraft(thread, value)}
					outgoing={outboxShown(outbox.entries, thread)}
					onSend={sendMessage}
					onRetry={outbox.retry}
					onDiscard={outbox.discard}
					onSeen={seenReplies}
					postedReply={postedReply}
					notice={notice?.thread === thread ? notice.text : undefined}
					inputRef={threadComposerRef}
					escapeDisabled={!!menu || !!editing || !!bookmarking}
					onClose={closeThread}
					onRootGone={() => {
						forgetSent.current(thread);
						setThread(undefined);
					}}
					onObserved={observePanel}
					onActionsObserved={observePanelActions}
					onRevealAction={revealAction}
					onMessageMenu={(request, message) =>
						openMenu(request, message, thread)
					}
					menuOpenKey={menu?.inThread === thread ? menu.id : undefined}
					bookmarks={bookmarkLabels}
					focusReply={replyFocus?.thread === thread ? replyFocus : undefined}
					onReplyFocused={() => setReplyFocus(undefined)}
					onSignIn={signIn}
				/>
			) : !railVisible ? null : (
				<>
					<BotPaneSeparator pane="botsRail" width={rail} />
					<BotContextRail
						server={server}
						bot={bot}
						sessions={sessions}
						environment={environment}
						visible={visible}
						onConfigure={onConfigure}
						onExecution={onOpenSession}
						bookmarks={bookmarks?.size}
					/>
				</>
			)}
		</div>
	);
}
