/** A message composer: text, files by button, drop and paste, and an
 * idempotent send. Chat's main stream and each thread panel have their own.
 * Empty and unfocused it folds to one line with no controls; focusing it
 * opens it. */

import type { BotMessagesClient } from '@terminay/client-core';
import { Button, formatSize, IconButton } from '@terminay/design-system';
import {
	BOT_MESSAGE_UPLOAD_LIMITS,
	type BotMessage,
	type BotProfile,
	findBotMentions,
} from '@terminay/protocol';
import { FileText, X } from 'lucide-react';
import {
	type ClipboardEvent,
	type DragEvent,
	type KeyboardEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { BotAvatar } from './BotAvatar';
import {
	acceptChatFiles,
	BOT_CHAT_ANIMATION_BYTES,
	type ChatSendAttempt,
	chatFileKind,
	chatImageAsks,
	chatImageChoice,
	chatSendAttempt,
} from './botsModel';
import { resizedImageName, resizeImage } from './imageResize';
import {
	insertMention,
	type MentionQuery,
	mentionBefore,
	mentionMatches,
	mentionPieces,
	mentionQuery,
} from './mentionPicker';
import { useFitTextarea } from './useFitTextarea';
import { refusalText } from './useServerBots';

interface PendingFile {
	readonly key: string;
	readonly file: File;
	readonly kind: 'image' | 'file';
	/** Display name sent with the upload; pasted files get a generated one. */
	readonly name: string;
	/** Thumbnail object URL, for images only. */
	readonly url: string | undefined;
	/** An answered large image shows the size that will be sent. */
	readonly showsSize?: boolean;
	/** An image over 2 MiB that the user has not answered for yet. */
	readonly asks?: {
		readonly originalRefusal?: string;
		readonly notes: readonly string[];
		readonly resizing?: boolean;
		readonly error?: string;
	};
}

function PendingFileText({ item }: Readonly<{ item: PendingFile }>) {
	return (
		<span className="bots-composer__file-text">
			<span className="bots-composer__file-name" title={item.name}>
				{item.name}
			</span>
			<span className="bots-composer__file-size">
				{formatSize(item.file.size)}
			</span>
		</span>
	);
}

/** What to do with an image over 2 MiB; it is answered before it is sent. */
function LargeImageChoice({
	item,
	asks,
	sending,
	onResize,
	onOriginal,
}: Readonly<{
	item: PendingFile;
	asks: NonNullable<PendingFile['asks']>;
	sending: boolean;
	onResize: () => void;
	onOriginal: () => void;
}>) {
	const busy = sending || asks.resizing === true;
	const notes = asks.originalRefusal
		? [asks.originalRefusal, ...asks.notes]
		: asks.notes;
	return (
		<fieldset
			className="bots-composer__choice"
			aria-label={`${item.name} is over 2 MiB`}
		>
			<PendingFileText item={item} />
			<p className="bots-composer__choice-question" role="status">
				{asks.resizing
					? 'Resizing…'
					: 'This image is over 2 MiB. What should be sent?'}
			</p>
			<div className="bots-composer__choice-actions">
				<button
					type="button"
					className="bots-btn bots-btn--sm bots-btn--primary"
					disabled={sending}
					// Not `disabled` while resizing: that would drop the focus.
					aria-disabled={asks.resizing || undefined}
					data-terminay-bot-image-resize="true"
					onClick={onResize}
				>
					Resize to fit
				</button>
				<button
					type="button"
					className="bots-btn bots-btn--sm"
					disabled={busy || asks.originalRefusal !== undefined}
					data-terminay-bot-image-original="true"
					onClick={onOriginal}
				>
					Upload original
				</button>
			</div>
			{asks.error ? (
				<p className="bots-composer__choice-error" role="alert">
					{asks.error}
				</p>
			) : null}
			{notes.map((note) => (
				<p key={note} className="bots-composer__choice-note">
					{note}
				</p>
			))}
		</fieldset>
	);
}

export type BotPostResult = Readonly<{
	message: BotMessage;
	sessionId?: string;
	error?: string;
}>;

export function BotComposer({
	client,
	botId,
	draft,
	onDraftChange,
	clearSentDraft,
	threadId,
	label,
	placeholder,
	inputRef,
	actions,
	onPosted,
	onSignIn,
	mentionBots,
}: Readonly<{
	client: BotMessagesClient;
	botId: string;
	draft: string;
	onDraftChange: (value: string) => void;
	/** Clears the draft if it still reads `sent`, against the owner's current
	 * state; for a composer that can unmount before its post completes. */
	clearSentDraft?: (sent: string) => void;
	/** Post replies into this thread; absent for the main stream. */
	threadId?: string;
	label: string;
	placeholder: string;
	/** The textarea, for callers that move focus or the caret into it. */
	inputRef?: (element: HTMLTextAreaElement | null) => void;
	/** Extra controls beside the attach button. */
	actions?: ReactNode;
	/** A post was accepted; `result.error` is a start failure, if any. */
	onPosted: (result: BotPostResult) => void;
	onSignIn: () => void;
	/** The server's bots, for the `@` picker; absent until they load. */
	mentionBots?: readonly BotProfile[];
}>) {
	const [sending, setSending] = useState(false),
		[error, setError] = useState<string>();
	// Files waiting to be sent. Each keeps the upload token it was given, so a
	// retry of the same attempt does not upload or post it twice.
	const [pending, setPending] = useState<readonly PendingFile[]>([]),
		[attachError, setAttachError] = useState<string>(),
		[dragging, setDragging] = useState(false),
		// Focus is somewhere in the composer.
		[focused, setFocused] = useState(false);
	const picker = useRef<HTMLInputElement>(null),
		form = useRef<HTMLFormElement>(null),
		mounted = useRef(false),
		pendingRef = useRef(pending),
		attempt = useRef<ChatSendAttempt | undefined>(undefined),
		tokens = useRef(new Map<string, string>()),
		pasted = useRef(0),
		draftRef = useRef(draft);
	pendingRef.current = pending;
	draftRef.current = draft;
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			for (const item of pendingRef.current)
				if (item.url) URL.revokeObjectURL(item.url);
		};
	}, []);
	const fit = useFitTextarea(draft),
		area = useRef<HTMLTextAreaElement | null>(null),
		mirror = useRef<HTMLDivElement>(null),
		textareaRef = useCallback(
			(element: HTMLTextAreaElement | null) => {
				area.current = element;
				fit(element);
				inputRef?.(element);
			},
			[fit, inputRef],
		);
	// The `@` picker: where the caret is, which row is active, and an `@`
	// whose picker Escape closed (it stays closed until another `@`).
	const [caret, setCaret] = useState<number | undefined>(undefined),
		[active, setActive] = useState(0),
		[dismissed, setDismissed] = useState<number | undefined>(undefined),
		nextCaret = useRef<number | undefined>(undefined),
		listId = useId();
	const spans = useMemo(
		() => (mentionBots ? findBotMentions(draft, mentionBots, botId) : []),
		[draft, mentionBots, botId],
	);
	const typing: MentionQuery | undefined =
		mentionBots && caret !== undefined && focused
			? mentionQuery(draft, caret)
			: undefined;
	const matches =
		typing && typing.start !== dismissed
			? mentionMatches(mentionBots ?? [], typing.query, botId)
			: [];
	const picking = typing !== undefined && matches.length > 0;
	const activeIndex = Math.min(active, Math.max(matches.length - 1, 0));
	const syncCaret = () => {
		const element = area.current;
		if (!element) return;
		setCaret(
			element.selectionStart === element.selectionEnd
				? element.selectionStart
				: undefined,
		);
	};
	// A picked mention or a removed one puts the caret where it belongs once
	// the new draft is in the textarea.
	useLayoutEffect(() => {
		const element = area.current,
			at = nextCaret.current;
		if (!element || at === undefined || element.value !== draft) return;
		nextCaret.current = undefined;
		element.setSelectionRange(at, at);
		setCaret(at);
	}, [draft]);
	// The highlight layer scrolls with the text it draws behind.
	useLayoutEffect(() => {
		if (mirror.current && area.current)
			mirror.current.scrollTop = area.current.scrollTop;
	});
	const pick = (bot: Pick<BotProfile, 'name'>) => {
		if (!typing || caret === undefined) return;
		const next = insertMention(draft, typing, caret, bot.name);
		nextCaret.current = next.caret;
		setActive(0);
		onDraftChange(next.text);
	};
	// Files are classified by their first bytes, as the server does, so a
	// thumbnail is shown only for content the server will store as an image.
	const addFiles = async (files: readonly File[]) => {
		if (!files.length) return;
		const offered = await Promise.all(
			files.map(async (file) => {
				const head = new Uint8Array(
					await file.slice(0, BOT_CHAT_ANIMATION_BYTES).arrayBuffer(),
				);
				return { file, size: file.size, kind: chatFileKind(head), head };
			}),
		).catch(() => {
			if (mounted.current)
				setAttachError(
					'The selected files could not be read. Try attaching them again.',
				);
			return undefined;
		});
		if (!mounted.current || !offered) return;
		const { accepted, refusal } = acceptChatFiles(
			pendingRef.current.length,
			offered,
		);
		setAttachError(refusal);
		if (!accepted.length) return;
		const added = accepted.map(({ file, kind, size, head }) => ({
			key: crypto.randomUUID(),
			file,
			kind,
			name:
				file.name && file.name !== 'image.png'
					? file.name
					: kind === 'image'
						? `pasted-${++pasted.current}.${file.type.split('/')[1] || 'png'}`
						: `pasted-${++pasted.current}`,
			url: kind === 'image' ? URL.createObjectURL(file) : undefined,
			...(chatImageAsks({ kind, size })
				? { asks: chatImageChoice(size, head) }
				: {}),
		}));
		pendingRef.current = [...pendingRef.current, ...added];
		setPending((current) => [...current, ...added]);
	};
	const removeFile = (key: string) => {
		const gone = pendingRef.current.find((item) => item.key === key);
		if (gone?.url) URL.revokeObjectURL(gone.url);
		const keep = (items: readonly PendingFile[]) =>
			items.filter((item) => item.key !== key);
		pendingRef.current = keep(pendingRef.current);
		setPending(keep);
		tokens.current.delete(key);
		setAttachError(undefined);
	};
	/** Replaces one pending file; false once it has been removed. */
	const updateFile = (
		key: string,
		update: (item: PendingFile) => PendingFile,
	): boolean => {
		if (!pendingRef.current.some((item) => item.key === key)) return false;
		const apply = (items: readonly PendingFile[]) =>
			items.map((item) => (item.key === key ? update(item) : item));
		pendingRef.current = apply(pendingRef.current);
		setPending(apply);
		return true;
	};
	const answered = (item: PendingFile): PendingFile => {
		const { asks: _, ...rest } = item;
		return { ...rest, showsSize: true };
	};
	/** This item's choice is about to go. If the keyboard is on it, focus moves
	 * to the next unanswered image, or to the textarea when none is left. */
	const keepFocus = (key: string) => {
		const cards = [
			...(form.current?.querySelectorAll<HTMLElement>(
				'[data-terminay-bot-pending-asks]',
			) ?? []),
		];
		const index = pendingRef.current
			.filter((item) => item.asks)
			.findIndex((item) => item.key === key);
		const focused = document.activeElement;
		if (!focused?.matches(':focus-visible') || !cards[index]?.contains(focused))
			return;
		const next = cards[index + 1] ?? cards[index - 1];
		(next ?? form.current)
			?.querySelector<HTMLElement>(
				next ? '[data-terminay-bot-image-resize]' : 'textarea',
			)
			?.focus();
	};
	const resizeFile = async (item: PendingFile) => {
		if (!item.asks || item.asks.resizing) return;
		const setAsks = (change: { resizing?: boolean; error?: string }) =>
			updateFile(item.key, (current) =>
				current.asks
					? {
							...current,
							asks: {
								...current.asks,
								resizing: undefined,
								error: undefined,
								...change,
							},
						}
					: current,
			);
		setAsks({ resizing: true });
		let resized: File;
		try {
			const blob = await resizeImage(
				item.file,
				BOT_MESSAGE_UPLOAD_LIMITS.imageBytes,
			);
			const name = resizedImageName(item.name, blob.type);
			resized = new File([blob], name, { type: blob.type });
		} catch {
			if (mounted.current)
				setAsks({ error: 'This image could not be resized.' });
			return;
		}
		// Removed, or the composer closed, while it was resizing.
		if (!mounted.current) return;
		keepFocus(item.key);
		const url = URL.createObjectURL(resized);
		const kept = updateFile(item.key, (current) => ({
			...answered(current),
			file: resized,
			name: resized.name,
			url,
		}));
		URL.revokeObjectURL(kept && item.url ? item.url : url);
	};
	const clearFiles = (sent: readonly PendingFile[]) => {
		const keys = new Set(sent.map((item) => item.key));
		for (const item of sent) {
			if (item.url) URL.revokeObjectURL(item.url);
			tokens.current.delete(item.key);
		}
		setPending((current) => current.filter((item) => !keys.has(item.key)));
	};
	const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
		const files = [...event.clipboardData.files];
		if (!files.length) return;
		// A screenshot paste carries no text; text alongside a file still pastes.
		if (!event.clipboardData.types.includes('text/plain'))
			event.preventDefault();
		void addFiles(files);
	};
	const hasFiles = (event: DragEvent) =>
		[...event.dataTransfer.types].includes('Files');
	const send = async () => {
		const images = pendingRef.current;
		if (sending || (!draft.trim() && !images.length)) return;
		if (images.some((image) => image.asks)) return;
		// The thread is fixed when the send starts: a post already under way
		// lands in its own thread even if the panel moves on.
		const text = draft,
			thread = threadId;
		// The same text and images reuse the previous attempt's key, so a post
		// whose response was lost is replayed, not duplicated.
		const current = chatSendAttempt(
			attempt.current,
			JSON.stringify([text, images.map((image) => image.key), thread ?? null]),
			() => crypto.randomUUID(),
		);
		attempt.current = current;
		setSending(true);
		setError(undefined);
		setAttachError(undefined);
		try {
			const uploads: string[] = [];
			for (const image of images) {
				let token = tokens.current.get(image.key);
				if (!token) {
					const bytes = new Uint8Array(await image.file.arrayBuffer());
					token = (await client.upload(botId, image.name, bytes)).token;
					tokens.current.set(image.key, token);
				}
				uploads.push(token);
			}
			const result = await client.post(
				botId,
				text,
				current.key,
				uploads,
				thread,
			);
			attempt.current = undefined;
			if (clearSentDraft) clearSentDraft(text);
			else if (mounted.current && draftRef.current === text) onDraftChange('');
			onPosted(result);
			if (!mounted.current) return;
			clearFiles(images);
			// A start failure shows as the message's warning with Retry and
			// Dismiss; only a missing sign-in also needs the composer's link.
			if (
				result.error &&
				(result.message.dispatch?.state !== 'failed' ||
					/not signed in/.test(result.error))
			)
				setError(result.error);
		} catch (cause) {
			const message = refusalText(cause);
			// Staged uploads expire or vanish on restart: upload again next time.
			if (/no longer available/i.test(message)) {
				for (const image of images) tokens.current.delete(image.key);
				attempt.current = undefined;
			}
			if (mounted.current) setError(message);
		} finally {
			if (mounted.current) setSending(false);
		}
	};
	const asking = pending.some((item) => item.asks);
	// Nothing to show and nobody using it: one line, no controls.
	const folded =
		!focused &&
		!draft &&
		!pending.length &&
		!error &&
		!attachError &&
		!sending &&
		!dragging;
	const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (picking && !event.nativeEvent.isComposing) {
			const move =
				event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
			if (move) {
				event.preventDefault();
				setActive((activeIndex + move + matches.length) % matches.length);
				return;
			}
			if (
				(event.key === 'Enter' && !event.shiftKey) ||
				(event.key === 'Tab' && !event.shiftKey)
			) {
				event.preventDefault();
				pick(matches[activeIndex]!);
				return;
			}
			if (event.key === 'Escape') {
				// Closes the picker only; nothing behind it sees the key.
				event.preventDefault();
				event.stopPropagation();
				setDismissed(typing?.start);
				return;
			}
		}
		if (event.key === 'Backspace' && !event.altKey && !event.metaKey) {
			const element = event.currentTarget;
			const whole =
				element.selectionStart === element.selectionEnd
					? mentionBefore(spans, element.selectionStart)
					: undefined;
			if (whole) {
				// A mention goes as one piece, as it was put in.
				event.preventDefault();
				nextCaret.current = whole.start;
				onDraftChange(draft.slice(0, whole.start) + draft.slice(whole.end));
				return;
			}
		}
		if (
			event.key === 'Enter' &&
			!event.shiftKey &&
			!event.nativeEvent.isComposing
		) {
			event.preventDefault();
			void send();
		}
	};
	return (
		<div className="bots-composer" data-terminay-bot-composer-thread={threadId}>
			{error ? (
				<div
					className="bots-note bots-note--error"
					role="alert"
					data-terminay-bot-chat-error="true"
				>
					<span>{error}</span>
					{error.includes('sign') ? (
						<Button
							kind="quiet"
							data-terminay-bot-open-signin="true"
							onClick={onSignIn}
						>
							Open Sign-in
						</Button>
					) : null}
				</div>
			) : null}
			<form
				ref={form}
				className={dragging ? 'bots-composer--drop' : undefined}
				data-terminay-bot-composer-form="true"
				data-folded={folded ? 'true' : 'false'}
				data-picker={picking ? 'open' : undefined}
				onFocus={() => setFocused(true)}
				onBlur={(event) => {
					// Focus moving within the composer leaves it open, and so does the
					// window losing focus (a file picker, another app), which keeps
					// the textarea as the active element. Focus anywhere else in the
					// window, a frame included, folds it.
					const form = event.currentTarget;
					if (form.contains(event.relatedTarget as Node | null)) return;
					setTimeout(() => {
						if (!form.contains(document.activeElement)) setFocused(false);
					});
				}}
				onPointerDown={(event) => {
					// A press on the composer's own surface (its padding, the gap
					// between its controls) keeps the text box focused.
					const target = event.target as Element;
					if (
						target.closest(
							'textarea, input, button, a, select, [tabindex], [contenteditable="true"]',
						) === null
					)
						event.preventDefault();
				}}
				onSubmit={(event) => {
					event.preventDefault();
					void send();
				}}
				onDragOver={(event) => {
					if (!hasFiles(event)) return;
					event.preventDefault();
					event.dataTransfer.dropEffect = 'copy';
					setDragging(true);
				}}
				onDragLeave={(event) => {
					if (!event.currentTarget.contains(event.relatedTarget as Node))
						setDragging(false);
				}}
				onDrop={(event) => {
					if (!hasFiles(event)) return;
					event.preventDefault();
					setDragging(false);
					void addFiles([...event.dataTransfer.files]);
				}}
			>
				{pending.length ? (
					<ul
						className="bots-composer__images"
						aria-label="Files to send"
						data-terminay-bot-pending-images="true"
					>
						{pending.map((item) => (
							<li
								key={item.key}
								className={
									item.asks
										? 'bots-composer__image bots-composer__image--asks'
										: item.url
											? 'bots-composer__image'
											: 'bots-composer__image bots-composer__file'
								}
								data-terminay-bot-pending-kind={item.kind}
								data-terminay-bot-pending-asks={item.asks ? 'true' : undefined}
							>
								{item.url ? (
									<img src={item.url} alt={item.name} />
								) : (
									<>
										<FileText size={18} aria-hidden="true" />
										<PendingFileText item={item} />
									</>
								)}
								{item.showsSize ? (
									<span className="bots-composer__image-size">
										{formatSize(item.file.size)}
									</span>
								) : null}
								{item.asks ? (
									<LargeImageChoice
										item={item}
										asks={item.asks}
										sending={sending}
										onResize={() => void resizeFile(item)}
										onOriginal={() => {
											keepFocus(item.key);
											updateFile(item.key, answered);
										}}
									/>
								) : null}
								<button
									type="button"
									className="bots-composer__remove"
									aria-label={`Remove ${item.name}`}
									title={`Remove ${item.name}`}
									disabled={sending}
									onClick={() => removeFile(item.key)}
								>
									<X size={12} aria-hidden="true" />
								</button>
							</li>
						))}
					</ul>
				) : null}
				{attachError ? (
					<p
						className="bots-composer__refusal"
						role="status"
						data-terminay-bot-attach-error="true"
					>
						{attachError}
					</p>
				) : null}
				{picking ? (
					<div
						className="bots-mention-picker"
						role="listbox"
						id={listId}
						aria-label="Mention a bot"
						data-terminay-bot-mention-picker="true"
					>
						{matches.map((bot, index) => (
							<div
								key={bot.id}
								id={`${listId}-${index}`}
								role="option"
								// The textarea keeps focus; the active row is its active descendant.
								tabIndex={-1}
								aria-selected={index === activeIndex}
								className="bots-mention-picker__row"
								data-terminay-bot-mention-option={bot.name}
								onPointerDown={(event) => {
									// The textarea keeps focus and its caret.
									event.preventDefault();
									pick(bot);
								}}
								onPointerMove={() => setActive(index)}
							>
								<BotAvatar bot={bot} size="sm" />
								<span className="bots-mention-picker__name">{bot.name}</span>
							</div>
						))}
					</div>
				) : null}
				<div className="bots-composer__field">
					{spans.length ? (
						<div
							ref={mirror}
							className="bots-composer__mirror"
							aria-hidden="true"
						>
							{mentionPieces(draft, spans).map((piece, index) =>
								piece.mention ? (
									<mark
										// Pieces only move when the text does.
										key={`${index}:${piece.mention}`}
										className="bots-composer__mention"
									>
										{piece.text}
									</mark>
								) : (
									<span key={`${index}:text`}>{piece.text}</span>
								),
							)}
							{/* A trailing newline still takes a line, as in the textarea. */}
							{'\u200b'}
						</div>
					) : null}
					<textarea
						ref={textareaRef}
						value={draft}
						rows={1}
						aria-label={label}
						placeholder={placeholder}
						role="combobox"
						aria-autocomplete="list"
						aria-expanded={picking}
						aria-controls={picking ? listId : undefined}
						aria-activedescendant={
							picking ? `${listId}-${activeIndex}` : undefined
						}
						data-mentions={spans.length ? 'true' : undefined}
						onChange={(event) => {
							onDraftChange(event.target.value);
							setActive(0);
							const at = event.target.selectionStart;
							setCaret(at);
							// A new `@` opens the picker again.
							if (
								dismissed !== undefined &&
								mentionQuery(event.target.value, at)?.start !== dismissed
							)
								setDismissed(undefined);
						}}
						onSelect={syncCaret}
						onScroll={(event) => {
							if (mirror.current)
								mirror.current.scrollTop = event.currentTarget.scrollTop;
						}}
						onKeyDown={keyDown}
						onPaste={onPaste}
						data-terminay-bot-composer="true"
					/>
				</div>
				<input
					ref={picker}
					type="file"
					hidden
					multiple
					data-terminay-bot-attach-input="true"
					onChange={(event) => {
						void addFiles([...(event.target.files ?? [])]);
						event.target.value = '';
					}}
				/>
				<div className="bots-composer__controls" inert={folded}>
					<div className="bots-composer__row">
						<div className="bots-composer__actions">
							<IconButton
								icon="attach"
								label="Attach files"
								aria-disabled={sending || undefined}
								data-terminay-bot-attach="true"
								onClick={() => {
									if (!sending) picker.current?.click();
								}}
							/>
							{actions}
						</div>
						<Button
							type="submit"
							kind="primary"
							off={sending || asking || (!draft.trim() && !pending.length)}
							data-terminay-bot-send="true"
						>
							{sending ? 'Posting…' : threadId ? 'Reply' : 'Send'}
						</Button>
					</div>
				</div>
			</form>
		</div>
	);
}
