/** Posts a bot chat's sent messages one at a time, in the order sent, and
 * keeps each in view until the server stores it (see outboxModel). The bot's
 * tab owns it, so a failed message is still there after Configure and back;
 * the chat binds what it knows while it is shown. */

import type { BotMessagesClient } from '@terminay/client-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BotPostResult } from './BotComposer';
import {
	type Outbox,
	type OutboxEntry,
	type OutboxFile,
	outboxAdd,
	outboxDiscard,
	outboxFail,
	outboxForget,
	outboxNext,
	outboxRetry,
	outboxSeen,
	outboxStart,
	outboxSucceed,
	type StoredMessage,
} from './outboxModel';
import { refusalText } from './useServerBots';

/** What a composer hands over when the user sends. */
export type OutgoingMessage = Readonly<{
	text: string;
	files: readonly OutboxFile[];
	threadId?: string;
}>;

export type BotOutbox = Readonly<{
	entries: Outbox;
	send: (message: OutgoingMessage) => void;
	retry: (key: string) => void;
	discard: (key: string) => void;
	/** Messages the chat now shows, so a stored post shows only once. */
	seen: (messages: Iterable<StoredMessage>) => void;
	/**
	 * The chat was cleared (no thread) or a thread's root deleted, at
	 * `before`: messages sent until then go; any sent later stay.
	 */
	forget: (threadId: string | undefined, before: number) => void;
	/** The shown chat's view of the log; unbound while no chat is shown. */
	bind: (handlers: OutboxHandlers | undefined) => void;
}>;

export type OutboxHandlers = Readonly<{
	/**
	 * The highest message sequence the chat knows in this place (top level,
	 * or a thread), or undefined until that place's history has loaded.
	 */
	highest: (threadId: string | undefined) => number | undefined;
	/** A post was answered; `result.error` is a start failure, if any. */
	onAnswered: (result: BotPostResult) => void;
}>;

const revoke = (entry: OutboxEntry) => {
	for (const file of entry.files) if (file.url) URL.revokeObjectURL(file.url);
};

export function useBotOutbox({
	client,
	serverId,
	botId,
}: Readonly<{
	/** The live connection's client for `serverId`. A reconnect replaces it;
	 * messages already in the outbox go through the new one. */
	client: BotMessagesClient;
	serverId: string;
	botId: string;
}>): BotOutbox {
	const [entries, setEntries] = useState<Outbox>([]);
	// The loop reads and writes the outbox through this, so a post already
	// under way keeps going, and later ones are sent, after the chat unmounts.
	const box = useRef<Outbox>([]),
		mounted = useRef(true),
		running = useRef(false),
		// Each file's upload token, by the composer's key for the file.
		tokens = useRef(new Map<string, string>()),
		// The server and bot each message was sent to, fixed when it was sent,
		// with the client it was sent through.
		targets = useRef(
			new Map<
				string,
				{ client: BotMessagesClient; serverId: string; botId: string }
			>(),
		),
		handlers = useRef<OutboxHandlers | undefined>(undefined),
		latest = useRef({ client, serverId, botId });
	latest.current = { client, serverId, botId };
	const apply = useCallback((change: (outbox: Outbox) => Outbox) => {
		const before = box.current,
			after = change(before);
		if (after === before) return;
		// Entries that left take their thumbnails with them.
		const kept = new Set(after.map((entry) => entry.key));
		for (const entry of before) {
			if (kept.has(entry.key)) continue;
			revoke(entry);
			targets.current.delete(entry.key);
			for (const file of entry.files) tokens.current.delete(file.key);
		}
		box.current = after;
		if (mounted.current) setEntries(after);
	}, []);
	const pump = useCallback(async () => {
		if (running.current) return;
		running.current = true;
		try {
			for (;;) {
				// A closed tab sends nothing more; what it was sending finishes.
				if (!mounted.current) return;
				const entry = outboxNext(box.current);
				if (!entry) return;
				const target = targets.current.get(entry.key) ?? latest.current;
				const { botId, serverId } = target;
				// Over the server's live connection: one sent before a reconnect is
				// sent, or retried, over the connection that replaced it.
				const client =
					serverId === latest.current.serverId
						? latest.current.client
						: target.client;
				apply((outbox) =>
					outboxStart(
						outbox,
						entry.key,
						handlers.current?.highest(entry.threadId),
					),
				);
				// Cleared or its root deleted while it waited for an upload.
				const dropped = () =>
					!box.current.some((e) => e.key === entry.key && !e.forgotten);
				try {
					const uploads: string[] = [];
					for (const file of entry.files) {
						if (dropped()) break;
						let token = tokens.current.get(file.key);
						if (!token) {
							const bytes = new Uint8Array(await file.file.arrayBuffer());
							token = (await client.upload(botId, file.name, bytes)).token;
							tokens.current.set(file.key, token);
						}
						uploads.push(token);
					}
					if (dropped()) {
						apply((outbox) => outboxFail(outbox, entry.key, 'Cleared'));
						continue;
					}
					const result = await client.post(
						botId,
						entry.text,
						entry.postKey,
						uploads,
						entry.threadId,
					);
					// The stored message goes into view in the same render the
					// sending row leaves, so the message never blinks out.
					// Nor does one that was cleared away, or sent to another bot.
					if (
						mounted.current &&
						!dropped() &&
						botId === latest.current.botId &&
						serverId === latest.current.serverId
					)
						handlers.current?.onAnswered(result);
					apply((outbox) => outboxSucceed(outbox, entry.key));
				} catch (cause) {
					const message = refusalText(cause);
					// Staged uploads expire or vanish on restart: upload them again
					// next time, under a new key since the post's content changes.
					const expired =
						entry.files.length > 0 && /no longer available/i.test(message);
					if (expired)
						for (const file of entry.files) tokens.current.delete(file.key);
					apply((outbox) =>
						outboxFail(
							outbox,
							entry.key,
							message,
							expired ? crypto.randomUUID() : undefined,
						),
					);
				}
			}
		} finally {
			running.current = false;
		}
	}, [apply]);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			for (const entry of box.current) revoke(entry);
		};
	}, []);
	const send = useCallback(
		(message: OutgoingMessage) => {
			const key = crypto.randomUUID();
			targets.current.set(key, {
				client: latest.current.client,
				serverId: latest.current.serverId,
				botId: latest.current.botId,
			});
			apply((outbox) =>
				outboxAdd(outbox, {
					key,
					text: message.text,
					files: message.files,
					sentAt: Date.now(),
					...(message.threadId ? { threadId: message.threadId } : {}),
				}),
			);
			void pump();
		},
		[apply, pump],
	);
	const retry = useCallback(
		(key: string) => {
			apply((outbox) => outboxRetry(outbox, key));
			void pump();
		},
		[apply, pump],
	);
	const discard = useCallback(
		(key: string) => apply((outbox) => outboxDiscard(outbox, key)),
		[apply],
	);
	const seen = useCallback(
		(messages: Iterable<StoredMessage>) =>
			apply((outbox) => outboxSeen(outbox, messages)),
		[apply],
	);
	const forget = useCallback(
		(threadId: string | undefined, before: number) =>
			apply((outbox) => outboxForget(outbox, threadId, before)),
		[apply],
	);
	const bind = useCallback((next: OutboxHandlers | undefined) => {
		handlers.current = next;
	}, []);
	// A chat shows only what was sent to the bot it shows now, on any of its
	// server's connections.
	const shown = entries.filter((entry) => {
		const target = targets.current.get(entry.key);
		return target?.botId === botId && target.serverId === serverId;
	});
	return { entries: shown, send, retry, discard, seen, forget, bind };
}
