/**
 * Bot messages in the Command Bar (ADR-0191).
 *
 * Every search in Terminay lives in the Command Bar. A bot's messages are on
 * its server, so each attached server that offers `bots.messages.search.v1`
 * searches its own bots' logs and returns one bounded page; nothing here reads
 * a history. Matches are listed under Messages, after every command and place,
 * so navigation stays first and fast.
 */

import { formatAgo } from '@terminay/design-system';
import type { BotMessageSearchResult } from '@terminay/protocol';
import { MessageSquareText, RotateCw, ChevronsDown } from 'lucide-react';
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import type { CommandBarItem } from './CommandBar';

export const MESSAGES_GROUP = 'Messages';
/** Fewer characters than this search nothing. */
export const MESSAGE_SEARCH_MIN_CHARS = 2;
/** The longest search a server takes, in UTF-8 bytes. */
export const MESSAGE_SEARCH_MAX_BYTES = 256;
/** Said in place of "Nothing matches" while only messages could still match. */
export const SEARCHING_MESSAGES = 'Searching messages…';

/** Whether typed text is worth a message search: 2+ characters, ≤256 bytes. */
export function searchableMessageText(query: string): string | undefined {
	const term = query.trim();
	return term.length >= MESSAGE_SEARCH_MIN_CHARS &&
		new TextEncoder().encode(term).length <= MESSAGE_SEARCH_MAX_BYTES
		? term
		: undefined;
}

/** A server refused a cursor it gave, as after a restart: start again. The
 * server's code may be on the error or, through the client facade, its cause. */
export function refusedCursor(error: unknown): boolean {
	const codeOf = (value: unknown) =>
		value !== null && typeof value === 'object'
			? (value as { code?: unknown }).code
			: undefined;
	const code =
		codeOf(error) ??
		codeOf(
			error !== null && typeof error === 'object'
				? (error as { cause?: unknown }).cause
				: undefined,
		);
	return code === 'conflict' || code === 'validation';
}
/** How long typing must pause before a search is sent. */
export const MESSAGE_SEARCH_DELAY_MS = 200;
const PAGE_SIZE = 8;

/** What a server's message search needs. */
export type CommandBarMessageServer = Readonly<{
	serverId: string;
	label: string;
	/** More than one connection is attached, so results name their server
	 * even when only this one can search messages. */
	namesServer?: boolean;
	/** Each of the server's bots by ID, for naming where a message is. */
	botNames: ReadonlyMap<string, string>;
	search: (
		query: string,
		options: { cursor?: string; limit?: number },
	) => Promise<
		Readonly<{
			items: readonly BotMessageSearchResult[];
			nextCursor: string | null;
		}>
	>;
}>;

export type CommandBarMessageTarget = Readonly<{
	serverId: string;
	botId: string;
	messageId: string;
}>;

export type CommandBarMessageSearch = Readonly<{
	/** Attached servers that offer the message search, as they are now. A
	 * getter, so bot activity does not re-render every Command Bar's owner. */
	servers: () => readonly CommandBarMessageServer[];
	/** Go to a message: its bot's chat, and the message in view. */
	open: (target: CommandBarMessageTarget) => void;
}>;

const MessageSearchContext = createContext<CommandBarMessageSearch | null>(null);

/** Hands both Command Bars the servers to search and how to open a result. */
export const CommandBarMessageSearchProvider = MessageSearchContext.Provider;

export type ServerMessageState = Readonly<{
	status: 'loading' | 'ready' | 'error';
	results: readonly BotMessageSearchResult[];
	next: string | null;
	/** A further page is on its way. */
	loadingMore?: boolean;
}>;

/** The snippet with its match drawn as a highlight. */
export function highlightedSnippet(
	result: Pick<BotMessageSearchResult, 'snippet' | 'matchStart' | 'matchLength'>,
): ReactNode {
	const { snippet, matchStart, matchLength } = result;
	if (matchLength <= 0) return snippet;
	return (
		<>
			{snippet.slice(0, matchStart)}
			<mark className="macro-launcher-match tds-dark">
				{snippet.slice(matchStart, matchStart + matchLength)}
			</mark>
			{snippet.slice(matchStart + matchLength)}
		</>
	);
}

/** Who wrote a message and in which bot's chat: "You in Ada", "Ada", "Bea in Ada". */
export function messageAuthorLabel(
	result: Pick<BotMessageSearchResult, 'author' | 'authorBotId' | 'botId'>,
	botNames: ReadonlyMap<string, string>,
): string {
	const bot = botNames.get(result.botId) ?? 'A bot';
	if (result.author === 'user') return `You in ${bot}`;
	if (result.authorBotId === undefined || result.authorBotId === result.botId)
		return bot;
	return `${botNames.get(result.authorBotId) ?? 'Another bot'} in ${bot}`;
}

type ItemActions = Readonly<{
	open: (target: CommandBarMessageTarget) => void;
	more: (serverId: string) => void;
	retry: (serverId: string) => void;
}>;

/**
 * The Messages group's items: each server's results in its order, then More
 * messages where it has more, or a row that searches again where it failed.
 */
export function commandBarMessageItems(
	servers: readonly CommandBarMessageServer[],
	states: ReadonlyMap<string, ServerMessageState>,
	actions: ItemActions,
	now = Date.now(),
): CommandBarItem[] {
	const namesServers =
		servers.length > 1 || servers.some((server) => server.namesServer === true);
	const items: CommandBarItem[] = [];
	for (const server of servers) {
		const state = states.get(server.serverId);
		if (state === undefined) continue;
		if (state.status === 'error') {
			items.push({
				group: MESSAGES_GROUP,
				icon: <RotateCw size={18} strokeWidth={2.1} />,
				id: `message-error:${server.serverId}`,
				title: `Messages could not be searched on ${server.label}`,
				description: 'Search again',
				searchText: '',
				onSelect: () => actions.retry(server.serverId),
			});
			continue;
		}
		for (const result of state.results)
			items.push({
				group: MESSAGES_GROUP,
				icon: <MessageSquareText size={18} strokeWidth={2.1} />,
				id: `message:${server.serverId}:${result.botId}:${result.messageId}`,
				title: result.snippet,
				titleContent: highlightedSnippet(result),
				description: [
					messageAuthorLabel(result, server.botNames),
					formatAgo(result.createdAt, { now }),
					result.threadId === undefined ? undefined : 'In a thread',
					namesServers ? server.label : undefined,
				]
					.filter((part): part is string => !!part)
					.join(' · '),
				searchText: '',
				onSelect: () =>
					actions.open({
						serverId: server.serverId,
						botId: result.botId,
						messageId: result.messageId,
					}),
			});
		if (state.next !== null && state.status === 'ready')
			items.push({
				group: MESSAGES_GROUP,
				icon: <ChevronsDown size={18} strokeWidth={2.1} />,
				id: `message-more:${server.serverId}`,
				title: state.loadingMore ? 'Loading more messages…' : 'More messages',
				description: namesServers ? server.label : '',
				searchText: '',
				onSelect: () => actions.more(server.serverId),
			});
	}
	return items;
}

export type CommandBarMessages = Readonly<{
	items: CommandBarItem[];
	/** A first search is still outstanding on some server. */
	searching: boolean;
}>;

/**
 * The Messages group for what is typed in an open Command Bar. `onLeave`
 * closes the bar before a message is opened; More messages keeps it open.
 * Without a provider, or with too little typed, there is no group.
 */
export function useCommandBarMessages(
	query: string,
	isOpen: boolean,
	onLeave: () => void,
): CommandBarMessages {
	const search = useContext(MessageSearchContext);
	const term = searchableMessageText(query) ?? '';
	// Read the servers when the bar opens or the text changes, not on every
	// change to a server's bots.
	const servers = useMemo(
		() => (isOpen && term !== '' ? search?.servers() : undefined),
		[isOpen, term, search],
	);
	const active = servers !== undefined && servers.length > 0;
	const [states, setStates] = useState<ReadonlyMap<string, ServerMessageState>>(
		() => new Map(),
	);
	// Each search has a generation; an answer to an older one is dropped.
	const generation = useRef(0);
	const serversRef = useRef(servers);
	serversRef.current = servers;
	const statesRef = useRef(states);
	statesRef.current = states;

	const setServer = useCallback(
		(serverId: string, state: ServerMessageState | undefined) =>
			setStates((current) => {
				const next = new Map(current);
				if (state === undefined) next.delete(serverId);
				else next.set(serverId, state);
				return next;
			}),
		[],
	);

	const searchServer = useCallback(
		(server: CommandBarMessageServer, text: string, at: number) => {
			setServer(server.serverId, { status: 'loading', results: [], next: null });
			server.search(text, { limit: PAGE_SIZE }).then(
				(page) => {
					if (at !== generation.current) return;
					setServer(server.serverId, {
						status: 'ready',
						results: page.items,
						next: page.nextCursor,
					});
				},
				() => {
					if (at !== generation.current) return;
					setServer(server.serverId, { status: 'error', results: [], next: null });
				},
			);
		},
		[setServer],
	);

	const serverKey = servers?.map((server) => server.serverId).join('\u0000') ?? '';
	useEffect(() => {
		const at = ++generation.current;
		setStates(new Map());
		if (!active) return;
		const timer = window.setTimeout(() => {
			for (const server of serversRef.current ?? [])
				searchServer(server, term, at);
		}, MESSAGE_SEARCH_DELAY_MS);
		return () => window.clearTimeout(timer);
		// serverKey: search again when the servers that can search change.
	}, [active, term, serverKey, searchServer]);

	const more = useCallback(
		(serverId: string) => {
			const server = serversRef.current?.find((each) => each.serverId === serverId);
			const state = statesRef.current.get(serverId);
			if (!server || !state || state.next === null || state.loadingMore) return;
			const at = generation.current;
			setServer(serverId, { ...state, loadingMore: true });
			server.search(term, { cursor: state.next, limit: PAGE_SIZE }).then(
				(page) => {
					if (at !== generation.current) return;
					setServer(serverId, {
						status: 'ready',
						results: [...state.results, ...page.items],
						next: page.nextCursor,
					});
				},
				(error: unknown) => {
					if (at !== generation.current) return;
					// The server no longer knows the cursor: search it again.
					if (refusedCursor(error)) searchServer(server, term, at);
					else setServer(serverId, { status: 'error', results: [], next: null });
				},
			);
		},
		[searchServer, setServer, term],
	);
	const retry = useCallback(
		(serverId: string) => {
			const server = serversRef.current?.find((each) => each.serverId === serverId);
			if (server) searchServer(server, term, generation.current);
		},
		[searchServer, term],
	);
	const open = search?.open;
	const choose = useCallback(
		(target: CommandBarMessageTarget) => {
			onLeave();
			open?.(target);
		},
		[onLeave, open],
	);

	return useMemo(() => {
		if (!active || servers === undefined) return { items: [], searching: false };
		return {
			items: commandBarMessageItems(servers, states, { open: choose, more, retry }),
			// Until a server has answered, it is still being searched.
			searching: servers.some(
				(server) => states.get(server.serverId)?.status !== 'ready' &&
					states.get(server.serverId)?.status !== 'error',
			),
		};
	}, [active, choose, more, retry, servers, states]);
}
