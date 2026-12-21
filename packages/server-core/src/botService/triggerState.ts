import {
	BOT_STARTUP_RETRIES_MAX,
	BOT_TRIGGER_GATE_MAX_BYTES,
	type BotNeedsHumanPolicy,
	type BotTrigger,
	type BotTriggerBlocker,
	type BotTriggerCondition,
	type BotTriggerFiring,
} from '@terminay/protocol';
import { previewSchedule } from '../scheduleEngine/scheduler.js';
import { TRIGGER_EVENT_KINDS } from '../scheduleEngine/types.js';
import { utf8Head } from './gate.js';
import { failureCause } from './sessions.js';
import { exact, isObservation, observationSource } from './sourceValidation.js';
import { BotError, object, text } from './store.js';

export function triggerTime(value: unknown): number {
	if (
		!Number.isSafeInteger(value) ||
		(value as number) < 0 ||
		!Number.isFinite(new Date(value as number).getTime())
	)
		throw new BotError('validation', 'invalid trigger time');
	return value as number;
}
export function triggerId(value: unknown): string {
	if (typeof value !== 'string' || !/^[a-z0-9]{24}$/.test(value))
		throw new BotError('validation', 'invalid trigger id');
	return value;
}
export function triggerCondition(
	value: unknown,
	anchor: number,
): BotTriggerCondition {
	const d = object(value);
	if (['command', 'http', 'sse', 'files'].includes(String(d.kind)))
		return observationSource(d, anchor);
	if (
		d.kind === 'event' &&
		TRIGGER_EVENT_KINDS.some((kind) => kind === d.event)
	)
		return {
			kind: 'event',
			event: d.event as Extract<
				BotTriggerCondition,
				{ kind: 'event' }
			>['event'],
		};
	exact(
		d,
		d.kind === 'cron'
			? ['kind', 'cron']
			: d.kind === 'once'
				? ['kind', 'at']
				: ['kind', 'intervalMs', 'anchor'],
	);
	let schedule: import('@terminay/protocol').BotTriggerSchedule;
	if (d.kind === 'cron')
		schedule = { kind: 'cron', cron: text(d.cron, 256, 'cron') };
	else if (d.kind === 'once')
		schedule = { kind: 'once', at: triggerTime(d.at) };
	else if (d.kind === 'every')
		schedule = {
			kind: 'every',
			intervalMs: d.intervalMs as number,
			anchor: triggerTime(anchor),
		};
	else throw new BotError('validation', 'invalid trigger condition');
	try {
		previewSchedule(schedule, anchor, 1, undefined, 60000);
	} catch (error) {
		throw new BotError(
			'validation',
			error instanceof Error ? error.message : 'invalid schedule',
		);
	}
	return schedule;
}
export function storedTrigger(value: unknown): BotTrigger {
	const d = object(value);
	if (
		typeof d.enabled !== 'boolean' ||
		!Number.isSafeInteger(d.missedCount) ||
		(d.missedCount as number) < 0
	)
		throw new BotError('validation', 'invalid trigger');
	const revision = d.revision === undefined ? 0 : d.revision;
	if (!Number.isSafeInteger(revision) || (revision as number) < 0)
		throw new BotError('validation', 'invalid trigger revision');
	const raw = object(d.condition);
	const condition = triggerCondition(
		raw,
		typeof raw.anchor === 'number' ? triggerTime(raw.anchor) : 0,
	);
	const continuous = condition.kind === 'sse' || condition.kind === 'files';
	const recovery =
		d.recovery ??
		(isObservation(condition)
			? continuous
				? 'recover-available'
				: 'once'
			: 'skip');
	if (
		!(
			continuous
				? ['ignore-gap', 'recover-available']
				: ['skip', 'once', 'replay']
		).includes(String(recovery))
	)
		throw new BotError('validation', 'Invalid recovery policy');
	return {
		id: triggerId(d.id),
		botId: text(d.botId, 12, 'bot id'),
		name: text(d.name, 256, 'trigger name'),
		enabled: condition.kind === 'event' ? false : d.enabled,
		recovery: recovery as import('@terminay/protocol').BotRecoveryPolicy,
		generation:
			typeof d.generation === 'string'
				? triggerId(d.generation)
				: triggerId(d.id),
		revision: revision as number,
		...(condition.kind === 'event'
			? {
					unsupported:
						'Project events are unsupported. Choose a container source.',
				}
			: {}),
		prompt: text(d.prompt, 32 * 1024, 'prompt'),
		condition,
		evaluatedThrough: triggerTime(d.evaluatedThrough),
		missedCount: d.missedCount as number,
		missedLatest: d.missedLatest === null ? null : triggerTime(d.missedLatest),
		...failureSettings(d),
		...triggerGate(d.gate),
		...triggerThread(d.threadId),
		...(d.blocker === undefined || d.blocker === null
			? {}
			: { blocker: triggerBlocker(d.blocker) }),
	};
}
/**
 * What a trigger's revision covers (ADR-0153): its definition and what it waits
 * for. Evaluation, missed counts and notice delivery are bookkeeping.
 */
export function triggerSubstance(t: BotTrigger): string {
	return JSON.stringify([
		t.name,
		t.enabled,
		t.prompt,
		t.condition,
		t.recovery,
		t.startupRetries,
		t.onNeedsHuman,
		t.gate,
		t.threadId,
		t.generation,
		t.blocker ? [t.blocker.id, t.blocker.reason, t.blocker.action] : null,
	]);
}
/** The thread a trigger's runs work in; empty or absent means none. */
export function triggerThread(value: unknown): { threadId?: string } {
	if (value === undefined || value === null || value === '') return {};
	if (typeof value !== 'string' || !/^[a-f0-9]{24}$/.test(value))
		throw new BotError('validation', 'threadId must be a message ID');
	return { threadId: value };
}
/** A gate is a container path: trimmed, omitted when empty, bounded, and free
 * of line breaks and NUL so it stays one shell word. */
export function triggerGate(value: unknown): { gate?: string } {
	if (value === undefined || value === null) return {};
	if (typeof value !== 'string')
		throw new BotError('validation', 'Gate must be a path');
	if (/[\n\r\0]/.test(value))
		throw new BotError(
			'validation',
			'Gate must be a single path without line breaks',
		);
	const gate = value.trim();
	if (!gate) return {};
	if (Buffer.byteLength(gate) > BOT_TRIGGER_GATE_MAX_BYTES)
		throw new BotError(
			'validation',
			`Gate must be at most ${BOT_TRIGGER_GATE_MAX_BYTES} bytes`,
		);
	return { gate };
}
/** Startup retries (0–3) and the needs-human policy; absent values are omitted
 * and read as the defaults. */
export function failureSettings(d: Record<string, unknown>): {
	startupRetries?: number;
	onNeedsHuman?: BotNeedsHumanPolicy;
} {
	if (
		d.startupRetries !== undefined &&
		(!Number.isInteger(d.startupRetries) ||
			(d.startupRetries as number) < 0 ||
			(d.startupRetries as number) > BOT_STARTUP_RETRIES_MAX)
	)
		throw new BotError(
			'validation',
			`Startup retries must be a whole number from 0 to ${BOT_STARTUP_RETRIES_MAX}`,
		);
	if (
		d.onNeedsHuman !== undefined &&
		d.onNeedsHuman !== 'pause' &&
		d.onNeedsHuman !== 'keep-running'
	)
		throw new BotError(
			'validation',
			'When the bot needs you must be pause or keep-running',
		);
	return {
		...(d.startupRetries === undefined
			? {}
			: { startupRetries: d.startupRetries as number }),
		...(d.onNeedsHuman === undefined
			? {}
			: { onNeedsHuman: d.onNeedsHuman as BotNeedsHumanPolicy }),
	};
}
export function triggerBlocker(value: unknown): BotTriggerBlocker {
	const d = object(value);
	exact(d, ['id', 'reason', 'action', 'sessionId', 'at', 'notice']);
	if (d.notice !== 'pending' && d.notice !== 'posted')
		throw new BotError('validation', 'invalid trigger blocker');
	return {
		id: triggerId(d.id),
		reason: text(d.reason, 1024, 'blocker reason'),
		action: text(d.action, 1024, 'blocker action'),
		sessionId: text(d.sessionId, 64, 'blocker session'),
		at: triggerTime(d.at),
		notice: d.notice,
	};
}
/** The most a firing's reason may hold, in UTF-8 bytes. */
export const BOT_FIRING_REASON_BYTES = 1024;
/**
 * A reason as a firing records it: without NUL, cut to its first
 * BOT_FIRING_REASON_BYTES on a character boundary, and null when nothing is
 * left. Anything that is not a string is returned for validation to refuse.
 */
export function firingReason(value: unknown): unknown {
	if (typeof value !== 'string') return value;
	const bounded = utf8Head(value.replaceAll('\0', ''), BOT_FIRING_REASON_BYTES);
	return bounded.trim() ? bounded : null;
}
export function storedFiring(value: unknown): BotTriggerFiring {
	const d = object(value);
	if (
		!['pending', 'running', 'completed', 'failed', 'skipped'].includes(
			String(d.outcome),
		) ||
		!['trigger', 'run-now'].includes(String(d.origin))
	)
		throw new BotError('validation', 'invalid firing');
	return {
		id: triggerId(d.id),
		botId: text(d.botId, 12, 'bot id'),
		triggerId: triggerId(d.triggerId),
		triggerName: text(d.triggerName, 256, 'trigger name'),
		firedAt: triggerTime(d.firedAt),
		origin: d.origin as BotTriggerFiring['origin'],
		outcome: d.outcome as BotTriggerFiring['outcome'],
		sessionId: d.sessionId === null ? null : triggerId(d.sessionId),
		reason:
			d.reason === null
				? null
				: text(d.reason, BOT_FIRING_REASON_BYTES, 'firing reason'),
		...(d.cause === undefined || d.cause === null
			? {}
			: { cause: failureCause(d.cause) }),
	};
}
