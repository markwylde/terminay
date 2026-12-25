/**
 * Messages sent from a bot chat that the server has not stored yet
 * (bot-message-log: Messages send at once). The composer hands each one here
 * and clears; the chat posts them one at a time, in the order sent, and shows
 * each as sending, or as not sent with Retry and Discard, until its stored
 * message replaces it.
 */

export interface OutboxFile {
	/** The composer's key for the file; its upload token is kept under it. */
	readonly key: string;
	readonly file: File;
	readonly name: string;
	readonly kind: 'image' | 'file';
	/** Thumbnail object URL, for images only; revoked when the entry goes. */
	readonly url: string | undefined;
}

export interface OutboxEntry {
	/** Names the entry while it is in the outbox. */
	readonly key: string;
	/**
	 * The post's idempotency key, kept across retries so a post whose answer
	 * was lost is replayed, not duplicated. Renewed only when its uploads must
	 * be made again, since the post's content then changes.
	 */
	readonly postKey: string;
	readonly text: string;
	readonly files: readonly OutboxFile[];
	/** The thread's root for a reply; absent for a top-level message. */
	readonly threadId?: string;
	/** When it was sent, for ordering and its row. */
	readonly sentAt: number;
	readonly state: 'waiting' | 'sending' | 'failed';
	/** Why the last post failed. */
	readonly error?: string;
	/**
	 * The highest message sequence the chat knew when this post began. The
	 * first user message above it in the same place is this one, stored.
	 */
	readonly after?: number;
	/** The stored message seen for this post before the post was answered. */
	readonly storedId?: string;
	/** Its chat was cleared or its root deleted: it leaves once answered. */
	readonly forgotten?: boolean;
}

/** The fields of a stored message the outbox matches against. */
export interface StoredMessage {
	readonly id: string;
	readonly sequence: number;
	readonly author: 'user' | 'bot';
	readonly threadId?: string;
	/** Set on a message a banner action posted; never a sent message. */
	readonly origin?: unknown;
}

export type Outbox = readonly OutboxEntry[];

export function outboxAdd(
	outbox: Outbox,
	entry: Omit<
		OutboxEntry,
		'postKey' | 'state' | 'error' | 'after' | 'storedId'
	>,
): Outbox {
	return [...outbox, { ...entry, postKey: entry.key, state: 'waiting' }];
}

/** The entry to post now: the oldest waiting one, once none is sending. */
export function outboxNext(outbox: Outbox): OutboxEntry | undefined {
	if (outbox.some((entry) => entry.state === 'sending')) return undefined;
	return outbox.find((entry) => entry.state === 'waiting');
}

function update(
	outbox: Outbox,
	key: string,
	change: (entry: OutboxEntry) => OutboxEntry | undefined,
): Outbox {
	const next: OutboxEntry[] = [];
	for (const entry of outbox) {
		if (entry.key !== key) next.push(entry);
		else {
			const changed = change(entry);
			if (changed) next.push(changed);
		}
	}
	return next;
}

/**
 * Its post begins; `after` is the highest sequence the chat knows in its
 * place, or undefined while that place's history has not loaded, in which
 * case no stored copy is matched and the row stays until answered.
 */
export function outboxStart(
	outbox: Outbox,
	key: string,
	after: number | undefined,
): Outbox {
	return update(outbox, key, (entry) => {
		const { error: _, storedId: __, after: ___, ...rest } = entry;
		return {
			...rest,
			state: 'sending',
			...(after === undefined ? {} : { after }),
		};
	});
}

/** The post was answered: its stored message takes its place. */
export function outboxSucceed(outbox: Outbox, key: string): Outbox {
	return update(outbox, key, () => undefined);
}

/**
 * The post failed. It stays, not sent, even if a stored copy was matched:
 * the match is only a likeness, and Retry under the same key cannot
 * duplicate a message that was stored after all. `postKey` replaces its
 * idempotency key when its uploads must be made again.
 */
export function outboxFail(
	outbox: Outbox,
	key: string,
	error: string,
	postKey?: string,
): Outbox {
	return update(outbox, key, (entry) => {
		if (entry.forgotten) return undefined;
		const { storedId: _, ...rest } = entry;
		return {
			...rest,
			state: 'failed',
			error,
			postKey: postKey ?? entry.postKey,
		};
	});
}

/**
 * The chat was cleared (no `threadId`) or a root deleted, at `before`: its
 * messages sent until then that wait or failed leave now, and one being
 * posted leaves once answered. Messages sent after it are kept.
 */
export function outboxForget(
	outbox: Outbox,
	threadId: string | undefined,
	before: number,
): Outbox {
	const next: OutboxEntry[] = [];
	let changed = false;
	for (const entry of outbox) {
		if (
			(threadId !== undefined && entry.threadId !== threadId) ||
			entry.sentAt > before ||
			entry.forgotten
		) {
			next.push(entry);
			continue;
		}
		changed = true;
		if (entry.state === 'sending') next.push({ ...entry, forgotten: true });
	}
	return changed ? next : outbox;
}

/** Retry: back in line, behind messages already waiting, with its key. */
export function outboxRetry(outbox: Outbox, key: string): Outbox {
	const entry = outbox.find((e) => e.key === key);
	if (entry?.state !== 'failed') return outbox;
	const { error: _, ...rest } = entry;
	return [
		...outbox.filter((e) => e.key !== key),
		{ ...rest, state: 'waiting' },
	];
}

export function outboxDiscard(outbox: Outbox, key: string): Outbox {
	return update(outbox, key, (entry) =>
		entry.state === 'failed' ? undefined : entry,
	);
}

/**
 * Notes the stored message of the entry being sent, once the chat has it:
 * the first user message above the entry's `after`, in the same place, that
 * no other entry has claimed. Returns the outbox unchanged when nothing new
 * matches.
 */
export function outboxSeen(
	outbox: Outbox,
	messages: Iterable<StoredMessage>,
): Outbox {
	const sending = outbox.find(
		(entry) =>
			entry.state === 'sending' &&
			entry.after !== undefined &&
			entry.storedId === undefined,
	);
	if (!sending) return outbox;
	const claimed = new Set(
		outbox.flatMap((entry) => (entry.storedId ? [entry.storedId] : [])),
	);
	let match: StoredMessage | undefined;
	for (const message of messages)
		if (
			message.author === 'user' &&
			message.origin === undefined &&
			(message.threadId ?? undefined) === sending.threadId &&
			message.sequence > (sending.after ?? Infinity) &&
			!claimed.has(message.id) &&
			(!match || message.sequence < match.sequence)
		)
			match = message;
	if (!match) return outbox;
	const storedId = match.id;
	return update(outbox, sending.key, (entry) => ({ ...entry, storedId }));
}

/** The entries a place shows: those not yet seen stored, in order sent. */
export function outboxShown(
	outbox: Outbox,
	threadId: string | undefined,
): readonly OutboxEntry[] {
	return outbox.filter(
		(entry) =>
			entry.threadId === threadId &&
			entry.storedId === undefined &&
			!entry.forgotten,
	);
}

/** The highest sequence among messages, counting each root's replies. */
export function highestSequence(
	messages: Iterable<
		StoredMessage & {
			readonly thread?: { readonly lastReplySequence: number | null };
		}
	>,
	floor = 0,
): number {
	let most = floor;
	for (const message of messages)
		most = Math.max(
			most,
			message.sequence,
			message.thread?.lastReplySequence ?? 0,
		);
	return most;
}

/** A refusal that a sign-in would fix. */
export function needsSignIn(error: string | undefined): boolean {
	return error !== undefined && /not signed in|no model chosen/i.test(error);
}
