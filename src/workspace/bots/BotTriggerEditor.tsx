import {
	Actions,
	Banner,
	Body,
	Button,
	CardPart,
	Choice,
	Code,
	Field,
	Form,
	formatFull,
	formatWhen,
	IconButton,
	isImeComposing,
	type Option,
	Row,
	Section,
	Status,
	SwitchRow,
	useConfirm,
} from '@terminay/design-system';
import type {
	BotNeedsHumanPolicy,
	BotProfile,
	BotRecoveryPolicy,
	BotSourceTest,
	BotTrigger,
} from '@terminay/protocol';
import {
	CalendarClock,
	Clock,
	FolderOpen,
	Globe,
	History,
	Radio,
	Repeat,
	SquareTerminal,
} from 'lucide-react';
import {
	type InputHTMLAttributes,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import type { SessionsTrigger } from './BotSessionsPanel';
import {
	describeCondition,
	emptyTriggerForm,
	formCondition,
	formFromTrigger,
	formToDraft,
	keepingThread,
	SOURCE_GROUPS,
	type SourceGroup,
	TRIGGER_KIND_LABELS,
	type TriggerForm,
	type TriggerKind,
} from './triggersModel';
import { refusalText, type ServerBots } from './useServerBots';

export const SOURCE_DESCRIPTIONS: Readonly<Record<TriggerKind, string>> = {
	files: 'When files are created, changed or deleted',
	sse: 'When a server-sent event stream emits',
	http: 'Poll a URL and compare its responses',
	command: 'Run a command and watch its output',
	cron: 'On a cron schedule',
	every: 'Every few minutes or hours',
	once: 'Once, at a date and time',
	event: 'This project event is no longer supported',
};

const SOURCE_ICONS: Readonly<Record<TriggerKind, ReactNode>> = {
	files: <FolderOpen size={14} />,
	sse: <Radio size={14} />,
	http: <Globe size={14} />,
	command: <SquareTerminal size={14} />,
	cron: <CalendarClock size={14} />,
	every: <Repeat size={14} />,
	once: <Clock size={14} />,
	event: <Clock size={14} />,
};

export function sourceIcon(kind: TriggerKind): ReactNode {
	return SOURCE_ICONS[kind];
}

function sourceOptions(includeEvent: boolean): Option[] {
	const options = (Object.keys(SOURCE_GROUPS) as SourceGroup[]).flatMap(
		(group) =>
			SOURCE_GROUPS[group].map(
				(kind): Option => ({
					value: kind,
					label: TRIGGER_KIND_LABELS[kind],
					detail: SOURCE_DESCRIPTIONS[kind],
					group,
					mark: SOURCE_ICONS[kind],
				}),
			),
	);
	return includeEvent
		? [
				...options,
				{
					value: 'event',
					label: TRIGGER_KIND_LABELS.event,
					group: 'Unsupported',
					off: SOURCE_DESCRIPTIONS.event,
				},
			]
		: options;
}

/** The field a problem with the source belongs to; the source itself otherwise. */
function conditionField(kind: TriggerKind): keyof TriggerForm | undefined {
	if (kind === 'cron') return 'cron';
	if (kind === 'every') return 'every';
	if (kind === 'once') return 'at';
	return undefined;
}

/** The field a problem found on save belongs to, when it names one. */
function draftField(problem: string): 'name' | 'prompt' | undefined {
	if (problem.startsWith('Give the trigger a name')) return 'name';
	if (problem.startsWith('The prompt')) return 'prompt';
	return undefined;
}

/** The trigger waits for the user: what to do, and Resume. */
export function TriggerNeedsYou({
	server,
	bot,
	trigger,
	onResumed,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	trigger: BotTrigger;
	onResumed: () => void;
}>) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const blocker = trigger.blocker;
	if (!blocker) return null;
	const resume = async () => {
		setBusy(true);
		setError(undefined);
		try {
			await server.client.resumeTrigger(bot.id, trigger.id);
			onResumed();
		} catch (e) {
			setError(refusalText(e));
		} finally {
			setBusy(false);
		}
	};
	return (
		<Form card label="Needs you">
			<CardPart
				className="bots-trigneed"
				data={{ 'data-terminay-bot-trigger-needs-you': trigger.id }}
				help={
					(trigger.onNeedsHuman ?? 'pause') === 'pause'
						? 'This trigger is paused until you choose Resume.'
						: 'This trigger keeps running while it waits for you.'
				}
			>
				<Status status="needs-you" />
				<p>{blocker.reason}</p>
				<p>
					<b>What to do</b> {blocker.action}
				</p>
				<Button
					busy={busy}
					onClick={() => void resume()}
					data-terminay-bot-trigger-resume={trigger.id}
				>
					Resume
				</Button>
			</CardPart>
			{error ? <Banner role="alert" title={error} /> : null}
		</Form>
	);
}

export function BotTriggerEditor({
	server,
	bot,
	trigger,
	initialKind,
	onClose,
	onSaved,
	onResumed,
	onShowSessions,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	trigger: BotTrigger | undefined;
	/** Source a new trigger starts on, when chosen from a quick start. */
	initialKind?: TriggerKind;
	onClose: () => void;
	onSaved: () => void;
	/** Read the triggers again; the editor and its draft stay. */
	onResumed: () => void;
	/** Open the bot's Sessions tab filtered to the saved trigger. */
	onShowSessions?: (trigger: SessionsTrigger) => void;
}>) {
	const [loaded, setLoaded] = useState<TriggerForm>(() =>
		trigger
			? formFromTrigger(trigger, Date.now())
			: initialKind
				? withKind(emptyTriggerForm(Date.now()), initialKind)
				: emptyTriggerForm(Date.now()),
	);
	const [form, setForm] = useState(loaded);
	// An unedited form follows its trigger, so that Save never sends values
	// that have since changed elsewhere. One with unsaved edits is left alone.
	// The fixed time keeps the comparison to what the trigger itself holds.
	const saved = trigger ? JSON.stringify(formFromTrigger(trigger, 0)) : '';
	const [followed, setFollowed] = useState(saved);
	if (
		trigger &&
		saved !== followed &&
		JSON.stringify(form) === JSON.stringify(loaded)
	) {
		const next = formFromTrigger(trigger, Date.now());
		setFollowed(saved);
		setLoaded(next);
		setForm(next);
	}
	const [error, setError] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [test, setTest] = useState<BotSourceTest>();
	const [testing, setTesting] = useState(false);
	const [preview, setPreview] = useState<number[]>([]);
	const confirm = useConfirm();
	const [memory, setMemory] = useState<{
		total: number;
		ids: string[];
		next: number | null;
	}>();
	const testingAbort = useRef<AbortController | undefined>(undefined);
	const [unsupported, setUnsupported] = useState(false);
	// Problems are not shown on a form the user has not touched yet.
	const [touched, setTouched] = useState(false);
	const update = (patch: Partial<TriggerForm>) => {
		testingAbort.current?.abort();
		setTest(undefined);
		setTouched(true);
		setError(undefined);
		setForm((v) => ({ ...v, ...patch }));
	};
	const condition = useMemo(() => formCondition(form), [form]);
	const key = condition.ok ? JSON.stringify(condition.condition) : '';
	const periodic = ['command', 'http', 'every'].includes(form.kind);
	const continuous = form.kind === 'files' || form.kind === 'sse';
	useEffect(() => {
		setPreview([]);
		if (
			!condition.ok ||
			!['cron', 'every', 'once', 'command', 'http'].includes(form.kind)
		)
			return;
		let live = true;
		const timer = setTimeout(() => {
			if (condition.ok)
				void server.client
					.previewTrigger(bot.id, condition.condition)
					.then((v) => {
						if (live) setPreview(v);
					})
					// A preview that cannot be computed yet is not an error; the
					// server validates again on save.
					.catch(() => {
						if (live) setPreview([]);
					});
		}, 250);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [key, server.client, bot.id]);
	useEffect(() => () => testingAbort.current?.abort(), []);
	const switchKind = (kind: TriggerKind) => update(withKind(form, kind));
	const sourceProblem =
		touched && !condition.ok ? condition.problem : undefined;
	const sourceProblemAt = sourceProblem ? conditionField(form.kind) : undefined;
	const problemNote = sourceProblem ? (
		<span data-terminay-bot-trigger-preview="true">{sourceProblem}</span>
	) : undefined;
	const errorAt = error ? draftField(error) : undefined;
	const field = (
		label: string,
		name: keyof TriggerForm,
		props: Readonly<
			Pick<
				InputHTMLAttributes<HTMLInputElement>,
				| 'type'
				| 'min'
				| 'max'
				| 'maxLength'
				| 'autoFocus'
				| 'placeholder'
				| 'spellCheck'
				| 'autoComplete'
			> & { help?: ReactNode; mono?: boolean }
		> = {},
	) => (
		<Field
			label={label}
			name={name}
			value={String(form[name])}
			onChange={(value) => update({ [name]: value })}
			error={
				sourceProblemAt === name
					? problemNote
					: errorAt === name
						? error
						: undefined
			}
			data={{ 'data-terminay-bot-trigger-field': name }}
			{...props}
		/>
	);
	const runTest = async () => {
		if (!condition.ok) {
			setError(condition.problem);
			return;
		}
		const abort = new AbortController();
		testingAbort.current = abort;
		setTesting(true);
		setError(undefined);
		try {
			const result = await server.client.testSource(
				bot.id,
				condition.condition,
				trigger?.id,
				{ signal: abort.signal },
			);
			if (!abort.signal.aborted) setTest(result);
		} catch (e) {
			if (!abort.signal.aborted) setError(refusalText(e));
		} finally {
			if (testingAbort.current === abort) setTesting(false);
		}
	};
	const save = async () => {
		const result = formToDraft(form);
		setTouched(true);
		// Pressing Save always answers: what is wrong is said on its field, and focus goes there.
		const focusProblem = () =>
			requestAnimationFrame(() =>
				document
					.querySelector<HTMLElement>(
						'[data-terminay-bot-trigger-editor] [aria-invalid="true"]',
					)
					?.focus(),
			);
		if (form.kind === 'event') {
			setUnsupported(true);
			focusProblem();
			return;
		}
		if (!result.ok) {
			setError(result.problem);
			focusProblem();
			return;
		}
		setBusy(true);
		setError(undefined);
		try {
			if (trigger)
				await server.client.updateTrigger(
					bot.id,
					trigger.id,
					keepingThread(result.draft, trigger),
				);
			else await server.client.createTrigger(bot.id, result.draft);
			onSaved();
		} catch (e) {
			setError(refusalText(e));
		} finally {
			setBusy(false);
		}
	};
	const resetMemory = async () => {
		if (!trigger) return;
		const yes = await confirm({
			title: `Reset the memory of ${trigger.name}?`,
			body: 'The identities it has seen are forgotten, so items that already ran can run again. This cannot be undone.',
			verb: 'Reset memory',
			danger: true,
		});
		if (!yes) return;
		void server.client
			.resetSource(bot.id, trigger.id, true)
			.then(() => setMemory(undefined))
			.catch((e) => setError(refusalText(e)));
	};
	const stamp = (value: number | null | undefined) =>
		value ? formatFull(value) : '—';
	const changed =
		trigger &&
		JSON.stringify(trigger.condition, (k, v) => (k === 'anchor' ? 0 : v)) !==
			JSON.stringify(condition.ok ? condition.condition : null, (k, v) =>
				k === 'anchor' ? 0 : v,
			);
	return (
		<section
			className="bots-trigedit"
			aria-label="Trigger editor"
			data-terminay-bot-trigger-editor="true"
			onKeyDown={(event) => {
				// Enter in a one-line field saves, as it does in any form.
				if (
					event.key !== 'Enter' ||
					isImeComposing(event) ||
					event.defaultPrevented ||
					event.shiftKey ||
					event.altKey ||
					event.ctrlKey ||
					event.metaKey ||
					!(event.target instanceof HTMLInputElement)
				)
					return;
				event.preventDefault();
				if (!busy && form.kind !== 'event') void save();
			}}
		>
			<header className="bots-trigedit__head">
				<span className="bots-trigedit__icon" aria-hidden="true">
					{SOURCE_ICONS[form.kind]}
				</span>
				<div className="bots-trigedit__title">
					<span>{trigger ? 'Edit trigger' : 'New trigger'}</span>
					<h3 className="tds-cut">
						{form.name || TRIGGER_KIND_LABELS[form.kind]}
					</h3>
				</div>
				<IconButton icon="close" label="Close editor" onClick={onClose} />
			</header>
			<Body>
				{trigger?.blocker ? (
					<TriggerNeedsYou
						server={server}
						bot={bot}
						trigger={trigger}
						onResumed={onResumed}
					/>
				) : null}
				<Section title="Trigger">
					<Form card label="Trigger">
						{field('Name', 'name', { maxLength: 80, autoFocus: !trigger })}
						<SwitchRow
							label="Enabled"
							detail="Fires when its source does"
							checked={form.enabled}
							onChange={(enabled) => update({ enabled })}
							data={{ 'data-terminay-bot-trigger-field': 'enabled' }}
						/>
					</Form>
				</Section>
				<Section title="When">
					<Form card label="When">
						<Choice
							label="Source"
							value={form.kind}
							options={sourceOptions(form.kind === 'event')}
							onChange={(kind) => switchKind(kind as TriggerKind)}
							error={
								unsupported && form.kind === 'event'
									? 'This source is no longer supported. Choose another source to save.'
									: sourceProblem && !sourceProblemAt
										? problemNote
										: undefined
							}
							data={{ 'data-terminay-bot-trigger-type': 'true' }}
						/>
						{form.kind === 'command' ? (
							<>
								{field('Command / shell script', 'command', {
									mono: true,
									spellCheck: false,
								})}
								{field('Working directory', 'cwd', {
									mono: true,
									spellCheck: false,
								})}
							</>
						) : null}
						{form.kind === 'http' || form.kind === 'sse' ? (
							<>
								{field('URL', 'url', { type: 'url' })}
								{form.kind === 'sse'
									? field('Event name (optional)', 'eventName')
									: field('Response JSON Pointer (optional)', 'select')}
								<Field
									label="Headers as JSON (optional)"
									value={form.headers}
									onChange={(headers) => update({ headers })}
									rows={4}
									mono
									spellCheck={false}
									help={`${Object.keys(form.storedHeaders).length} stored. Values are kept in the server vault and shown masked. Leave •••• to keep a stored value.`}
								/>
							</>
						) : null}
						{form.kind === 'files' ? (
							<>
								{field('File or folder path', 'path', {
									mono: true,
									spellCheck: false,
								})}
								<SwitchRow
									label="Include subfolders"
									checked={form.recursive}
									onChange={(recursive) => update({ recursive })}
								/>
								{field('Debounce (milliseconds)', 'debounce', {
									type: 'number',
									min: 0,
									max: 60000,
								})}
								{field('Include pattern (optional)', 'include')}
								{field('Exclude pattern (optional)', 'exclude')}
							</>
						) : null}
						{form.kind === 'cron'
							? field('Cron expression', 'cron', {
									mono: true,
									spellCheck: false,
									help: 'Five fields, in the server’s time zone. Example: 0 9 * * 1-5',
								})
							: null}
						{form.kind === 'once'
							? field('Date and time', 'at', { type: 'datetime-local' })
							: null}
						{periodic ? (
							<>
								{field('Check every', 'every', { type: 'number', min: 1 })}
								<Choice
									label="Unit"
									value={form.everyUnit}
									onChange={(everyUnit) =>
										update({ everyUnit: everyUnit as 'minutes' | 'hours' })
									}
									options={[
										{ value: 'minutes', label: 'Minutes' },
										{ value: 'hours', label: 'Hours' },
									]}
								/>
							</>
						) : null}
						{form.kind === 'command' || form.kind === 'http' ? (
							<>
								<Choice
									label="Fire when"
									value={form.match}
									onChange={(match) =>
										update({ match: match as TriggerForm['match'] })
									}
									options={[
										{
											value: 'changed',
											label: 'Output changes',
											detail: 'Any difference from the previous check',
										},
										{
											value: 'items',
											label: 'New JSON items appear',
											detail: 'Each new item starts its own session',
										},
										{ value: 'contains', label: 'Text contains' },
										...(form.kind === 'command'
											? [
													{
														value: 'regex',
														label: 'Text matches a regular expression',
													},
													{ value: 'exit', label: 'Exit code equals' },
												]
											: []),
									]}
								/>
								{form.match === 'contains' || form.match === 'regex'
									? field('Text to match', 'matchText')
									: null}
								{form.match === 'exit'
									? field('Exit code', 'exitCode', {
											type: 'number',
											min: 0,
											max: 255,
										})
									: null}
								{['contains', 'regex', 'exit'].includes(form.match) ? (
									<Choice
										label="Fire"
										value={form.repeat ? 'every' : 'edge'}
										onChange={(v) => update({ repeat: v === 'every' })}
										options={[
											{
												value: 'edge',
												label: 'When it starts matching',
												detail:
													'Once per change from not matching to matching. A check that keeps matching does not fire again.',
											},
											{
												value: 'every',
												label: 'On every matching check',
												detail: 'Each check that matches starts a session.',
											},
										]}
									/>
								) : null}
								{form.match === 'items' ? (
									<>
										{field('Items JSON Pointer (blank = root array)', 'items', {
											mono: true,
										})}
										{field('Item identity JSON Pointer', 'identity', {
											mono: true,
										})}
										<Choice
											label="First successful check"
											value={form.initial}
											onChange={(initial) =>
												update({ initial: initial as 'process' | 'baseline' })
											}
											options={[
												{ value: 'process', label: 'Process existing items' },
												{
													value: 'baseline',
													label: 'Remember existing items without running',
												},
											]}
											help="Each new identity starts a separate session. Your script handles pagination."
										/>
									</>
								) : null}
								{field('Timeout (milliseconds)', 'timeout', {
									type: 'number',
									min: 1000,
									max: 300000,
								})}
							</>
						) : null}
						<Choice
							label="If Terminay Server was offline"
							value={form.recovery}
							onChange={(recovery) =>
								update({ recovery: recovery as BotRecoveryPolicy })
							}
							options={
								continuous
									? [
											{
												value: 'recover-available',
												label: 'Recover available changes / events',
												detail: 'Catch up on what the source still has',
											},
											{
												value: 'ignore-gap',
												label: 'Ignore the gap and resume watching',
											},
										]
									: [
											{
												value: 'skip',
												label: 'Skip missed runs',
												detail: 'Carry on from the next occurrence',
											},
											{
												value: 'once',
												label: 'Run once on return',
												detail: 'One catch-up run for everything missed',
											},
											{
												value: 'replay',
												label: 'Run each missed occurrence',
											},
										]
							}
							help={
								continuous
									? 'Recovery depends on the source: file rescans find net changes; SSE replay needs event IDs and server support.'
									: form.recovery === 'replay' &&
											form.kind !== 'cron' &&
											form.kind !== 'every' &&
											form.kind !== 'once'
										? 'Replayed checks read current state; they cannot reconstruct historical responses.'
										: 'Missed work is measured on the server, independently of connected clients.'
							}
						/>
						{condition.ok && preview.length ? (
							<CardPart
								label={`Next ${
									form.kind === 'command' || form.kind === 'http'
										? 'checks'
										: 'runs'
								}`}
								className="bots-trigpreview"
								data={{ 'data-terminay-bot-trigger-preview': 'true' }}
								help={describeCondition(condition.condition)}
							>
								<ul>
									{preview.map((at) => (
										<li key={at}>{formatWhen(at)}</li>
									))}
								</ul>
							</CardPart>
						) : null}
					</Form>
				</Section>
				<Section title="Only if">
					<Form card label="Only if">
						{field('Gate', 'gate', {
							placeholder: './check-new-pulls.sh',
							spellCheck: false,
							autoComplete: 'off',
							mono: true,
							help: (
								<span data-terminay-bot-trigger-gate-hint="true">
									Optional. A script in {bot.name}’s container, run each time
									this trigger fires. If it prints any text, the run is skipped
									and the text is kept as the reason. If it prints nothing, the
									bot runs. Use it to avoid waking the bot when there is nothing
									to do. Run now ignores the gate.
								</span>
							),
						})}
					</Form>
				</Section>
				<Section title="Then ask the bot">
					<Form card label="Then ask the bot">
						<Field
							label="Prompt"
							name="prompt"
							value={form.prompt}
							onChange={(prompt) => update({ prompt })}
							rows={5}
							error={errorAt === 'prompt' ? error : undefined}
							help={`The source event is attached as data. Runs inside ${bot.name}’s container.${continuous ? ' Continuous watching keeps it running.' : ''}`}
							data={{ 'data-terminay-bot-trigger-field': 'prompt' }}
						/>
					</Form>
				</Section>
				<Section title="If something goes wrong">
					<Form card label="If something goes wrong">
						<Choice
							label="Startup retries"
							value={String(form.startupRetries)}
							onChange={(v) => update({ startupRetries: Number(v) })}
							options={[
								{ value: '3', label: '3 retries (default)' },
								{ value: '2', label: '2 retries' },
								{ value: '1', label: '1 retry' },
								{ value: '0', label: 'Don’t retry' },
							]}
							help="If the computer is too busy to start the bot, try again after about 10, 30 and 60 seconds. Retries stop once the bot has started working."
						/>
						<Choice
							label="When the bot needs you"
							value={form.onNeedsHuman}
							onChange={(onNeedsHuman) =>
								update({ onNeedsHuman: onNeedsHuman as BotNeedsHumanPolicy })
							}
							options={[
								{
									value: 'pause',
									label: 'Pause this trigger',
									detail: 'Skip its runs until you choose Resume',
								},
								{
									value: 'keep-running',
									label: 'Keep running',
									detail: 'Keep firing while it waits for you',
								},
							]}
							help="The bot says it needs you when only you can fix something, such as a missing password. It tells you once in chat."
						/>
					</Form>
				</Section>
				{trigger ? (
					<Section title="Observation memory">
						<Form card label="Observation memory">
							<CardPart
								className="bots-trigedit__part"
								help={`${trigger.health?.remembered ?? 0} identities remembered across restarts.`}
							>
								<div className="bots-trigedit__buttons">
									<Button
										onClick={() =>
											void server.client
												.sourceMemory(bot.id, trigger.id)
												.then(setMemory)
												.catch((e) => setError(refusalText(e)))
										}
									>
										View remembered IDs
									</Button>
									<Button kind="danger" onClick={() => void resetMemory()}>
										Reset memory
									</Button>
								</div>
							</CardPart>
							{memory ? (
								<CardPart
									label="Remembered IDs"
									className="bots-trigedit__part"
								>
									<Code>{memory.ids.join('\n') || 'No remembered IDs'}</Code>
									{memory.next !== null ? (
										<Button
											kind="quiet"
											onClick={() =>
												void server.client
													.sourceMemory(bot.id, trigger.id, memory.next!)
													.then(setMemory)
											}
										>
											Next IDs
										</Button>
									) : null}
								</CardPart>
							) : null}
						</Form>
					</Section>
				) : null}
				{!['cron', 'every', 'once', 'event'].includes(form.kind) ? (
					<Section title="Try it">
						<Form card label="Try it">
							<CardPart
								className="bots-trigedit__part"
								help="Runs the command or request once. It can have side effects; no AI session starts."
							>
								<div className="bots-trigedit__buttons">
									<Button
										off={testing || bot.enabled === false}
										onClick={() => void runTest()}
									>
										{testing ? 'Testing…' : 'Test source'}
									</Button>
									{testing ? (
										<Button
											kind="quiet"
											onClick={() => {
												testingAbort.current?.abort();
												setTesting(false);
											}}
										>
											Cancel test
										</Button>
									) : null}
								</div>
							</CardPart>
							{test ? (
								<CardPart className="bots-trigedit__part">
									<b>
										{test.wouldFire} event{test.wouldFire === 1 ? '' : 's'}{' '}
										would fire
									</b>
									<Code>{test.diagnostics}</Code>
								</CardPart>
							) : null}
						</Form>
					</Section>
				) : null}
				{trigger?.health ? (
					<Section title="Health">
						<Form card label="Health">
							<Row
								title="Last checked"
								value={stamp(trigger.health.lastAttempt)}
							/>
							<Row
								title="Last successful check"
								value={stamp(trigger.health.lastSuccess)}
							/>
							<Row title="Last fired" value={stamp(trigger.health.lastFired)} />
							<Row title="Next check" value={stamp(trigger.health.nextCheck)} />
							<Row title="Next retry" value={stamp(trigger.health.nextRetry)} />
							{trigger.health.error ? (
								<Banner role="alert" title={trigger.health.error} />
							) : null}
							{trigger.health.gap ? (
								<Banner title={trigger.health.gap} />
							) : null}
						</Form>
					</Section>
				) : null}
				{changed ? (
					<Banner
						title="Changing source settings resets comparison memory"
						detail="Changing only the name or prompt preserves it."
					/>
				) : null}
			</Body>
			<footer className="bots-trigedit__foot">
				{error && !errorAt ? <Banner role="alert" title={error} /> : null}
				<Actions>
					<Button
						kind="primary"
						busy={busy}
						onClick={() => void save()}
						data-terminay-bot-trigger-save="true"
					>
						{trigger ? 'Save trigger' : 'Create trigger'}
					</Button>
					<Button onClick={onClose}>Cancel</Button>
					{trigger && onShowSessions ? (
						<Button
							icon={History}
							onClick={() =>
								onShowSessions({ id: trigger.id, name: trigger.name })
							}
							data-terminay-bot-trigger-editor-sessions={trigger.id}
						>
							Sessions
						</Button>
					) : null}
				</Actions>
			</footer>
		</section>
	);
}

/** Switches source, resetting the settings that do not carry across kinds. */
function withKind(form: TriggerForm, kind: TriggerKind): TriggerForm {
	return {
		...form,
		kind,
		recovery:
			kind === 'files' || kind === 'sse'
				? 'recover-available'
				: kind === 'command' || kind === 'http'
					? 'once'
					: 'skip',
		...(kind === 'http' && form.match === 'exit'
			? { match: 'changed' as const }
			: {}),
	};
}
