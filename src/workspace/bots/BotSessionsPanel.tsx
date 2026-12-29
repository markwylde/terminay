/**
 * A bot's sessions: filter, search, and read any of them, with Stop on a
 * running execution. Completed executions remain diagnostic records.
 */

import {
	Actions,
	Banner,
	Button,
	CardPart,
	Choice,
	Code,
	EmptyState,
	Form,
	formatDuration,
	formatWhen,
	PageHeader,
	Placeholder,
	Row,
	Search,
	Section,
	STATUSES,
	StatusDot,
	type StatusName,
	usePageWide,
} from '@terminay/design-system';
import type {
	BotProfile,
	BotSessionState,
	BotSessionSummary,
} from '@terminay/protocol';
import { Square } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BotPaneSeparator } from './BotPaneSeparator';
import { PermissionPrompt } from './BotPermissionPrompt';
import { BotTranscript } from './BotTranscript';
import {
	backgroundWaitView,
	FAILURE_KIND_LABELS,
	newerCopy,
	OUTCOME_LABELS,
	SESSION_ORIGIN_CHIPS,
	SESSION_ORIGIN_FILTER_LABELS,
	SESSION_STATUS,
	type SessionOriginFilter,
	sessionOriginLabel,
	sessionTitle,
	shortAge,
	startupSummary,
} from './botsModel';
import {
	appendPage,
	mergeHead,
	readSessionPage,
	SESSION_PAGE_SIZE,
	SESSION_READ_MAX,
	type SessionPageFilter,
} from './sessionPages';
import { foldTranscript } from './transcriptModel';
import {
	type BotPlaceInside,
	botPaneStyle,
	useBotPaneRow,
	useBotPaneWidth,
} from './useBotPaneWidth';
import { useBotSession } from './useBotSession';
import { useNow } from './useNow';
import { refusalText, type ServerBots } from './useServerBots';

type OriginFilter = SessionOriginFilter;
/** The trigger a Sessions list is filtered to, named as it was when chosen. */
export type SessionsTrigger = Readonly<{ id: string; name: string }>;
/** Each request has its own identity, even when its session ID repeats. */
export type SessionOpenRequest = Readonly<{ id: string }>;
type OutcomeFilter = 'all' | BotSessionState;

/**
 * How often, at most, live updates re-read the list. A streaming session
 * changes the bot several times a second; re-reading the whole list and
 * redrawing it each time is what made it too slow to scroll on a phone.
 */
const LIVE_READ_MS = 1_000;

type ListFilters = Readonly<{
	origin: OriginFilter;
	outcome: OutcomeFilter;
	query: string;
	triggerId: string | undefined;
	opened: string | undefined;
}>;

const ORIGIN_LABELS = SESSION_ORIGIN_FILTER_LABELS;
const OUTCOMES: readonly OutcomeFilter[] = [
	'all',
	'running',
	'needs-you',
	'queued',
	'suspended',
	'completed',
	'stopped',
	'timed-out',
	'failed',
	'interrupted',
];
const ORIGIN_OPTIONS = (Object.keys(ORIGIN_LABELS) as OriginFilter[]).map(
	(value) => ({ value, label: ORIGIN_LABELS[value] }),
);
const OUTCOME_OPTIONS = OUTCOMES.map((value) => ({
	value,
	// The same words the rows show, so a choice reads as what it finds.
	label: value === 'all' ? 'Any outcome' : statusWords(SESSION_STATUS[value]),
}));

/** A session's status word, with the finer state where the word would lose it. */
function statusWords(
	status: Readonly<{ status: StatusName; detail?: string }>,
): string {
	return status.detail
		? `${STATUSES[status.status]}, ${status.detail}`
		: STATUSES[status.status];
}

/**
 * One row of the list. Rows take only what they show, so a re-read that
 * changed nothing about a row does not draw it again.
 */
const SessionRow = memo(function SessionRow({
	id,
	state,
	title,
	detail,
	selected,
	onOpen,
}: Readonly<{
	id: string;
	state: BotSessionState;
	title: string;
	detail: string;
	selected: boolean;
	onOpen: (id: string) => void;
}>) {
	return (
		<Row
			mark={<StatusDot status={SESSION_STATUS[state].status} />}
			title={title}
			detail={detail}
			selected={selected}
			onPress={() => onOpen(id)}
			data-terminay-bot-session-row={id}
			data-terminay-bot-session-state={state}
		/>
	);
});

function BackgroundWait({ record }: { record: BotSessionSummary }) {
	const view = backgroundWaitView(record);
	if (!view) return null;
	return (
		<CardPart
			label={view.headline}
			help={view.facts.join(' ')}
			data={{
				'data-terminay-bot-session-background': view.waiting
					? 'waiting'
					: 'over',
			}}
		>
			{view.items.length ? (
				<ul className="bots-held__items">
					{view.items.map((item) => (
						<li key={item.key}>
							<span className="bots-faint">{item.kind}</span>{' '}
							<span className="bots-mono">{item.text}</span>
						</li>
					))}
				</ul>
			) : null}
		</CardPart>
	);
}

export function BotSessionsPanel({
	server,
	bot,
	onOpenInChat,
	onOpenTriggers,
	openRequest,
	onOpenRequestHandled,
	trigger,
	onClearTrigger,
	onOpenMessage,
	onInside,
}: Readonly<{
	/**
	 * Told what is open in place of the list while the page shows one level at
	 * a time, so the bot's header can offer the way back to the list (rule 12).
	 */
	onInside?: (inside: BotPlaceInside | undefined) => void;
	openRequest?: SessionOpenRequest;
	onOpenRequestHandled: (request: SessionOpenRequest) => void;
	/** Show a message of the bot's chat, such as the one a remember session read. */
	onOpenMessage?: (messageId: string) => void;
	onOpenTriggers?: () => void;
	trigger?: SessionsTrigger;
	onClearTrigger?: () => void;
	server: ServerBots;
	bot: BotProfile;
	onOpenInChat: (sessionId: string) => void;
}>) {
	const now = useNow();
	const wide = usePageWide();
	const row = useBotPaneRow();
	const listPane = useBotPaneWidth('botList', row);
	// Under 600px the list and a session are one at a time (rule 10): the
	// session shows once one is asked for, and the back link returns.
	const [reading, setReading] = useState(false);
	const [origin, setOrigin] = useState<OriginFilter>('all');
	const [outcome, setOutcome] = useState<OutcomeFilter>('all');
	const [search, setSearch] = useState('');
	const [query, setQuery] = useState('');
	const [list, setList] = useState<readonly BotSessionSummary[]>();
	// Where the next page starts; null once the last is loaded.
	const [cursor, setCursor] = useState<string | null>(null);
	const loaded = useRef<{
		list: readonly BotSessionSummary[];
		cursor: string | null;
	}>({ list: [], cursor: null });
	loaded.current = { list: list ?? [], cursor };
	// Bumped by every read that starts the list over; a further page asked
	// for before it is dropped.
	const generation = useRef(0);
	const [loadingMore, setLoadingMore] = useState(false);
	const moreInFlight = useRef(false);
	// The session the user chose, and the one shown while none is chosen:
	// that stays shown while it is listed, even when it ends and moves down.
	const [selected, setSelected] = useState<string>();
	const [shown, setShown] = useState<string>();
	// A session opened by request stays listed even when it is a remember
	// session and the origin filter is not Remember.
	const [opened, setOpened] = useState<SessionOpenRequest>();
	useEffect(() => {
		if (openRequest === undefined) return;
		setSelected(openRequest.id);
		setOpened(openRequest);
		setReading(true);
		onOpenRequestHandled(openRequest);
	}, [openRequest, onOpenRequestHandled]);
	// Applying a trigger filter selects the newest of that trigger's sessions.
	const triggerId = trigger?.id;
	useEffect(() => {
		if (triggerId !== undefined) {
			setSelected(undefined);
			setShown(undefined);
			setReading(false);
		}
	}, [triggerId]);
	const [error, setError] = useState<string>();

	useEffect(() => {
		const timer = setTimeout(() => setQuery(search.trim()), 250);
		return () => clearTimeout(timer);
	}, [search]);

	// Start a read as soon as a request arrives. Retaining the request as
	// the include state keeps its identity stable when the parent clears it.
	const include = openRequest ?? opened;
	const filters: ListFilters = useMemo(
		() => ({ origin, outcome, query, triggerId, opened: include?.id }),
		[origin, outcome, query, triggerId, include],
	);
	const latestFilters = useRef(filters);
	latestFilters.current = filters;
	// Only the newest read started may answer, so a slow read for an older
	// filter never replaces a newer one. A live update while a read is out
	// waits for it, then reads once, at most once a second: starting another
	// read would throw the slow one's answer away and could starve the list.
	const client = server.client;
	const botId = bot.id;
	const reads = useRef<{
		sequence: number;
		startedAt: number;
		inFlight: boolean;
		dirty: boolean;
		trailing?: ReturnType<typeof setTimeout>;
	}>({
		sequence: 0,
		startedAt: Number.NEGATIVE_INFINITY,
		inFlight: false,
		dirty: false,
	});
	const pagesSupported = server.sessionPagesSupported === true;
	const read = useCallback(
		function read(filters: ListFilters, live = false) {
			const state = reads.current;
			clearTimeout(state.trailing);
			state.trailing = undefined;
			state.dirty = false;
			state.inFlight = true;
			state.sequence += 1;
			state.startedAt = Date.now();
			const sequence = state.sequence;
			const settled = () => {
				state.inFlight = false;
				if (!state.dirty) return;
				state.dirty = false;
				const wait = state.startedAt + LIVE_READ_MS - Date.now();
				state.trailing = setTimeout(
					() => read(latestFilters.current, true),
					Math.max(0, wait),
				);
			};
			// A live re-read reads again the rows already loaded, up to a bound;
			// rows below that stay as they were read.
			const held = loaded.current;
			const limit = live
				? Math.min(
						Math.max(held.list.length, SESSION_PAGE_SIZE),
						SESSION_READ_MAX,
					)
				: SESSION_PAGE_SIZE;
			if (!live) generation.current += 1;
			const started = generation.current;
			readSessionPage(client, pagesSupported, botId, pageFilter(filters), {
				limit,
			})
				.then((page) => {
					if (sequence !== reads.current.sequence) return;
					const keepTail =
						live &&
						started === generation.current &&
						loaded.current.list.length > limit;
					const next = keepTail
						? mergeHead(loaded.current.list, page.sessions, limit)
						: [...page.sessions];
					setCursor(keepTail ? loaded.current.cursor : page.cursor);
					setList(next);
					setShown((held) =>
						held !== undefined && next.some((s) => s.id === held)
							? held
							: next[0]?.id,
					);
					setError(undefined);
					settled();
				})
				.catch((cause: unknown) => {
					if (sequence !== reads.current.sequence) return;
					setError(refusalText(cause));
					settled();
				});
		},
		[client, botId, pagesSupported],
	);
	useEffect(
		() => () => {
			clearTimeout(reads.current.trailing);
			reads.current.sequence += 1;
			generation.current += 1;
		},
		[],
	);
	// The next page, as the end of the loaded rows comes into view.
	const loadMore = useCallback(() => {
		const after = loaded.current.cursor;
		if (after === null || moreInFlight.current) return;
		moreInFlight.current = true;
		setLoadingMore(true);
		const started = generation.current;
		readSessionPage(
			client,
			pagesSupported,
			botId,
			pageFilter(latestFilters.current),
			{ limit: SESSION_PAGE_SIZE, cursor: after },
		)
			.then((page) => {
				if (started !== generation.current) return;
				setList((current) => appendPage(current ?? [], page.sessions));
				setCursor(page.cursor);
			})
			.catch((cause: unknown) => {
				if (started === generation.current) setError(refusalText(cause));
			})
			.finally(() => {
				moreInFlight.current = false;
				setLoadingMore(false);
			});
	}, [client, botId, pagesSupported]);
	const rowsPane = useRef<HTMLDivElement>(null);
	const sentinel = useRef<HTMLDivElement>(null);
	const listLength = list?.length ?? 0;
	// Rebuilt after every page, so a view still showing the end asks again.
	useEffect(() => {
		const target = sentinel.current;
		if (!target || cursor === null || loadingMore) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) loadMore();
			},
			{ root: rowsPane.current, rootMargin: '0px 0px 100% 0px' },
		);
		observer.observe(target);
		return () => observer.disconnect();
	}, [cursor, loadingMore, listLength, loadMore]);
	const recent = server.sessions.get(bot.id);
	const latestRecent = useRef(recent);
	latestRecent.current = recent;
	const seenRecent = useRef(recent);
	// Read at once for a session request, filter, search, trigger or bot
	// change. That read also covers any live update that came with it.
	useEffect(() => {
		seenRecent.current = latestRecent.current;
		read(filters);
	}, [read, filters]);
	// The projection's recent sessions move on every change to this bot,
	// several times a second while one streams. Those re-read the list at most
	// once a second: at once after a quiet second, otherwise once that second
	// is up, so the last change always shows.
	useEffect(() => {
		if (seenRecent.current === recent) return;
		seenRecent.current = recent;
		const state = reads.current;
		if (state.inFlight) {
			state.dirty = true;
			return;
		}
		const wait = state.startedAt + LIVE_READ_MS - Date.now();
		if (wait <= 0) read(latestFilters.current, true);
		else
			state.trailing ??= setTimeout(
				() => read(latestFilters.current, true),
				wait,
			);
	}, [recent, read]);

	const selectedId = openRequest?.id ?? selected;
	const record =
		selectedId !== undefined
			? list?.find((s) => s.id === selectedId)
			: (list?.find((s) => s.id === shown) ?? list?.[0]);
	// The bot's own copy of a session moves with every update, while the list
	// is re-read at most once a second; the session being read follows the
	// newer of the two.
	const detailRecord =
		record === undefined
			? undefined
			: newerCopy(
					recent?.find((s) => s.id === record.id),
					record,
				);
	const rows = useMemo(
		() =>
			list?.map((s) => ({
				id: s.id,
				state: s.state,
				title: sessionTitle(s),
				detail: `${statusWords(SESSION_STATUS[s.state])} · ${SESSION_ORIGIN_CHIPS[s.origin.kind]} · ${
					s.durationMs > 0 ? `${formatDuration(s.durationMs)} · ` : ''
				}${shortAge(s.startedAt, now)}`,
			})),
		[list, now],
	);
	const openRow = useCallback((id: string) => {
		setSelected(id);
		setReading(true);
	}, []);
	const detailRequested = openRequest !== undefined || reading;
	const showDetail = wide || (detailRequested && record !== undefined);
	const insideTitle =
		!wide && detailRequested && detailRecord !== undefined
			? sessionTitle(detailRecord)
			: undefined;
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
			data-terminay-bot-panel="sessions"
			data-terminay-bot-panes={wide ? 'both' : showDetail ? 'detail' : 'list'}
			ref={row.rowRef}
			style={botPaneStyle({ botList: listPane })}
		>
			<div className="bots-slist" hidden={!wide && showDetail}>
				<div className="bots-stool">
					<Search
						label="Search sessions"
						value={search}
						onChange={setSearch}
						// Counted once every match is loaded.
						count={cursor === null ? list?.length : undefined}
						data={{ 'data-terminay-bot-sessions-search': 'true' }}
					/>
					<div className="bots-sfilters">
						<Choice
							label="Origin"
							value={origin}
							options={ORIGIN_OPTIONS}
							onChange={(next) => {
								setOpened(undefined);
								setOrigin(next as OriginFilter);
							}}
							data={{ 'data-terminay-bot-sessions-origin': 'true' }}
						/>
						<Choice
							label="Outcome"
							value={outcome}
							options={OUTCOME_OPTIONS}
							onChange={(next) => setOutcome(next as OutcomeFilter)}
							data={{ 'data-terminay-bot-sessions-outcome': 'true' }}
						/>
					</div>
					{trigger ? (
						<Row
							title={`Trigger: ${trigger.name}`}
							data-terminay-bot-sessions-trigger={trigger.id}
							action={
								<Button
									kind="quiet"
									aria-label={`Show sessions from every trigger, not only ${trigger.name}`}
									onClick={onClearTrigger}
									data-terminay-bot-sessions-trigger-clear="true"
								>
									Clear
								</Button>
							}
						/>
					) : null}
				</div>
				<div className="bots-slist__rows tds-pane" ref={rowsPane}>
					{error ? <Banner role="alert" title={error} /> : null}
					{list === undefined ? (
						<Placeholder rows={4} two mark waitingFor="Loading sessions" />
					) : rows === undefined || rows.length === 0 ? (
						origin === 'all' &&
						outcome === 'all' &&
						query === '' &&
						!trigger ? (
							<EmptyState text="No sessions yet. A session starts when you chat with the bot or one of its triggers runs." />
						) : (
							<EmptyState
								text="No sessions match."
								action={{
									label: 'Show all sessions',
									kind: 'outlined',
									onPress: () => {
										setOrigin('all');
										setOutcome('all');
										setSearch('');
										setQuery('');
										if (trigger) onClearTrigger?.();
									},
								}}
							/>
						)
					) : (
						<>
							{rows.map((row) => (
								<SessionRow
									key={row.id}
									{...row}
									selected={row.id === record?.id}
									onOpen={openRow}
								/>
							))}
							{cursor === null ? null : (
								<div
									ref={sentinel}
									data-terminay-bot-sessions-more={
										loadingMore ? 'loading' : 'waiting'
									}
								>
									{loadingMore ? (
										<Placeholder
											rows={2}
											two
											mark
											waitingFor="Loading older sessions"
										/>
									) : null}
								</div>
							)}
						</>
					)}
				</div>
			</div>
			{wide ? <BotPaneSeparator pane="botList" width={listPane} /> : null}
			<div className="bots-sdetail tds-body tds-pane" hidden={!showDetail}>
				{!showDetail ? null : detailRecord === undefined ? (
					<EmptyState text="Choose a session to read it." />
				) : (
					<SessionDetail
						key={detailRecord.id}
						server={server}
						bot={bot}
						record={detailRecord}
						onOpenInChat={onOpenInChat}
						onOpenTriggers={onOpenTriggers}
						onOpenMessage={onOpenMessage}
						onSelect={(id) => {
							// The failed session may be outside the current filter.
							setOrigin('all');
							setOutcome('all');
							setSearch('');
							setOpened({ id });
							setSelected(id);
							setReading(true);
						}}
					/>
				)}
			</div>
		</div>
	);
}

/** What the server is asked for: every filter, and remember sessions only
 * under the Remember origin filter or when opened by request. */
function pageFilter(filters: ListFilters): SessionPageFilter {
	const { origin, outcome, query, triggerId, opened } = filters;
	return {
		...(origin === 'all' ? {} : { origin }),
		...(outcome === 'all' ? {} : { state: outcome }),
		...(query === '' ? {} : { search: query }),
		...(triggerId === undefined ? {} : { triggerId }),
		...(origin === 'remember'
			? {}
			: { hideRemember: true, ...(opened ? { include: opened } : {}) }),
	};
}

/**
 * The sessions a list shows: remember sessions only under the Remember
 * origin filter, or the one session opened by request.
 */
export function listedSessions(
	sessions: readonly BotSessionSummary[],
	origin: OriginFilter,
	opened?: string,
): BotSessionSummary[] {
	if (origin === 'remember') return [...sessions];
	return sessions.filter(
		(s) => s.origin.kind !== 'remember' || s.id === opened,
	);
}

/** What a remember session recorded, as its detail says it. */
export function rememberOutcome(
	record: BotSessionSummary,
): Readonly<{ line?: string; text: string }> {
	const marker = record.remember;
	if (record.state === 'queued' || record.state === 'running')
		return { text: 'Still reading the message.' };
	if (!marker) return { text: 'Nothing recorded.' };
	if (marker.preexisting)
		return {
			line: marker.line,
			text: 'Nothing recorded. The index already had this line.',
		};
	if (marker.step === 'dropped')
		return {
			line: marker.line,
			text: 'Not recorded. The line could not be written to the memory index.',
		};
	if (marker.step === 'marked')
		return { line: marker.line, text: 'Adding this line to the index.' };
	return { line: marker.line, text: 'Recorded in the memory index.' };
}

function SessionDetail({
	server,
	bot,
	record,
	onOpenInChat,
	onOpenTriggers,
	onOpenMessage,
	onSelect,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	record: BotSessionSummary;
	onOpenInChat: (sessionId: string) => void;
	onOpenTriggers?: () => void;
	onOpenMessage?: (messageId: string) => void;
	onSelect: (sessionId: string) => void;
}>) {
	const { session, error: readError } = useBotSession(server, bot.id, record);
	const items = useMemo(
		() => foldTranscript(session?.updates ?? []),
		[session],
	);
	const [error, setError] = useState<string>();
	const running = record.state === 'running' || record.state === 'needs-you';

	const act = (work: Promise<unknown>, then?: () => void) => {
		setError(undefined);
		work
			.then(() => {
				server.refreshBot(bot.id);
				then?.();
			})
			.catch((cause: unknown) => setError(refusalText(cause)));
	};
	const origin = sessionOriginLabel(record.origin);
	const summary = startupSummary(record);
	const wide = usePageWide();
	const actions = (
		<>
			{running ? (
				<Button
					kind="danger"
					icon={Square}
					onClick={() => act(server.client.control(bot.id, record.id, 'stop'))}
					data-terminay-bot-session-stop="true"
				>
					Stop
				</Button>
			) : null}
			<Button onClick={() => onOpenInChat(record.id)}>Back to messages</Button>
		</>
	);
	return (
		<div data-terminay-bot-session={record.id}>
			{/* Under 600px the bot's header names the session beside its back link. */}
			{wide ? (
				<PageHeader title={sessionTitle(record)} actions={actions} />
			) : (
				<Actions>{actions}</Actions>
			)}
			{error ? <Banner role="alert" title={error} /> : null}
			{record.state === 'interrupted' ? (
				<Banner
					title="The server restarted during this session"
					detail={`Its execution commands were ended and its transcript is kept up to the last saved update.${
						(session ?? record).recoveryMayHaveLostUpdates
							? ' Some of the latest updates may be missing.'
							: ''
					}`}
				/>
			) : null}
			{record.state === 'suspended' ? (
				<Banner
					title="Paused so other work could run"
					detail="The next message resumes it."
				/>
			) : null}
			<Section title="Session">
				<Form card label="Session">
					<Row
						mark={<StatusDot status={SESSION_STATUS[record.state].status} />}
						title={statusWords(SESSION_STATUS[record.state])}
						detail={`${origin} · ${formatWhen(record.startedAt)} · ${formatDuration(record.durationMs)}`}
						wrap
					/>
					{record.reason ? (
						<Row title={`Reason: ${record.reason}`} wrap />
					) : null}
					<div data-terminay-bot-session-meta="true">
						<Row title="Trigger" value={origin} />
						<Row
							title="Agent"
							value={
								server.agents.find((a) => a.id === record.snapshot.agentId)
									?.displayName ?? record.snapshot.agentId
							}
						/>
						<Row title="Model" value={record.snapshot.modelId ?? 'Default'} />
						<Row title="Duration" value={formatDuration(record.durationMs)} />
						<Row
							title="Session"
							value={
								<span className="bots-mono" title={record.id}>
									{record.id.slice(0, 12)}
								</span>
							}
						/>
					</div>
					{/* A remember session has no shell or desktop to outlive it. */}
					{record.origin.kind === 'remember' ? null : (
						<CardPart
							data={{ 'data-terminay-bot-session-lifetime': 'true' }}
							help="Stop ends this execution and its commands, except a command that detached into a session of its own with setsid. Desktop apps stay open, including unsaved workbooks. Stopping the bot container ends desktop apps and detached commands."
						/>
					)}
				</Form>
			</Section>
			{record.permission ? (
				<PermissionPrompt
					permission={record.permission}
					onDecide={(optionId) =>
						act(
							server.client.decide(
								bot.id,
								record.id,
								record.permission!.id,
								optionId,
							),
						)
					}
				/>
			) : null}
			{backgroundWaitView(record) ? (
				<Section title="Background work">
					<Form card label="Background work">
						<BackgroundWait record={record} />
					</Form>
				</Section>
			) : null}
			{summary ? (
				<Section title="Startup">
					<Form card label="Startup">
						<CardPart
							label={summary}
							data={{
								'data-terminay-bot-session-attempts': String(
									record.attempts?.length ?? 0,
								),
							}}
						>
							<ol className="bots-attempts">
								{(record.attempts ?? []).map((a, index) => (
									<li key={`${a.at}-${index}`}>
										<span className="bots-faint">
											Attempt {index + 1} · {formatWhen(a.at)}
										</span>{' '}
										{a.cause}
									</li>
								))}
							</ol>
						</CardPart>
					</Form>
				</Section>
			) : null}
			{record.outcome ? (
				<Section title="Outcome">
					<Form card label="Outcome">
						<CardPart
							label={`The bot judged: ${OUTCOME_LABELS[record.outcome.disposition]}.`}
							data={{
								'data-terminay-bot-session-outcome': record.outcome.disposition,
							}}
						>
							<p className="bots-sdetail__p">{record.outcome.reason}</p>
							{record.outcome.action ? (
								<p className="bots-sdetail__p">
									<strong>What to do:</strong> {record.outcome.action}
								</p>
							) : null}
						</CardPart>
					</Form>
				</Section>
			) : null}
			{record.origin.kind === 'check-in' ? (
				<Section title="Check-in">
					<Form card label="Check-in">
						<Row
							title={`Checked on a session that had been running for ${record.origin.runningMinutes} minutes.`}
							wrap
							data-terminay-bot-session-check-in={
								record.origin.watchedSessionId
							}
							action={
								<Button
									onClick={() =>
										record.origin.kind === 'check-in' &&
										onSelect(record.origin.watchedSessionId)
									}
									data-terminay-bot-check-in-session={
										record.origin.watchedSessionId
									}
								>
									Open watched session
								</Button>
							}
						/>
					</Form>
				</Section>
			) : null}
			{record.origin.kind === 'remember' ? (
				<RememberOutcome
					record={record}
					messageId={record.origin.messageId}
					onOpenMessage={onOpenMessage}
				/>
			) : null}
			{record.origin.kind === 'failure' ? (
				<Section title="Failures">
					<Form card label="Failures">
						<div data-terminay-bot-session-failures="true">
							{record.origin.failures.map((f) => (
								<Row
									key={`${f.kind}-${f.sessionId ?? f.firingId ?? f.triggerId}-${f.at}`}
									className="bots-failure"
									mark={<StatusDot status="failed" />}
									title={`${FAILURE_KIND_LABELS[f.kind]}${
										f.triggerName ? ` · ${f.triggerName}` : ''
									} · ${formatWhen(f.at)}`}
									detail={f.reason}
									wrap
									action={
										<>
											{f.sessionId ? (
												<Button
													onClick={() => onSelect(f.sessionId!)}
													data-terminay-bot-failure-session={f.sessionId}
												>
													Open session
												</Button>
											) : null}
											{f.triggerId && onOpenTriggers ? (
												<Button
													onClick={onOpenTriggers}
													data-terminay-bot-failure-trigger={f.triggerId}
												>
													Open triggers
												</Button>
											) : null}
										</>
									}
								/>
							))}
							{record.origin.overflow > 0 ? (
								<CardPart
									help={`${record.origin.overflow} more failures were counted but not listed.`}
								/>
							) : null}
						</div>
					</Form>
				</Section>
			) : null}
			<Section title="Transcript">
				<Form card label="Transcript">
					{readError ? <Banner role="alert" title={readError} /> : null}
					{session === undefined ? (
						<Placeholder rows={3} waitingFor="Loading transcript" />
					) : items.length === 0 ? (
						<EmptyState text="No messages." />
					) : (
						<CardPart className="bots-sdetail__tx">
							<BotTranscript
								transport={server.transport}
								items={items}
								bot={bot}
								active={
									session.state === 'running' || session.state === 'needs-you'
								}
							/>
						</CardPart>
					)}
				</Form>
			</Section>
			<Section title="Diagnostics">
				<Form card label="Diagnostics">
					<details className="bots-runner" data-terminay-bot-runner="true">
						<summary>Runner output</summary>
						<Code>
							{session === undefined
								? 'Loading.'
								: session.runnerOutput.length === 0
									? 'No output.'
									: session.runnerOutput}
						</Code>
					</details>
				</Form>
			</Section>
		</div>
	);
}

function RememberOutcome({
	record,
	messageId,
	onOpenMessage,
}: Readonly<{
	record: BotSessionSummary;
	messageId: string;
	onOpenMessage?: (messageId: string) => void;
}>) {
	const outcome = rememberOutcome(record);
	const marker = record.remember;
	const state =
		marker === undefined || marker.preexisting || marker.step === 'marked'
			? 'nothing'
			: marker.step === 'dropped'
				? 'dropped'
				: 'recorded';
	return (
		<Section title="Remembered">
			<Form card label="Remembered">
				<CardPart
					label={outcome.text}
					data={{ 'data-terminay-bot-session-remember': state }}
				>
					{outcome.line ? (
						<p
							className="bots-mono bots-remember__line"
							data-terminay-bot-session-remember-line="true"
						>
							{outcome.line}
						</p>
					) : null}
					{onOpenMessage ? (
						<div className="bots-sdetail__acts">
							<Button
								onClick={() => onOpenMessage(messageId)}
								data-terminay-bot-remember-message={messageId}
							>
								Open message
							</Button>
						</div>
					) : null}
				</CardPart>
			</Form>
		</Section>
	);
}
