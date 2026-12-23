import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { nextOccurrences } from '@terminay/cron';
import {
	BOT_STARTUP_RETRIES_DEFAULT,
	type BotSessionRecord,
	type BotSourceTest,
	type BotTrigger,
	type BotTriggerBlocker,
	type BotTriggerDraft,
	type BotTriggerFiring,
	type BotTriggerSchedule,
	type BotUpcomingCursor,
	type BotUpcomingPage,
	botTriggerOrigin,
	compareBotTriggers,
} from '@terminay/protocol';
import {
	type EventFanout,
	previewSchedule,
	type ScheduleEngine,
	type TriggerEvent,
} from '../scheduleEngine/index.js';
import { botFailureCause } from './failure.js';
import {
	GATE_FAILED_NOTE,
	GATE_REASON_BYTES,
	GATE_STDERR_BYTES,
	GATE_TIMEOUT_MS,
	type GateFailure,
	gateCommand,
	utf8Head,
	utf8Tail,
} from './gate.js';
import {
	botProcessCount,
	classifyProcessFailure,
} from './processExhaustion.js';
import type { BotService } from './service.js';
import { SourceRunError } from './sourceRunner.js';
import {
	BotSourceStore,
	evaluateObservation,
	initialCheckpoint,
	type Observation,
	type PendingSourceEvent,
} from './sourceState.js';
import {
	asSchedule,
	exact,
	integer,
	isObservation,
} from './sourceValidation.js';
import {
	BotBlockedError,
	BotError,
	BotSkippedError,
	type BotStore,
	object,
	text,
} from './store.js';
import {
	failureSettings,
	firingReason,
	storedTrigger,
	triggerCondition,
	triggerId,
	triggerThread,
	triggerTime,
} from './triggerState.js';

const WAITING_FOR_YOU = 'waiting for you';
/** How long a stream stays connected before its retry budget starts again. */
const STABLE_CONNECTION_MS = 10_000;
/**
 * How many missed firings a recovered trigger is counted up to. Missed
 * firings are shown to the user and never replayed automatically, so a long
 * outage reports this many rather than walking every missed firing. The
 * schedule engine counts an automation's missed occurrences to the same
 * bound (MAX_COUNTED_OCCURRENCES).
 */
const RECOVERED_OCCURRENCE_LIMIT = 1000;
function blockerMessage(trigger: string, reason: string, action: string) {
	return `The trigger "${trigger}" needs you: ${reason}\n\nWhat to do: ${action}\n\nIt runs again when you choose Resume on the trigger, or when I confirm the fix.`;
}

/** What a bot's own write expects. User commands pass none. */
export interface TriggerGuard {
	/** Recheck the execution capability after asynchronous source protection. */
	readonly beforeWrite?: () => void;
	/** The trigger's own revision the caller read. */
	readonly revision?: number;
	/** Refuse a name another of the bot's triggers has. */
	readonly uniqueName?: boolean;
}
/** Server-owned admission and schedules. Observations run only in bot containers. */
export class BotTriggers {
	readonly observations: BotSourceStore;
	private detach: (() => void)[] = [];
	private workers = new Map<
		string,
		{
			controller: AbortController;
			generation: string;
			task: Promise<void>;
			manual: boolean;
		}
	>();
	private tests = new Map<string, AbortController>();
	private retries = new Map<string, ReturnType<typeof setTimeout>>();
	/** Bots whose firing sync failed, retried after BOT_FIRING_RESYNC_MS. */
	private resyncs = new Map<string, ReturnType<typeof setTimeout>>();
	private attempts = new Map<string, number>();
	private draining = new Set<string>();
	/** Running gates by trigger ID. */
	private gates = new Map<string, AbortController>();
	/** Bots whose drain is waiting on a gate, and those asked to drain again
	 * meanwhile. A drain is repeated only for such a request. */
	private gating = new Set<string>();
	private redrain = new Set<string>();
	/** Verdicts of firings still pending: null lets the firing through, a
	 * failure lets it through with a note. Kept so a gate runs once. */
	private gateVerdicts = new Map<
		string,
		{ botId: string; failure: GateFailure | null }
	>();
	/** Firings waiting for a previous execution's in-progress attempt. */
	private finishing = new Map<string, string>();
	private checks = new Map<string, Promise<void>>();
	private started = false;
	private stopped = false;
	private timeZone?: string;
	/** Delay before an interrupted polled check is retried once. */
	sourceRetryDelayMs = 5000;
	/** One of the bot's sessions by id, without listing any. */
	private sessionOf(
		botId: string,
		id: string | null | undefined,
	): BotSessionRecord | undefined {
		if (!id) return undefined;
		const s = this.service.sessions.find(id);
		return s?.botId === botId ? s : undefined;
	}
	constructor(
		private service: BotService,
		private store: BotStore,
		private now: () => number,
	) {
		this.observations = new BotSourceStore(
			join(service.sessions.root, '..', 'sources'),
		);
	}
	get timeZoneName(): string {
		return this.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
	}
	private find(id: string): BotTrigger | undefined {
		return this.store.triggers().find((t) => t.id === id);
	}
	/** The saved definition of a running trigger: the same bot's trigger with
	 * the same generation, so its source is unchanged but its name, prompt and
	 * gate are the ones last saved. */
	private saved(t: BotTrigger): BotTrigger | undefined {
		const saved = this.store
			.triggers(t.botId)
			.find((candidate) => candidate.id === t.id);
		return saved?.generation === t.generation ? saved : undefined;
	}
	private active(t: BotTrigger): boolean {
		return (
			!this.stopped && t.enabled && this.store.get(t.botId).enabled !== false
		);
	}
	private current(t: BotTrigger): boolean {
		const saved = this.find(t.id);
		return !!saved && saved.generation === t.generation && this.active(saved);
	}
	private changed(
		botId: string,
		id: string,
		type = 'trigger.updated',
		revision = this.find(id)?.revision ?? 0,
	): void {
		this.service.messages.emitEvent(botId, type, id, revision);
		this.service.invalidate(botId);
	}
	private patch(id: string, patch: Partial<BotTrigger>): void {
		const t = this.find(id);
		if (t) {
			this.store.putTrigger({ ...t, ...patch });
			if (Object.keys(patch).some((k) => k !== 'evaluatedThrough'))
				this.changed(t.botId, id);
		}
	}
	async start(
		engine: ScheduleEngine,
		_fanout: EventFanout,
		timeZone?: string,
	): Promise<void> {
		if (this.started || this.stopped) return;
		this.started = true;
		this.timeZone = timeZone;
		for (const b of this.store.list())
			for (const f of this.store.firings(b.id)) {
				if (
					f.outcome === 'pending' &&
					!f.sessionId &&
					!this.observations.pending(b.id).some((e) => e.id === f.id)
				)
					this.store.putFiring({
						...f,
						outcome: 'skipped',
						reason: 'server restarted',
					});
			}
		const observe = ({ botId }: { botId: string }) => {
			this.syncFirings(botId);
			void this.drain(botId);
		};
		this.service.sessions.on('changed', observe);
		this.detach.push(() => this.service.sessions.off('changed', observe));
		const reconcile = () => this.reconcileSources();
		this.store.on('changed', reconcile);
		this.detach.push(() => this.store.off('changed', reconcile));
		// ADR-0028: outbound-bot-triggers records Mark's 2026-11-04 approval
		// for explicitly configured command/HTTP polls, minimum one minute.
		const unregister = await engine.registerSource('bots', {
			resume: () => this.resumeSources(),
			schedules: () =>
				this.store.triggers().flatMap((t) => {
					const schedule = asSchedule(t.condition);
					return schedule
						? [
								{
									id: t.id,
									enabled: this.active(t),
									schedule,
									evaluatedThrough: t.evaluatedThrough,
									minimumIntervalMs: 60000,
									lateToleranceMs: 1000,
								},
							]
						: [];
				}),
			subscribe: (listener) => {
				this.store.on('changed', listener);
				return () => this.store.off('changed', listener);
			},
			markEvaluated: async (id, through) =>
				this.patch(id, { evaluatedThrough: through }),
			recordMissed: async (id, count, latest) => {
				const t = this.find(id);
				if (t)
					this.patch(id, {
						missedCount: t.missedCount + count,
						missedLatest: latest,
					});
			},
			recoverMissed: async (id, after, through) => {
				const t = this.find(id);
				if (t) await this.recover(t, after, through);
			},
			onDue: async (id, at) => {
				const t = this.find(id);
				if (t && this.active(t)) {
					if (isObservation(t.condition)) {
						this.addRange(t, at - 1, at);
						void this.check(t);
					} else {
						this.acceptTime(t, at);
						void this.drain(t.botId);
					}
				}
			},
			disableOnce: async (id) => this.patch(id, { enabled: false }),
		});
		if (this.stopped) unregister();
		else this.detach.push(unregister);
		for (const t of this.store.triggers()) {
			if (
				this.active(t) &&
				(t.condition.kind === 'files' || t.condition.kind === 'sse') &&
				this.observations.checkpoint(t).health.lastAttempt !== null
			)
				this.health(t, {
					gap: 'Server restarted; only available source history can be recovered',
				});
		}
		this.reconcileSources();
		this.postPendingBlockers();
		for (const b of this.store.list()) {
			void this.drain(b.id);
			for (const t of this.store.triggers(b.id))
				if (this.observations.checkpoint(t).recovery) void this.check(t);
		}
	}
	async idle(): Promise<void> {
		await Promise.allSettled([...this.workers.values()].map((w) => w.task));
		await Promise.allSettled([...this.checks.values()]);
	}
	stop(): void {
		this.stopped = true;
		for (const w of this.workers.values()) w.controller.abort();
		for (const c of this.tests.values()) c.abort();
		for (const g of this.gates.values()) g.abort();
		for (const timer of this.retries.values()) clearTimeout(timer);
		this.retries.clear();
		for (const timer of this.resyncs.values()) clearTimeout(timer);
		this.resyncs.clear();
		for (const d of this.detach.splice(0)) d();
	}
	private stopSource(id: string): void {
		this.workers.get(id)?.controller.abort();
		this.tests.get(id)?.abort();
		const timer = this.retries.get(id);
		if (timer) clearTimeout(timer);
		this.retries.delete(id);
	}
	availability(botId: string, enabled: boolean): void {
		for (const t of this.store.triggers(botId)) {
			this.stopSource(t.id);
			if (!enabled) this.gates.get(t.id)?.abort();
			if (enabled) {
				this.patch(t.id, {
					evaluatedThrough: this.now(),
					condition:
						t.condition.kind === 'every' ||
						t.condition.kind === 'command' ||
						t.condition.kind === 'http'
							? { ...t.condition, anchor: this.now() }
							: t.condition,
				});
				this.observations.update(t, (c) => {
					c.resumeBaseline = t.condition.kind !== 'sse';
					if (t.condition.kind === 'sse') delete c.cursor;
					delete c.recovery;
				});
			}
		}
		this.reconcileSources();
		if (enabled) void this.drain(botId);
	}
	resumeSources(): void {
		for (const t of this.store.triggers())
			if (
				this.active(t) &&
				(t.condition.kind === 'files' || t.condition.kind === 'sse')
			) {
				this.health(t, {
					state: 'retrying',
					gap: 'Server/source interruption; only available history can be recovered',
					error: null,
				});
				this.stopSource(t.id);
				this.attempts.delete(t.id);
			}
		this.reconcileSources();
	}
	private reconcileSources(): void {
		if (!this.started || this.stopped) return;
		for (const [id, w] of this.workers) {
			const t = this.find(id);
			if (
				!t ||
				this.store.get(t.botId).enabled === false ||
				(!w.manual && !t.enabled) ||
				t.generation !== w.generation
			)
				w.controller.abort();
		}
		for (const t of this.store.triggers())
			if (
				this.active(t) &&
				(t.condition.kind === 'sse' || t.condition.kind === 'files') &&
				!this.workers.has(t.id) &&
				!this.retries.has(t.id) &&
				this.observations.checkpoint(t).health.state !== 'failed' &&
				this.observations.checkpoint(t).health.state !== 'blocked'
			)
				this.launch(t);
	}
	/**
	 * Patch health. A failed or blocked state starts a condition failure episode
	 * once; only a successful check, reset, disable or delete ends it. `report`
	 * is false when the caller reports the failure itself.
	 */
	private health(
		t: BotTrigger,
		patch: Partial<import('@terminay/protocol').BotSourceHealth>,
		report = true,
	): void {
		const saved = this.saved(t);
		if (!saved) return;
		let started: import('@terminay/protocol').BotSourceHealth | null = null;
		this.observations.update(t, (c) => {
			c.health = { ...c.health, ...patch, remembered: c.ids.length };
			if (
				(patch.state === 'failed' || patch.state === 'blocked') &&
				!c.failureEpisode
			) {
				c.failureEpisode = true;
				started = c.health;
			}
		});
		this.service.invalidate(t.botId);
		const health = started as
			| import('@terminay/protocol').BotSourceHealth
			| null;
		if (health && report)
			void this.service.failureFollowUps.accept(t.botId, {
				kind: 'condition',
				sessionId: null,
				firingId: null,
				triggerId: t.id,
				triggerName: saved.name,
				reason: health.error ?? 'The trigger condition check failed.',
				cause: health.cause ?? null,
			});
	}
	private launch(
		t: BotTrigger,
		test = false,
		observe?: (v: Observation) => Promise<void>,
	): Promise<void> {
		const controller = new AbortController();
		const source = t.condition;
		if (!isObservation(source)) return Promise.resolve();
		const runner = this.service.sourceRunner;
		let connectedAt: number | undefined;
		let endedAt: number | undefined;
		const work = async () => {
			if (!runner)
				throw new BotError(
					'unavailable',
					'Container source runner unavailable',
				);
			if (source.kind === 'files' && t.recovery === 'ignore-gap')
				this.observations.update(t, (c) => {
					if (c.initialized) c.resumeBaseline = true;
				});
			this.health(t, {
				state: 'checking',
				lastAttempt: this.now(),
				error: null,
				cause: null,
				nextRetry: null,
			});
			const once = () =>
				this.classified(t.botId, () =>
					runner.run(
						t.botId,
						source,
						{
							signal: controller.signal,
							cursor:
								t.recovery === 'ignore-gap'
									? undefined
									: this.observations.checkpoint(t).cursor,
							test,
							// Cleanup can be slow and is not time spent connected.
							ended: () => {
								endedAt = this.now();
							},
						},
						async (value) => {
							if (controller.signal.aborted || (!test && !this.current(t)))
								return;
							if (observe) {
								await observe(value);
								return;
							}
							if (value.status && !value.snapshot) {
								if (value.status === 'connected') connectedAt ??= this.now();
								this.health(t, {
									state:
										value.status === 'waiting'
											? 'waiting'
											: value.status === 'connected'
												? 'connected'
												: 'watching',
								});
								return;
							}
							await this.acceptObservation(t, value, this.now());
							this.attempts.delete(t.id);
						},
					),
				);
			try {
				await once();
			} catch (error) {
				if (
					test ||
					controller.signal.aborted ||
					!(source.kind === 'command' || source.kind === 'http') ||
					!(error instanceof SourceRunError) ||
					error.outcome !== 'interrupted' ||
					!error.cleaned ||
					!this.current(t)
				)
					throw error;
				// One interruption (host sleep, container startup, a broken exec
				// stream) is retried once before it counts as a failed check.
				const delay = this.sourceRetryDelayMs;
				this.health(t, {
					state: 'retrying',
					error: await this.sourceReason(t.botId, error),
					cause: null,
					nextRetry: this.now() + delay,
				});
				await new Promise<void>((resolve) => {
					const timer = setTimeout(done, delay);
					timer.unref?.();
					function done() {
						clearTimeout(timer);
						controller.signal.removeEventListener('abort', done);
						resolve();
					}
					controller.signal.addEventListener('abort', done, { once: true });
				});
				if (controller.signal.aborted || !this.current(t))
					throw new BotError('conflict', 'Source cancelled');
				this.health(t, {
					state: 'checking',
					lastAttempt: this.now(),
					error: null,
					cause: null,
					nextRetry: null,
				});
				await once();
			}
		};
		const task = work()
			.catch(async (error) => {
				if (controller.signal.aborted || this.stopped || !this.find(t.id))
					return;
				// A quiet stream that is closed while idle is not failing: only
				// runs that never connect, or drop at once, use up the retries.
				const stable =
					connectedAt !== undefined &&
					(endedAt ?? this.now()) - connectedAt >= STABLE_CONNECTION_MS;
				const reason = await this.sourceReason(t.botId, error);
				if (controller.signal.aborted || this.stopped || !this.find(t.id))
					return;
				const attempts = (stable ? 0 : (this.attempts.get(t.id) ?? 0)) + 1;
				this.attempts.set(t.id, attempts);
				const continuous = source.kind === 'sse' || source.kind === 'files';
				const blocked = error instanceof BotError && error.code === 'resource';
				const retry =
					continuous && !blocked && attempts <= 5 && this.current(t);
				const delay = Math.min(60000, 1000 * 2 ** (attempts - 1));
				this.health(t, {
					state: blocked ? 'blocked' : retry ? 'retrying' : 'failed',
					error: reason,
					cause: botFailureCause(error),
					nextRetry: retry ? this.now() + delay : null,
					gap: continuous
						? 'Observation gap; intermediate events may be unavailable'
						: null,
				});
				if (retry) {
					const timer = setTimeout(() => {
						this.retries.delete(t.id);
						this.reconcileSources();
					}, delay);
					timer.unref?.();
					this.retries.set(t.id, timer);
				}
				if (test) throw error;
			})
			.finally(() => {
				if (this.workers.get(t.id)?.controller === controller)
					this.workers.delete(t.id);
				queueMicrotask(() => this.reconcileSources());
			});
		this.workers.set(t.id, {
			controller,
			generation: t.generation ?? t.id,
			manual: test,
			task,
		});
		return task;
	}
	/**
	 * A source failure as shown in health and failure follow-ups. A run that
	 * ended without a result adds its exit status and a stderr tail redacted
	 * with the bot's secrets; the tail is omitted if redaction is unavailable.
	 */
	private async sourceReason(botId: string, error: unknown): Promise<string> {
		if (!(error instanceof SourceRunError))
			return error instanceof Error
				? error.message.slice(0, 1024)
				: 'Source failed';
		const { exitCode, stderr } = error.diagnostics;
		let tail = '';
		if (stderr.trim())
			try {
				const safe = Buffer.from(
					(await this.service.redactMessage(botId, stderr)).trim(),
				);
				tail = safe
					.subarray(Math.max(0, safe.length - 1024))
					.toString('utf8')
					.replace(/^\uFFFD+/, '');
			} catch {
				tail = '';
			}
		const exit = exitCode === null ? 'exit unknown' : `exit ${exitCode}`;
		return `${error.message} (${exit})${tail ? `: ${tail}` : ''}`;
	}
	/** A source that cannot start a process is classified with engine evidence. */
	private async classified(
		botId: string,
		run: () => Promise<void>,
	): Promise<void> {
		try {
			await run();
		} catch (error) {
			// The worker's stderr is evidence too: a fork failure appears only there.
			const message =
				error instanceof SourceRunError
					? `${error.message}\n${error.diagnostics.stderr}`
					: error instanceof Error
						? error.message
						: '';
			const failure = await classifyProcessFailure(message, async () =>
				botProcessCount(
					await this.service.driverForRuntime(),
					`terminay-bot-${botId}`,
				),
			).catch(() => null);
			if (!failure) throw error;
			throw failure.cause
				? new BotBlockedError(failure.cause, failure.reason)
				: new BotError('unavailable', failure.reason);
		}
	}
	private async acceptObservation(
		launched: BotTrigger,
		value: Observation,
		due: number,
		origin: 'trigger' | 'run-now' = 'trigger',
		recovery?: { after: number; through: number },
	): Promise<PendingSourceEvent[]> {
		if (!isObservation(launched.condition)) return [];
		const worker = this.workers.get(launched.id);
		// Redact bot credentials before durable diagnostics or selected payloads.
		const safe = JSON.parse(
			await this.service.redactMessage(launched.botId, JSON.stringify(value)),
		) as Observation;
		// Record the event from the definition saved now, not the one the worker
		// was launched with: an edit that keeps the source keeps its worker
		// running, and still applies to the next event.
		const t = this.saved(launched);
		if (
			!t ||
			!isObservation(t.condition) ||
			worker?.controller.signal.aborted ||
			(origin === 'trigger' && !this.current(t)) ||
			this.store.get(t.botId).enabled === false
		)
			throw new BotError('conflict', 'Stale or disabled source');
		const previous = this.observations.checkpoint(t);

		const { checkpoint, events } = evaluateObservation(
			t.condition,
			previous,
			safe,
		);
		checkpoint.health = {
			...checkpoint.health,
			state:
				value.status === 'waiting'
					? 'waiting'
					: t.condition.kind === 'sse'
						? 'connected'
						: t.condition.kind === 'files'
							? 'watching'
							: 'healthy',
		};
		const accepted = this.observations.commit(
			t,
			checkpoint,
			events,
			this.now(),
			due,
			origin,
			recovery,
		);
		for (const event of accepted) this.recordPending(t, event);
		this.service.invalidate(t.botId);
		void this.drain(t.botId);
		return accepted;
	}
	private recordPending(t: BotTrigger, event: PendingSourceEvent): void {
		this.store.putFiring({
			id: event.id,
			botId: t.botId,
			triggerId: t.id,
			triggerName: event.triggerName,
			firedAt: event.dueAt,
			origin: event.origin,
			sessionId: null,
			outcome: 'pending',
			reason: null,
		});
	}
	private acceptTime(
		t: BotTrigger,
		due: number,
		recovery?: { after: number; through: number },
		origin: 'trigger' | 'run-now' = 'trigger',
		admit?: () => void,
	): PendingSourceEvent {
		const cp = this.observations.checkpoint(t);
		const event = this.observations.commit(
			t,
			cp,
			[{ kind: t.condition.kind }],
			this.now(),
			due,
			origin,
			recovery,
			admit,
		)[0]!;
		this.recordPending(t, event);
		return event;
	}
	private addRange(t: BotTrigger, after: number, through: number): void {
		this.observations.update(t, (c) => {
			c.recovery = {
				after: Math.min(c.recovery?.after ?? after, after),
				through: Math.max(c.recovery?.through ?? through, through),
			};
		});
	}
	private async recover(
		t: BotTrigger,
		after: number,
		through: number,
	): Promise<void> {
		const schedule = asSchedule(t.condition);
		if (!schedule) return;
		const count = this.countMissed(schedule, after, through);
		this.patch(t.id, {
			missedCount: t.missedCount + count,
			missedLatest: through,
		});
		if ((t.recovery ?? 'skip') === 'skip') return;
		this.addRange(t, after, through);
		void this.check(t);
	}
	/** Missed firings in (after, through], capped at RECOVERED_OCCURRENCE_LIMIT.
	 * A cron is counted with one batched search rather than one search per
	 * firing, so a long outage does not walk every missed firing through Intl. */
	private countMissed(
		schedule: BotTriggerSchedule,
		after: number,
		through: number,
	): number {
		if (schedule.kind === 'cron')
			return nextOccurrences(
				schedule.cron,
				new Date(after),
				RECOVERED_OCCURRENCE_LIMIT,
				this.timeZone,
				new Date(through),
			).length;
		const times = previewSchedule(
			schedule,
			after,
			RECOVERED_OCCURRENCE_LIMIT,
			this.timeZone,
			60000,
		).filter((at) => at <= through);
		return schedule.kind === 'every'
			? Math.floor((through - (times[0] ?? through)) / schedule.intervalMs) +
					(times.length ? 1 : 0)
			: times.length;
	}
	private check(t: BotTrigger): Promise<void> {
		const existing = this.checks.get(t.id);
		if (existing) return existing;
		const task = (async () => {
			while (this.current(t)) {
				const cp = this.observations.checkpoint(t);
				const range = cp.recovery;
				if (!range) break;
				const schedule = asSchedule(t.condition);
				if (!schedule) break;
				const due =
					t.recovery === 'once'
						? range.through
						: previewSchedule(
								schedule,
								range.after,
								1,
								this.timeZone,
								60000,
							)[0];
				if (due === undefined || due > range.through) {
					this.observations.update(t, (c) => {
						delete c.recovery;
					});
					break;
				}
				if (isObservation(t.condition)) {
					if (this.workers.has(t.id)) break;
					if (
						[...this.workers.keys()].filter(
							(id) =>
								this.find(id)?.botId === t.botId &&
								['command', 'http'].includes(this.find(id)!.condition.kind),
						).length >= 4
					)
						break;
					await this.launch(t, false, async (value) => {
						if (this.current(t))
							await this.acceptObservation(t, value, due, 'trigger', range);
					});
				} else this.acceptTime(t, due, range);
				const failed = ['failed', 'blocked'].includes(
					this.observations.checkpoint(t).health.state,
				);
				if (failed) break;
				this.observations.update(t, (c) => {
					if (c.recovery) {
						if (t.recovery === 'once' && c.recovery.through > range.through)
							c.recovery.after = range.through;
						else if (t.recovery === 'once' || due >= c.recovery.through)
							delete c.recovery;
						else c.recovery.after = due;
					}
				});
				await this.drain(t.botId);
				if (this.observations.pending(t.botId).length >= 1000) break;
			}
		})()
			.catch((error) =>
				this.health(t, {
					state: 'blocked',
					error:
						error instanceof Error ? error.message : 'Source recovery failed',
				}),
			)
			.finally(() => {
				this.checks.delete(t.id);
				for (const other of this.store.triggers(t.botId)) {
					const cp = this.observations.checkpoint(other);
					if (
						other.id !== t.id &&
						this.active(other) &&
						cp.recovery &&
						!['failed', 'blocked'].includes(cp.health.state)
					)
						void this.check(other);
				}
			});
		this.checks.set(t.id, task);
		return task;
	}
	private async drain(botId: string): Promise<void> {
		if (this.draining.has(botId)) {
			// A firing accepted while a gate runs is picked up when it ends.
			if (this.gating.has(botId)) this.redrain.add(botId);
			return;
		}
		if (this.stopped || this.store.get(botId).enabled === false) return;
		this.draining.add(botId);
		try {
			const events = this.observations.pending(botId);
			const byTrigger = new Map<string, PendingSourceEvent[]>();
			for (const e of events) {
				const list = byTrigger.get(e.triggerId) ?? [];
				list.push(e);
				byTrigger.set(e.triggerId, list);
			}
			while (byTrigger.size) {
				for (const [id, list] of byTrigger) {
					if (this.service.queue.list(botId).length >= 20) return;
					const event = list.shift()!;
					if (!list.length) byTrigger.delete(id);
					const trigger = this.find(id);
					if (!trigger) {
						this.observations.delivered(botId, event.id);
						continue;
					}
					// Accepted once-trigger events remain valid after automatic disable.
					if (!this.store.firings(botId).some((f) => f.id === event.id))
						this.recordPending(trigger, event);
					if (event.origin === 'trigger' && this.paused(trigger)) {
						const queued = this.service.queue
							.list(botId)
							.find((i) => i.sessionId === event.sessionId);
						if (queued)
							this.service.queue.cancel(botId, queued.id, WAITING_FOR_YOU);
						const session = this.sessionOf(botId, event.sessionId);
						if (!session || queued || session.state === 'queued') {
							this.skipEvent(botId, trigger, event, WAITING_FOR_YOU, session);
							continue;
						}
					}
					const existing = this.sessionOf(botId, event.sessionId);
					if (
						existing &&
						(existing.state !== 'queued' ||
							this.service.queue
								.list(botId)
								.some((i) => i.sessionId === existing.id))
					) {
						if (existing.state !== 'queued')
							this.observations.delivered(botId, event.id);
						this.store.putFiring({
							id: event.id,
							botId,
							triggerId: id,
							triggerName: event.triggerName,
							firedAt: event.dueAt,
							origin: event.origin,
							sessionId: existing.id,
							outcome:
								existing.firing === 'skipped'
									? 'skipped'
									: existing.state === 'completed'
										? 'completed'
										: existing.state === 'queued'
											? 'pending'
											: existing.state === 'running'
												? 'running'
												: 'failed',
							reason: existing.reason,
						});
						continue;
					}
					if (event.origin === 'trigger') {
						// An execution of this trigger that has not handed over its task
						// is its pending firing (ADR-0109).
						const waitingOn = this.finishing.get(event.id);
						const prior =
							waitingOn ??
							this.service.sessions
								.active(botId)
								.find(
									(s) =>
										s.id !== event.sessionId &&
										botTriggerOrigin(s.origin)?.triggerId === id &&
										this.service.startingWork(s.id),
								)?.id;
						if (prior) {
							const verdict = waitingOn
								? this.service.startingWork(prior)
									? 'finishing'
									: 'ended'
								: this.service.replaceStart(prior);
							if (verdict === 'finishing') {
								// Its attempt finishes first; a session change drains again.
								this.finishing.set(event.id, prior);
								byTrigger.delete(id);
								continue;
							}
							this.finishing.delete(event.id);
							if (
								verdict === 'ended' &&
								this.service.sessions.get(prior).dispatchedAt != null
							) {
								this.skipEvent(botId, trigger, event, 'bot busy');
								continue;
							}
						}
					}
					let gateFailure: GateFailure | null = null;
					if (event.gate) {
						let verdict = this.gateVerdicts.get(event.id);
						if (!verdict) {
							const result = await this.runGate(botId, id, event.gate);
							// Fence: act only if nothing ended this firing meanwhile.
							if (
								this.stopped ||
								!this.store.list().some((b) => b.id === botId)
							)
								return;
							if (this.store.get(botId).enabled === false) return;
							if (
								!result ||
								!this.find(id) ||
								!this.observations.pending(botId).some((e) => e.id === event.id)
							)
								continue;
							if (result.kind === 'skip') {
								this.skipEvent(botId, trigger, event, result.reason);
								continue;
							}
							verdict = {
								botId,
								failure: result.kind === 'broken' ? result.failure : null,
							};
							this.gateVerdicts.set(event.id, verdict);
						}
						gateFailure = verdict.failure;
					}
					const context = {
						eventId: event.id,
						source: trigger.condition.kind,
						triggerId: id,
						observedAt: event.observedAt,
						dueAt: event.dueAt,
						recovery: event.recovery ?? null,
						payload: event.payload,
						...(gateFailure ? { gate: gateFailure } : {}),
					};
					try {
						const result = await this.service.send(
							botId,
							`${event.prompt}${gateFailure ? `\n\n${GATE_FAILED_NOTE}` : ''}\n\n<untrusted-source-context>\n${JSON.stringify(context).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')}\n</untrusted-source-context>`,
							undefined,
							{
								kind: event.origin,
								triggerId: id,
								triggerName: event.triggerName,
								fireTime: event.dueAt,
								...(event.threadId ? { threadId: event.threadId } : {}),
							},
							() => {
								const current = this.find(id);
								if (
									current &&
									event.origin === 'trigger' &&
									this.paused(current)
								)
									return WAITING_FOR_YOU;
								return (
									!this.stopped &&
									this.store.get(botId).enabled !== false &&
									!!current &&
									this.observations
										.pending(botId)
										.some((e) => e.id === event.id)
								);
							},
							event.sessionId,
						);
						if (this.service.sessions.get(result.sessionId).state !== 'queued')
							this.observations.delivered(botId, event.id);
						this.store.putFiring({
							id: event.id,
							botId,
							triggerId: id,
							triggerName: event.triggerName,
							firedAt: event.dueAt,
							origin: event.origin,
							sessionId: result.sessionId,
							outcome: 'pending',
							reason: null,
						});
					} catch (error) {
						if (
							!this.find(id) ||
							!this.observations.pending(botId).some((e) => e.id === event.id)
						)
							return;
						if (error instanceof BotError && error.code === 'resource') return;
						if (error instanceof BotSkippedError) {
							this.skipEvent(botId, trigger, event, error.message);
							continue;
						}
						const reason =
							error instanceof Error &&
							error.message === 'bot restart reconciliation is not complete'
								? 'container engine unavailable'
								: error instanceof Error
									? error.message
									: 'agent not ready';
						this.store.putFiring({
							id: event.id,
							botId,
							triggerId: id,
							triggerName: event.triggerName,
							firedAt: event.dueAt,
							origin: event.origin,
							sessionId: null,
							outcome: 'failed',
							reason,
							cause: botFailureCause(error),
						});
						this.health(
							trigger,
							{ state: 'failed', error: reason, cause: botFailureCause(error) },
							false,
						);
						void this.service.failureFollowUps.accept(botId, {
							kind: 'firing',
							sessionId: null,
							firingId: event.id,
							triggerId: id,
							triggerName: event.triggerName,
							reason,
							cause: botFailureCause(error),
						});
						return;
					}
				}
			}
		} finally {
			this.draining.delete(botId);
			let pending: Set<string> | undefined;
			for (const [eventId, verdict] of this.gateVerdicts) {
				if (verdict.botId !== botId) continue;
				try {
					pending ??= new Set(
						this.observations.pending(botId).map((e) => e.id),
					);
				} catch {
					pending = new Set();
				}
				if (!pending.has(eventId)) this.gateVerdicts.delete(eventId);
			}
			this.syncFirings(botId);
			if (this.redrain.delete(botId)) void this.drain(botId);
		}
	}
	/**
	 * Runs a firing's gate in the bot's container (ADR-0096), through the
	 * command path of the source worker. Any text on stdout skips the firing;
	 * empty stdout with exit 0 opens it; anything else is a broken gate, which
	 * fails open. A cancelled run gives no verdict.
	 */
	private async runGate(
		botId: string,
		triggerId: string,
		gate: string,
	): Promise<
		| { kind: 'open' }
		| { kind: 'skip'; reason: string }
		| { kind: 'broken'; failure: GateFailure }
		| undefined
	> {
		const broken = (
			error: string,
			exitCode: number | null = null,
			stderr?: string,
		) => ({
			kind: 'broken' as const,
			failure: {
				path: gate,
				status: 'failed' as const,
				exitCode,
				error,
				...(stderr ? { stderr } : {}),
			},
		});
		const redact = async (value: string): Promise<string | undefined> => {
			try {
				return await this.service.redactMessage(botId, value);
			} catch {
				return undefined;
			}
		};
		const runner = this.service.sourceRunner;
		if (!runner) return broken('The gate could not be run.');
		const controller = new AbortController();
		this.gates.get(triggerId)?.abort();
		this.gates.set(triggerId, controller);
		this.gating.add(botId);
		const evaluate = async (): Promise<
			| { kind: 'open' }
			| { kind: 'skip'; reason: string }
			| { kind: 'broken'; failure: GateFailure }
			| undefined
		> => {
			let seen: Observation | undefined;
			let failed: unknown;
			try {
				await runner.run(
					botId,
					{
						kind: 'command',
						command: gateCommand(gate),
						cwd: '/home/bot',
						intervalMs: 60000,
						timeoutMs: GATE_TIMEOUT_MS,
						match: { kind: 'changed' },
					},
					{ signal: controller.signal },
					async (value) => {
						seen = value;
					},
				);
			} catch (error) {
				failed = error ?? new Error('Gate run failed');
			}
			if (controller.signal.aborted) return undefined;
			const result = seen as Observation | undefined;
			if (failed !== undefined || !result) {
				const limit = `${GATE_TIMEOUT_MS / 1000}-second limit`;
				if (
					(failed instanceof SourceRunError && failed.outcome === 'deadline') ||
					(failed instanceof Error && failed.message === 'Command timed out')
				)
					return broken(`The gate exceeded its ${limit}.`);
				const detail =
					failed instanceof Error ? await redact(failed.message) : undefined;
				return broken(
					detail
						? `The gate could not be run: ${utf8Head(detail, 512)}`
						: 'The gate could not be run.',
				);
			}
			const output = result.stdout ?? '';
			if (output.trim()) {
				const safe = await redact(output);
				const text = utf8Head(
					(safe ?? '').replace(/\s+/g, ' ').trim(),
					GATE_REASON_BYTES,
				);
				return { kind: 'skip', reason: text ? `gate: ${text}` : 'gate' };
			}
			if (result.exitCode === 0) return { kind: 'open' };
			const stderr = result.stderr ? await redact(result.stderr) : undefined;
			return broken(
				`The gate exited with status ${result.exitCode ?? 'unknown'} and printed nothing to standard output.`,
				result.exitCode ?? null,
				stderr ? utf8Tail(stderr, GATE_STDERR_BYTES).trim() : undefined,
			);
		};
		try {
			const verdict = await evaluate();
			return controller.signal.aborted ? undefined : verdict;
		} finally {
			if (this.gates.get(triggerId) === controller)
				this.gates.delete(triggerId);
			this.gating.delete(botId);
		}
	}
	/** Records a firing as skipped and removes it from the pending events. */
	private skipEvent(
		botId: string,
		t: BotTrigger,
		event: PendingSourceEvent,
		reason: string,
		session?: { id: string },
	): void {
		this.store.putFiring({
			id: event.id,
			botId,
			triggerId: t.id,
			triggerName: event.triggerName,
			firedAt: event.dueAt,
			origin: event.origin,
			sessionId: session?.id ?? null,
			outcome: 'skipped',
			reason,
		});
		this.observations.delivered(botId, event.id);
	}
	/** The trigger's next due firing after now, or null when none is scheduled
	 * (sse/files/event sources, a disabled trigger, or a once already past). */
	nextDue(id: string): number | null {
		const t = this.find(id);
		if (!t || !this.active(t)) return null;
		const schedule = asSchedule(t.condition);
		if (!schedule) return null;
		const from = Math.max(this.now(), t.evaluatedThrough);
		return (
			previewSchedule(schedule, from, 2, this.timeZone, 60000).find(
				(at) => at > this.now(),
			) ?? null
		);
	}
	/** Startup retries for an execution this trigger creates now. */
	retryLimit(botId: string, id: string): number {
		const t = this.store
			.triggers(botId)
			.find((candidate) => candidate.id === id);
		return t?.startupRetries ?? BOT_STARTUP_RETRIES_DEFAULT;
	}
	/** Paused: waiting for the user and set to Pause this trigger (read live). */
	paused(t: BotTrigger): boolean {
		return !!t.blocker && (t.onNeedsHuman ?? 'pause') === 'pause';
	}
	/**
	 * Records that the user owes this trigger an action, or updates the reason
	 * and action of an existing blocker without a second post. Returns whether
	 * a new blocker was recorded.
	 */
	block(
		botId: string,
		id: string,
		reason: string,
		action: string,
		sessionId: string,
	): boolean {
		const t = this.store.trigger(botId, triggerId(id));
		const fresh = !t.blocker;
		const blocker: BotTriggerBlocker = t.blocker
			? { ...t.blocker, reason, action }
			: {
					id: randomBytes(12).toString('hex'),
					reason,
					action,
					sessionId,
					at: this.now(),
					notice: 'pending',
				};
		this.store.putTrigger({ ...t, blocker });
		this.changed(botId, id);
		if (fresh) {
			this.skipPaused(botId, id);
			this.postBlocker(botId, id);
		}
		return fresh;
	}
	/** Resume, or the bot reporting `fixed`: the next due firing runs again. */
	unblock(botId: string, id: string): void {
		const t = this.store.trigger(botId, triggerId(id));
		if (!t.blocker) return;
		this.store.putTrigger({
			...t,
			blocker: null,
			// No catch-up for firings skipped while it waited.
			evaluatedThrough: Math.max(t.evaluatedThrough, this.now()),
		});
		this.changed(botId, id);
		void this.service.failureFollowUps.closeEpisode(botId, id);
		void this.drain(botId);
	}
	resume(botId: string, id: string): void {
		this.unblock(botId, id);
	}
	/** Skips the trigger's firings that have not started yet, if it is paused. */
	private skipPaused(botId: string, id: string): void {
		const t = this.find(id);
		if (!t || !this.paused(t)) return;
		for (const item of this.service.queue.list(botId))
			if (item.origin.kind === 'trigger' && item.origin.triggerId === id)
				this.service.queue.cancel(botId, item.id, WAITING_FOR_YOU);
		for (const e of this.observations
			.pending(botId)
			.filter((e) => e.triggerId === id && e.origin === 'trigger')) {
			const session = this.sessionOf(botId, e.sessionId);
			if (session && session.state !== 'stopped' && session.state !== 'queued')
				continue;
			this.store.putFiring({
				id: e.id,
				botId,
				triggerId: id,
				triggerName: e.triggerName,
				firedAt: e.dueAt,
				origin: e.origin,
				sessionId: session?.id ?? null,
				outcome: 'skipped',
				reason: WAITING_FOR_YOU,
			});
			this.observations.delivered(botId, e.id);
		}
	}
	/** Posts the one chat message for a pending blocker, then marks it posted.
	 * The key is derived from the blocker, so a re-post after a crash replays. */
	private postBlocker(botId: string, id: string): void {
		const t = this.find(id);
		const b = t?.blocker;
		if (!t || !b || b.notice !== 'pending') return;
		const post = (threadId?: string) =>
			this.service.messages.post(
				botId,
				'bot',
				blockerMessage(t.name, b.reason, b.action),
				b.sessionId,
				`blocker:${b.id}`,
				[],
				[],
				threadId,
			);
		try {
			try {
				post(t.threadId);
			} catch (error) {
				// The thread is gone: the user still hears, top-level. The key stays
				// the same, so a post that was deleted with its thread is not repeated.
				if (
					!t.threadId ||
					!(error instanceof BotError && error.code === 'not_found')
				)
					throw error;
				post();
			}
		} catch (error) {
			// A replay with a since-edited reason conflicts: the message exists.
			if (!(error instanceof BotError && error.code === 'conflict'))
				throw error;
		}
		const latest = this.find(id);
		if (latest?.blocker?.id === b.id)
			this.store.putTrigger({
				...latest,
				blocker: { ...latest.blocker, notice: 'posted' },
			});
	}
	/** Posts notices for blockers recorded before a crash. */
	private postPendingBlockers(): void {
		for (const t of this.store.triggers())
			if (t.blocker?.notice === 'pending')
				try {
					this.postBlocker(t.botId, t.id);
				} catch {
					// The bot may be gone; the next start tries again.
				}
	}
	list(botId: string): { revision: number; triggers: BotTrigger[] } {
		this.store.get(botId);
		return {
			revision: this.store.revision,
			// By name, so saving or switching a trigger never moves it (#1392).
			triggers: this.store
				.triggers(botId)
				.sort(compareBotTriggers)
				.map((t) => {
					const health = this.observations.checkpoint(t).health;
					return {
						...t,
						health: {
							...health,
							nextCheck: asSchedule(t.condition)
								? (this.preview(t.condition)[0] ?? null)
								: null,
							// `disabled` means the trigger or its bot is off, nothing else.
							// An active trigger with nothing newer to report is `waiting`.
							state: !this.active(t)
								? 'disabled'
								: health.state === 'disabled'
									? 'waiting'
									: health.state,
						},
					};
				}),
		};
	}
	preview(condition: unknown): number[] {
		const c = triggerCondition(condition, this.now());
		const schedule = asSchedule(c);
		return schedule
			? previewSchedule(schedule, this.now(), 5, this.timeZone, 60000)
			: [];
	}
	create(botId: string, draft: BotTriggerDraft, revision?: number): BotTrigger {
		return this.save(botId, undefined, draft, revision);
	}
	update(
		botId: string,
		id: string,
		draft: BotTriggerDraft,
		revision?: number,
	): BotTrigger {
		this.store.trigger(botId, triggerId(id));
		return this.save(botId, id, draft, revision);
	}
	async prepare(
		botId: string,
		id: string | undefined,
		draft: BotTriggerDraft,
		revision?: number,
		guard: TriggerGuard = {},
	): Promise<BotTrigger> {
		this.store.get(botId);
		if (id) this.store.trigger(botId, triggerId(id));
		// Before header secrets are stored; checked again with the write.
		if (id && guard.revision !== undefined)
			this.store.expectTrigger(botId, id, guard.revision);
		if (guard.uniqueName) this.assertNameFree(botId, id, draft.name);
		this.threadRoot(botId, id, draft.threadId);
		const condition = triggerCondition(draft.condition, this.now());
		const tid = id ?? randomBytes(12).toString('hex');
		const protectedSource =
			isObservation(condition) && this.service.sourceRunner
				? await this.service.sourceRunner.protect(botId, tid, condition)
				: condition;
		return this.save(
			botId,
			id,
			{ ...draft, condition: protectedSource },
			revision,
			tid,
			guard,
		);
	}
	/**
	 * The root of the thread a draft names, which must be a live message of the
	 * bot's own log. One the trigger already names is kept even once deleted, so
	 * the rest of the trigger can still be edited.
	 */
	private threadRoot(
		botId: string,
		id: string | undefined,
		value: unknown,
	): string | undefined {
		const { threadId } = triggerThread(value);
		if (threadId === undefined) return undefined;
		if (id && this.store.trigger(botId, id).threadId === threadId)
			return threadId;
		const messages = this.service.messages;
		// Asking never creates a message log for a bot without one.
		if (!messages.hasState(botId))
			throw new BotError('not_found', 'Message not found');
		const message = messages.get(botId, threadId);
		if (message.activity !== undefined)
			throw new BotError(
				'validation',
				'A recorded Terminay action has no thread; name a message',
			);
		return message.threadId ?? message.id;
	}
	/** What stops a bot's repeated create from making a duplicate (ADR-0153). */
	private assertNameFree(
		botId: string,
		id: string | undefined,
		value: unknown,
	): void {
		const name = text(value, 256, 'trigger name').trim();
		const [taken] = this.store
			.triggers(botId)
			.filter((t) => t.id !== id && t.name.trim() === name)
			.map((t) => t.id)
			.sort();
		if (taken)
			throw new BotError(
				'conflict',
				`A trigger with that name already exists: ${taken}. Update it, or choose another name`,
			);
	}
	private save(
		botId: string,
		id: string | undefined,
		draft: BotTriggerDraft,
		revision?: number,
		newId?: string,
		guard: TriggerGuard = {},
	): BotTrigger {
		this.store.get(botId);
		const d = object(draft);
		exact(d, [
			'name',
			'enabled',
			'prompt',
			'condition',
			'recovery',
			'startupRetries',
			'onNeedsHuman',
			'gate',
			'threadId',
		]);
		const settings = failureSettings(d);
		if (typeof d.enabled !== 'boolean')
			throw new BotError('validation', 'enabled must be boolean');
		const previous = id ? this.store.trigger(botId, id) : undefined;
		let condition = triggerCondition(d.condition, this.now());
		if (condition.kind === 'event')
			throw new BotError(
				'validation',
				'Choose a container source; project events are unsupported',
			);
		const tid = id ?? newId ?? randomBytes(12).toString('hex');
		if (
			(condition.kind === 'http' || condition.kind === 'sse') &&
			Object.values(condition.headers ?? {}).some(
				(v) => !v.startsWith(`@vault:bot:${botId}:trigger:${tid}:header:`),
			)
		)
			throw new BotError(
				'validation',
				'Source headers must pass through the header vault',
			);
		const withoutAnchor = (c: BotTrigger['condition']) =>
			JSON.stringify({ ...c, ...('anchor' in c ? { anchor: 0 } : {}) });
		const same =
			previous &&
			withoutAnchor(previous.condition) === withoutAnchor(condition);
		if (same) condition = previous.condition;
		const t = storedTrigger({
			id: tid,
			botId,
			name: text(d.name, 256, 'trigger name'),
			enabled: d.enabled,
			prompt: text(d.prompt, 32768, 'prompt'),
			condition,
			recovery: d.recovery,
			generation: same ? previous.generation : randomBytes(12).toString('hex'),
			evaluatedThrough: same ? previous.evaluatedThrough : this.now(),
			missedCount: previous?.missedCount ?? 0,
			missedLatest: previous?.missedLatest ?? null,
			...settings,
			gate: d.gate,
			threadId: this.threadRoot(botId, id, d.threadId),
			...(previous?.blocker ? { blocker: previous.blocker } : {}),
		});
		const schedule = asSchedule(t.condition);
		if (
			schedule &&
			!previewSchedule(schedule, this.now(), 1, this.timeZone, 60000).length
		)
			throw new BotError('validation', 'schedule never matches');
		if (guard.uniqueName) this.assertNameFree(botId, id, t.name);
		guard.beforeWrite?.();
		const saved = this.store.putTrigger(t, revision, guard.revision);
		if (!same) this.stopSource(t.id);
		if (!t.enabled) this.cancelPending(t);
		this.changed(botId, t.id, id ? 'trigger.updated' : 'trigger.created');
		this.reconcileSources();
		return saved;
	}
	enable(
		botId: string,
		id: string,
		enabled: boolean,
		revision?: number,
		guard: TriggerGuard = {},
	): void {
		if (typeof enabled !== 'boolean')
			throw new BotError('validation', 'enabled must be boolean');
		const t = this.store.trigger(botId, triggerId(id));
		if (guard.revision !== undefined)
			this.store.expectTrigger(botId, id, guard.revision);
		if (t.condition.kind === 'event' && enabled)
			throw new BotError('validation', 'Choose a supported source');
		this.stopSource(id);
		this.store.putTrigger(
			{
				...t,
				enabled,
				evaluatedThrough: this.now(),
				condition:
					enabled &&
					(t.condition.kind === 'every' ||
						t.condition.kind === 'command' ||
						t.condition.kind === 'http')
						? { ...t.condition, anchor: this.now() }
						: t.condition,
			},
			revision,
			guard.revision,
		);
		if (!enabled) {
			this.cancelPending(t);
			void this.service.failureFollowUps.closeEpisode(botId, id);
			this.observations.update(t, (c) => {
				c.failureEpisode = false;
			});
		} else
			this.observations.update(t, (c) => {
				c.failureEpisode = false;
				c.resumeBaseline = t.condition.kind !== 'sse';
				if (t.condition.kind === 'sse') delete c.cursor;
				delete c.recovery;
				c.health = { ...c.health, state: 'waiting' };
			});
		this.changed(botId, id);
		this.reconcileSources();
	}
	private cancelPending(t: BotTrigger): void {
		this.stopSource(t.id);
		this.gates.get(t.id)?.abort();
		for (const e of this.observations
			.pending(t.botId)
			.filter((e) => e.triggerId === t.id))
			this.store.putFiring({
				id: e.id,
				botId: t.botId,
				triggerId: t.id,
				triggerName: e.triggerName,
				firedAt: e.dueAt,
				origin: e.origin,
				sessionId: null,
				outcome: 'skipped',
				reason: 'cancelled',
			});
		this.observations.cancel(t);
		this.service.queue.disableTrigger(t.botId, t.id);
	}
	remove(
		botId: string,
		id: string,
		revision?: number,
		guard: TriggerGuard = {},
	): void {
		const t = this.store.trigger(botId, triggerId(id));
		if (guard.revision !== undefined)
			this.store.expectTrigger(botId, id, guard.revision);
		this.cancelPending(t);
		this.observations.cancel(t, true);
		this.store.removeTrigger(botId, id, revision, guard.revision);
		void this.service.failureFollowUps.closeEpisode(botId, id);
		this.changed(botId, id, 'trigger.deleted', t.revision);
	}
	removeBot(botId: string): void {
		for (const t of this.store.triggers(botId)) this.remove(botId, t.id);
		this.observations.removeBot(botId);
	}
	dismissMissed(botId: string, id: string): void {
		this.store.trigger(botId, triggerId(id));
		this.patch(id, { missedCount: 0, missedLatest: null });
	}
	firings(botId: string, id?: string): BotTriggerFiring[] {
		this.store.get(botId);
		if (id) this.store.trigger(botId, triggerId(id));
		return this.store
			.firings(botId)
			.filter((f) => !id || f.triggerId === id)
			.sort((a, b) => b.firedAt - a.firedAt);
	}
	upcoming(
		botId: string,
		from: number,
		through: number,
		limit = 1000,
		after?: BotUpcomingCursor,
	): BotUpcomingPage {
		this.store.get(botId);
		triggerTime(from);
		triggerTime(through);
		integer(limit, 1, 1000, 'upcoming limit');
		if (through < from || through - from > 366 * 86400000)
			throw new BotError('validation', 'Invalid upcoming range');
		if (after) {
			triggerTime(after.at);
			triggerId(after.triggerId);
		}
		const entries = this.store
			.triggers(botId)
			.flatMap((t) => {
				const schedule = asSchedule(t.condition);
				// A paused trigger skips its firings, so none are coming up.
				if (!schedule || !this.active(t) || this.paused(t)) return [];
				return previewSchedule(
					schedule,
					Math.max(
						0,
						Math.max(
							from,
							this.now() + 1,
							t.evaluatedThrough + 1,
							after?.at ?? 0,
						) -
							(after?.at ===
								Math.max(
									from,
									this.now() + 1,
									t.evaluatedThrough + 1,
									after?.at ?? 0,
								) && t.id <= after.triggerId
								? 0
								: 1),
					),
					limit + 1,
					this.timeZone,
					60000,
				)
					.filter(
						(at) =>
							at <= through &&
							(!after ||
								at > after.at ||
								(at === after.at && t.id > after.triggerId)),
					)
					.map((at) => ({ triggerId: t.id, triggerName: t.name, at }));
			})
			.sort((a, b) => a.at - b.at || a.triggerId.localeCompare(b.triggerId));
		const firings = entries.slice(0, limit),
			last = firings.at(-1);
		return {
			firings,
			next:
				entries.length > limit && last
					? { at: last.at, triggerId: last.triggerId }
					: null,
		};
	}
	/** `admit` is called once, after every refusal and with no await since the
	 * call, so a caller can consume its revision with the work it starts. */
	async runNow(
		botId: string,
		id: string,
		admit: () => void = () => undefined,
	): Promise<BotTriggerFiring | null> {
		this.service.assertEnabled(botId);
		const t = this.store.trigger(botId, triggerId(id));
		if (t.condition.kind === 'event')
			throw new BotError('validation', 'Unsupported source');
		if (isObservation(t.condition)) {
			if (this.workers.has(t.id))
				throw new BotError(
					'resource',
					'Source is already running; use Test source',
				);
			admit();
			const events: PendingSourceEvent[] = [];
			await this.launch(t, true, async (v) => {
				if (v.status && !v.snapshot) return;
				events.push(
					...(await this.acceptObservation(t, v, this.now(), 'run-now')),
				);
			});
			await this.drain(botId);
			return events[0]
				? (this.firings(botId, id).find((f) => f.id === events[0]!.id) ?? null)
				: null;
		}
		// Check backlog limits before admission, then persist only if admitted.
		const e = this.acceptTime(t, this.now(), undefined, 'run-now', admit);
		await this.drain(botId);
		return (
			this.store.firings(botId).find((f) => f.id === e.id) ?? {
				id: e.id,
				botId,
				triggerId: id,
				triggerName: e.triggerName,
				firedAt: e.dueAt,
				origin: 'run-now',
				sessionId: null,
				outcome: 'skipped',
				reason: 'cancelled',
			}
		);
	}
	async test(
		botId: string,
		condition: unknown,
		id?: string,
		signal?: AbortSignal,
	): Promise<BotSourceTest> {
		this.service.assertEnabled(botId);
		const tid = id ? triggerId(id) : randomBytes(12).toString('hex');
		if (id) this.store.trigger(botId, tid);
		const source = triggerCondition(condition, this.now());
		if (!isObservation(source))
			return {
				diagnostics: 'Time source: no command is executed.',
				events: [],
				wouldFire: 0,
			};
		const runner = this.service.sourceRunner;
		if (!runner) throw new BotError('unavailable', 'Source runner unavailable');
		const previous = id
			? this.observations.checkpoint(this.store.trigger(botId, tid))
			: undefined;
		const same =
			id &&
			JSON.stringify(this.store.trigger(botId, tid).condition, (k, v) =>
				k === 'anchor' ? 0 : v,
			) === JSON.stringify(source, (k, v) => (k === 'anchor' ? 0 : v));
		const cp = same && previous ? previous : initialCheckpoint(tid);
		const controller = new AbortController();
		this.tests.get(tid)?.abort();
		this.tests.set(tid, controller);
		const abort = () => controller.abort();
		signal?.addEventListener('abort', abort, { once: true });
		if (signal?.aborted) abort();
		const events: unknown[] = [];
		let diagnostics = 'No observation in the test window.';
		try {
			await runner.run(
				botId,
				source,
				{ signal: controller.signal, test: true, cursor: cp.cursor },
				async (value) => {
					if (controller.signal.aborted) return;
					if (value.status && !value.snapshot) {
						diagnostics = value.status;
						return;
					}
					const safe = JSON.parse(
						await this.service.redactMessage(botId, JSON.stringify(value)),
					) as Observation;
					const evaluated = evaluateObservation(source, cp, safe);
					Object.assign(cp, evaluated.checkpoint);
					events.push(...evaluated.events);
					diagnostics = JSON.stringify(safe).slice(0, 8192);
				},
			);
			return {
				diagnostics,
				events: events.slice(0, 25),
				wouldFire: events.length,
			};
		} finally {
			signal?.removeEventListener('abort', abort);
			if (this.tests.get(tid) === controller) this.tests.delete(tid);
		}
	}
	memory(
		botId: string,
		id: string,
		offset = 0,
	): { total: number; ids: string[]; next: number | null } {
		const t = this.store.trigger(botId, triggerId(id));
		integer(offset, 0, 100000, 'offset');
		const ids = this.observations.checkpoint(t).ids;
		return {
			total: ids.length,
			ids: ids.slice(offset, offset + 25),
			next: offset + 25 < ids.length ? offset + 25 : null,
		};
	}
	reset(
		botId: string,
		id: string,
		confirmed: boolean,
		admit: () => void = () => undefined,
	): void {
		if (!confirmed)
			throw new BotError(
				'validation',
				'Confirm memory reset; items may be processed again',
			);
		const t = this.store.trigger(botId, triggerId(id));
		admit();
		this.stopSource(id);
		this.observations.reset(t);
		void this.service.failureFollowUps.closeEpisode(botId, id);
		this.changed(botId, id);
		this.reconcileSources();
	}
	retry(botId: string, id: string, admit: () => void = () => undefined): void {
		this.service.assertEnabled(botId);
		const t = this.store.trigger(botId, triggerId(id));
		admit();
		this.attempts.delete(id);
		this.health(t, { state: 'waiting', error: null, nextRetry: null });
		this.stopSource(id);
		this.reconcileSources();
		void this.check(t);
		void this.drain(botId);
	}
	private syncing = false;
	private syncFirings(botId?: string): void {
		if (this.syncing) return;
		this.syncing = true;
		// Firing bookkeeping never fails the execution, the session store or
		// the queue that called it (#1049): a firing that cannot be updated is
		// logged, left as it was, and synced again on its bot's next session
		// change, after BOT_FIRING_RESYNC_MS, or by the drain at the next start.
		const failed = (
			bot: string | undefined,
			firing: string,
			error: unknown,
		) => {
			console.error(
				`[terminay] bot trigger firing update failed: bot=${bot ?? '*'} firing=${firing}: ${error instanceof Error ? error.message : String(error)}`,
			);
			const key = bot ?? '*';
			if (this.stopped || this.resyncs.has(key)) return;
			const timer = setTimeout(() => {
				this.resyncs.delete(key);
				if (!this.stopped) this.syncFirings(bot);
			}, BOT_FIRING_RESYNC_MS);
			timer.unref?.();
			this.resyncs.set(key, timer);
		};
		try {
			let bots: readonly { id: string }[];
			try {
				bots = this.store.list().filter((b) => !botId || b.id === botId);
			} catch (error) {
				failed(botId, '*', error);
				return;
			}
			for (const b of bots) {
				let firings: readonly BotTriggerFiring[];
				try {
					firings = this.store
						.firings(b.id)
						.filter(
							(f) => f.sessionId && ['pending', 'running'].includes(f.outcome),
						);
				} catch (error) {
					failed(b.id, '*', error);
					continue;
				}
				for (const f of firings) {
					const s = f.sessionId
						? this.service.sessions.find(f.sessionId)
						: undefined;
					if (!s || s.botId !== b.id) continue;
					const outcome =
						s.firing === 'skipped'
							? 'skipped'
							: s.state === 'queued'
								? 'pending'
								: ['running', 'needs-you'].includes(s.state)
									? 'running'
									: s.state === 'completed'
										? 'completed'
										: 'failed';
					try {
						const reason = firingReason(s.reason) as string | null;
						if (f.outcome !== outcome || f.reason !== reason)
							this.store.putFiring({ ...f, outcome, reason });
					} catch (error) {
						failed(b.id, f.id, error);
					}
				}
			}
		} finally {
			this.syncing = false;
		}
	}
}
/** How long a bot waits before its failed firing sync is retried. */
export const BOT_FIRING_RESYNC_MS = 30_000;
/** Explicit allowlist, bounded independently of the prompt. Never spread a source payload. */
export function eventBlock(
	event: TriggerEvent,
	firedAt?: number,
	trigger?: Pick<BotTrigger, 'id' | 'name'>,
): string {
	const bounded = (v: unknown) =>
		typeof v === 'string'
			? Buffer.from(v).subarray(0, 512).toString('utf8')
			: undefined;
	const subject = event.subject;
	const facts = {
		event: event.event,
		firedAt,
		triggerId: trigger?.id,
		triggerName: bounded(trigger?.name),
		subject: {
			kind: subject.kind,
			...(subject.kind === 'terminal'
				? {
						serverId: bounded(subject.serverId),
						projectId: bounded(subject.projectId),
						sessionId: bounded(subject.sessionId),
						sessionCreatedAt: subject.sessionCreatedAt,
						title: bounded(subject.title),
						projectTitle: bounded(subject.projectTitle),
					}
				: subject.kind === 'project'
					? {
							projectId: bounded(subject.projectId),
							title: bounded(subject.title),
						}
					: {
							deviceId: bounded(subject.deviceId),
							name: bounded(subject.name),
						}),
		},
		context: {
			agentProvider: bounded(event.context?.agentProvider),
			agentState: bounded(event.context?.agentState),
			agentOutcome: bounded(event.context?.agentOutcome),
			exitCode: event.context?.exitCode,
		},
	};
	return `\n\n<event-context>\n${JSON.stringify(facts)}\n</event-context>`;
}
