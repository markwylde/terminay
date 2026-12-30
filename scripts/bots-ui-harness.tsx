import { foldTranscript } from '../src/workspace/bots/transcriptModel';

/**
 * Home › Bots components against a fake server projection, for
 * scripts/bots-ui.test.mjs. The fake records every call in `window.__calls`
 * and `window.__harness` lets a test push live changes.
 */

import { ConfirmProvider, DesignRoot } from '@terminay/design-system';
import type {
	BotMessage,
	BotProfile,
	BotRuntimeEvent,
	BotSession,
	BotSessionRecord,
	BotSiblingContainer,
} from '@terminay/protocol';
import { botAttachmentType } from '@terminay/protocol';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BotEngineSettings } from '../src/workspace/bots/BotEngineSummary';
import { BotsSection } from '../src/workspace/bots/BotsSection';
import { BotsSidebarList } from '../src/workspace/bots/BotsSidebarList';
import { BotTab } from '../src/workspace/bots/BotTab';
import { requestBotFocus } from '../src/workspace/bots/botFocus';
import {
	type BotTabHost,
	type BotTabView,
	botTabView,
} from '../src/workspace/bots/botTabHost';
import type {
	BotAgentOption,
	ServerBots,
} from '../src/workspace/bots/useServerBots';

import {
	type ServerWorkflows,
	WorkflowsContext,
} from '../src/workspace/workflows/useServerWorkflows';
import type { SessionWorkflow } from '@terminay/client-core';
import { PullRequestFactsContext } from '../src/workspace/workflows/WorkflowEmbed';
import type { WorkspaceInventoryWorktreeFacts } from '../src/workspace/workspaceInventory';

type Call = { op: string; args: unknown[]; via?: number };
type Scenario = {
	/** Compiled MDX by message id. */
	mdx?: Record<string, string>;
	/** This many reads of compiled MDX are refused first. */
	mdxFailures?: number;
	/** The page's fixed date, set by the test before the page loads. */
	now?: number;
	view: 'dashboard' | 'tab' | 'sidebar' | 'engine';
	/** Keep Chat and Settings mounted when switching tabs, as Home does. */
	keepBotTabsMounted?: boolean;
	/** How far this device has read each bot's chat, as Chat left it. */
	botReads?: Record<string, number>;
	/** Device storage to seed, by key. */
	storage?: Record<string, string>;
	/** The fake server keeps bookmarks, starting with these. */
	bookmarks?: Record<string, unknown>[];
	/** The fake server keeps workflows, starting with these. */
	workflows?: SessionWorkflow[];
	/** Pull requests its folders have, by URL. */
	pullRequests?: Record<string, WorkspaceInventoryWorktreeFacts>;
	/** Workflows it keeps but no longer lists, as old ones are. */
	unlistedWorkflows?: SessionWorkflow[];
	platform?: 'mac' | 'linux';
	engine?: Record<string, unknown>;
	/** Refuses Delete image with this message. */
	imageRemoveRefusal?: string;
	bots: BotProfile[];
	/** The bot list has loaded, so other bots are named by their profiles. */
	botsLoaded?: boolean;
	sessions: Record<string, BotSessionRecord[]>;
	transcripts?: Record<string, unknown[]>;
	environments?: Record<string, string>;
	agents: BotAgentOption[];
	holdModelCatalog?: boolean;
	modelCatalogUnavailable?: boolean;
	signIn?: Record<string, unknown>;
	/** What the Custom Provider lists, or why it cannot be read. */
	providerModels?: { id: string; displayName: string }[];
	providerRefusal?: string;
	files?: unknown[];
	containers?: BotSiblingContainer[];
	socketShared?: boolean;
	limitsChangePending?: boolean;
	savedMemoryBytes?: number;
	/**
	 * The fake sessions read applies the outcome and trigger filters too, as
	 * the server does; by default it applies only the origin filter.
	 */
	filterSessions?: boolean;
	/** The fake server pages sessions (`bots.sessions.page.v1`). */
	sessionPages?: boolean;
	/** Triggers listed after the fixed `tr1`. */
	/** The bot has no triggers at all. */
	noTriggers?: boolean;
	extraTriggers?: unknown[];
	extraFirings?: unknown[];
	extraUpcoming?: unknown[];
	settingsRefusal?: string;
	deleteWarning?: string;
	sendRefusal?: string;
	/** Holds each profile save this long, to overlap saves. */
	saveDelayMs?: number;
	/** Refuses each profile save with this reason. */
	saveRefusal?: string;
	/** Start outcomes for successive posts and retries: a reason fails that start, null starts it. */
	starts?: (string | null)[];
	postDelayMs?: number;
	/**
	 * Holds every post until `__releasePost` answers it. A held post is stored
	 * when it is released, unless it is released with `fail`, which refuses
	 * it. With 'stored', it is stored and announced at once, as the server
	 * does before it starts the reply, and only its response waits.
	 */
	holdPosts?: boolean | 'stored';
	imageDelayMs?: number;
	attachmentMime?: string;
	/** Attachments are read as bytes no image decoder accepts. */
	attachmentCorrupt?: boolean;
	imageSize?: { width: number; height: number };
	/** Delays for the Overview's state-only and full reads. */
	overviewDelayMs?: { state?: number; full?: number };
	/** Refuses the Overview's full read with this message. */
	overviewFullRefusal?: string;
	/** Refuses the lifecycle start command with this message. */
	startRefusal?: string;
	/** Message rows to seed per bot, oldest first, instead of transcripts. */
	messages?: Record<string, Partial<BotMessage>[]>;
	/** Holds each memory write until `__releaseMemoryWrite` answers it. */
	holdMemoryWrite?: boolean;
	/** The Memories listing's index; null when there is none. */
	memoryIndex?: {
		modifiedAt: number;
		lines: number;
		bytes: number;
		overLimit: boolean;
		linesCapped?: boolean;
	} | null;
};

/** Controls for `bots.messages.list` pages after the first (those with a cursor). */
type OlderControl = {
	/** Each later page waits this long. */
	delayMs: number;
	/** The next this-many later pages are refused. */
	failures: number;
};

declare global {
	interface Window {
		__releaseModelCatalog?: () => void;
		__calls: Call[];
		__harness: {
			openBot: BotTabHost['openBot'];
			/** Show another bot in the same tab. */
			showBot: (botId: string) => void;
			setSessions: (botId: string, sessions: BotSessionRecord[]) => void;
			setTranscript: (sessionId: string, updates: unknown[]) => void;
			/** The workflows change, as an agent's report would change them. */
			setWorkflows: (next: SessionWorkflow[]) => void;
			setVisible: (visible: boolean) => void;
			switchServer: (serverId: string) => void;
			/** The same server over a new connection: new client identities. */
			reconnect: () => void;
			releaseEngineStatus: () => void;
			/** The watched environment state changes, as a projection would. */
			setEnvironment: (botId: string, state: string) => void;
			/**
			 * The server's revision moves with nothing else changed, as each
			 * transcript append of any bot on the server moves it.
			 */
			bump: () => void;
		};
		/**
		 * Answers for the next triggers reads, oldest first: each waits
		 * `delayMs` and names the first trigger `name`.
		 */
		__triggerReplies?: { delayMs: number; name: string }[];
		__older: OlderControl;
		/** Reject the next read of this message before its details can arrive. */
		__failMessageRead?: string;
		/** Hold the next read of this message until the test releases it. */
		__holdMessageRead?: string;
		__releaseMessageRead?: (fail?: boolean) => void;
		/** While set, a thread's first page waits for this promise. */
		__holdThreadList?: Promise<void>;
		/** What the fake server's bookmarks are now. */
		__bookmarks: () => Record<string, unknown>[];
		/** The bot posts a top-level message, as another execution would. */
		__botPosts: (botId: string, text: string, threadId?: string) => string;
		/** An execution types into a terminal, again when `fold` names its row. */
		__botActs: (botId: string, threadId: string, fold?: string) => string;
		/** The bot brings one of its own posts up to date. */
		__botEdits: (
			botId: string,
			messageId: string,
			change: { text?: string; mdx?: string | null },
		) => void;
		/** Another client deletes a message, optionally before its event arrives. */
		__deleteElsewhere: (
			botId: string,
			messageId: string,
			announce?: boolean,
		) => void;
		__scenario: Scenario;
		/** Another client dismisses a start failure. */
		__dismissElsewhere: (botId: string, messageId: string) => void;
		__opened: unknown[];
		/** Every file the composer uploaded. */
		/** Attachment reads: how many, and the most at once. */
		__reads: { running: number; most: number; total: number };
		__uploads: { name: string; bytes: Uint8Array }[];
		__closed: unknown[];
		__sessionRowRenders: string[];
		/**
		 * Hold the next sessions read for this outcome filter ('all' for none)
		 * until `__releaseSessions` is called; with `refuse`, it then fails.
		 */
		__holdSessions?: { state: string; refuse?: string };
		__releaseSessions?: () => void;
		/** Answers the memory write held by `holdMemoryWrite`. */
		__releaseMemoryWrite?: () => void;
		/** Posts held by `holdPosts`, oldest first, each with its text. */
		__heldPosts: { text: string; release: (fail?: string) => void }[];
		/** Answers the oldest held post; with `fail`, refuses it. */
		__releasePost: (fail?: string) => void;
		/** Ask a bot's tab to show a session, as Needs you or a card does. */
		__focusBot: typeof requestBotFocus;
	}
}

if (!crypto.randomUUID)
	Object.defineProperty(crypto, 'randomUUID', {
		value: () =>
			Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
				b.toString(16).padStart(2, '0'),
			).join(''),
	});
const scenario = window.__scenario;
// The harness page has no origin, so it has no localStorage; give it one in
// memory, seeded with the read positions the scenario names.
try {
	void window.localStorage.length;
} catch {
	const items = new Map<string, string>();
	Object.defineProperty(window, 'localStorage', {
		configurable: true,
		value: {
			get length() {
				return items.size;
			},
			key: (i: number) => [...items.keys()][i] ?? null,
			getItem: (k: string) => items.get(k) ?? null,
			setItem: (k: string, v: string) => void items.set(k, String(v)),
			removeItem: (k: string) => void items.delete(k),
			clear: () => items.clear(),
		} satisfies Storage,
	});
}
if (scenario.botReads)
	window.localStorage.setItem(
		'terminay.view.bot-chat-read.v1',
		JSON.stringify(scenario.botReads),
	);
for (const [key, value] of Object.entries(scenario.storage ?? {}))
	window.localStorage.setItem(key, String(value));
window.__calls = [];
window.__opened = [];
window.__uploads = [];
window.__reads = { running: 0, most: 0, total: 0 };
window.__focusBot = requestBotFocus;
window.__closed = [];
window.__sessionRowRenders = [];
const record =
	(op: string, result: (...args: unknown[]) => unknown = () => undefined) =>
	async (...args: unknown[]) => {
		window.__calls.push({ op, args });
		return result(...args);
	};

// What has been written to each memory, so a later read answers with it.
const writtenMemories = new Map<string, string>();

const transcripts = new Map<string, unknown[]>(
	Object.entries(scenario.transcripts ?? {}),
);
let sessionsNow = new Map<string, BotSessionRecord[]>(
	Object.entries(scenario.sessions),
);

const messageRows = new Map<string, BotMessage[]>();
const messageEvents: (BotRuntimeEvent & { botId: string })[] = [];
const messageListeners = new Set<() => void>();
for (const [botId, rows] of sessionsNow) {
	const items = rows.flatMap((row) =>
		foldTranscript(transcripts.get(row.id) ?? []).filter(
			(item) => item.kind === 'user' || item.kind === 'agent',
		),
	);
	messageRows.set(
		botId,
		items.map((item, index) => ({
			id: item.key,
			botId,
			sequence: index + 1,
			revision: 1,
			author: item.kind === 'user' ? 'user' : 'bot',
			executionId: null,
			createdAt: 0,
			updatedAt: 0,
			text: item.text,
			attachments: [],
		})),
	);
}
for (const [botId, rows] of Object.entries(scenario.messages ?? {}))
	messageRows.set(
		botId,
		rows.map(
			(row, index) =>
				({
					id: `m${index + 1}`,
					botId,
					sequence: index + 1,
					revision: 1,
					author: 'bot',
					executionId: null,
					createdAt: 0,
					updatedAt: 0,
					text: `Message ${index + 1}`,
					attachments: [],
					...row,
				}) as BotMessage,
		),
	);
window.__older = { delayMs: 0, failures: 0 };
window.__heldPosts = [];
window.__releasePost = (fail) => {
	const held = window.__heldPosts.shift();
	if (!held) throw new Error('No post is held');
	held.release(fail);
};
window.__deleteElsewhere = (botId, messageId, announce = true) => {
	messageRows.set(
		botId,
		(messageRows.get(botId) ?? []).filter((m) => m.id !== messageId),
	);
	if (announce) emitMessage(botId, 'message.deleted', messageId, 2);
};
window.__botPosts = (botId, text, threadId) => {
	const rows = messageRows.get(botId) ?? [];
	const message = {
		id: crypto.randomUUID(),
		botId,
		...(threadId ? { threadId } : {}),
		sequence: rows.length + 1,
		revision: 1,
		author: 'bot',
		executionId: null,
		createdAt: Date.now(),
		updatedAt: Date.now(),
		text,
		attachments: [],
	} as BotMessage;
	messageRows.set(botId, [...rows, message]);
	emitMessage(botId, 'message.posted', message.id, 1);
	return message.id;
};
window.__botActs = (botId, threadId, fold) => {
	const rows = messageRows.get(botId) ?? [];
	const root = rows.find((m) => m.id === threadId);
	if (!root) throw new Error('Message missing');
	const at = Date.now();
	const old = rows.find((m) => m.id === fold);
	const sequence = Math.max(...rows.map((m) => m.sequence)) + 1;
	const message = {
		...(old ?? { id: crypto.randomUUID(), sequence, createdAt: at }),
		botId,
		threadId,
		revision: (old?.revision ?? 0) + 1,
		author: 'bot',
		executionId: 'e1',
		updatedAt: at,
		text: 'Typed into the terminal “api”',
		attachments: [],
		activity: {
			tool: 'write_terminal',
			outcome: 'done',
			target: { kind: 'trigger', triggerId: 't'.repeat(24) },
			count: (old?.activity?.count ?? 0) + 1,
		},
	} as BotMessage;
	const { actions, ...replies } = root.thread ?? {
		replyCount: 0,
		lastReplyAt: null,
		lastReplySequence: null,
		lastBotReplySequence: null,
		authors: [],
		replyBots: [],
	};
	Object.assign(root, {
		thread: {
			...replies,
			actions: {
				count: (actions?.count ?? 0) + 1,
				lastAt: at,
				lastSequence: Math.max(sequence, (actions?.lastSequence ?? 0) + 1),
			},
		},
	});
	messageRows.set(
		botId,
		old
			? rows.map((m) => (m.id === old.id ? message : m))
			: [...rows, message],
	);
	emitMessage(botId, 'action.recorded', message.id, message.revision);
	emitMessage(botId, 'message.thread', root.id, root.revision);
	return message.id;
};
window.__botEdits = (botId, messageId, change) => {
	const row = messageRows.get(botId)?.find((m) => m.id === messageId);
	if (!row) throw new Error('Message missing');
	const { mdx, ...words } = change;
	Object.assign(row, words, {
		revision: row.revision + 1,
		updatedAt: Date.now(),
		...(mdx === undefined
			? {}
			: { mdxRevision: mdx === null ? undefined : row.revision + 1 }),
	});
	if (typeof mdx === 'string') mdxCode.set(messageId, mdx);
	emitMessage(botId, 'message.edited', row.id, row.revision);
};
const emitMessage = (
	botId: string,
	type: string,
	id: string,
	revision: number,
) => {
	messageEvents.push({
		sequence: messageEvents.length + 1,
		type,
		subjectId: id,
		revision,
		at: Date.now(),
		botId,
	});
	for (const listener of messageListeners) listener();
};

const starts = [...(scenario.starts ?? [])];
const nextStart = (): string | null =>
	starts.length ? (starts.shift() ?? null) : null;
window.__dismissElsewhere = (botId, messageId) => {
	const row = messageRows.get(botId)?.find((m) => m.id === messageId);
	if (!row?.dispatch) return;
	Object.assign(row, { dispatch: { ...row.dispatch, dismissed: true } });
	emitMessage(botId, 'message.dispatch', row.id, row.revision);
};

const engineStatus = scenario.engine ?? {
	engine: 'podman',
	available: true,
	reason: null,
	detail: '',
	pinned: { kind: 'podman', address: 'unix:///run/podman.sock' },
	candidates: [],
	runningContainers: 1,
	botContainers: 2,
	image: { state: 'current', fingerprint: 'abc', builtAt: 1, error: null },
};

// Bookmarks the fake server keeps, when the scenario's server keeps any.
const bookmarkRows: Record<string, unknown>[] = [...(scenario.bookmarks ?? [])];
const bookmarkListeners = new Set<(value: unknown) => void>();
const emitBookmarks = (botId: string) => {
	for (const listener of bookmarkListeners) listener({ botId });
};
window.__bookmarks = () => bookmarkRows;
/** The compiled MDX of each message that has any, as the server answers it. */
const mdxCode = new Map<string, string>(Object.entries(scenario.mdx ?? {}));

const transport = {
	query: record('transport.query', (op, payload) => {
		if (op === 'bots.bookmarks.list') {
			const wanted = (payload as { botId?: string }).botId;
			return {
				items: bookmarkRows.filter((b) => !wanted || b.botId === wanted),
				truncated: false,
			};
		}
		const args = payload as {
			botId: string;
			messageId: string;
			cursor?: string;
			limit?: number;
			revision: number;
			text: string;
		};
		if (op === 'bots.messages.list') {
			const threadId = (payload as { threadId?: string }).threadId;
			const rows = [...(messageRows.get(args.botId) ?? [])]
				.filter((m) => (threadId ? m.threadId === threadId : !m.threadId))
				.reverse();
			const offset = Number(args.cursor ?? 0),
				items = rows.slice(offset, offset + (args.limit ?? 10));
			const page = {
				items: items.map(({ text, attachments, ...rest }) => ({
					...rest,
					excerpt: text.slice(0, 256),
					textBytes: text.length,
					attachmentCount: attachments.length,
				})),
				nextCursor:
					offset + items.length < rows.length
						? String(offset + items.length)
						: null,
				eventsCursor: String(messageEvents.length),
				total: rows.length,
				truncated: false,
			};
			if (args.cursor !== undefined) {
				const older = window.__older;
				return new Promise((resolve, reject) =>
					setTimeout(() => {
						if (older.failures > 0) {
							older.failures--;
							reject(new Error('Older page refused'));
						} else resolve(page);
					}, older.delayMs),
				);
			}
			return page;
		}
		if (op === 'bots.messages.get') {
			if (window.__failMessageRead === args.messageId) {
				window.__failMessageRead = undefined;
				throw new Error('Connection lost during message read');
			}
			const row = messageRows
				.get(args.botId)
				?.find((m) => m.id === args.messageId);
			if (!row) throw new Error('Message not found');
			const { text, ...message } = row;
			const reply = { message, text, nextCursor: null, truncated: false };
			if (window.__holdMessageRead === args.messageId) {
				window.__holdMessageRead = undefined;
				return new Promise((resolve, reject) => {
					window.__releaseMessageRead = (fail) => {
						if (fail) reject(new Error('Connection lost during message read'));
						else resolve(reply);
					};
				});
			}
			return reply;
		}
		if (op === 'bots.messages.mdx') {
			if ((scenario.mdxFailures ?? 0) > 0) {
				scenario.mdxFailures = (scenario.mdxFailures ?? 0) - 1;
				throw new Error('Read refused');
			}
			const row = messageRows
				.get(args.botId)
				?.find((m) => m.id === args.messageId);
			const code = mdxCode.get(args.messageId);
			if (code === undefined) throw new Error('This message has no mdx');
			return { mdxRevision: row?.mdxRevision, code };
		}
		if (op === 'bots.messages.events') {
			const items = messageEvents.filter(
				(e) => e.botId === args.botId && e.sequence > Number(args.cursor ?? 0),
			);
			return {
				items,
				nextCursor: String(messageEvents.length),
				gap: false,
				hasMore: false,
			};
		}
		switch (op) {
			case 'bots.engine.status':
				return engineStatus;
			case 'bots.credentials.options':
				return scenario.signIn ?? { device: null, tokens: [] };
			case 'bots.credentials.custom.models':
				if (scenario.providerRefusal)
					throw new Error(scenario.providerRefusal);
				return { models: scenario.providerModels ?? [] };
			case 'bots.files.list':
				return { entries: scenario.files ?? [], truncated: false };
			default:
				return null;
		}
	}),
	command: record('transport.command', (op, payload) => {
		const a = payload as {
			botId: string;
			messageId: string;
			cursor?: string;
			limit?: number;
			revision: number;
			text: string;
		};
		const rows = messageRows.get(a.botId) ?? [];
		if (op === 'bots.bookmarks.set') {
			const name = String((payload as { name: string }).name)
				.replace(/\s+/g, ' ')
				.trim();
			if ([...name].length > 80)
				throw new Error('Bookmark name is too long; use at most 80 characters');
			const row = rows.find((m) => m.id === a.messageId);
			if (!row) throw new Error('That message no longer exists.');
			const at = bookmarkRows.findIndex(
				(b) => b.botId === a.botId && b.messageId === a.messageId,
			);
			const now = Date.now();
			const bookmark = {
				botId: a.botId,
				messageId: a.messageId,
				...(row.threadId ? { threadId: row.threadId } : {}),
				name,
				excerpt: row.text.slice(0, 140),
				author: row.author,
				thread: !row.threadId && rows.some((m) => m.threadId === row.id),
				postedAt: row.createdAt,
				createdAt: at === -1 ? now : bookmarkRows[at].createdAt,
				updatedAt: now,
			};
			if (at === -1) bookmarkRows.unshift(bookmark);
			else bookmarkRows[at] = bookmark;
			emitBookmarks(a.botId);
			return bookmark;
		}
		if (op === 'bots.bookmarks.remove') {
			const at = bookmarkRows.findIndex(
				(b) => b.botId === a.botId && b.messageId === a.messageId,
			);
			if (at !== -1) bookmarkRows.splice(at, 1);
			emitBookmarks(a.botId);
			return null;
		}
		if (op === 'bots.image.remove') {
			if (scenario.imageRemoveRefusal)
				throw new Error(scenario.imageRemoveRefusal);
			// Like the server: the image is gone, and so is its ready notice.
			Object.assign(engineStatus, {
				image: {
					state: 'missing',
					fingerprint: null,
					builtAt: null,
					error: null,
				},
				build: null,
			});
			return null;
		}
		if (op === 'bots.engine.use-socket') {
			// Like the server: only a local Unix socket, and a switch from a
			// pinned engine is confirmed first.
			const p = payload as { address: string; confirmed: boolean };
			const address = p.address.startsWith('/')
				? `unix://${p.address}`
				: p.address;
			if (!address.startsWith('unix:///'))
				throw new Error(
					'Bots need a local Unix socket, such as /var/run/docker.sock.',
				);
			const pinned = (engineStatus as { pinned?: { address: string } | null })
				.pinned;
			if (pinned && pinned.address !== address && !p.confirmed)
				return { confirm: { kind: 'docker', address } };
			Object.assign(engineStatus, {
				engine: 'docker',
				pinned: { kind: 'docker', address },
			});
			return null;
		}
		if (op === 'bots.messages.post') {
			if (scenario.sendRefusal) throw new Error(scenario.sendRefusal);
			const storePost = () => {
				const message = {
					id: crypto.randomUUID(),
					botId: a.botId,
					sequence: (messageRows.get(a.botId) ?? []).length + 1,
					revision: 1,
					author: 'user',
					executionId: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
					text: a.text,
					attachments: [],
					...((payload as { threadId?: string }).threadId
						? { threadId: (payload as { threadId: string }).threadId }
						: {}),
				};
				const outcome = nextStart();
				const executionId = outcome === null ? crypto.randomUUID() : null;
				Object.assign(message, {
					dispatch:
						outcome === null
							? { state: 'started', executionId }
							: { state: 'failed', executionId: null, error: outcome },
				});
				messageRows.set(a.botId, [
					...(messageRows.get(a.botId) ?? []),
					message,
				]);
				emitMessage(a.botId, 'message.posted', message.id, 1);
				const result =
					outcome === null
						? { message, sessionId: executionId }
						: { message, error: outcome };
				return { result };
			};
			if (scenario.holdPosts) {
				let answer!: (fail?: string) => void;
				const answered = new Promise<string | undefined>((resolve) => {
					answer = resolve;
				});
				window.__heldPosts.push({ text: a.text, release: answer });
				// The server stores a post before it starts the reply, so a held
				// post can already be in the log while its response waits.
				const early = scenario.holdPosts === 'stored' ? storePost() : undefined;
				return answered.then((fail) => {
					if (fail && early) throw new Error('A stored post cannot be refused');
					if (fail) throw new Error(fail);
					return (early ?? storePost()).result;
				});
			}
			const stored = storePost();
			return scenario.postDelayMs
				? new Promise((resolve) =>
						setTimeout(() => resolve(stored.result), scenario.postDelayMs),
					)
				: stored.result;
		}
		if (op === 'bots.messages.retry' || op === 'bots.messages.dismiss') {
			const p = payload as { attempt: number };
			const row = rows.find((m) => m.id === a.messageId);
			const dispatch = row?.dispatch;
			if (
				!row ||
				row.revision !== a.revision ||
				dispatch?.state !== 'failed' ||
				dispatch.dismissed ||
				(dispatch.attempt ?? 1) !== p.attempt
			)
				throw new Error('Message changed; reload before retrying');
			if (op === 'bots.messages.dismiss') {
				Object.assign(row, { dispatch: { ...dispatch, dismissed: true } });
				emitMessage(a.botId, 'message.dispatch', row.id, row.revision);
				return row;
			}
			const outcome = nextStart(),
				attempt = p.attempt + 1;
			const executionId = outcome === null ? crypto.randomUUID() : null;
			Object.assign(row, {
				dispatch:
					outcome === null
						? { state: 'started', executionId, attempt }
						: { state: 'failed', executionId: null, error: outcome, attempt },
			});
			emitMessage(a.botId, 'message.dispatch', row.id, row.revision);
			return outcome === null
				? { message: row, sessionId: executionId }
				: { message: row, error: outcome };
		}
		if (op === 'bots.messages.edit') {
			const row = rows.find((m) => m.id === a.messageId);
			if (!row || row.revision !== a.revision) throw new Error('Stale message');
			Object.assign(row, { text: a.text, revision: row.revision + 1 });
			emitMessage(a.botId, 'message.edited', row.id, row.revision);
			return null;
		}
		if (op === 'bots.messages.remove') {
			messageRows.set(
				a.botId,
				rows.filter((m) => m.id !== a.messageId),
			);
			emitMessage(a.botId, 'message.deleted', a.messageId, a.revision + 1);
			return null;
		}
		if (op === 'bots.messages.clear') {
			messageRows.set(a.botId, []);
			emitMessage(a.botId, 'messages.cleared', '', 0);
			return null;
		}

		if (
			op === 'bots.files.open' ||
			op === 'bots.shell.open' ||
			op === 'bots.desktop.open'
		)
			return {
				streamId: `s-${op}`,
				botId: scenario.bots[0]?.id,
				generation: 1,
			};
		if (op === 'bots.files.watch')
			return { streamId: 'watch', botId: scenario.bots[0]?.id, generation: 1 };
		return null;
	}),
	commandWithBody: async (
		op: string,
		payload: { name: string },
		bytes: Uint8Array,
	) => {
		// The bytes stay out of `__calls`: they are megabytes in some tests.
		window.__calls.push({
			op: 'transport.commandWithBody',
			args: [op, payload],
		});
		if (op !== 'bots.messages.upload') return null;
		window.__uploads.push({ name: payload.name, bytes });
		return {
			token: window.__uploads.length.toString(16).padStart(24, '0'),
			attachment: {
				name: payload.name,
				size: bytes.length,
				mime: botAttachmentType(bytes),
			},
		};
	},
	queryWithBody: record(
		'transport.queryWithBody',
		async (op: unknown, payload: { path?: string }) => {
			if (op === 'bots.image.read' || op === 'bots.messages.attachment') {
				if (payload.path === '/tmp/missing.png')
					throw new Error('missing image');
				const reads = window.__reads;
				reads.total++;
				reads.most = Math.max(reads.most, ++reads.running);
				if (scenario.imageDelayMs)
					await new Promise((resolve) =>
						setTimeout(resolve, scenario.imageDelayMs),
					);
				reads.running--;
				let base64 =
					'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD0kAAAAASUVORK5CYII=';
				if (scenario.imageSize) {
					const canvas = document.createElement('canvas');
					canvas.width = scenario.imageSize.width;
					canvas.height = scenario.imageSize.height;
					const context = canvas.getContext('2d')!;
					context.fillStyle = '#4488aa';
					context.fillRect(0, 0, canvas.width, canvas.height);
					base64 = canvas.toDataURL('image/png').split(',')[1]!;
				}
				return {
					result: {
						mime:
							op === 'bots.messages.attachment'
								? (scenario.attachmentMime ?? 'image/png')
								: 'image/png',
					},
					body:
						op === 'bots.messages.attachment' && scenario.attachmentCorrupt
							? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
							: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
				};
			}
			return { result: { done: true }, body: new Uint8Array() };
		},
	),
	subscribe: (event: string, listener: (value: unknown) => void) => {
		if (event === 'bots.bookmarks.changed') {
			bookmarkListeners.add(listener);
			return () => bookmarkListeners.delete(listener);
		}
		if (event !== 'bots.messages.changed') return () => {};
		const notify = () => listener({ botId: scenario.bots[0]?.id });
		messageListeners.add(notify);
		return () => messageListeners.delete(notify);
	},
};

const session = (botId: string, id: string): BotSession => {
	const found = (sessionsNow.get(botId) ?? []).find((s) => s.id === id);
	if (found === undefined) throw new Error('no such session');
	return { ...found, updates: transcripts.get(id) ?? [] } as BotSession;
};

/** The profiles saves returned, by bot. */
const savedProfiles = new Map<string, BotProfile>();

const client = {
	get: record('get'),
	models: record('models', async (botId) => {
		if (scenario.holdModelCatalog && !window.__releaseModelCatalog)
			await new Promise<void>((resolve) => {
				window.__releaseModelCatalog = resolve;
			});
		const bot = savedProfiles.get(String(botId)) ?? scenario.bots.find((item) => item.id === botId);
		const agent = scenario.agents.find((item) => item.id === bot?.agentId);
		return {
			agentId: bot?.agentId,
			available: !!agent && !scenario.modelCatalogUnavailable,
			value: scenario.modelCatalogUnavailable ? [] : (agent?.models ?? []),
		};
	}),
	save: record('save', async (draft) => {
		if (scenario.saveDelayMs)
			await new Promise((resolve) => setTimeout(resolve, scenario.saveDelayMs));
		if (scenario.saveRefusal) throw new Error(scenario.saveRefusal);
		// Like the server, a save changes only what its draft names.
		const id = (draft as { id?: string }).id;
		const next = {
			...(savedProfiles.get(String(id)) ??
				scenario.bots.find((b) => b.id === id) ??
				scenario.bots[0]),
			...(draft as object),
			updatedAt: Date.now(),
		} as BotProfile;
		savedProfiles.set(next.id, next);
		return next;
	}),
	remove: record('remove', () => ({ warning: scenario.deleteWarning ?? null })),
	sessions: record('sessions', (botId, filter) => {
		const { origin, state, triggerId } = (filter ?? {}) as {
			origin?: string;
			state?: string;
			triggerId?: string;
		};
		const filtered = scenario.filterSessions === true;
		// A fresh copy, as each read off the wire would be.
		const rows = structuredClone(
			(sessionsNow.get(String(botId)) ?? []).filter(
				(s) =>
					(origin === undefined || s.origin.kind === origin) &&
					(!filtered || state === undefined || s.state === state) &&
					(!filtered ||
						triggerId === undefined ||
						(s.origin as { triggerId?: string }).triggerId === triggerId),
			),
		);
		const hold = window.__holdSessions;
		if (hold === undefined || hold.state !== (state ?? 'all')) return rows;
		window.__holdSessions = undefined;
		return new Promise((resolve, reject) => {
			window.__releaseSessions = () =>
				hold.refuse === undefined
					? resolve(rows)
					: reject(new Error(hold.refuse));
		});
	}),
	// Pages of the active-first list; the cursor is the next row's index.
	sessionPage: record('sessionPage', (botId, filter, page) => {
		const f = (filter ?? {}) as {
			origin?: string;
			state?: string;
			triggerId?: string;
			hideRemember?: boolean;
			include?: string;
		};
		const { limit = 50, cursor } = (page ?? {}) as {
			limit?: number;
			cursor?: string;
		};
		const active = new Set(['queued', 'running', 'needs-you']);
		const rows = (sessionsNow.get(String(botId)) ?? [])
			.filter(
				(s) =>
					(f.origin === undefined || s.origin.kind === f.origin) &&
					(f.state === undefined || s.state === f.state) &&
					(f.triggerId === undefined ||
						(s.origin as { triggerId?: string }).triggerId === f.triggerId) &&
					(!f.hideRemember ||
						s.origin.kind !== 'remember' ||
						s.id === f.include),
			)
			.sort(
				(a, b) =>
					Number(active.has(b.state)) - Number(active.has(a.state)) ||
					b.startedAt - a.startedAt,
			);
		const from = cursor === undefined ? 0 : Number(cursor);
		const to = from + limit;
		return {
			sessions: structuredClone(rows.slice(from, to)),
			cursor: to < rows.length ? String(to) : null,
		};
	}),
	session: record('session', (botId, id) => session(String(botId), String(id))),
	send: record('send', (botId) => {
		if (scenario.sendRefusal) throw new Error(scenario.sendRefusal);
		return {
			sessionId: (sessionsNow.get(String(botId)) ?? [])[0]?.id ?? 'new',
			queueId: 'q1',
		};
	}),
	newChat: record('newChat'),
	reviseMessage: record(
		'reviseMessage',
		(botId, id, key, expected, replacement) => {
			const items = [...foldTranscript(transcripts.get(String(id)) ?? [])];
			const index = items.findIndex((item) => item.key === key);
			if (
				index < 0 ||
				!('text' in items[index]!) ||
				items[index]!.text !== expected
			)
				throw new Error('stale message');
			if (replacement === null) items.splice(index, 1);
			else
				items[index] = {
					...items[index]!,
					text: String(replacement),
				} as (typeof items)[number];
			window.__harness.setTranscript(
				String(id),
				items.map((item) => ({ kind: 'transcript-item', item })),
			);
			window.__harness.setSessions(
				String(botId),
				(sessionsNow.get(String(botId)) ?? []).map((s) =>
					s.id === id ? { ...s, transcriptBytes: s.transcriptBytes + 1 } : s,
				),
			);
			return { sessionId: String(id) };
		},
	),
	clearChat: record('clearChat', (botId, id) => {
		window.__harness.setSessions(
			String(botId),
			(sessionsNow.get(String(botId)) ?? []).filter((s) => s.id !== id),
		);
		transcripts.delete(String(id));
	}),
	control: record('control'),
	cancelQueued: record('cancelQueued'),
	decide: record('decide'),
	memories: record('memories', () => ({
		index:
			scenario.memoryIndex === undefined
				? { modifiedAt: Date.now(), lines: 2, bytes: 96, overLimit: false }
				: scenario.memoryIndex,
		memories: [
			{
				path: 'deploy-notes.md',
				title: 'Deploy notes',
				modifiedAt: Date.now(),
				pinned: true,
			},
		],
	})),
	memory: record(
		'memory',
		(_botId, path) =>
			writtenMemories.get(String(path)) ??
			(path === 'MEMORY.md'
				? '- [Deploy notes](deploy-notes.md): how we deploy\n- When deploying: use canaries.\n'
				: '# Deploy notes\n\nUse blue/green.'),
	),
	// A file the tab has not listed is refused as the server's exclusive create
	// would; another conflict (the engine busy) is not about the name.
	writeMemory: record('writeMemory', (_botId, path, contents) => {
		if (path === 'written-meanwhile.md')
			throw Object.assign(new Error('A memory named written-meanwhile.md already exists'), {
				code: 'conflict',
				details: { reason: 'memory-exists' },
			});
		if (path === 'engine-busy.md')
			throw Object.assign(new Error('The container engine is busy with this bot.'), {
				code: 'conflict',
				details: { reason: 'conflict' },
			});
		const store = () => {
			writtenMemories.set(String(path), String(contents));
		};
		if (!scenario.holdMemoryWrite) return store();
		return new Promise<void>((resolve) => {
			window.__releaseMemoryWrite = () => {
				window.__releaseMemoryWrite = undefined;
				store();
				resolve();
			};
		});
	}),
	pinMemory: record('pinMemory'),
	deleteMemory: record('deleteMemory'),
	watchMemories: record('watchMemories', () => async () => {}),
	enableBot: record('enableBot'),
	testSource: record('testSource', () => ({
		diagnostics: 'fixture check',
		events: [{ id: 1 }],
		wouldFire: 1,
	})),
	sourceMemory: record('sourceMemory', () => ({
		total: 0,
		ids: [],
		next: null,
	})),
	resetSource: record('resetSource'),
	retrySource: record('retrySource'),
	// The server clears the blocker of the trigger it resumes.
	resumeTrigger: record('resumeTrigger', (_botId, triggerId) => {
		for (const trigger of (scenario.extraTriggers ?? []) as {
			id: string;
			blocker?: unknown;
		}[])
			if (trigger.id === triggerId) delete trigger.blocker;
	}),
	triggers: record('triggers', async () => {
		const reply = window.__triggerReplies?.shift();
		if (reply?.delayMs)
			await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
		return {
			revision: 1,
			triggers: [
				{
					id: 'tr1',
					botId: scenario.bots[0]?.id,
					name: reply?.name ?? 'Nightly build',
					enabled: false,
					prompt: 'Check the nightly build',
					condition: { kind: 'cron', cron: '0 9 * * 1-5' },
					evaluatedThrough: 0,
					missedCount: 1,
					missedLatest: 1,
				},
				// A copy, as each read off the wire would be.
				...structuredClone(scenario.extraTriggers ?? []),
			].filter(() => !scenario.noTriggers),
		};
	}),
	triggerFirings: record('triggerFirings', () => scenario.extraFirings ?? []),
	upcomingTriggers: record('upcomingTriggers', () => ({
		firings: [
			{
				triggerId: 'tr1',
				triggerName: 'Nightly build',
				at: Date.now() + 3_600_000,
			},
			...(scenario.extraUpcoming ?? []),
		],
		next: null,
	})),
	previewTrigger: record('previewTrigger', () => [Date.now() + 60_000]),
	createTrigger: record('createTrigger'),
	updateTrigger: record('updateTrigger'),
	deleteTrigger: record('deleteTrigger'),
	// The server switches the trigger it lists.
	enableTrigger: record('enableTrigger', (_botId, triggerId, enabled) => {
		for (const trigger of (scenario.extraTriggers ?? []) as {
			id: string;
			enabled: boolean;
		}[])
			if (trigger.id === triggerId) trigger.enabled = enabled as boolean;
	}),
	runTrigger: record('runTrigger'),
	dismissMissedTriggers: record('dismissMissedTriggers'),
};

const initialLimits = {
	cpus: 2,
	memoryBytes: scenario.savedMemoryBytes ?? 4 * 1024 ** 3,
	pids: 512,
};

let settingsNow = {
	botId: '',

	idleStopMs: (30 * 60_000) as number | null,
	limits: initialLimits,
	limitsEnforced: true,

	revision: 1,
};

const environment = {
	overview: record('overview', async (botId, _options, read) => {
		const stateOnly =
			(read as { usage?: boolean } | undefined)?.usage === false;
		const delay = stateOnly
			? scenario.overviewDelayMs?.state
			: scenario.overviewDelayMs?.full;
		if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
		if (!stateOnly && scenario.overviewFullRefusal)
			throw new Error(scenario.overviewFullRefusal);
		return {
			botId,
			state: scenario.environments?.[String(botId)] ?? 'running',
			uptimeMs: 3_600_000,
			image: 'terminay-bot:abc',
			fingerprint: 'abc',
			current: false,
			homeVolume: `terminay-bot-${botId}-home`,
			limits: initialLimits,
			limitsEnforced: true,

			engineSocket: 'proxy',
			limitsChangePending: scenario.limitsChangePending === true,

			sampledAt: Date.now(),
			// A state-only read carries no usage, as the server returns it.
			...(stateOnly
				? {
						cpuPercent: null,
						memoryBytes: null,
						homeBytes: null,
						log: '',
						usageRead: false,
					}
				: {
						cpuPercent: 12.5,
						memoryBytes: 512 * 1024 ** 2,
						homeBytes: 80 * 1024 ** 2,
						log: 'container started\n',
						usageRead: true,
					}),
		};
	}),
	settings: record('settings', (botId) => ({ ...settingsNow, botId })),
	setSettings: record('setSettings', (input) => {
		const request = input as Record<string, unknown>;
		if (scenario.settingsRefusal === 'conflict') {
			scenario.settingsRefusal = undefined;
			throw Object.assign(new Error('stale revision'), { code: 'conflict' });
		}
		const {
			botId: _b,
			confirmed: _c,
			expectedRevision: _r,
			...patch
		} = request;
		settingsNow = {
			...settingsNow,
			...patch,
			revision: settingsNow.revision + 1,
		};
		return settingsNow;
	}),
	containers: record('containers', () => scenario.containers ?? []),
	lifecycle: record('lifecycle', (_botId, action) => {
		if (action === 'start' && scenario.startRefusal)
			throw new Error(scenario.startRefusal);
	}),
	remove: record('remove-env'),
	containerAction: record('containerAction', () => null),
};

// Keep the transport stable between projection updates, as a real connection is.
let releaseEngineStatus = () => {};
/** Which connection a command went through, counted from 1. */
let connectionCount = 0;
function serverConnection(serverId: string, holdStatus = false) {
	const via = ++connectionCount;
	const gate = holdStatus
		? new Promise<void>((resolve) => {
				releaseEngineStatus = resolve;
			})
		: Promise.resolve();
	return {
		serverId,
		transport: {
			...transport,
			query: async (...args: Parameters<typeof transport.query>) => {
				if (args[0] === 'bots.engine.status') await gate;
				if (
					args[0] === 'bots.messages.list' &&
					(args[1] as { threadId?: string } | undefined)?.threadId &&
					window.__holdThreadList
				)
					await window.__holdThreadList;
				return transport.query(...args);
			},
			command: async (...args: Parameters<typeof transport.command>) => {
				window.__calls.push({
					op: 'server.command',
					args: [serverId, ...args],
					via,
				});
				return transport.command(...args);
			},
		},
	};
}

function makeServer(
	sessions: Map<string, BotSessionRecord[]>,
	revision: number,
): ServerBots {
	return {
		serverId: 'local',
		label: 'This Mac',
		client: client as never,
		environment: environment as never,
		transport: transport as never,
		status: 'ready',
		revision,
		...(scenario.bookmarks ? { bookmarksSupported: true } : {}),
		...(scenario.sessionPages ? { sessionPagesSupported: true } : {}),
		bots: scenario.bots,
		...(scenario.botsLoaded ? { loadedAt: 1 } : {}),
		sessions,
		environments: new Map(
			Object.entries(scenario.environments ?? {}),
		) as ServerBots['environments'],
		upcoming: new Map(),
		agents: scenario.agents,
		reportWarning: (warning: string) =>
			window.__calls.push({ op: 'warning', args: [warning] }),
		refresh: () => window.__calls.push({ op: 'refresh', args: [] }),
		refreshBot: (botId) =>
			window.__calls.push({ op: 'refreshBot', args: [botId] }),
		wantAgents: () => {},
		refreshAgents: () => {},
	};
}

const pullRequests = new Map(Object.entries(scenario.pullRequests ?? {}));
let workflowsNow: SessionWorkflow[] = [...(scenario.workflows ?? [])];
const isUnfinished = (view: SessionWorkflow) =>
	view.state === 'attached' && view.unfinished;
const workflowClient = {
	get: record('workflows.get', (id) =>
		[...workflowsNow, ...(scenario.unlistedWorkflows ?? [])].find(
			(view) => view.id === id,
		),
	),
	ownedByBot: record('workflows.owned', (botId) => {
		const own = workflowsNow
			.filter((view) => view.owner.kind === 'bot' && view.owner.botId === botId)
			.reverse();
		return {
			workflows: [
				...own.filter(isUnfinished),
				...own.filter((view) => !isUnfinished(view)),
			],
			unfinished: own.filter(isUnfinished).length,
		};
	}),
	removeById: record('workflows.remove', (id) =>
		window.__harness.setWorkflows(workflowsNow.filter((view) => view.id !== id)),
	),
};

function Harness() {
	const [workflows, setWorkflows] = useState(workflowsNow);
	const [sessions, setSessions] = useState(sessionsNow);
	const [revision, setRevision] = useState(1);
	const [visible, setVisible] = useState(true);
	const [tabView, setTabView] = useState<BotTabView>('chat');
	const [tabBot, setTabBot] = useState(scenario.bots[0]?.id ?? '');
	const [connection, setConnection] = useState<
		ReturnType<typeof serverConnection> & { client?: typeof client }
	>(() => serverConnection('local'));
	const openBot: BotTabHost['openBot'] = (target) => {
		window.__opened.push(target);
		setTabView(botTabView(target));
		requestBotFocus(target);
	};
	window.__harness = {
		openBot,
		showBot: setTabBot,
		setSessions: (botId, next) => {
			sessionsNow = new Map(sessionsNow).set(botId, next);
			setSessions(sessionsNow);
			setRevision((r) => r + 1);
		},
		setTranscript: (id, updates) => {
			transcripts.set(id, updates);
		},
		setWorkflows: (next) => {
			workflowsNow = next;
			setWorkflows(next);
		},
		setVisible,
		switchServer: (id) => setConnection(serverConnection(id, true)),
		reconnect: () =>
			setConnection((current) => ({
				...serverConnection(current.serverId),
				client: { ...client },
			})),
		releaseEngineStatus: () => releaseEngineStatus(),
		setEnvironment: (botId, state) => {
			scenario.environments = { ...scenario.environments, [botId]: state };
			setRevision((r) => r + 1);
		},
		bump: () => setRevision((r) => r + 1),
	};
	const server = {
		...makeServer(sessions, revision),
		...connection,
	} as ServerBots;
	const host: BotTabHost = {
		openBot,
		setTitle: () => {},
		close: (why) => window.__closed.push(why ?? null),
		isVisible: visible,
		compact: false,
	};
	const serverWorkflows = useMemo(
		() =>
			new Map(
				scenario.workflows === undefined
					? []
					: [
							[
								'local',
								{
									serverId: 'local',
									all: workflows,
									client: workflowClient,
								} as unknown as ServerWorkflows,
							],
						],
			),
		[workflows],
	);
	return (
		<PullRequestFactsContext.Provider value={pullRequests}>
		<WorkflowsContext.Provider value={serverWorkflows}>
		<div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
			{scenario.view === 'dashboard' ? (
				<BotsSection
					servers={new Map([['local', server]])}
					host={host}
					onOpenSettings={(categoryId) =>
						window.__calls.push({ op: 'open-settings', args: [categoryId] })
					}
				/>
			) : scenario.view === 'engine' ? (
				// Settings › Bots draws the same server's engine.
				<BotEngineSettings server={server} />
			) : scenario.view === 'sidebar' ? (
				<aside className="home-sidebar" style={{ width: 240 }}>
					<BotsSidebarList
						servers={new Map([['local', server]])}
						activeBot={{ serverId: 'local', botId: scenario.bots[0]?.id ?? '' }}
						onOpenBot={(target) => window.__opened.push(target)}
						onNewBot={() => window.__calls.push({ op: 'new-bot', args: [] })}
					/>
				</aside>
			) : scenario.keepBotTabsMounted ? (
				(['chat', 'settings'] as const).map((view) => (
					<div
						key={view}
						style={{ display: view === tabView ? 'contents' : 'none' }}
					>
						<BotTab
							server={server}
							botId={tabBot}
							view={view}
							host={{ ...host, isVisible: visible && view === tabView }}
						/>
					</div>
				))
			) : (
				<BotTab
					server={server}
					botId={tabBot}
					view={tabView}
					host={host}
				/>
			)}
		</div>
		</WorkflowsContext.Provider>
		</PullRequestFactsContext.Provider>
	);
}

createRoot(document.getElementById('root') as HTMLElement).render(
	<DesignRoot>
		<ConfirmProvider>
			<Harness />
		</ConfirmProvider>
	</DesignRoot>,
);
