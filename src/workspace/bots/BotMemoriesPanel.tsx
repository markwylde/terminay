/**
 * A bot's memories: the Markdown files in its home's `memories` directory.
 * Works whether the container runs or not; a memory the bot writes appears
 * without reloading, because the tab watches the directory while it is open.
 * The memory index, `MEMORY.md`, is its own row above them: it can be read
 * and edited, never pinned or deleted (ADR-0152).
 */

import {
	Actions,
	Banner,
	Button,
	EmptyState,
	Field,
	Form,
	formatSize,
	Icon,
	PageHeader,
	Placeholder,
	Row,
	Search,
	Section,
	usePageWide,
} from '@terminay/design-system';
import {
	BOT_MEMORY_EXISTS,
	BOT_MEMORY_INDEX,
	BOT_MEMORY_INDEX_LIMITS,
	type BotMemory,
	type BotMemoryIndex,
	type BotProfile,
} from '@terminay/protocol';
import { BookMarked, Pin, PinOff, Plus } from 'lucide-react';
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { undoableRemovals } from '../../shared/undoableRemovals';
import { UndoToast, useHeldRemovals } from '../../shared/useUndoableRemovals';
import { BotPaneSeparator } from './BotPaneSeparator';
import { shortAge } from './botsModel';
import { useLiveReads } from './liveReads';
import {
	type BotPlaceInside,
	botPaneStyle,
	useBotPaneRow,
	useBotPaneWidth,
} from './useBotPaneWidth';
import { useNow } from './useNow';
import { refusalText, type ServerBots } from './useServerBots';

/**
 * Whether a refused create was refused because the name is in use, looking
 * through the causes a client wraps the protocol error in.
 */
function nameInUse(cause: unknown): boolean {
	for (let at = cause, depth = 0; depth < 4; depth++) {
		if (typeof at !== 'object' || at === null) return false;
		if (
			'code' in at &&
			at.code === 'conflict' &&
			'details' in at &&
			typeof at.details === 'object' &&
			at.details !== null &&
			'reason' in at.details &&
			at.details.reason === BOT_MEMORY_EXISTS
		)
			return true;
		at = 'cause' in at ? at.cause : undefined;
	}
	return false;
}

export const PINNED_CONTEXT_BYTES = 16 * 1024;

/** A file name for a new memory's title. */
export function memoryFileName(title: string): string {
	const slug = title
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 60);
	return `${slug.length > 0 ? slug : 'memory'}.md`;
}

/** What reaches a session from an index past the load limit. */
export const MEMORY_INDEX_LIMIT_WARNING = `Only the first ${BOT_MEMORY_INDEX_LIMITS.lines} lines, up to ${BOT_MEMORY_INDEX_LIMITS.bytes / 1024} KB, reach a session.`;

/** The index row's size line: its line count and size. */
export function memoryIndexSize(index: BotMemoryIndex): string {
	const lines = index.linesCapped
		? `More than ${index.lines.toLocaleString('en-US')} lines`
		: `${index.lines} line${index.lines === 1 ? '' : 's'}`;
	return `${lines} · ${formatSize(index.bytes)}`;
}

/** The list that offers Undo for one bot's memories. */
const memoryUndoScope = (serverId: string, botId: string) =>
	`bot-memories:${serverId}:${botId}`;

export function BotMemoriesPanel({
	server,
	bot,
	selectIndex,
	onInside,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	/**
	 * Told what is open in place of the list while the page shows one level at
	 * a time, so the bot's header can offer the way back to the list (rule 12).
	 */
	onInside?: (inside: BotPlaceInside | undefined) => void;
	/** Changes each time something asks for the index to be selected. */
	selectIndex?: number;
}>) {
	const now = useNow();
	const wide = usePageWide();
	const row = useBotPaneRow();
	const listPane = useBotPaneWidth('botList', row);
	const [search, setSearch] = useState('');
	const [loaded, setMemories] = useState<readonly BotMemory[]>();
	// A deleted memory leaves the list at once; its file is removed when the
	// Undo toast has gone (rule 32).
	const undoScope = memoryUndoScope(server.serverId, bot.id);
	const removals = useHeldRemovals(undoScope);
	const memories = useMemo(
		() => loaded?.filter((memory) => !removals.held.has(memory.path)),
		[loaded, removals.held],
	);
	const [index, setIndex] = useState<BotMemoryIndex | null>();
	// Names a new memory cannot take that the tab knows of: every loaded
	// memory and any held by an Undo toast, whose file is still there. A
	// search narrows the list, so the server's exclusive create is the
	// authority; this only answers at once and guards a server without it.
	const taken = useMemo(
		() =>
			new Set([
				...(loaded ?? []).map((memory) => memory.path),
				...removals.held,
			]),
		[loaded, removals.held],
	);
	const [selected, setSelected] = useState<string>();
	const [creating, setCreating] = useState(false);
	// Under 600px the list and a memory are one at a time (rule 10): the memory
	// shows once one is asked for, and the back link returns.
	const [reading, setReading] = useState(false);
	// Activating a Remembered row asks for the index.
	useEffect(() => {
		if (selectIndex === undefined) return;
		setCreating(false);
		setSelected(BOT_MEMORY_INDEX);
		setReading(true);
	}, [selectIndex]);
	const [error, setError] = useState<string>();
	const { client } = server;

	// Watch the directory while the tab is open, so the bot's own writes show.
	useEffect(() => {
		let stop: (() => Promise<void>) | undefined;
		let live = true;
		client
			.watchMemories(bot.id)
			.then((unwatch) => {
				if (live) stop = unwatch;
				else void unwatch().catch(() => {});
			})
			.catch(() => {});
		return () => {
			live = false;
			void stop?.().catch(() => {});
		};
	}, [client, bot.id]);

	// The search is read once typing settles.
	const [query, setQuery] = useState('');
	useEffect(() => {
		const timer = setTimeout(() => setQuery(search.trim()), 150);
		return () => clearTimeout(timer);
	}, [search]);
	// The bot's profile is replaced on each change to the bot, several times a
	// second while it streams; only a change to what is pinned reads again.
	const pinned = bot.pinnedMemories.join('\0');
	const read = useCallback(
		() => client.memories(bot.id, query),
		[client, bot.id, query, pinned],
	);
	// The server's revision moves on every change to any of its bots, many
	// times a second while one streams: those re-read at most once a second,
	// and never cancel the read that is out (ADR-0209).
	const reread = useLiveReads(
		read,
		(list) => {
			setMemories(list.memories);
			setIndex(list.index);
			setError(undefined);
		},
		(cause: unknown) => setError(refusalText(cause)),
		server.revision,
	);

	const pinnedCount = bot.pinnedMemories.length;
	const current: (BotMemory & { index?: true }) | undefined =
		selected === BOT_MEMORY_INDEX
			? index
				? {
						path: BOT_MEMORY_INDEX,
						title: 'Memory index',
						modifiedAt: index.modifiedAt,
						pinned: false,
						index: true,
					}
				: undefined
			: memories?.find((m) => m.path === selected);
	const showDetail = wide || (reading && (creating || current !== undefined));
	const insideTitle =
		wide || !showDetail
			? undefined
			: creating
				? 'New memory'
				: (current?.title ?? '');
	useEffect(() => {
		onInside?.(
			insideTitle === undefined
				? undefined
				: { title: insideTitle, onBack: () => setReading(false) },
		);
	}, [onInside, insideTitle]);
	useEffect(() => () => onInside?.(undefined), [onInside]);

	return (
		<div
			className="bots-sesswrap"
			data-terminay-bot-panel="memories"
			data-terminay-bot-panes={wide ? 'both' : showDetail ? 'detail' : 'list'}
			ref={row.rowRef}
			style={botPaneStyle({ botList: listPane })}
		>
			<div className="bots-slist" hidden={!wide && showDetail}>
				<div className="bots-stool">
					<Search
						label="Search memories"
						value={search}
						onChange={setSearch}
						count={memories?.length}
					/>
					<Row
						title={`${pinnedCount} pinned`}
						detail="Pinned memories, newest first, up to 16 KiB, start every session."
						wrap
						action={
							<Button
								icon={Plus}
								onClick={() => {
									setCreating(true);
									setSelected(undefined);
									setReading(true);
								}}
								data-terminay-bot-memory-new="true"
							>
								New
							</Button>
						}
					/>
				</div>
				<div className="bots-slist__rows tds-pane">
					<UndoToast scope={undoScope} />
					{removals.failure ? (
						<Banner
							role="alert"
							title={removals.failure.title}
							detail={removals.failure.detail}
							action={{ label: 'Close', onPress: removals.clearFailure }}
						/>
					) : null}
					{error ? <Banner role="alert" title={error} /> : null}
					{index ? (
						<Row
							mark={<Icon of={BookMarked} />}
							title="Memory index"
							detail={
								<>
									<span className="bots-mono">{BOT_MEMORY_INDEX}</span>
									{' · '}
									<span data-terminay-bot-memory-index-size="true">
										{memoryIndexSize(index)}
									</span>
									{' · '}
									{shortAge(index.modifiedAt, now)}
									{index.overLimit ? (
										<span
											className="bots-srow__warn"
											data-terminay-bot-memory-index-warning="true"
										>
											{MEMORY_INDEX_LIMIT_WARNING}
										</span>
									) : null}
								</>
							}
							selected={selected === BOT_MEMORY_INDEX}
							onPress={() => {
								setCreating(false);
								setSelected(BOT_MEMORY_INDEX);
								setReading(true);
							}}
							data-terminay-bot-memory-index={
								index.overLimit ? 'over-limit' : 'true'
							}
						/>
					) : null}
					{memories === undefined ? (
						<Placeholder rows={3} two mark waitingFor="Loading memories" />
					) : memories.length === 0 ? (
						<EmptyState
							text={search ? 'No memories match.' : 'No memories yet.'}
						/>
					) : (
						memories.map((memory) => (
							<Row
								key={memory.path}
								mark={
									memory.pinned ? <Icon of={Pin} aria-label="Pinned" /> : null
								}
								title={memory.title}
								detail={
									<>
										<span className="bots-mono">{memory.path}</span>
										{` · ${memory.pinned ? 'Pinned · ' : ''}${shortAge(memory.modifiedAt, now)}`}
									</>
								}
								selected={memory.path === selected}
								onPress={() => {
									setCreating(false);
									setSelected(memory.path);
									setReading(true);
								}}
								data-terminay-bot-memory={memory.path}
							/>
						))
					)}
				</div>
			</div>
			{wide ? <BotPaneSeparator pane="botList" width={listPane} /> : null}
			<div className="bots-sdetail tds-body tds-pane" hidden={!showDetail}>
				{!showDetail ? null : creating ? (
					<MemoryEditor
						key="new"
						server={server}
						bot={bot}
						memory={undefined}
						taken={taken}
						onSaved={(path) => {
							setCreating(false);
							setSelected(path);
							reread();
						}}
						onChanged={reread}
						onDeleted={() => {
							setCreating(false);
							setReading(false);
						}}
					/>
				) : current !== undefined ? (
					<MemoryEditor
						key={current.path}
						server={server}
						bot={bot}
						memory={current}
						onSaved={reread}
						onChanged={reread}
						onDeleted={() => {
							setSelected(undefined);
							setReading(false);
						}}
					/>
				) : (
					<EmptyState text="Markdown notes in the bot’s home. The bot reads and writes them; you can too. The index lists them, one line each, and starts every session." />
				)}
			</div>
		</div>
	);
}

function MemoryHeader({
	wide,
	title,
	actions,
}: Readonly<{ wide: boolean; title: string; actions: ReactNode }>) {
	return wide ? (
		<PageHeader title={title} actions={actions} />
	) : (
		<Actions>{actions}</Actions>
	);
}

function MemoryEditor({
	server,
	bot,
	memory,
	taken,
	onSaved,
	onChanged,
	onDeleted,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	memory: (BotMemory & { index?: true }) | undefined;
	/** For a new memory: the file names already in use. */
	taken?: ReadonlySet<string>;
	onSaved: (path: string) => void;
	/** The memories changed some other way: read them again. */
	onChanged: () => void;
	onDeleted: () => void;
}>) {
	const [title, setTitle] = useState('');
	const [text, setText] = useState<string>();
	const [saved, setSaved] = useState<string>();
	const [error, setError] = useState<string>();
	const { client } = server;
	const path = memory?.path;
	const wide = usePageWide();

	// The memory this editor was last opened on. A new client for the same
	// memory, after a reconnect, must not clear a new memory being written.
	const openedOn = useRef<string | undefined>(undefined);
	useEffect(() => {
		const opening = `${server.serverId}/${bot.id}/${path ?? ''}`;
		const reopened = openedOn.current === opening;
		openedOn.current = opening;
		if (path === undefined) {
			if (!reopened) {
				setText('');
				setSaved('');
			}
			return;
		}
		let live = true;
		client
			.memory(bot.id, path)
			.then((contents) => {
				if (!live) return;
				setText((current) =>
					current === undefined || current === saved ? contents : current,
				);
				setSaved(contents);
				setError(undefined);
			})
			.catch((cause: unknown) => {
				if (live) setError(refusalText(cause));
			});
		return () => {
			live = false;
		};
		// Reload when the file changes underneath, keeping unsaved edits.
	}, [client, bot.id, path, memory?.modifiedAt]);

	const dirty = text !== undefined && text !== saved;
	const [asked, setAsked] = useState(false);
	// A new memory's file name that is already in use; nothing was written.
	const [nameTaken, setNameTaken] = useState<string>();
	const saving = useRef(false);
	const titleNow = useRef(title);
	titleNow.current = title;
	const titleRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
	const refuseName = (name: string) => {
		setNameTaken(name);
		titleRef.current?.focus();
	};
	const save = () => {
		// Only a create waits for its answer: a second press would race the
		// first for the name. A second save of a memory simply writes again.
		if (text === undefined || (path === undefined && saving.current)) return;
		if (path === undefined && title.trim().length === 0) {
			setAsked(true);
			titleRef.current?.focus();
			return;
		}
		const target = path ?? memoryFileName(title);
		setError(undefined);
		setNameTaken(undefined);
		if (path === undefined && taken?.has(target)) {
			refuseName(target);
			return;
		}
		const contents =
			path === undefined && title.trim().length > 0 && !text.startsWith('#')
				? `# ${title.trim()}\n\n${text}`
				: text;
		if (path === undefined) saving.current = true;
		client
			.writeMemory(
				bot.id,
				target,
				contents,
				path === undefined ? { create: true } : undefined,
			)
			.then(() => {
				setSaved(contents);
				// Anything typed while the save was out stays, as unsaved.
				setText((current) => (current === text ? contents : current));
				server.refreshBot(bot.id);
				onSaved(target);
			})
			.catch((cause: unknown) => {
				// The server's exclusive create found the name in use.
				if (path === undefined && nameInUse(cause)) {
					// Only while the title still names that file.
					if (memoryFileName(titleNow.current) === target) refuseName(target);
				} else setError(refusalText(cause));
			})
			.finally(() => {
				saving.current = false;
			});
	};

	const remove = () => {
		if (memory === undefined) return;
		undoableRemovals.hold({
			scope: memoryUndoScope(server.serverId, bot.id),
			key: memory.path,
			text: `${memory.title} deleted.`,
			failedTitle: `${memory.title} was not deleted`,
			commit: async () => {
				try {
					await client.deleteMemory(bot.id, memory.path);
				} catch (cause) {
					throw new Error(refusalText(cause));
				}
				server.refreshBot(bot.id);
				onChanged();
			},
		});
		onDeleted();
	};

	return (
		<div data-terminay-bot-memory-editor={path ?? 'new'}>
			{/* Under 600px the bot's header names the memory beside its back link. */}
			<MemoryHeader
				wide={wide}
				title={path === undefined ? 'New memory' : (memory?.title ?? '')}
				actions={
					<>
						<Button
							kind="primary"
							off={text === undefined || (path !== undefined && !dirty)}
							onClick={save}
							data-terminay-bot-memory-save="true"
						>
							{path === undefined ? 'Create memory' : 'Save'}
						</Button>
						{memory !== undefined && !memory.index ? (
							<Button
								icon={memory.pinned ? PinOff : Pin}
								pressed={memory.pinned}
								onClick={() =>
									client
										.pinMemory(bot.id, memory.path, !memory.pinned)
										.then(() => {
											server.refreshBot(bot.id);
											onChanged();
										})
										.catch((cause: unknown) => setError(refusalText(cause)))
								}
								data-terminay-bot-memory-pin={memory.pinned ? 'on' : 'off'}
							>
								{memory.pinned ? 'Unpin' : 'Pin'}
							</Button>
						) : null}
						{memory !== undefined && !memory.index ? (
							<Button kind="danger" onClick={remove}>
								Delete
							</Button>
						) : null}
					</>
				}
			/>
			{error ? <Banner role="alert" title={error} /> : null}
			<Section title="Memory">
				<Form card label="Memory">
					{path === undefined ? (
						<Field
							label="Title"
							inputRef={titleRef}
							value={title}
							error={
								asked && title.trim().length === 0
									? 'Give the memory a title.'
									: nameTaken !== undefined
										? `${nameTaken} already exists and was not changed. Choose another title.`
										: undefined
							}
							placeholder="Deploy notes"
							onChange={(value) => {
								setTitle(value);
								setNameTaken(undefined);
							}}
							data={{ 'data-terminay-bot-memory-title': 'true' }}
						/>
					) : null}
					{text === undefined ? (
						<Placeholder rows={3} waitingFor="Loading memory" />
					) : (
						<Field
							label="Memory text"
							value={text}
							rows={14}
							mono
							onChange={setText}
							help={
								memory?.index ? (
									<span data-terminay-bot-memory-index-note="true">
										One line per memory, and the rules the bot remembers.
										Terminay adds lines here and never changes yours.
									</span>
								) : path === undefined ? (
									'Markdown. The title becomes its first line unless the text starts with a heading.'
								) : (
									<>
										Markdown, kept in{' '}
										<span className="bots-mono">memories/{path}</span>
									</>
								)
							}
							data={{ 'data-terminay-bot-memory-text': 'true' }}
						/>
					)}
				</Form>
			</Section>
		</div>
	);
}
