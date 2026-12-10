/** Posts a bot chat's sent messages one at a time, in the order sent, and
 * keeps each in view until the server stores it (see outboxModel). */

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
	/** The chat was cleared (no thread) or a thread's root deleted. */
	forget: (threadId?: string) => void;
}>;

const revoke = (entry: OutboxEntry) => {
	for (const file of entry.files) if (file.url) URL.revokeObjectURL(file.url);
};

export function useBotOutbox({
	client,
	botId,
	highest,
	onAnswered,
}: Readonly<{
	client: BotMessagesClient;
	botId: string;
	/** The highest message sequence the chat knows now. */
	highest: () => number;
	/** A post was answered; `result.error` is a start failure, if any. */
	onAnswered: (result: BotPostResult) => void;
}>): BotOutbox {
	const [entries, setEntries] = useState<Outbox>([]);
	// The loop reads and writes the outbox through this, so a post already
	// under way keeps going, and later ones are sent, after the chat unmounts.
	const box = useRef<Outbox>([]),
		mounted = useRef(true),
		running = useRef(false),
		// Each file's upload token, by the composer's key for the file.
		tokens = useRef(new Map<string, string>()),
		// The server and bot each message was sent to, fixed when it was sent.
		targets = useRef(
			new Map<string, { client: BotMessagesClient; botId: string }>(),
		),
		latest = useRef({ client, botId, highest, onAnswered });
	latest.current = { client, botId, highest, onAnswered };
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
				const entry = outboxNext(box.current);
				if (!entry) return;
				const { highest } = latest.current;
				const target = targets.current.get(entry.key) ?? latest.current;
				const { client, botId } = target;
				apply((outbox) => outboxStart(outbox, entry.key, highest()));
				try {
					const uploads: string[] = [];
					for (const file of entry.files) {
						let token = tokens.current.get(file.key);
						if (!token) {
							const bytes = new Uint8Array(await file.file.arrayBuffer());
							token = (await client.upload(botId, file.name, bytes)).token;
							tokens.current.set(file.key, token);
						}
						uploads.push(token);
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
					if (mounted.current) latest.current.onAnswered(result);
					apply((outbox) => outboxSucceed(outbox, entry.key));
				} catch (cause) {
					const message = refusalText(cause);
					// Staged uploads expire or vanish on restart: upload them again
					// next time, under a new key since the post's content changes.
					const expired = /no longer available/i.test(message);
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
		};
	}, []);
	const send = useCallback(
		(message: OutgoingMessage) => {
			const key = crypto.randomUUID();
			targets.current.set(key, {
				client: latest.current.client,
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
		(threadId?: string) => apply((outbox) => outboxForget(outbox, threadId)),
		[apply],
	);
	// A chat shows only what was sent to the bot it shows now.
	const shown = entries.filter(
		(entry) => targets.current.get(entry.key)?.botId === botId,
	);
	return { entries: shown, send, retry, discard, seen, forget };
}
