import {
	Banner,
	Body,
	Button,
	CardPart,
	EmptyState,
	Form,
	formatWhen,
	isImeComposing,
	MenuButton,
	Placeholder,
	Row,
	Status,
	STATUSES,
	type StatusName,
} from '@terminay/design-system';
import type {
	BotProfile,
	BotTrigger,
	BotTriggerFiring,
	BotUpcomingFiring,
} from '@terminay/protocol';
import { ChevronDown, History, Play, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SessionsTrigger } from './BotSessionsPanel';
import {
	BotTriggerEditor,
	SOURCE_DESCRIPTIONS,
	sourceIcon,
} from './BotTriggerEditor';
import { shortAge } from './botsModel';
import { useLiveReads } from './liveReads';
import {
	attentionOf,
	describeCondition,
	FIRING_OUTCOME_LABELS,
	lastFirings,
	MAX_TRIGGERS,
	SOURCE_GROUPS,
	sortedTriggers,
	statusOf,
	TRIGGER_KIND_LABELS,
	type TriggerKind,
	type TriggerStatusTone,
	UPCOMING_DAYS,
} from './triggersModel';
import { useNow } from './useNow';
import { refusalText, type ServerBots } from './useServerBots';

const MISSED_POLICY: Readonly<Record<string, string>> = {
	skip: 'skipped',
	once: 'runs once',
	replay: 'replays each',
	'recover-available': 'recovering',
	'ignore-gap': 'gap ignored',
};

/** The shared word for each state a trigger reports; the state follows it as detail. */
const TRIGGER_WORD: Readonly<Record<string, StatusName>> = {
	Disabled: 'stopped',
	Unsupported: 'needs-you',
	Blocked: 'needs-you',
	Problem: 'needs-you',
	Retrying: 'working',
	Checking: 'working',
};

/**
 * A trigger's status, as one of the eight shared words (rule 39). A state the
 * word alone would lose follows it: "Idle, waiting", "Working, retrying",
 * "Queued, 2 missed". A trigger that is turned off reads as a bot that is.
 */
function TriggerMark({
	label,
	tone,
}: Readonly<{ label: string; tone: TriggerStatusTone }>) {
	const shared = (Object.keys(STATUSES) as StatusName[]).find(
		(name) => STATUSES[name] === label,
	);
	if (shared) return <Status status={shared} />;
	if (label === 'Disabled')
		return <Status status="stopped" detail="turned off" />;
	// Missed firings wait their turn; anything else that is well is idle until it fires.
	const word =
		TRIGGER_WORD[label] ?? (tone === 'work' ? 'queued' : ('idle' as const));
	return <Status status={word} detail={label.toLowerCase()} />;
}

export function BotTriggersPanel({
	server,
	bot,
	onShowSessions,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	/** Open the bot's Sessions tab filtered to this trigger. */
	onShowSessions: (trigger: SessionsTrigger) => void;
}>) {
	const now = useNow(60000);
	const [triggers, setTriggers] = useState<readonly BotTrigger[]>();
	const [firings, setFirings] = useState<readonly BotTriggerFiring[]>([]);
	const [upcoming, setUpcoming] = useState<readonly BotUpcomingFiring[]>([]);
	const [error, setError] = useState<string>();
	const [editing, setEditing] = useState<BotTrigger | 'new'>();
	const [newKind, setNewKind] = useState<TriggerKind>();
	// Closing hides an editor with unsaved edits, so reopening the same trigger,
	// or New trigger again, returns to the draft. One without them is dropped,
	// so it next opens on the trigger as it is then.
	const [editorHidden, setEditorHidden] = useState(false);
	const unsaved = useRef(false);
	const closeEditor = useCallback(() => {
		if (unsaved.current) setEditorHidden(true);
		else setEditing(undefined);
	}, []);
	const [confirmDelete, setConfirmDelete] = useState<string>();
	// A narrow page shows triggers as cards, at most one of them open.
	const [openCard, setOpenCard] = useState<string>();
	const [allUpcoming, setAllUpcoming] = useState(false);
	// The three lists are one read, shown together.
	const read = useCallback(() => {
		const from = Date.now();
		return Promise.all([
			server.client.triggers(bot.id),
			server.client.triggerFirings(bot.id),
			server.client.upcomingTriggers(
				bot.id,
				from,
				from + UPCOMING_DAYS * 86400000,
				{ limit: 200 },
			),
		]);
	}, [server.client, bot.id]);
	// The server's revision moves on every change to any of its bots, many
	// times a second while one streams: those re-read at most once a second,
	// one read at a time, and an older read never replaces a newer one
	// (ADR-0209). What the user does here reads at once.
	const reread = useLiveReads(
		read,
		([list, history, next]) => {
			setTriggers(sortedTriggers(list.triggers));
			setFirings(history);
			setUpcoming(next.firings);
			setError(undefined);
		},
		(cause: unknown) => setError(refusalText(cause)),
		server.revision,
	);
	const act = (work: Promise<unknown>) => {
		setError(undefined);
		void work.then(reread).catch((e) => setError(refusalText(e)));
	};
	const last = useMemo(() => lastFirings(firings), [firings]);
	const edit = (trigger: BotTrigger | 'new', kind?: TriggerKind) => {
		setEditing(trigger);
		setNewKind(kind);
		setEditorHidden(false);
	};
	const full = (triggers?.length ?? 0) >= MAX_TRIGGERS;
	const hasList = (triggers?.length ?? 0) > 0;
	const showEditor = editing !== undefined && !editorHidden;
	const nextFor = useMemo(() => {
		const map = new Map<string, number>();
		for (const f of upcoming)
			if (!map.has(f.triggerId) || f.at < map.get(f.triggerId)!)
				map.set(f.triggerId, f.at);
		return map;
	}, [upcoming]);
	useEffect(() => {
		if (!showEditor) return;
		const onKey = (event: KeyboardEvent) => {
			if (
				event.key === 'Escape' &&
				!event.defaultPrevented &&
				!isImeComposing(event)
			)
				closeEditor();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [showEditor, closeEditor]);
	if (server.sourcesSupported === false)
		return (
			<Body>
				<Banner
					title="Triggers need a newer Terminay Server"
					detail="Update this Terminay Server to configure container source triggers."
				/>
			</Body>
		);
	return (
		<div className="bots-trigroot">
			<Body>
				<div className="bots-trig" data-terminay-bot-panel="triggers">
					<div className="bots-trig__head">
						<h3 className="tds-sec">Triggers</h3>
						<Button
							kind="primary"
							icon={Plus}
							off={full}
							onClick={() => edit('new')}
							data-terminay-bot-trigger-new="true"
						>
							New trigger
						</Button>
					</div>
					{bot.enabled === false ? (
						<Banner
							title="Bot disabled"
							detail="Sources and automatic wake-ups are paused."
							action={{
								label: 'Enable bot',
								onPress: () => act(server.client.enableBot(bot.id, true)),
							}}
						/>
					) : null}
					{error ? <Banner role="alert" title={error} /> : null}
					{triggers === undefined ? (
						<Form card label="Triggers">
							<Placeholder rows={3} two waitingFor="Loading triggers" />
						</Form>
					) : !hasList ? (
						<Form card label="No triggers yet">
							<div data-terminay-bot-trigger-empty="true">
								<EmptyState
									text={`No triggers yet. Pick what to watch and ${bot.name} gets a prompt, with the event attached, each time it fires.`}
								/>
								{Object.values(SOURCE_GROUPS)
									.flat()
									.map((kind) => (
										<Row
											key={kind}
											mark={sourceIcon(kind)}
											title={TRIGGER_KIND_LABELS[kind]}
											detail={SOURCE_DESCRIPTIONS[kind]}
											end="next"
											onPress={() => edit('new', kind)}
											pressData={{ 'data-terminay-bot-trigger-start': kind }}
										/>
									))}
							</div>
						</Form>
					) : (
						<Form card label="Triggers">
							{upcoming.length ? (
								<CardPart
									label="Coming up"
									className="bots-trignext"
									data={{ 'data-terminay-bot-upcoming-strip': 'true' }}
								>
									<ol data-all={allUpcoming}>
										{upcoming.slice(0, 5).map((f) => (
											<li key={`${f.triggerId}:${f.at}`}>
												<span className="bots-trignext__at">
													{formatWhen(f.at, { now })}
												</span>{' '}
												<span className="bots-trignext__name">
													{f.triggerName}
												</span>
											</li>
										))}
									</ol>
									{upcoming.length > 1 ? (
										<Button
											kind="quiet"
											className="bots-trignext__more"
											aria-expanded={allUpcoming}
											onClick={() => setAllUpcoming((all) => !all)}
										>
											{allUpcoming ? 'Show less' : 'Show all'}
										</Button>
									) : null}
								</CardPart>
							) : null}
							<CardPart
								className="bots-triglist"
								data={{ 'data-terminay-bot-trigger-list': 'true' }}
							>
								<table className="bots-trigtable" aria-label="Trigger list">
									<thead>
										<tr>
											<th scope="col">Trigger</th>
											<th scope="col">Status</th>
											<th scope="col" className="bots-trigtable__opt">
												Last checked
											</th>
											<th scope="col">Last fired</th>
											<th scope="col" className="bots-trigtable__opt">
												Next
											</th>
											<th scope="col">
												<span className="bots-sr">Enabled</span>
											</th>
											<th scope="col">
												<span className="bots-sr">Actions</span>
											</th>
										</tr>
									</thead>
									<tbody>
										{triggers.map((t) => {
											const fired = last.get(t.id);
											const health = t.health;
											const status = statusOf(t, bot.enabled !== false);
											const next = nextFor.get(t.id) ?? health?.nextCheck;
											const paused =
												!!t.blocker && (t.onNeedsHuman ?? 'pause') === 'pause';
											const attention = attentionOf(t, status);
											const open = openCard === t.id;
											const selected =
												showEditor && editing !== 'new' && editing?.id === t.id;
											return (
												<tr
													key={t.id}
													className="bots-trigrow"
													data-selected={selected ? '' : undefined}
													data-off={t.enabled ? undefined : ''}
													data-open={open ? '' : undefined}
													data-terminay-bot-trigger={t.id}
													onClick={(event) => {
														if (
															(event.target as HTMLElement).closest(
																'button,a,input,[role="switch"]',
															)
														)
															return;
														edit(t);
													}}
												>
													<td className="bots-trigrow__main">
														<div className="bots-trigrow__cell">
															<span
																className="bots-trigrow__icon"
																aria-hidden="true"
															>
																{sourceIcon(t.condition.kind)}
															</span>
															<span className="bots-trigrow__text">
																<button
																	type="button"
																	className="bots-trigrow__name"
																	aria-label={`Edit ${t.name}`}
																	aria-current={selected ? 'true' : undefined}
																	onClick={() => edit(t)}
																	data-terminay-bot-trigger-edit={t.id}
																>
																	{t.name}
																</button>
																<span
																	className="bots-trigrow__desc"
																	data-terminay-bot-trigger-part="summary"
																>
																	<span className="bots-trigrow__kind">
																		{TRIGGER_KIND_LABELS[t.condition.kind]} ·{' '}
																	</span>
																	{describeCondition(t.condition)}
																	{next && !paused && t.enabled ? (
																		<span className="bots-trigrow__brief">
																			{' '}
																			· Next {formatWhen(next, { now })}
																		</span>
																	) : null}
																</span>
																{attention ? (
																	<span
																		className="bots-trigrow__attention"
																		data-terminay-bot-trigger-attention={t.id}
																	>
																		<TriggerMark {...attention} />
																	</span>
																) : null}
																{t.blocker ? (
																	<span
																		className="bots-trigrow__problem"
																		data-terminay-bot-trigger-part="problem"
																		data-terminay-bot-trigger-needs-you={t.id}
																	>
																		<span>
																			Needs you: {t.blocker.reason} What to do:{' '}
																			{t.blocker.action}
																		</span>
																		<Button
																			kind="quiet"
																			data-terminay-bot-trigger-resume={t.id}
																			onClick={() =>
																				act(
																					server.client.resumeTrigger(
																						bot.id,
																						t.id,
																					),
																				)
																			}
																		>
																			Resume
																		</Button>
																	</span>
																) : null}
																{health?.error || health?.gap ? (
																	<span
																		className="bots-trigrow__problem"
																		data-terminay-bot-trigger-part="problem"
																	>
																		<span>{health.error ?? health.gap}</span>
																		{health.error && t.enabled ? (
																			<Button
																				kind="quiet"
																				onClick={() =>
																					act(
																						server.client.retrySource(
																							bot.id,
																							t.id,
																						),
																					)
																				}
																			>
																				Retry
																			</Button>
																		) : null}
																	</span>
																) : null}
															</span>
														</div>
													</td>
													<td
														className="bots-trigrow__state"
														data-terminay-bot-trigger-part="state"
													>
														<span
															className="bots-trigrow__status"
															data-terminay-bot-trigger-status={status.tone}
														>
															<TriggerMark {...status} />
														</span>
														{t.missedCount > 0 ? (
															<span
																className="bots-trigrow__missed"
																data-terminay-bot-trigger-missed={t.missedCount}
															>
																<span>
																	{t.missedCount} missed ·{' '}
																	{MISSED_POLICY[t.recovery ?? 'skip'] ??
																		t.recovery}
																</span>
																<Button
																	kind="quiet"
																	onClick={() =>
																		act(
																			server.client.dismissMissedTriggers(
																				bot.id,
																				t.id,
																			),
																		)
																	}
																>
																	Dismiss
																</Button>
															</span>
														) : null}
													</td>
													<td
														className="bots-trigtable__opt bots-trigrow__when"
														data-none={health?.lastAttempt ? undefined : ''}
														data-terminay-bot-trigger-part="checked"
														data-label="Last checked"
													>
														{health?.lastAttempt
															? shortAge(health.lastAttempt, now)
															: '—'}
													</td>
													<td
														className="bots-trigrow__when"
														data-terminay-bot-trigger-part="fired"
														data-label="Last fired"
													>
														{fired ? (
															<>
																{FIRING_OUTCOME_LABELS[fired.outcome]}
																<span className="bots-trigrow__ago">
																	{' '}
																	· {shortAge(fired.firedAt, now)}
																</span>
																{fired.reason ? (
																	<span
																		className="bots-trigrow__reason"
																		data-terminay-bot-trigger-part="reason"
																	>
																		{fired.reason}
																	</span>
																) : null}
															</>
														) : (
															<span className="bots-trigrow__ago">Never</span>
														)}
													</td>
													<td
														className="bots-trigtable__opt bots-trigrow__when"
														data-none={paused || next ? undefined : ''}
														data-terminay-bot-trigger-part="next"
														data-label="Next"
													>
														{paused
															? 'Paused'
															: next
																? formatWhen(next, { now })
																: '—'}
													</td>
													<td className="bots-trigrow__switch">
														<button
															type="button"
															role="switch"
															aria-checked={t.enabled}
															aria-label={`${t.enabled ? 'Disable' : 'Enable'} ${t.name}`}
															className="bots-trigswitch"
															disabled={!!t.unsupported}
															onClick={() =>
																act(
																	server.client.enableTrigger(
																		bot.id,
																		t.id,
																		!t.enabled,
																	),
																)
															}
														>
															<span className="tds-switch" />
														</button>
														<button
															type="button"
															className="bots-trigrow__more"
															aria-label={`Details of ${t.name}`}
															aria-expanded={open}
															title="Details"
															onClick={() => {
																setOpenCard(open ? undefined : t.id);
																setConfirmDelete(undefined);
															}}
															data-terminay-bot-trigger-details={t.id}
														>
															<ChevronDown size={16} aria-hidden="true" />
														</button>
													</td>
													<td
														className="bots-trigrow__actions"
														data-terminay-bot-trigger-part="actions"
													>
														<span className="bots-trigrow__buttons">
															{confirmDelete === t.id ? (
																<>
																	<Button
																		kind="danger"
																		onClick={() => {
																			setConfirmDelete(undefined);
																			if (
																				editing !== 'new' &&
																				editing?.id === t.id
																			)
																				setEditing(undefined);
																			act(
																				server.client.deleteTrigger(
																					bot.id,
																					t.id,
																				),
																			);
																		}}
																	>
																		Delete
																	</Button>
																	<Button
																		autoFocus
																		aria-label="Cancel delete"
																		onClick={() => setConfirmDelete(undefined)}
																	>
																		Cancel
																	</Button>
																</>
															) : (
																<>
																	<Button
																		icon={Play}
																		off={
																			bot.enabled === false || !!t.unsupported
																		}
																		onClick={() =>
																			act(
																				server.client.runTrigger(bot.id, t.id),
																			)
																		}
																		data-terminay-bot-trigger-run={t.id}
																	>
																		Run now
																	</Button>
																	<span className="bots-trigrow__words">
																	<Button
																		icon={History}
																		aria-label={`Sessions for ${t.name}`}
																		title="Sessions"
																		onClick={() =>
																			onShowSessions({ id: t.id, name: t.name })
																		}
																		data-terminay-bot-trigger-sessions={t.id}
																	>
																		Sessions
																	</Button>
																	<Button
																		kind="danger"
																		icon={Trash2}
																		aria-label={`Delete ${t.name}`}
																		title="Delete"
																		onClick={() => setConfirmDelete(t.id)}
																	>
																		Delete
																	</Button>
																	</span>
																	<span className="bots-trigrow__menu">
																		<MenuButton
																			icon="more"
																			label={`More for ${t.name}`}
																			items={[
																				{
																					id: 'sessions',
																					label: 'Sessions',
																					icon: History,
																					onSelect: () =>
																						onShowSessions({
																							id: t.id,
																							name: t.name,
																						}),
																					data: {
																						'data-terminay-bot-trigger-more': 'sessions',
																					},
																				},
																				{
																					id: 'delete',
																					label: 'Delete…',
																					icon: Trash2,
																					danger: true,
																					onSelect: () => setConfirmDelete(t.id),
																					data: {
																						'data-terminay-bot-trigger-more': 'delete',
																					},
																				},
																			]}
																		/>
																	</span>
																</>
															)}
														</span>
													</td>
												</tr>
											);
										})}
									</tbody>
								</table>
							</CardPart>
							<CardPart
								className="bots-trig__count"
								data={{ 'data-terminay-bot-trigger-count': 'true' }}
								help={`${triggers.length} of ${MAX_TRIGGERS} triggers. Each watches files, services or command results in this bot’s container.`}
							/>
						</Form>
					)}
				</div>
			</Body>
			{editing ? (
				<div
					className="bots-trigsheet"
					hidden={editorHidden}
					data-terminay-bot-trigger-sheet="true"
					onMouseDown={(event) => {
						if (event.target === event.currentTarget) closeEditor();
					}}
				>
					<div className="bots-trigsheet__panel">
						<BotTriggerEditor
							key={editing === 'new' ? `new:${newKind ?? ''}` : editing.id}
							server={server}
							bot={bot}
							initialKind={editing === 'new' ? newKind : undefined}
							trigger={
								editing === 'new'
									? undefined
									: (triggers?.find((t) => t.id === editing.id) ?? editing)
							}
							onClose={closeEditor}
							unsaved={unsaved}
							onShowSessions={onShowSessions}
							onSaved={() => {
								setEditing(undefined);
								reread();
							}}
							onResumed={reread}
						/>
					</div>
				</div>
			) : null}
		</div>
	);
}
