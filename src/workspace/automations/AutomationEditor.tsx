/**
 * Create or edit one automation.
 *
 * The editor checks its fields before sending a draft. The server validates
 * the complete definition, including the trigger and action together.
 */

import {
	AUTOMATION_EVENT_KINDS,
	type AutomationDraft,
	type MacroDefinition,
	type MacroFieldDefinition,
	type MacroFieldValue,
	MacroClient,
	type ShellProfileCatalogueEntry,
	ShellProfilesClient,
	TerminayClientFacade,
	type TerminayClient,
} from '@terminay/client-core';
import type { CronPreset, CronWeekday } from '@terminay/cron';
import {
	Actions,
	Banner,
	Body,
	Button,
	CardPart,
	Choice,
	Field,
	Form,
	formatWhen,
	isImeComposing,
	Section,
	SwitchRow,
} from '@terminay/design-system';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
	ACTION_LABELS,
	AUTOMATION_EVENT_LABELS,
	type AutomationActionKind,
	AutomationChangedError,
	type AutomationOpened,
	type AutomationForm,
	actionKindsFor,
	launchesRunTerminal,
	combinationProblem,
	cronForPresetKind,
	type DraftField,
	formatTimeOfDay,
	formContent,
	formToDraft,
	formTrigger,
	minuteIntervalIsRefused,
	parseMinuteInterval,
	parseTimeOfDay,
	presetForCron,
	previewSchedule,
	refusalMessage,
	SCHEDULE_PRESET_KINDS,
	SCHEDULE_PRESET_LABELS,
	type SchedulePresetKind,
	TIME_REFUSAL,
	timeIsRefused,
} from './automationsModel';

const WEEKDAYS = [
	'Sunday',
	'Monday',
	'Tuesday',
	'Wednesday',
	'Thursday',
	'Friday',
	'Saturday',
] as const;

export type AutomationEditorProps = Readonly<{
	initial: AutomationForm;
	applicationClient?: TerminayClient;
	onSave: (draft: AutomationDraft) => Promise<void>;
	/** Replace what was typed with the automation as it now is. */
	onLoadNewer: (current: AutomationOpened) => void;
	onCancel: () => void;
	now: number;
	/** The IANA zone the server evaluates schedules in. Previews use it. */
	timeZone?: string;
	/**
	 * What is in the form now, and whether it differs from what the editor was
	 * opened with. Its tab uses this to title itself and to mark unsaved edits.
	 */
	onChange?: (form: AutomationForm, dirty: boolean) => void;
}>;

/** The form's own refusals, each on the field it names. */
const FIELD_ATTRIBUTE: Readonly<Record<DraftField, string>> = {
	name: 'name',
	minuteInterval: 'minute-interval',
	time: 'time',
	maxDuration: 'max-duration',
	cooldown: 'cooldown',
	keepHistory: 'keep-history',
	macro: 'macro',
};

/** Macros and shell profiles of the automation's server, best effort. */
function useServerCatalogues(applicationClient: TerminayClient | undefined) {
	const [macros, setMacros] = useState<readonly MacroDefinition[]>([]);
	const [profiles, setProfiles] = useState<
		readonly ShellProfileCatalogueEntry[]
	>([]);
	useEffect(() => {
		if (applicationClient === undefined) return;
		let active = true;
		const facade = new TerminayClientFacade(applicationClient);
		void new MacroClient(facade)
			.get()
			.then((state) => {
				if (active) setMacros(state.macros);
			})
			.catch(() => undefined);
		void new ShellProfilesClient(facade)
			.catalogue()
			.then((catalogue) => {
				if (active) setProfiles(catalogue.entries);
			})
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, [applicationClient]);
	return { macros, profiles };
}

function MacroFieldInput({
	field,
	onChange,
	value,
}: Readonly<{
	field: MacroFieldDefinition;
	value: MacroFieldValue | undefined;
	onChange: (value: MacroFieldValue) => void;
}>) {
	const name = field.label || field.name;
	const label = field.required ? `${name} (required)` : name;
	switch (field.type) {
		case 'checkbox':
			return (
				<SwitchRow
					label={name}
					checked={
						typeof value === 'boolean' ? value : field.defaultValue === true
					}
					onChange={onChange}
				/>
			);
		case 'select': {
			const chosen = String(value ?? field.defaultValue ?? '');
			return (
				<Choice
					label={label}
					value={chosen === '' ? null : chosen}
					options={field.options.map((option) => ({
						value: option.value,
						label: option.label,
					}))}
					onChange={onChange}
				/>
			);
		}
		case 'number':
			return (
				<Field
					label={label}
					type="number"
					value={String(value ?? '')}
					placeholder={String(field.defaultValue ?? field.placeholder)}
					onChange={(next) => onChange(next === '' ? '' : Number(next))}
				/>
			);
		default:
			return (
				<Field
					label={label}
					value={String(value ?? '')}
					placeholder={field.placeholder || String(field.defaultValue ?? '')}
					onChange={onChange}
				/>
			);
	}
}

export function AutomationEditor({
	applicationClient,
	initial,
	now,
	onCancel,
	onChange,
	onLoadNewer,
	onSave,
	timeZone,
}: AutomationEditorProps) {
	const clientTimeZone = useMemo(
		() => new Intl.DateTimeFormat().resolvedOptions().timeZone,
		[],
	);
	const [form, setForm] = useState<AutomationForm>(initial);
	const [customCron, setCustomCron] = useState(
		() => presetForCron(initial.cron).kind === 'custom',
	);
	const cronInput = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
	const [saving, setSaving] = useState(false);
	/** Why the server refused the save. */
	const [error, setError] = useState<string>();
	/** The save was refused because the automation changed elsewhere. */
	const [changed, setChanged] = useState<AutomationOpened>();
	/** What the form itself refused, on the field it is about. */
	const [wrong, setWrong] = useState<
		Readonly<{ field: DraftField; message: string }>
	>();
	/** The time was left, or Save refused it, so what is wrong with it is said. */
	const [timeLeft, setTimeLeft] = useState(false);
	const { macros, profiles } = useServerCatalogues(applicationClient);
	const root = useRef<HTMLElement>(null);
	useLayoutEffect(() => {
		if (wrong === undefined) return;
		const field = root.current?.querySelector<HTMLElement>(
			`[data-terminay-automation-field="${FIELD_ATTRIBUTE[wrong.field]}"]`,
		);
		if (!field) return;
		if (wrong.field === 'name') {
			// The label, input and message all need room inside the scrollable form.
			(field.closest('.tds-field') ?? field).scrollIntoView({ block: 'center' });
			field.focus({ preventScroll: true });
		} else {
			field.focus();
		}
	}, [wrong]);
	// Save stays on screen while the form scrolls, so the notice is brought to it.
	useEffect(() => {
		if (changed !== undefined)
			root.current
				?.querySelector('[data-terminay-automation-changed]')
				?.scrollIntoView({ block: 'center' });
	}, [changed]);
	const update = (patch: Partial<AutomationForm>) => {
		setWrong(undefined);
		setForm((current) => ({ ...current, ...patch }));
	};

	// The editor's tab fixes what it edits for as long as it is open: what was
	// typed is never replaced by a newer copy of the automation arriving.
	const initialRef = useRef(initial);
	const onChangeRef = useRef(onChange);
	onChangeRef.current = onChange;
	useEffect(() => {
		onChangeRef.current?.(
			form,
			formContent(form) !== formContent(initialRef.current),
		);
	}, [form]);

	const trigger = formTrigger(form);
	const offered = actionKindsFor(trigger);
	const actionChoices: readonly AutomationActionKind[] = offered.includes(
		form.actionKind,
	)
		? offered
		: [...offered, form.actionKind];
	const problem = combinationProblem(trigger, form.actionKind);
	const preview = useMemo(
		() =>
			form.triggerKind === 'schedule'
				? previewSchedule(form.cron, now, timeZone)
				: null,
		[form.cron, form.triggerKind, now, timeZone],
	);
	const inferredPreset = presetForCron(form.cron);
	// A one-minute interval has the canonical cron of Every minute. Keep the
	// interval control mounted while its draft is in use.
	const expressionPreset =
		inferredPreset.kind === 'everyMinute' && form.minuteIntervalText !== undefined
			? ({ kind: 'everyNMinutes', minutes: 1 } as const)
			: inferredPreset;
	const preset = customCron ? ({ kind: 'custom' } as const) : expressionPreset;
	const macro = macros.find((candidate) => candidate.id === form.macroId);

	const setPresetKind = (kind: SchedulePresetKind) => {
		setCustomCron(kind === 'custom');
		if (kind === 'custom') {
			update({ minuteIntervalText: undefined, timeText: undefined });
			cronInput.current?.focus();
			cronInput.current?.select();
		} else {
			update({
				cron: cronForPresetKind(kind, expressionPreset),
				minuteIntervalText: undefined,
				timeText: undefined,
			});
		}
	};
	const setPreset = (next: CronPreset) => {
		update({ cron: cronForPresetKind(next.kind, next) });
	};
	const setMinuteInterval = (minuteIntervalText: string) => {
		const minutes = parseMinuteInterval(minuteIntervalText);
		update({
			minuteIntervalText,
			...(minutes === undefined
				? {}
				: { cron: cronForPresetKind('everyNMinutes', { kind: 'everyNMinutes', minutes }) }),
		});
	};
	const setTime = (timeText: string) => {
		const time = parseTimeOfDay(timeText);
		setTimeLeft(false);
		update({
			timeText,
			...(time === undefined || !('hour' in preset)
				? {}
				: { cron: cronForPresetKind(preset.kind, { ...preset, ...time }) }),
		});
	};
	// Not an `update`: leaving the field edits nothing, so a reason another
	// field was just given stays on it. A tap leaves the field before it presses
	// what it landed on, so the reason waits for the tap: its line moves the page.
	const leaveTime = () => {
		window.setTimeout(() => {
			setTimeLeft(true);
			setForm((current) =>
				timeIsRefused(current) ? current : { ...current, timeText: undefined },
			);
		});
	};

	// The button always answers (rule 34): what the form cannot send is said on
	// its field, which takes focus; everything else is the server's to refuse.
	const submit = async () => {
		if (saving) return;
		const result = formToDraft(form);
		if (!result.ok) {
			setError(undefined);
			setWrong({ field: result.field, message: result.error });
			if (result.field === 'time') setTimeLeft(true);
			return;
		}
		setSaving(true);
		setError(undefined);
		setChanged(undefined);
		setWrong(undefined);
		try {
			await onSave(result.draft);
		} catch (cause) {
			if (cause instanceof AutomationChangedError) setChanged(cause.current);
			else setError(refusalMessage(cause));
		} finally {
			setSaving(false);
		}
	};
	const errorFor = (field: DraftField) =>
		wrong?.field === field ? wrong.message : undefined;
	const timeRefused = timeIsRefused(form);
	const minuteIntervalRefused = minuteIntervalIsRefused(form);

	return (
		<section
			ref={root}
			className="automation-editor"
			aria-label="Automation editor"
			data-terminay-automation-editor={form.id ?? 'new'}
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
					!(
						event.target instanceof HTMLInputElement ||
						(event.target instanceof HTMLTextAreaElement &&
							event.target.dataset.terminayAutomationField === 'command')
					)
				)
					return;
				event.preventDefault();
				void submit();
			}}
		>
			<Body>
				{changed === undefined ? null : (
					<Banner
						role="alert"
						title="This automation changed elsewhere"
						detail={
							<span data-terminay-automation-changed="true">
								Nothing was saved. Loading the newer copy replaces what you
								typed here.
							</span>
						}
						action={{
							label: 'Load newer copy',
							onPress: () => onLoadNewer(changed),
						}}
					/>
				)}
				{error === undefined ? null : (
					<Banner
						role="alert"
						title="The automation was not saved"
						detail={<span data-terminay-automation-error="true">{error}</span>}
					/>
				)}
				<Section title="Automation">
					<Form card label="Automation">
						<Field
							label="Name"
							value={form.name}
							error={errorFor('name')}
							placeholder="Fix conflicted pull requests"
							onChange={(name) => update({ name })}
							data={{ 'data-terminay-automation-field': 'name' }}
						/>
						<SwitchRow
							label="Enabled"
							detail="Runs on its trigger"
							checked={form.enabled}
							onChange={(enabled) => update({ enabled })}
							data={{ 'data-terminay-automation-field': 'enabled' }}
						/>
					</Form>
				</Section>

				<Section title="When">
					<Form card label="When">
						<Choice
							label="Trigger"
							value={form.triggerKind}
							options={[
								{ value: 'schedule', label: 'On a schedule' },
								{ value: 'event', label: 'When something happens' },
							]}
							onChange={(kind) =>
								update({ triggerKind: kind as AutomationForm['triggerKind'] })
							}
							data={{ 'data-terminay-automation-field': 'trigger-kind' }}
						/>
						{form.triggerKind === 'schedule' ? (
							<>
								<Choice
									label="Repeat"
									value={preset.kind}
									options={SCHEDULE_PRESET_KINDS.map((kind) => ({
										value: kind,
										label: SCHEDULE_PRESET_LABELS[kind],
									}))}
									onChange={(kind) => setPresetKind(kind as SchedulePresetKind)}
									data={{ 'data-terminay-automation-field': 'preset' }}
								/>
								{preset.kind === 'everyNMinutes' ? (
									<Field
										label="Every (minutes)"
										type="number"
										inputMode="numeric"
										min={1}
										max={59}
										value={form.minuteIntervalText ?? String(preset.minutes)}
										onChange={setMinuteInterval}
										data={{ 'data-terminay-automation-field': 'minute-interval' }}
										error={errorFor('minuteInterval')}
									/>
								) : null}
								{preset.kind === 'hourly' ? (
									<Field
										label="At minute"
										type="number"
										min={0}
										max={59}
										value={String(preset.minute)}
										onChange={(value) => {
											const minute = Number(value);
											if (
												Number.isInteger(minute) &&
												minute >= 0 &&
												minute <= 59
											)
												setPreset({ ...preset, minute });
										}}
									/>
								) : null}
								{preset.kind === 'weekly' ? (
									<Choice
										label="Day"
										value={String(preset.dayOfWeek)}
										options={WEEKDAYS.map((day, index) => ({
											value: String(index),
											label: day,
										}))}
										onChange={(day) =>
											setPreset({
												...preset,
												dayOfWeek: Number(day) as CronWeekday,
											})
										}
									/>
								) : null}
								{'hour' in preset ? (
									<Field
										label="At"
										// Text, not a native time input: that one is drawn on the
										// device's own clock, and beside these times it may say AM.
										inputMode="numeric"
										autoComplete="off"
										spellCheck={false}
										placeholder="09:00"
										value={form.timeText ?? formatTimeOfDay(preset)}
										onChange={setTime}
										onBlur={leaveTime}
										data={{ 'data-terminay-automation-field': 'time' }}
										{...(timeRefused && timeLeft ? { error: TIME_REFUSAL } : {})}
									/>
								) : null}
								<div
									className="automation-editor__schedule"
									data-terminay-automation-schedule-preview={
										preview?.ok === true && !timeRefused && !minuteIntervalRefused
											? 'valid'
											: 'invalid'
									}
								>
									<Field
										label="Cron expression"
										inputRef={cronInput}
										mono
										value={form.cron}
										spellCheck={false}
										onChange={(cron) =>
											update({ cron, minuteIntervalText: undefined, timeText: undefined })
										}
										data={{ 'data-terminay-automation-field': 'cron' }}
										{...(preview !== null && !preview.ok
											? { error: preview.error }
											: {
												help:
													preset.kind === 'custom'
														? 'Edit the schedule here. Minute, hour, day of month, month, day of week.'
														: 'Five fields: minute, hour, day of month, month, day of week.',
												})}
									/>
									{preview?.ok === true ? (
										<CardPart
											label="Next runs"
											className="automation-editor__preview"
											{...(timeZone !== undefined && timeZone !== clientTimeZone
												? {
														help: (
															<span
																data-terminay-automation-schedule-zone={timeZone}
															>
																Times are in {timeZone}, the server’s time zone.
															</span>
														),
													}
												: {})}
										>
											<span
												className="automation-editor__description"
												data-terminay-automation-schedule-description="true"
												aria-live="polite"
											>
												{preview.description}
											</span>
											<ol className="automation-editor__next-list">
												{preview.next.map((at) => (
													<li key={at}>
														{formatWhen(at, {
															now,
															...(timeZone === undefined ? {} : { timeZone }),
														})}
													</li>
												))}
											</ol>
										</CardPart>
									) : null}
								</div>
							</>
						) : (
							<Choice
								label="Event"
								value={form.event}
								options={AUTOMATION_EVENT_KINDS.map((kind) => ({
									value: kind,
									label: AUTOMATION_EVENT_LABELS[kind],
								}))}
								onChange={(event) =>
									update({ event: event as AutomationForm['event'] })
								}
								data={{ 'data-terminay-automation-field': 'event' }}
							/>
						)}
					</Form>
				</Section>

				<Section title="Do">
					<Form card label="Do">
						<Choice
							label="Action"
							value={form.actionKind}
							options={actionChoices.map((kind) => ({
								value: kind,
								label: ACTION_LABELS[kind],
							}))}
							onChange={(kind) =>
								update({ actionKind: kind as AutomationActionKind })
							}
							data={{ 'data-terminay-automation-field': 'action' }}
							{...(problem === undefined
								? {}
								: {
										error: (
											<span data-terminay-automation-combination-hint>
												{problem} Choose “Run a command” or “Prompt an agent”, or
												a terminal event.
											</span>
										),
									})}
						/>

						{launchesRunTerminal(form.actionKind) ? (
							<>
								<Field
									label="Command"
									mono
									rows={2}
									value={form.command}
									spellCheck={false}
									placeholder={
										form.actionKind === 'promptAgent'
											? 'agent "$PROMPT"'
											: '~/bin/fix-conflicted-prs.sh'
									}
									// One line, shown at the card's width: a command is long.
									onChange={(command) =>
										update({ command: command.replace(/[\r\n]+/g, '') })
									}
									data={{ 'data-terminay-automation-field': 'command' }}
									{...(form.actionKind === 'promptAgent'
										? {
												help: (
													<>
														The prompt below reaches this command as{' '}
														<code>$PROMPT</code>. Write it in quotes,{' '}
														<code>"$PROMPT"</code>, so every shell passes it as
														one argument.
													</>
												),
											}
										: {})}
								/>
								{form.actionKind === 'promptAgent' ? (
									<Field
										label="Prompt"
										rows={8}
										value={form.prompt}
										onChange={(prompt) => update({ prompt })}
										data={{ 'data-terminay-automation-field': 'prompt' }}
									/>
								) : null}
								<Field
									label="Working directory"
									mono
									value={form.cwd}
									placeholder="~ (home directory)"
									spellCheck={false}
									onChange={(cwd) => update({ cwd })}
								/>
								<Choice
									label="Shell"
									value={form.shellProfileId}
									options={[
										{ value: '', label: 'Server default' },
										...profiles.map((profile) => ({
											value: profile.id,
											label: profile.name,
											...(profile.availability.available
												? {}
												: { off: 'Not available on this server' }),
										})),
									]}
									onChange={(shellProfileId) => update({ shellProfileId })}
								/>
								<Field
									label="Stop after (minutes)"
									type="number"
									min={1}
									value={form.maxDurationMinutes}
									onChange={(maxDurationMinutes) =>
										update({ maxDurationMinutes })
									}
									data={{ 'data-terminay-automation-field': 'max-duration' }}
									{...(errorFor('maxDuration') === undefined
										? { help: 'A run still going after this long is stopped.' }
										: { error: errorFor('maxDuration') })}
								/>
							</>
						) : null}

						{form.actionKind === 'runMacro' ? (
							<>
								<Choice
									label="Macro"
									value={form.macroId === '' ? null : form.macroId}
									placeholder="Choose a Macro"
									options={macros.map((candidate) => ({
										value: candidate.id,
										label: candidate.title,
									}))}
									onChange={(macroId) => update({ macroId, fieldValues: {} })}
									data={{ 'data-terminay-automation-field': 'macro' }}
									{...(errorFor('macro') === undefined
										? {}
										: { error: errorFor('macro') })}
								/>
								{macro?.fields.map((field) => (
									<MacroFieldInput
										key={field.id}
										field={field}
										value={form.fieldValues[field.name]}
										onChange={(value) =>
											update({
												fieldValues: {
													...form.fieldValues,
													[field.name]: value,
												},
											})
										}
									/>
								))}
							</>
						) : null}

						{form.actionKind === 'writeText' ? (
							<>
								<Field
									label="Text"
									mono
									rows={3}
									value={form.text}
									onChange={(text) => update({ text })}
									data={{ 'data-terminay-automation-field': 'text' }}
								/>
								<SwitchRow
									label="Press Enter after writing"
									checked={form.submit}
									onChange={(submitText) => update({ submit: submitText })}
								/>
							</>
						) : null}
					</Form>
				</Section>

				<Section title="After it runs">
					<Form card label="After it runs">
						<SwitchRow
							label="Keep the terminal open"
							detail="After the command exits"
							checked={form.keepTerminalAfterRun}
							onChange={(keepTerminalAfterRun) =>
								update({ keepTerminalAfterRun })
							}
							data={{ 'data-terminay-automation-field': 'keep-terminal' }}
						/>
						<SwitchRow
							label="Record the session"
							checked={form.recordSession}
							onChange={(recordSession) => update({ recordSession })}
						/>
						<Field
							label="Cooldown (seconds)"
							type="number"
							min={0}
							value={form.cooldownSeconds}
							onChange={(cooldownSeconds) => update({ cooldownSeconds })}
							data={{ 'data-terminay-automation-field': 'cooldown' }}
							{...(errorFor('cooldown') === undefined
								? { help: 'Before it fires again for the same terminal.' }
								: { error: errorFor('cooldown') })}
						/>
						<Field
							label="Keep history for (days)"
							type="number"
							min={1}
							max={3650}
							placeholder="Forever"
							value={form.keepHistoryDays}
							onChange={(keepHistoryDays) => update({ keepHistoryDays })}
							data={{ 'data-terminay-automation-field': 'keep-history' }}
							{...(errorFor('keepHistory') === undefined
								? { help: 'Finished runs older than this are removed.' }
								: { error: errorFor('keepHistory') })}
						/>
					</Form>
				</Section>
			</Body>
			<div className="automation-editor__foot">
				<Actions>
					<Button
						kind="primary"
						busy={saving}
						data-terminay-automation-save="true"
						onClick={() => void submit()}
					>
						{form.id === undefined ? 'Create automation' : 'Save automation'}
					</Button>
					<Button off={saving} onClick={onCancel}>
						Cancel
					</Button>
				</Actions>
			</div>
		</section>
	);
}
