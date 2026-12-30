/** Environment settings: shared engine access, limits and idle stop. */

import type {
	BotEnvironmentSettings,
	BotProfile,
	BotResourceLimits,
} from '@terminay/protocol';
import {
	Banner,
	Choice,
	Field,
	Form,
	Row,
	Section,
} from '@terminay/design-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { refusalText, type ServerBots } from './useServerBots';

const GIB = 1024 ** 3;
const MINUTE = 60_000;

/** Idle stop choices; the server accepts 5 minutes to 7 days, or never. */
export const IDLE_STOP_CHOICES: readonly Readonly<{
	label: string;
	value: number | null;
}>[] = [
	{ label: '5 minutes', value: 5 * MINUTE },
	{ label: '15 minutes', value: 15 * MINUTE },
	{ label: '30 minutes', value: 30 * MINUTE },
	{ label: '1 hour', value: 60 * MINUTE },
	{ label: '4 hours', value: 240 * MINUTE },
	{ label: '1 day', value: 1440 * MINUTE },
	{ label: 'Never', value: null },
];

/** The refusal code a server error carries, through any wrapping. */
export function refusalCode(error: unknown): string | undefined {
	let current: unknown = error;
	for (let depth = 0; depth < 5 && current; depth += 1) {
		const code = (current as { code?: unknown }).code;
		if (typeof code === 'string') return code;
		current = (current as { cause?: unknown }).cause;
	}
	return undefined;
}

function idleLabel(value: number | null): string {
	return (
		IDLE_STOP_CHOICES.find((c) => c.value === value)?.label ??
		(value === null ? 'Never' : `${Math.round(value / MINUTE)} minutes`)
	);
}

type LimitsDraft = { cpus: string; memoryGiB: string; pids: string };

function formatMemoryGiB(memoryBytes: number): string {
	const memoryGiB = memoryBytes / GIB;
	// Ten decimal places in GiB are finer than a byte.
	for (let digits = 0; digits <= 10; digits += 1) {
		const text = memoryGiB.toFixed(digits);
		if (Math.round(Number(text) * GIB) === memoryBytes) return text;
	}
	return String(memoryGiB);
}

function limitsDraft(limits: BotResourceLimits): LimitsDraft {
	return {
		cpus: String(limits.cpus),
		memoryGiB: formatMemoryGiB(limits.memoryBytes),
		pids: String(limits.pids),
	};
}

/** The draft as limits, or the reason it is not valid yet. */
export function parseLimitsDraft(
	draft: LimitsDraft,
): BotResourceLimits | string {
	const cpus = Number(draft.cpus);
	const memory = Number(draft.memoryGiB);
	const pids = Number(draft.pids);
	if (!Number.isFinite(cpus) || cpus <= 0 || cpus > 1024)
		return 'CPUs must be more than 0.';
	if (!Number.isFinite(memory) || memory * GIB < 16 * 1024 * 1024)
		return 'Memory must be at least 16 MiB.';
	if (!Number.isInteger(pids) || pids < 1 || pids > 4_194_304)
		return 'Processes must be a whole number of at least 1.';
	return { cpus, memoryBytes: Math.round(memory * GIB), pids };
}

export function EnvironmentSettingsCard({
	server,
	bot,
	reloadKey,
	onSaved,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	reloadKey: unknown;
	onSaved: () => void;
}>) {
	const [settings, setSettings] = useState<BotEnvironmentSettings>();
	const [draft, setDraft] = useState<LimitsDraft>();
	const [error, setError] = useState<string>();
	const [busy, setBusy] = useState(false);
	// Limits also save after a second without typing (rule 33). A draft is
	// tried once: one the server refused waits for Try again or another key,
	// and one typed while a save was running is saved when that save ends.
	const saveLimitsRef = useRef<() => void>(() => {});
	const triedDraft = useRef<LimitsDraft | undefined>(undefined);
	useEffect(() => {
		if (draft === undefined || busy || draft === triedDraft.current) return;
		const timer = setTimeout(() => saveLimitsRef.current(), 1_000);
		return () => clearTimeout(timer);
	}, [draft, busy]);

	const load = useCallback(() => {
		server.environment
			.settings(bot.id)
			.then((next) => {
				setSettings(next);
				setDraft(limitsDraft(next.limits));
			})
			.catch((cause: unknown) => setError(refusalText(cause)));
	}, [server.environment, bot.id]);
	useEffect(load, [load, reloadKey]);

	const save = (
		patch: Omit<
			Parameters<ServerBots['environment']['setSettings']>[0],
			'botId'
		>,
	) => {
		if (settings === undefined) return;
		// Saving another setting never throws away a limit that is typed and
		// not saved yet, whether it is still valid or not.
		const keepDraft =
			patch.limits !== undefined ||
			(draft !== undefined &&
				JSON.stringify(draft) !== JSON.stringify(limitsDraft(settings.limits)));
		setBusy(true);
		setError(undefined);
		server.environment
			.setSettings({
				botId: bot.id,
				expectedRevision: settings.revision,
				...patch,
			})
			.then((next) => {
				setSettings(next);
				// A limit saved on leaving its field keeps what is typed: the
				// person may already be in the next field.
				if (!keepDraft) setDraft(limitsDraft(next.limits));
				onSaved();
			})
			.catch((cause: unknown) => {
				if (refusalCode(cause) === 'conflict') {
					setError(
						'These settings changed elsewhere. They have been read again.',
					);
					load();
				} else setError(refusalText(cause));
			})
			.finally(() => setBusy(false));
	};

	if (settings === undefined || draft === undefined)
		return error ? (
			<Banner
				role="alert"
				title="The environment settings could not be read"
				detail={error}
			/>
		) : null;

	const parsed = parseLimitsDraft(draft);
	const invalid = typeof parsed === 'string' ? parsed : undefined;
	const limitsDirty =
		typeof parsed !== 'string' &&
		(parsed.cpus !== settings.limits.cpus ||
			parsed.memoryBytes !== settings.limits.memoryBytes ||
			parsed.pids !== settings.limits.pids);
	const idle = String(settings.idleStopMs);
	/**
	 * Limits save on their own: a second after the last key, when a field is
	 * left, or on Enter (rule 33).
	 * A wrong value saves nothing and says why on its field.
	 */
	const saveLimits = () => {
		if (typeof parsed === 'string' || !limitsDirty || busy) return;
		triedDraft.current = draft;
		save({ limits: parsed });
	};
	saveLimitsRef.current = saveLimits;

	return (
		<div data-terminay-bot-env-settings={settings.revision}>
			<Section title="Settings">
				{error ? (
					<Banner
						role="alert"
						title="The settings were not saved"
						detail={error}
						{...(limitsDirty
							? { action: { label: 'Try again', onPress: saveLimits } }
							: {})}
					/>
				) : null}
				<Form card label="Settings">
					<Row
						wrap
						title="Shared container engine"
						detail="New containers are labelled for this bot. It can also control other containers on the engine."
						data-terminay-bot-engine-access="proxy"
					/>
					<Choice
						label="Stop when idle for"
						help="No session, shell, or desktop viewer"
						value={idle}
						off={busy}
						options={[
							...(IDLE_STOP_CHOICES.some((c) => c.value === settings.idleStopMs)
								? []
								: [{ value: idle, label: idleLabel(settings.idleStopMs) }]),
							...IDLE_STOP_CHOICES.map((choice) => ({
								value: String(choice.value),
								label: choice.label,
							})),
						]}
						onChange={(value) =>
							save({ idleStopMs: value === 'null' ? null : Number(value) })
						}
						data={{ 'data-terminay-bot-env-idle': 'true' }}
					/>
				</Form>
			</Section>
			<Section title="Limits">
				<div data-terminay-bot-env-limits="true">
					<Form
						card
						label="Limits"
						onSubmit={() => {
							if (invalid !== undefined)
								return invalid.startsWith('CPUs')
									? 'cpus'
									: invalid.startsWith('Memory')
										? 'memory'
										: 'pids';
							saveLimits();
							return undefined;
						}}
					>
						<Field
							label="CPUs"
							name="cpus"
							inputMode="decimal"
							value={draft.cpus}
							onChange={(cpus) => setDraft({ ...draft, cpus })}
							onBlur={saveLimits}
							error={invalid?.startsWith('CPUs') ? invalid : undefined}
							data={{ 'data-terminay-bot-env-limit': 'cpus' }}
						/>
						<Field
							label="Memory, in GiB"
							name="memory"
							inputMode="decimal"
							value={draft.memoryGiB}
							onChange={(memoryGiB) => setDraft({ ...draft, memoryGiB })}
							onBlur={saveLimits}
							error={invalid?.startsWith('Memory') ? invalid : undefined}
							data={{ 'data-terminay-bot-env-limit': 'memory' }}
						/>
						<Field
							label="Processes"
							name="pids"
							inputMode="numeric"
							value={draft.pids}
							onChange={(pids) => setDraft({ ...draft, pids })}
							onBlur={saveLimits}
							error={invalid?.startsWith('Processes') ? invalid : undefined}
							data={{ 'data-terminay-bot-env-limit': 'pids' }}
						/>
						<Row
							wrap
							title={
								settings.limitsEnforced
									? 'New limits apply when the container is recreated'
									: 'This engine does not enforce limits'
							}
							{...(invalid !== undefined
								? { detail: 'Not saved. Correct the field above.' }
								: limitsDirty
									? { detail: 'Not saved yet. It saves when you stop typing or leave the field.' }
									: {})}
							data-terminay-bot-env-limits-state={
								limitsDirty || invalid !== undefined ? 'unsaved' : 'saved'
							}
						/>
					</Form>
				</div>
			</Section>
		</div>
	);
}
