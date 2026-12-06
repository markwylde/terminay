import {
	type CronSchedule,
	nextOccurrence,
	nextOccurrences,
	parseCron,
	previousOccurrence,
} from '@terminay/cron';

/** A later wake records slept-through occurrences instead of catching up. */
export const SCHEDULE_LATE_TOLERANCE_MS = 60_000;
export const MIN_SCHEDULE_INTERVAL_MS = 5 * 60_000;
/**
 * How many missed occurrences a cron is counted up to on catch-up. Counts are
 * only ever recorded for a human-facing notice and never replayed, so a very
 * long outage is reported as this many missed rather than enumerating every
 * one on the server's event loop.
 */
const MAX_COUNTED_OCCURRENCES = 1_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;

export type Schedule =
	| { readonly kind: 'cron'; readonly cron: string }
	| {
			readonly kind: 'every';
			readonly intervalMs: number;
			readonly anchor: number;
	  }
	| { readonly kind: 'once'; readonly at: number };

export interface ScheduleDefinition {
	readonly id: string;
	readonly enabled: boolean;
	readonly schedule: Schedule;
	/** Durable progress, independent of the definition's edit revision. */
	readonly evaluatedThrough: number;
	readonly minimumIntervalMs?: number;
	readonly lateToleranceMs?: number;
}

/** The caller loads its store before registering. A save/enable persists a new
 * interval anchor; the engine never derives it from startup or fire time. */
export interface ScheduleSource {
	readonly resume?:()=>void;
	readonly schedules: () => readonly ScheduleDefinition[];
	readonly recoverMissed?: (
		id: string,
		after: number,
		through: number,
	) => Promise<void>;
	readonly subscribe: (listener: () => void) => () => void;
	readonly markEvaluated: (id: string, through: number) => Promise<void>;
	readonly recordMissed: (
		id: string,
		count: number,
		latest: number,
	) => Promise<void>;
	readonly onDue: (id: string, firedAt: number) => Promise<void>;
	readonly disableOnce: (id: string) => Promise<void>;
}

export interface ScheduleClock {
	readonly now: () => number;
	readonly setTimeout: (handler: () => void, delayMs: number) => unknown;
	readonly clearTimeout: (handle: unknown) => void;
}

export interface ScheduleEngineOptions {
	readonly clock?: Partial<ScheduleClock>;
	/** Defaults to the server's local time zone, as with automations. */
	readonly timeZone?: string;
	readonly lateToleranceMs?: number;
	readonly onError?: (error: unknown) => void;
}

type ParsedSchedule =
	| Exclude<Schedule, { kind: 'cron' }>
	| { readonly kind: 'cron'; readonly value: CronSchedule };
interface ScheduleEntry {
	readonly lateToleranceMs?: number;
	readonly key: string;
	readonly schedule: ParsedSchedule;
	nextDueAt: number | undefined;
}
interface RegisteredSource {
	readonly source: ScheduleSource;
	readonly entries: Map<string, ScheduleEntry>;
	unsubscribe?: () => void;
}

/** Shared server scheduler: one one-shot deadline across all registered stores.
 * Sources own run policy and persistence. No interval wakes to check for work. */
export class ScheduleEngine {
	private readonly clock: ScheduleClock;
	private readonly sources = new Map<string, RegisteredSource>();
	private timer: unknown;
	private timerDueAt: number | undefined;
	private stopped = false;
	private firing: Promise<void> = Promise.resolve();

	constructor(private readonly options: ScheduleEngineOptions = {}) {
		this.clock = {
			now: options.clock?.now ?? Date.now,
			setTimeout:
				options.clock?.setTimeout ??
				((handler, delayMs) => {
					const timer = setTimeout(handler, delayMs);
					timer.unref?.();
					return timer;
				}),
			clearTimeout:
				options.clock?.clearTimeout ??
				((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)),
		};
	}

	/** Reconcile missed work on registration, including after a restart. Ids
	 * are local to their source, so different consumers can use the same id. */
	async registerSource(
		id: string,
		source: ScheduleSource,
	): Promise<() => void> {
		if (this.stopped) throw new Error('Schedule engine is stopped');
		if (this.sources.has(id))
			throw new Error(`Schedule source already registered: ${id}`);
		const registered: RegisteredSource = { source, entries: new Map() };
		this.sources.set(id, registered);
		const active = (): boolean =>
			!this.stopped && this.sources.get(id) === registered;
		const now = this.clock.now();
		for (const definition of source.schedules()) {
			if (!active()) break;
			if (!definition.enabled) continue;
			const entry = this.entry(definition, now);
			if (entry === undefined) continue;
			registered.entries.set(definition.id, entry);
			if (definition.evaluatedThrough < now) {
				const missed = this.occurrencesBetween(
					entry.schedule,
					definition.evaluatedThrough,
					now,
					source.recoverMissed === undefined,
				);
				await this.guard(async () => {
					if (missed.count > 0 && source.recoverMissed)
						await source.recoverMissed(
							definition.id,
							definition.evaluatedThrough,
							now,
						);
					else if (missed.count > 0)
						await source.recordMissed(
							definition.id,
							Math.min(missed.count, MAX_COUNTED_OCCURRENCES),
							missed.latest,
						);
					if (active()) await source.markEvaluated(definition.id, now);
				});
			}
			if (
				active() &&
				entry.schedule.kind === 'once' &&
				entry.schedule.at <= now
			)
				await this.guard(() => source.disableOnce(definition.id));
		}
		if (active()) {
			registered.unsubscribe = source.subscribe(() =>
				this.reconcile(registered),
			);
			// Catch a save that completed while missed occurrences were recorded.
			this.reconcile(registered);
		}
		return () => {
			if (this.sources.get(id) !== registered) return;
			registered.unsubscribe?.();
			this.sources.delete(id);
			registered.entries.clear();
			this.arm();
		};
	}

	stop(): void {
		this.stopped = true;
		for (const registered of this.sources.values()) registered.unsubscribe?.();
		this.sources.clear();
		this.disarm();
	}

	idle(): Promise<void> {
		return this.firing;
	}

	/** Host resume/clock-change hook; never invoked by a polling timer. */
	wake(): Promise<void> {
		if (this.stopped) return Promise.resolve();
		for(const {source} of this.sources.values())source.resume?.();
		this.disarm();
		return this.fire();
	}

	nextDueAt(sourceId: string, scheduleId: string): number | undefined {
		return this.sources.get(sourceId)?.entries.get(scheduleId)?.nextDueAt;
	}

	get armedFor(): number | undefined {
		return this.timerDueAt;
	}

	private entry(
		definition: ScheduleDefinition,
		now: number,
	): ScheduleEntry | undefined {
		try {
			const schedule = parseSchedule(
				definition.schedule,
				definition.minimumIntervalMs,
			);
			return {
				key: scheduleKey(definition.schedule),
				lateToleranceMs: definition.lateToleranceMs,
				schedule,
				nextDueAt: this.next(
					schedule,
					Math.max(now, definition.evaluatedThrough),
				),
			};
		} catch (error) {
			this.report(error);
			return undefined;
		}
	}

	private reconcile(registered: RegisteredSource): void {
		if (this.stopped) return;
		const now = this.clock.now();
		const seen = new Set<string>();
		for (const definition of registered.source.schedules()) {
			if (!definition.enabled) continue;
			seen.add(definition.id);
			if (
				registered.entries.get(definition.id)?.key ===
				scheduleKey(definition.schedule)
			)
				continue;
			const entry = this.entry(definition, now);
			if (entry === undefined) registered.entries.delete(definition.id);
			else registered.entries.set(definition.id, entry);
		}
		for (const id of registered.entries.keys())
			if (!seen.has(id)) registered.entries.delete(id);
		this.arm();
	}

	private arm(): void {
		this.disarm();
		if (this.stopped) return;
		let earliest: number | undefined;
		for (const { entries } of this.sources.values())
			for (const entry of entries.values())
				if (
					entry.nextDueAt !== undefined &&
					(earliest === undefined || entry.nextDueAt < earliest)
				)
					earliest = entry.nextDueAt;
		if (earliest === undefined) return;
		this.timerDueAt = earliest;
		this.timer = this.clock.setTimeout(
			() => {
				this.timer = undefined;
				this.timerDueAt = undefined;
				void this.fire();
			},
			Math.min(MAX_TIMER_DELAY_MS, Math.max(0, earliest - this.clock.now())),
		);
	}

	private disarm(): void {
		if (this.timer !== undefined) this.clock.clearTimeout(this.timer);
		this.timer = undefined;
		this.timerDueAt = undefined;
	}

	private fire(): Promise<void> {
		const run = async (): Promise<void> => {
			if (this.stopped) return;
			const now = this.clock.now();
			for (const [sourceId, registered] of [...this.sources]) {
				const { source, entries } = registered;
				const active = (id: string, entry: ScheduleEntry): boolean =>
					!this.stopped &&
					this.sources.get(sourceId) === registered &&
					entries.get(id) === entry;
				for (const [id, entry] of [...entries]) {
					if (
						!active(id, entry) ||
						entry.nextDueAt === undefined ||
						entry.nextDueAt > now
					)
						continue;
					const armedFor = entry.nextDueAt;
					const rest = this.occurrencesBetween(
						entry.schedule,
						armedFor,
						now,
						source.recoverMissed === undefined,
					);
					const latest = rest.count > 0 ? rest.latest : armedFor;
					const count = 1 + rest.count;
					const onTime =
						now - latest <=
						(entry.lateToleranceMs ??
							this.options.lateToleranceMs ??
							SCHEDULE_LATE_TOLERANCE_MS);
					const missedCount = onTime ? count - 1 : count;
					const missedLatest = onTime
						? count > 1
							? this.previousOccurrenceBefore(entry.schedule, armedFor, latest)
							: undefined
						: latest;
					entry.nextDueAt = this.next(entry.schedule, now);
					await this.guard(async () => {
						if (
							missedCount > 0 &&
							missedLatest !== undefined &&
							source.recoverMissed
						)
							await source.recoverMissed(id, armedFor - 1, missedLatest);
						else if (missedCount > 0 && missedLatest !== undefined)
							await source.recordMissed(
								id,
								Math.min(missedCount, MAX_COUNTED_OCCURRENCES),
								missedLatest,
							);
						if (active(id, entry)) await source.markEvaluated(id, now);
						if (active(id, entry) && onTime) await source.onDue(id, latest);
					});
					if (active(id, entry) && entry.schedule.kind === 'once')
						await this.guard(() => source.disableOnce(id));
				}
			}
			this.arm();
		};
		const next = this.firing.then(run, run);
		this.firing = next.catch(() => undefined);
		return next;
	}

	/** Occurrences strictly after `after` and at or before `through`. When
	 * `counted` is false only existence is reported, for a source that recovers
	 * missed occurrences itself and only needs to know whether any were. */
	private occurrencesBetween(
		schedule: ParsedSchedule,
		after: number,
		through: number,
		counted = true,
	): { count: number; latest: number } {
		// Intervals can be counted without scanning an arbitrarily long outage.
		if (schedule.kind === 'every') {
			const first = this.next(schedule, after);
			if (first === undefined || first > through)
				return { count: 0, latest: after };
			const count = Math.floor((through - first) / schedule.intervalMs) + 1;
			return { count, latest: first + (count - 1) * schedule.intervalMs };
		}
		if (schedule.kind === 'once') {
			const at = schedule.at;
			return at > after && at <= through
				? { count: 1, latest: at }
				: { count: 0, latest: after };
		}
		// A cron's latest occurrence is found by looking backwards from
		// `through`, so a long outage never walks every missed occurrence
		// through the Intl-backed forward search.
		const latest = this.previousCronOccurrence(schedule, through);
		if (latest === undefined || latest <= after)
			return { count: 0, latest: after };
		if (!counted) return { count: 1, latest };
		// Counting is bounded (MAX_COUNTED_OCCURRENCES) and one batched search
		// does the work, rather than one search per missed occurrence. `latest`
		// is exact even when the count is capped.
		const occurrences = nextOccurrences(
			schedule.value,
			new Date(after),
			MAX_COUNTED_OCCURRENCES,
			this.options.timeZone,
			new Date(through),
		);
		return { count: occurrences.length, latest };
	}

	private previousOccurrenceBefore(
		schedule: ParsedSchedule,
		from: number,
		before: number,
	): number {
		if (schedule.kind === 'every') return before - schedule.intervalMs;
		if (schedule.kind === 'once') return from;
		return this.previousCronOccurrence(schedule, before - 1) ?? from;
	}

	/** The latest cron occurrence at or before `through`, or undefined. */
	private previousCronOccurrence(
		schedule: ParsedSchedule,
		through: number,
	): number | undefined {
		if (schedule.kind !== 'cron') return undefined;
		return previousOccurrence(
			schedule.value,
			new Date(through + 1),
			this.options.timeZone,
		)?.getTime();
	}

	private next(schedule: ParsedSchedule, after: number): number | undefined {
		return nextParsedOccurrence(schedule, after, this.options.timeZone);
	}

	private async guard(operation: () => Promise<void>): Promise<void> {
		try {
			await operation();
		} catch (error) {
			this.report(error);
		}
	}

	private report(error: unknown): void {
		try {
			this.options.onError?.(error);
		} catch {
			/* A failing reporter never stops other sources. */
		}
	}
}

function scheduleKey(schedule: Schedule): string {
	switch (schedule.kind) {
		case 'cron':
			return `cron:${schedule.cron}`;
		case 'every':
			return `every:${schedule.intervalMs}:${schedule.anchor}`;
		case 'once':
			return `once:${schedule.at}`;
	}
}

function parseSchedule(
	schedule: Schedule,
	minimum = MIN_SCHEDULE_INTERVAL_MS,
): ParsedSchedule {
	if (schedule.kind === 'cron')
		return { kind: 'cron', value: parseCron(schedule.cron) };
	if (schedule.kind === 'every') {
		if (
			!Number.isSafeInteger(schedule.intervalMs) ||
			schedule.intervalMs < minimum
		)
			throw new Error(
				`Schedule interval must be at least ${minimum / 60000} minutes`,
			);
		if (
			!Number.isSafeInteger(schedule.anchor) ||
			!Number.isFinite(new Date(schedule.anchor).getTime())
		)
			throw new Error('Schedule anchor must be a valid epoch time');
	} else if (
		!Number.isSafeInteger(schedule.at) ||
		!Number.isFinite(new Date(schedule.at).getTime())
	)
		throw new Error('Once schedule must have a valid date and time');
	return schedule;
}

function nextParsedOccurrence(
	schedule: ParsedSchedule,
	after: number,
	timeZone?: string,
): number | undefined {
	if (schedule.kind === 'once')
		return schedule.at > after ? schedule.at : undefined;
	if (schedule.kind === 'every')
		return (
			schedule.anchor +
			Math.max(
				1,
				Math.floor((after - schedule.anchor) / schedule.intervalMs) + 1,
			) *
				schedule.intervalMs
		);
	return nextOccurrence(schedule.value, new Date(after), timeZone)?.getTime();
}
/** Preview uses the same parser, elapsed-time anchors and zone as execution. */
export function previewSchedule(
	schedule: Schedule,
	after: number,
	count = 5,
	timeZone?: string,
	minimum = MIN_SCHEDULE_INTERVAL_MS,
): number[] {
	if (!Number.isSafeInteger(count) || count < 1 || count > 1001)
		throw new Error('invalid preview count');
	const parsed = parseSchedule(schedule, minimum);
	const times: number[] = [];
	for (let n = 0; n < count; n++) {
		const next = nextParsedOccurrence(parsed, times.at(-1) ?? after, timeZone);
		if (next === undefined) break;
		times.push(next);
	}
	return times;
}
