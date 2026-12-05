import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
	assertJsonValue,
	BOT_BACKGROUND_DESCRIPTION_BYTES,
	BOT_BACKGROUND_ITEMS_MAX,
	BOT_OPAQUE_ATTACHMENT_MIME,
	BOT_REMEMBER_ATTEMPTS_MAX,
	BOT_REMEMBER_LINE_BYTES,
	BOT_REMEMBER_STEPS,
	type BotFailureCause,
	type BotFailureRef,
	type BotRememberMarker,
	type BotSession,
	type BotSessionOrigin,
	type BotSessionRecord,
	type BotSessionSnapshot,
	botEnvironmentId,
	botTriggerOrigin,
	isBotImageMime,
	type JsonValue,
} from '@terminay/protocol';
import {
	loadCanonicalStateSync,
	preserveCorruptFile,
	readStateFileSync,
	writeFileDurablySync,
} from '../durableFile.js';
import type { BotDeadlineClock } from './idle.js';
import { BotError, object, signIn, text } from './store.js';

export const BOT_TRANSCRIPT_LIMIT = 8 * 1024 * 1024;
export const BOT_RUNNER_LIMIT = 256 * 1024;
export const sessionId = (id: unknown): string => {
	if (typeof id !== 'string' || !/^[a-z0-9]{24}$/.test(id))
		throw new BotError('validation', 'invalid session id');
	return id;
};
/** Sets the server's admission time on an object update (ADR-0144),
 * replacing any value the update carried. Other values are stored as given. */
function stamp(update: JsonValue, receivedAt: number): JsonValue {
	if (typeof update !== 'object' || update === null || Array.isArray(update))
		return update;
	return { ...update, receivedAt };
}
/** An update as transcript search sees it: without the server's top-level
 * admission time, so a numeric search never matches every stamped session. */
function searchable(update: JsonValue): JsonValue {
	if (typeof update !== 'object' || update === null || Array.isArray(update))
		return update;
	const { receivedAt: _, ...rest } = update;
	return rest;
}
const timers: BotDeadlineClock = {
	setTimeout(fn, ms) {
		const t = setTimeout(fn, ms);
		t.unref();
		return t;
	},
	clearTimeout(t) {
		clearTimeout(t as ReturnType<typeof setTimeout>);
	},
};
interface Entry {
	record: BotSessionRecord;
	updates: JsonValue[];
	pending: JsonValue[];
	timer?: unknown;
	dirty: boolean;
}
const states = [
	'queued',
	'running',
	'suspended',
	'needs-you',
	'completed',
	'stopped',
	'timed-out',
	'failed',
	'interrupted',
];
/** The reason on an execution that was running when the server stopped. */
export const BOT_SERVER_STOPPED_REASON =
	'The server stopped while this was running.';
const failureCauses = ['engine', 'agent', 'image', 'disabled', 'processes'];
export function failureCause(value: unknown): BotFailureCause {
	if (!failureCauses.includes(String(value)))
		throw new Error('invalid failure cause');
	return value as BotFailureCause;
}
export function failureRef(value: unknown): BotFailureRef {
	const r = object(value);
	if (!['execution', 'firing', 'condition'].includes(String(r.kind)))
		throw new Error('invalid failure kind');
	for (const key of ['sessionId', 'firingId', 'triggerId', 'triggerName'])
		if (r[key] !== null) text(r[key], 1024, key);
	if (typeof r.at !== 'number' || !Number.isFinite(r.at))
		throw new Error('invalid failure time');
	text(r.reason, 1024, 'failure reason', true);
	return r as unknown as BotFailureRef;
}
const startupStages = [
	'prepare',
	'agent-check',
	'relay',
	'adapter-check',
	'agent-launch',
];
const startupCodes = [
	'engine-deadline',
	'engine-connection',
	'relay-not-ready',
	'adapter-timeout',
	'adapter-temporary',
	'adapter-lasting',
	'adapter-missing',
	'other',
];
function startupFailureShape(value: unknown): Record<string, unknown> {
	const f = object(value);
	if (
		!startupStages.includes(String(f.stage)) ||
		!startupCodes.includes(String(f.code)) ||
		typeof f.temporary !== 'boolean'
	)
		throw new Error('invalid startup failure');
	return f;
}
const optionalTime = (value: unknown, label: string) => {
	if (
		value !== undefined &&
		value !== null &&
		(typeof value !== 'number' || !Number.isFinite(value))
	)
		throw new Error(`invalid ${label}`);
};
/** The optional failure-resilience fields (ADR-0109). */
function parseResilience(d: Record<string, unknown>): void {
	optionalTime(d.dispatchedAt, 'hand-over time');
	optionalTime(d.retryAt, 'retry time');
	if (
		d.retryLimit !== undefined &&
		(!Number.isSafeInteger(d.retryLimit) ||
			(d.retryLimit as number) < 0 ||
			(d.retryLimit as number) > 3)
	)
		throw new Error('invalid retry limit');
	if (d.startupFailure !== undefined && d.startupFailure !== null)
		startupFailureShape(d.startupFailure);
	if (d.attempts !== undefined) {
		if (!Array.isArray(d.attempts) || d.attempts.length > 8)
			throw new Error('invalid startup attempts');
		for (const a of d.attempts) {
			const attempt = startupFailureShape(a);
			optionalTime(attempt.at, 'attempt time');
			text(attempt.cause, 256, 'attempt cause', true);
		}
	}
	if (d.outcome !== undefined && d.outcome !== null) {
		const o = object(d.outcome);
		if (
			!['outside-control', 'needs-human', 'fixed'].includes(
				String(o.disposition),
			)
		)
			throw new Error('invalid outcome');
		text(o.reason, 512, 'outcome reason', true);
		if (o.action !== null) text(o.action, 512, 'outcome action', true);
		if (o.triggerId !== null) text(o.triggerId, 256, 'trigger id');
		optionalTime(o.at, 'outcome time');
	}
}
/** A remember execution's persisted recording (ADR-0152). */
export function parseRememberMarker(value: unknown): BotRememberMarker {
	const m = object(value);
	if (
		typeof m.line !== 'string' ||
		m.line.length === 0 ||
		m.line.includes('\n') ||
		m.line.includes('\r') ||
		Buffer.byteLength(m.line) > BOT_REMEMBER_LINE_BYTES ||
		typeof m.preexisting !== 'boolean' ||
		(m.unread !== undefined && m.unread !== true) ||
		typeof m.epoch !== 'string' ||
		!/^[a-f0-9]{32}$/.test(m.epoch) ||
		!BOT_REMEMBER_STEPS.includes(m.step as BotRememberMarker['step']) ||
		!Number.isSafeInteger(m.attempts) ||
		(m.attempts as number) < 0 ||
		(m.attempts as number) > BOT_REMEMBER_ATTEMPTS_MAX ||
		Object.keys(m).some(
			(key) =>
				![
					'line',
					'preexisting',
					'unread',
					'epoch',
					'step',
					'attempts',
				].includes(key),
		)
	)
		throw new Error('invalid remember marker');
	const step = m.step as BotRememberMarker['step'];
	return {
		line: m.line,
		preexisting: m.preexisting,
		...(m.unread === true ? { unread: true as const } : {}),
		epoch: m.epoch,
		// A record written before `dropped` existed ended `done` at the last
		// failed attempt; a line that was appended never reaches that count.
		step:
			step === 'done' &&
			!m.preexisting &&
			m.attempts === BOT_REMEMBER_ATTEMPTS_MAX
				? 'dropped'
				: step,
		attempts: m.attempts as number,
	};
}
function parseBackgroundWait(value: unknown): void {
	const w = object(value);
	const count = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
	if (
		!Array.isArray(w.items) ||
		w.items.length > BOT_BACKGROUND_ITEMS_MAX ||
		!count(w.omitted) ||
		!count(w.followUps) ||
		!count(w.checks) ||
		![null, 'waiting', 'done'].includes(w.lastAnswer as string | null)
	)
		throw new Error('invalid background wait');
	for (const raw of w.items) {
		const item = object(raw);
		text(item.id, 256, 'background item id', true);
		text(item.kind, 64, 'background item kind', true);
		text(
			item.description,
			BOT_BACKGROUND_DESCRIPTION_BYTES,
			'background item description',
			true,
		);
	}
	for (const at of [w.waitingSince, w.lastCheckAt])
		if (at !== null && !Number.isFinite(at))
			throw new Error('invalid background wait time');
	if (!Number.isFinite(w.lastActivityAt))
		throw new Error('invalid background wait time');
}
function parseRecord(value: unknown): BotSessionRecord {
	const d = object(value);
	sessionId(d.id);
	botEnvironmentId(d.botId);
	if (
		!states.includes(String(d.state)) ||
		!Number.isSafeInteger(d.segments) ||
		(d.segments as number) < 0 ||
		!Number.isSafeInteger(d.transcriptBytes) ||
		(d.transcriptBytes as number) < 0 ||
		(d.transcriptBytes as number) > BOT_TRANSCRIPT_LIMIT ||
		typeof d.runnerOutput !== 'string' ||
		Buffer.byteLength(d.runnerOutput) > BOT_RUNNER_LIMIT
	)
		throw new Error('invalid session metadata');
	if (
		d.runtimeDriver !== undefined &&
		!['codex-cli', 'claude-code-cli'].includes(String(d.runtimeDriver))
	)
		throw new Error('invalid runtime driver');
	if (d.runtimeVersion !== undefined)
		text(d.runtimeVersion, 128, 'runtime version');
	const snapshot = object(d.snapshot);
	text(snapshot.agentId, 256, 'agent id');
	text(snapshot.instructions, 32 * 1024, 'instructions', true);
	if (snapshot.modelId !== null) text(snapshot.modelId, 256, 'model id');
	signIn(snapshot.signIn);
	if (!['autonomous', 'ask'].includes(String(snapshot.approvalMode)))
		throw new Error('invalid session approval mode');
	if (d.reason !== null) text(d.reason, 8192, 'session reason', true);
	if (![null, 'pending', 'sent', 'skipped'].includes(d.firing as string | null))
		throw new Error('invalid firing state');
	if (d.queuedMessage !== null) {
		const queued = object(d.queuedMessage);
		if (typeof queued.id !== 'string' || !/^[a-z0-9]{24}$/.test(queued.id))
			throw new Error('invalid queued message id');
		text(queued.text, 80 * 1024, 'queued message');
		if (!['queued', 'not-sent'].includes(String(queued.status)))
			throw new Error('invalid queued message');
	}
	if (!Array.isArray(d.permissions) || d.permissions.length > 64)
		throw new Error('invalid permissions');
	for (const permission of [
		...d.permissions,
		...(d.permission ? [d.permission] : []),
	]) {
		const p = object(permission);
		text(p.id, 64, 'permission id');
		if (!Array.isArray(p.options) || p.options.length > 32)
			throw new Error('invalid permission options');
		for (const option of p.options) {
			const o = object(option);
			text(o.optionId, 256, 'permission option');
			text(o.name, 1024, 'permission name');
			text(o.kind, 64, 'permission kind');
		}
	}
	if (d.cause !== undefined && d.cause !== null) failureCause(d.cause);
	parseResilience(d);
	if (d.backgroundWait !== undefined) parseBackgroundWait(d.backgroundWait);
	if (d.remember !== undefined) d.remember = parseRememberMarker(d.remember);
	const origin = object(d.origin);
	if (origin.kind === 'failure') {
		if (
			!Array.isArray(origin.failures) ||
			origin.failures.length > 20 ||
			!Number.isSafeInteger(origin.overflow) ||
			(origin.overflow as number) < 0
		)
			throw new Error('invalid failure origin');
		for (const ref of origin.failures) failureRef(ref);
	} else if (origin.kind === 'check-in') {
		sessionId(origin.watchedSessionId);
		if (
			!Number.isSafeInteger(origin.runningMinutes) ||
			(origin.runningMinutes as number) < 0
		)
			throw new Error('invalid check-in origin');
	} else if (origin.kind === 'remember') {
		if (
			typeof origin.messageId !== 'string' ||
			!/^[a-f0-9]{24}$/.test(origin.messageId)
		)
			throw new Error('invalid remember origin');
	} else if (origin.kind === 'mention') {
		for (const key of ['hostBotId', 'messageId', 'threadId'])
			if (
				typeof origin[key] !== 'string' ||
				!/^[a-z0-9]{12,24}$/.test(origin[key] as string)
			)
				throw new Error('invalid mention origin');
	} else if (origin.kind !== 'chat') {
		text(origin.triggerId, 256, 'trigger id');
		text(origin.triggerName, 1024, 'trigger name');
		if (
			typeof origin.fireTime !== 'number' ||
			!Number.isFinite(origin.fireTime)
		)
			throw new Error('invalid fire time');
	}
	if (
		![
			'chat',
			'trigger',
			'run-now',
			'failure',
			'check-in',
			'remember',
			'mention',
		].includes(String(origin.kind)) ||
		typeof snapshot.agentId !== 'string' ||
		typeof snapshot.context !== 'string' ||
		Buffer.byteLength(snapshot.context) > 256 * 1024
	)
		throw new Error('invalid session snapshot');
	// Records written when turns had a time limit still carry this field.
	delete snapshot.maxTurnMs;
	for (const k of [
		'open',
		'canLoad',
		'truncated',
		'recoveryMayHaveLostUpdates',
	])
		if (typeof d[k] !== 'boolean') throw new Error('invalid session flag');
	for (const k of ['startedAt', 'durationMs'])
		if (
			typeof d[k] !== 'number' ||
			!Number.isFinite(d[k]) ||
			(d[k] as number) < 0
		)
			throw new Error('invalid session time');
	if (
		d.endedAt !== null &&
		(typeof d.endedAt !== 'number' || !Number.isFinite(d.endedAt))
	)
		throw new Error('invalid session end');
	if (
		d.acpSessionId !== null &&
		(typeof d.acpSessionId !== 'string' || d.acpSessionId.length > 256)
	)
		throw new Error('invalid ACP session');
	if (d.runtime !== undefined) {
		const r = object(d.runtime);
		if (
			!Number.isSafeInteger(r.revision) ||
			Number(r.revision) < 1 ||
			!Number.isSafeInteger(r.order) ||
			Number(r.order) < 0 ||
			typeof r.epoch !== 'string' ||
			!/^([a-f0-9]{32})$/.test(r.epoch) ||
			typeof r.revoked !== 'boolean' ||
			!Array.isArray(r.inbox) ||
			r.inbox.length > 100
		)
			throw new Error('invalid execution runtime');
		if (r.triggerMessageId !== null) sessionId(r.triggerMessageId);
		if (r.supersededBy !== null) sessionId(r.supersededBy);
		if (r.triggerAttachments !== undefined) {
			if (
				!Array.isArray(r.triggerAttachments) ||
				r.triggerAttachments.length > 4
			)
				throw new Error('invalid execution attachments');
			for (const raw of r.triggerAttachments) {
				const a = object(raw);
				if (
					typeof a.id !== 'string' ||
					!/^[a-f0-9]{24}$/.test(a.id) ||
					!(
						isBotImageMime(String(a.mime)) ||
						a.mime === BOT_OPAQUE_ATTACHMENT_MIME
					) ||
					!Number.isSafeInteger(a.size)
				)
					throw new Error('invalid execution attachments');
				text(a.name, 256, 'attachment name');
			}
		}
		const keys = object(r.keys);
		if (Object.keys(keys).length > 256)
			throw new Error('invalid execution retry state');
		for (const raw of r.inbox) {
			const message = object(raw);
			sessionId(message.id);
			sessionId(message.from);
			text(message.text, 2048, 'inbox text');
			if (
				!['accepted', 'consumed'].includes(String(message.status)) ||
				!Number.isFinite(message.createdAt)
			)
				throw new Error('invalid execution inbox');
		}
	}
	assertJsonValue(d);
	return structuredClone(d) as unknown as BotSessionRecord;
}

/** Segments are committed before metadata counts them; no append-in-place writes. */
/** Validates a stored session record; throws when it is malformed. */
export { parseRecord as parseBotSessionRecord };
export class BotSessionStore extends EventEmitter {
	private readonly entries = new Map<string, Entry>();
	constructor(
		readonly root: string,
		private readonly clock = timers,
		private readonly now = Date.now,
	) {
		super();
		mkdirSync(root, { recursive: true, mode: 0o700 });
		for (const dir of readdirSync(root, { withFileTypes: true })) {
			if (!dir.isDirectory() || !/^[a-z0-9]{24}$/.test(dir.name)) continue;
			const path = join(root, dir.name);
			const record = loadCanonicalStateSync(
				join(path, 'session.json'),
				'bot-sessions',
				{ validate: parseRecord },
			);
			if (!record) continue;
			if (record.id !== dir.name)
				throw new BotError(
					'state_unreadable',
					'session directory does not match metadata',
				);
			const updates: JsonValue[] = [];
			for (const name of readdirSync(path)) {
				const match = /^segment-(\d+)\.json$/.exec(name);
				if (match && Number(match[1]) >= record.segments)
					preserveCorruptFile(join(path, name));
			}
			for (let n = 0; n < record.segments; n++) {
				const result = readStateFileSync<JsonValue[]>(
					join(path, `segment-${n}.json`),
					{
						kind: 'canonical',
						validate(value) {
							if (!Array.isArray(value) || value.length > 256)
								throw new Error('invalid segment');
							assertJsonValue(value);
							return value;
						},
					},
				);
				if (result.status !== 'ok' && result.status !== 'restored')
					throw new BotError(
						'state_unreadable',
						'session transcript cannot be read',
					);
				updates.push(...result.value);
			}
			const entry: Entry = {
				record: { ...record, recoveryMayHaveLostUpdates: true },
				updates,
				pending: [],
				dirty: false,
			};
			this.entries.set(record.id, entry);
		}
	}
	create(
		botId: string,
		origin: BotSessionOrigin,
		snapshot: BotSessionSnapshot,
		reservedId?: string,
	): BotSessionRecord {
		botEnvironmentId(botId);
		if (
			reservedId &&
			(!/^[a-z0-9]{24}$/.test(reservedId) || this.entries.has(reservedId))
		)
			throw new Error('Invalid or duplicate session reservation');
		const record: BotSessionRecord = {
			id: reservedId ?? randomBytes(12).toString('hex'),
			botId,
			origin: structuredClone(origin),
			snapshot: structuredClone(snapshot),
			state: 'queued',
			startedAt: this.now(),
			endedAt: null,
			durationMs: 0,
			open: true,
			acpSessionId: null,
			canLoad: false,
			segments: 0,
			transcriptBytes: 0,
			truncated: false,
			runnerOutput: '',
			permission: null,
			permissions: [],
			queuedMessage: null,
			firing: origin.kind === 'chat' ? null : 'pending',
			reason: null,
			recoveryMayHaveLostUpdates: false,
		};
		const entry: Entry = { record, updates: [], pending: [], dirty: true };
		this.entries.set(record.id, entry);
		try {
			this.commit(record.id);
		} catch (error) {
			this.entries.delete(record.id);
			throw error;
		}
		return structuredClone(record);
	}
	/** The bot an execution belongs to, or undefined. Cheap: no copy. */
	botOf(id: string): string | undefined {
		try {
			return this.entry(id).record.botId;
		} catch {
			return undefined;
		}
	}
	get(id: string): BotSession {
		const e = this.entry(id);
		return structuredClone({
			...e.record,
			updates: [...e.updates, ...e.pending],
		});
	}
	list(
		botId: string,
		filter: {
			origin?: string;
			state?: string;
			search?: string;
			triggerId?: string;
		} = {},
	): BotSessionRecord[] {
		botEnvironmentId(botId);
		return [...this.entries.values()]
			.filter(
				(e) =>
					e.record.botId === botId &&
					(!filter.origin || e.record.origin.kind === filter.origin) &&
					(!filter.state || e.record.state === filter.state) &&
					(!filter.triggerId ||
						botTriggerOrigin(e.record.origin)?.triggerId ===
							filter.triggerId) &&
					(!filter.search ||
						JSON.stringify([...e.updates, ...e.pending].map(searchable))
							.toLocaleLowerCase()
							.includes(filter.search.toLocaleLowerCase())),
			)
			.sort((a, b) => b.record.startedAt - a.record.startedAt)
			.map((e) => structuredClone(e.record));
	}
	append(id: string, update: JsonValue): void {
		assertJsonValue(update);
		const e = this.entry(id);
		if (e.record.truncated) return;
		const receivedAt = this.now();
		const stored = stamp(structuredClone(update), receivedAt);
		const bytes = Buffer.byteLength(JSON.stringify(stored)) + 2;
		if (e.record.transcriptBytes + bytes > BOT_TRANSCRIPT_LIMIT - 128) {
			e.record = { ...e.record, truncated: true };
			const marker = stamp({ kind: 'truncated' }, receivedAt);
			this.push(e, marker, Buffer.byteLength(JSON.stringify(marker)) + 2);
		} else this.push(e, stored, bytes);
		this.emit('changed', { botId: e.record.botId });
		if (e.pending.length >= 256) this.commit(id);
		else this.damp(id, e);
	}
	runner(id: string, chunk: string): void {
		const e = this.entry(id);
		const tail = Buffer.from(e.record.runnerOutput + chunk)
			.subarray(-BOT_RUNNER_LIMIT)
			.toString('utf8')
			.replace(/^\uFFFD+/, '');
		e.record = { ...e.record, runnerOutput: tail };
		e.dirty = true;
		this.damp(id, e);
	}
	patch(
		id: string,
		changes: Partial<
			Omit<
				BotSessionRecord,
				| 'id'
				| 'botId'
				| 'origin'
				| 'snapshot'
				| 'segments'
				| 'transcriptBytes'
				| 'runnerOutput'
			>
		>,
	): void {
		const e = this.entry(id);
		const previous = e.record.state;
		e.record = { ...e.record, ...structuredClone(changes) };
		e.dirty = true;
		this.commit(id);
		if (e.record.state !== previous)
			this.emit('state', {
				record: structuredClone(e.record),
				previous,
			});
	}
	commit(id: string): void {
		const e = this.entry(id);
		if (e.timer !== undefined) this.clock.clearTimeout(e.timer);
		e.timer = undefined;
		if (!e.dirty) return;
		const directory = join(this.root, id);
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		const next = {
			...e.record,
			segments: e.record.segments + (e.pending.length ? 1 : 0),
		};
		// Keep the buffer intact on failure. A retry writes the same segment number.
		if (e.pending.length)
			writeFileDurablySync(
				join(directory, `segment-${e.record.segments}.json`),
				JSON.stringify(e.pending),
			);
		writeFileDurablySync(
			join(directory, 'session.json'),
			JSON.stringify(next),
			{ keepPrevious: true },
		);
		e.record = next;
		e.updates.push(...e.pending);
		e.pending = [];
		e.dirty = false;
		this.emit('changed', { botId: e.record.botId });
	}
	/**
	 * Keeps the newest 200 sessions or 30 days, whichever is more, counting
	 * no remember session; and, apart from them, the newest 50 remember
	 * sessions or 7 days, whichever is more (ADR-0152).
	 */
	retain(botId: string): void {
		const records = this.list(botId);
		const day = 24 * 60 * 60_000;
		const bound = (
			kept: readonly BotSessionRecord[],
			newest: number,
			days: number,
		) => {
			const cutoff = this.now() - days * day;
			for (const record of kept.slice(newest))
				if (
					record.startedAt < cutoff &&
					!['running', 'needs-you', 'suspended', 'queued'].includes(
						record.state,
					)
				)
					this.remove(record.id);
		};
		bound(
			records.filter((r) => r.origin.kind !== 'remember'),
			200,
			30,
		);
		bound(
			records.filter((r) => r.origin.kind === 'remember'),
			50,
			7,
		);
	}
	removeBot(botId: string): void {
		for (const r of this.list(botId)) this.remove(r.id);
	}
	close(): void {
		for (const id of this.entries.keys()) this.commit(id);
	}
	remove(id: string): void {
		const e = this.entry(id);
		if (e.timer !== undefined) this.clock.clearTimeout(e.timer);
		rmSync(join(this.root, id), { recursive: true, force: true });
		this.entries.delete(id);
	}
	private entry(id: string): Entry {
		const e = this.entries.get(sessionId(id));
		if (!e) throw new BotError('not_found', 'session not found');
		return e;
	}
	private push(e: Entry, update: JsonValue, bytes: number): void {
		e.pending.push(update);
		e.record = {
			...e.record,
			transcriptBytes: e.record.transcriptBytes + bytes,
		};
		e.dirty = true;
	}
	private damp(id: string, e: Entry): void {
		if (e.timer === undefined)
			e.timer = this.clock.setTimeout(() => {
				e.timer = undefined;
				try {
					this.commit(id);
				} catch {
					this.emit('storage-error', { botId: e.record.botId });
				}
			}, 2000);
	}
}
