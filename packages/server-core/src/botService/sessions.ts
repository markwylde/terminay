import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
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
	type BotSessionSummary,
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
import {
	BotSessionIndex,
	type BotSessionIndexFilter,
	LISTED_ACTIVE_STATES,
	searchableText,
	sessionSummary,
	UNENDED_STATES,
	unfinishedRecord,
} from './sessionIndex.js';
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
	} else if (origin.kind === 'mention-replies') {
		for (const key of ['messageId', 'threadId'])
			if (
				typeof origin[key] !== 'string' ||
				!/^[a-f0-9]{24}$/.test(origin[key] as string)
			)
				throw new Error('invalid mention replies origin');
	} else if (origin.kind !== 'chat') {
		text(origin.triggerId, 256, 'trigger id');
		text(origin.triggerName, 1024, 'trigger name');
		if (
			typeof origin.fireTime !== 'number' ||
			!Number.isFinite(origin.fireTime)
		)
			throw new Error('invalid fire time');
		if (
			origin.threadId !== undefined &&
			(typeof origin.threadId !== 'string' ||
				!/^[a-f0-9]{24}$/.test(origin.threadId))
		)
			throw new Error('invalid trigger thread');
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
			'mention-replies',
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

/** Ended sessions kept in memory after a read, besides unfinished ones. */
const CACHED_ENDED = 8;
/** A page of the session list stays inside one bot response piece. */
export const BOT_SESSION_PAGE_BYTES = 512 * 1024;
const BATCH = 256;

export interface BotSessionFilter {
	readonly origin?: string;
	readonly state?: string;
	readonly search?: string;
	readonly triggerId?: string;
	/** Leave remember sessions out, except the one named by `include`. */
	readonly hideRemember?: boolean;
	readonly include?: string;
}

type Cursor =
	| { readonly g: 'a'; readonly t: number; readonly i: string }
	| { readonly g: 'e'; readonly s?: number };

function encodeCursor(cursor: Cursor): string {
	return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}
function decodeCursor(value: unknown): Cursor | undefined {
	if (value === undefined || value === null) return undefined;
	if (typeof value !== 'string' || value.length > 256)
		throw new BotError('validation', 'invalid session cursor');
	try {
		const c = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
		if (
			c?.g === 'a' &&
			Number.isFinite(c.t) &&
			typeof c.i === 'string' &&
			c.i.length <= 24
		)
			return { g: 'a', t: c.t, i: c.i };
		if (
			c?.g === 'e' &&
			(c.s === undefined || (Number.isSafeInteger(c.s) && c.s > 0))
		)
			return c.s === undefined ? { g: 'e' } : { g: 'e', s: c.s };
	} catch {}
	throw new BotError('validation', 'invalid session cursor');
}

/**
 * Bot sessions: one directory each, canonical, with a derived index
 * (ADR-0200). Unfinished sessions, sessions with uncommitted work and a few
 * recently read ended sessions are held in memory; every other session is
 * read from disk when asked for, and found through the index.
 */
export class BotSessionStore extends EventEmitter {
	private readonly entries = new Map<string, Entry & { marked?: boolean }>();
	private readonly index: BotSessionIndex;
	/** Sessions this process has written: read back, they lost nothing. */
	private readonly written = new Set<string>();
	constructor(
		readonly root: string,
		private readonly clock = timers,
		private readonly now = Date.now,
	) {
		super();
		mkdirSync(root, { recursive: true, mode: 0o700 });
		this.index = new BotSessionIndex(root);
		if (this.index.needsBuild) this.build();
		else
			for (const id of this.index.marked()) {
				const files = this.readFiles(id);
				if (!files) this.index.remove(id);
				else
					this.index.reindex(
						files.record,
						files.segments,
						!unfinishedRecord(files.record),
					);
			}
		for (const { id } of this.index.unfinished()) {
			const files = this.readFiles(id);
			if (!files) {
				this.index.remove(id);
				continue;
			}
			this.entries.set(id, this.entryOf(files));
		}
	}
	/** Fills a new index with every session directory, oldest first. */
	private build(): void {
		const found: { id: string; startedAt: number }[] = [];
		for (const dir of readdirSync(this.root, { withFileTypes: true })) {
			if (!dir.isDirectory() || !/^[a-z0-9]{24}$/.test(dir.name)) continue;
			const record = this.readRecord(dir.name);
			if (record) found.push({ id: record.id, startedAt: record.startedAt });
		}
		found.sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1));
		// stderr: stdout carries the standalone server's readiness line.
		if (found.length > 0)
			console.error(
				`[terminay] indexing ${found.length} bot sessions in ${this.root}`,
			);
		for (const { id } of found) {
			const files = this.readFiles(id);
			if (files) this.index.reindex(files.record, files.segments, true);
		}
		this.index.markBuilt();
		if (found.length > 0) console.error('[terminay] bot session index built');
	}
	private readRecord(id: string): BotSessionRecord | undefined {
		const record = loadCanonicalStateSync(
			join(this.root, id, 'session.json'),
			'bot-sessions',
			{ validate: parseRecord },
		);
		if (!record) return undefined;
		if (record.id !== id)
			throw new BotError(
				'state_unreadable',
				'session directory does not match metadata',
			);
		return record;
	}
	/** A session's record and committed segments, as its files hold them. */
	private readFiles(
		id: string,
	): { record: BotSessionRecord; segments: JsonValue[][] } | undefined {
		const path = join(this.root, id);
		if (!existsSync(join(path, 'session.json'))) return undefined;
		const record = this.readRecord(id);
		if (!record) return undefined;
		for (const name of readdirSync(path)) {
			const match = /^segment-(\d+)\.json$/.exec(name);
			if (match && Number(match[1]) >= record.segments)
				preserveCorruptFile(join(path, name));
		}
		const segments: JsonValue[][] = [];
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
			segments.push(result.value);
		}
		return { record, segments };
	}
	private entryOf(files: {
		record: BotSessionRecord;
		segments: JsonValue[][];
	}): Entry {
		return {
			record: this.recovered(files.record),
			updates: files.segments.flat(),
			pending: [],
			dirty: false,
		};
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
			(!/^[a-z0-9]{24}$/.test(reservedId) ||
				this.entries.has(reservedId) ||
				this.index.has(reservedId))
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
		if (typeof id !== 'string' || !/^[a-z0-9]{24}$/.test(id)) return undefined;
		return this.entries.get(id)?.record.botId ?? this.index.botOf(id);
	}
	/** Whether the session exists. */
	has(id: string): boolean {
		return this.botOf(id) !== undefined;
	}
	/** The session with its whole transcript. */
	get(id: string): BotSession {
		const e = this.entry(id);
		return structuredClone({
			...e.record,
			updates: [...e.updates, ...e.pending],
		});
	}
	/** The session's record, without reading its transcript. */
	record(id: string): BotSessionRecord {
		const resident = this.entries.get(sessionId(id));
		if (resident) return structuredClone(resident.record);
		if (!this.index.has(id))
			throw new BotError('not_found', 'session not found');
		const record = this.readRecord(id);
		if (!record) throw new BotError('not_found', 'session not found');
		return this.recovered(record);
	}
	/** A record read from disk: one an earlier process wrote may have lost
	 * updates it had not committed. */
	private recovered(record: BotSessionRecord): BotSessionRecord {
		return this.written.has(record.id)
			? record
			: { ...record, recoveryMayHaveLostUpdates: true };
	}
	/** The record, or undefined once the session no longer exists. */
	find(id: string): BotSessionRecord | undefined {
		try {
			return this.record(id);
		} catch {
			return undefined;
		}
	}
	/**
	 * A bot's sessions that have not ended: queued, running, needs-you and
	 * suspended. Every one of them is held in memory.
	 */
	active(botId: string): BotSessionRecord[] {
		const out: BotSessionRecord[] = [];
		for (const e of this.entries.values())
			if (e.record.botId === botId && UNENDED_STATES.includes(e.record.state))
				out.push(structuredClone(e.record));
		return out.sort((a, b) => b.startedAt - a.startedAt);
	}
	/** Every session, of any bot, that startup recovery must see. */
	unfinished(botId?: string): BotSessionRecord[] {
		const out: BotSessionRecord[] = [];
		for (const e of this.entries.values())
			if (
				(botId === undefined || e.record.botId === botId) &&
				unfinishedRecord(e.record)
			)
				out.push(structuredClone(e.record));
		return out.sort((a, b) => b.startedAt - a.startedAt);
	}
	/** Up to `limit` records matching `filter`, newest first. */
	records(
		botId: string,
		filter: BotSessionIndexFilter,
		limit: number,
		options: { readonly byEnd?: boolean } = {},
	): BotSessionRecord[] {
		botEnvironmentId(botId);
		return this.index
			.ids(botId, filter, { limit, byEnd: options.byEnd })
			.map(({ id }) => this.find(id))
			.filter((r): r is BotSessionRecord => r !== undefined);
	}
	/** Every record matching `filter`, read in batches. */
	*each(
		botId: string,
		filter: BotSessionIndexFilter = {},
		ascending = false,
	): Generator<BotSessionRecord> {
		botEnvironmentId(botId);
		let after: number | undefined;
		for (;;) {
			const ids = this.index.ids(botId, filter, {
				limit: BATCH,
				ascending,
				afterSeq: after,
			});
			for (const { id } of ids) {
				const r = this.find(id);
				if (r) yield r;
			}
			if (ids.length < BATCH) return;
			after = ids.at(-1)?.seq;
		}
	}
	exists(botId: string, filter: BotSessionIndexFilter): boolean {
		botEnvironmentId(botId);
		return this.index.exists(botId, filter);
	}
	/** Records by runtime order, newest first, for the runtime's session list. */
	byOrder(
		botId: string,
		options: Parameters<BotSessionIndex['byOrder']>[1],
	): BotSessionRecord[] {
		return this.index
			.byOrder(botId, options)
			.map((id) => this.find(id))
			.filter((r): r is BotSessionRecord => r !== undefined);
	}
	private matches(e: Entry, f: BotSessionFilter): boolean {
		const r = e.record;
		return (
			(!f.origin || r.origin.kind === f.origin) &&
			(!f.hideRemember || r.origin.kind !== 'remember' || r.id === f.include) &&
			(!f.state || r.state === f.state) &&
			(f.triggerId === undefined ||
				botTriggerOrigin(r.origin)?.triggerId === f.triggerId) &&
			(!f.search ||
				searchableText([...e.updates, ...e.pending])
					.toLocaleLowerCase()
					.includes(f.search.toLocaleLowerCase()))
		);
	}
	/**
	 * One page of a bot's sessions: active ones (queued, running, needs-you)
	 * newest first, then every other one newest first. A page holds at most
	 * `limit` rows and BOT_SESSION_PAGE_BYTES of JSON, and at least one row.
	 */
	page(
		botId: string,
		filter: BotSessionFilter,
		limit: number,
		cursor?: unknown,
	): { sessions: BotSessionSummary[]; cursor: string | null } {
		botEnvironmentId(botId);
		const at = decodeCursor(cursor);
		const out: BotSessionSummary[] = [];
		let bytes = 0;
		const fits = (summary: BotSessionSummary): boolean => {
			const size = Buffer.byteLength(JSON.stringify(summary));
			if (
				out.length > 0 &&
				(out.length >= limit || bytes + size > BOT_SESSION_PAGE_BYTES)
			)
				return false;
			out.push(summary);
			bytes += size;
			return true;
		};
		if (at === undefined || at.g === 'a') {
			const active = [...this.entries.values()]
				.filter(
					(e) =>
						e.record.botId === botId &&
						LISTED_ACTIVE_STATES.includes(e.record.state) &&
						this.matches(e, filter),
				)
				.map((e) => e.record)
				.sort(
					(a, b) =>
						b.startedAt - a.startedAt ||
						(b.id < a.id ? -1 : b.id > a.id ? 1 : 0),
				)
				.filter(
					(r) =>
						at === undefined ||
						r.startedAt < at.t ||
						(r.startedAt === at.t && r.id < at.i),
				);
			for (const r of active)
				if (!fits(structuredClone(sessionSummary(r)))) {
					const last = out.at(-1) as BotSessionSummary;
					return {
						sessions: out,
						cursor: encodeCursor({ g: 'a', t: last.startedAt, i: last.id }),
					};
				}
		}
		const before = at?.g === 'e' ? at.s : undefined;
		const want = Math.max(limit - out.length, 1);
		const rows = this.index.rows(
			botId,
			{ ...filter, notListedActive: true },
			want + 1,
			before,
		);
		let last: number | undefined;
		for (const row of rows) {
			const resident = this.entries.get(row.id);
			const summary = resident
				? structuredClone(sessionSummary(resident.record))
				: (JSON.parse(row.summary) as BotSessionSummary);
			if (!fits(summary))
				return {
					sessions: out,
					cursor:
						last === undefined
							? encodeCursor({ g: 'e', ...(before ? { s: before } : {}) })
							: encodeCursor({ g: 'e', s: last }),
				};
			last = row.seq;
		}
		return { sessions: out, cursor: null };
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
			.replace(/^�+/, '');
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
		// Marked first, so a crash after the files move is re-indexed.
		if (!e.marked) {
			this.index.mark(id);
			e.marked = true;
		}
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
		this.written.add(id);
		const segment = e.pending.length
			? { n: e.record.segments, updates: e.pending }
			: undefined;
		e.record = next;
		e.updates.push(...e.pending);
		e.pending = [];
		e.dirty = false;
		const unmark = !unfinishedRecord(e.record);
		try {
			this.index.committed(e.record, segment, unmark);
			if (unmark) e.marked = false;
		} catch (error) {
			// The files are canonical and the mark stays: the next start
			// re-indexes this session.
			console.error(
				`[terminay] bot session index update failed: session=${id}:`,
				error,
			);
		}
		this.emit('changed', { botId: e.record.botId });
		this.trim();
	}
	/**
	 * Keeps the newest 200 sessions or 30 days, whichever is more, counting
	 * no remember session; and, apart from them, the newest 50 remember
	 * sessions or 7 days, whichever is more (ADR-0152). Removes at most a
	 * bounded batch per call; each later call continues.
	 */
	retain(botId: string): void {
		botEnvironmentId(botId);
		const day = 24 * 60 * 60_000;
		for (const [remember, keep, days] of [
			[false, 200, 30],
			[true, 50, 7],
		] as const)
			for (const id of this.index.expired(
				botId,
				remember,
				keep,
				this.now() - days * day,
				4 * BATCH,
			))
				this.remove(id);
	}
	removeBot(botId: string): void {
		botEnvironmentId(botId);
		for (;;) {
			const ids = this.index.ids(botId, {}, { limit: BATCH });
			for (const { id } of ids) this.remove(id);
			if (ids.length < BATCH) break;
		}
		for (const e of [...this.entries.values()])
			if (e.record.botId === botId) this.remove(e.record.id);
	}
	close(): void {
		for (const id of [...this.entries.keys()]) this.commit(id);
	}
	remove(id: string): void {
		const e = this.entries.get(sessionId(id));
		if (!e && !this.index.has(id))
			throw new BotError('not_found', 'session not found');
		if (e?.timer !== undefined) this.clock.clearTimeout(e.timer);
		rmSync(join(this.root, id), { recursive: true, force: true });
		this.index.remove(id);
		this.entries.delete(id);
		this.written.delete(id);
	}
	private entry(id: string): Entry & { marked?: boolean } {
		const key = sessionId(id);
		const resident = this.entries.get(key);
		if (resident) {
			if (this.evictable(resident)) {
				// Most recently read last, so the oldest read goes first.
				this.entries.delete(key);
				this.entries.set(key, resident);
			}
			return resident;
		}
		if (!this.index.has(key))
			throw new BotError('not_found', 'session not found');
		const files = this.readFiles(key);
		if (!files) throw new BotError('not_found', 'session not found');
		const e = this.entryOf(files);
		this.entries.set(key, e);
		this.trim();
		return e;
	}
	private evictable(e: Entry): boolean {
		return (
			!e.dirty &&
			e.pending.length === 0 &&
			e.timer === undefined &&
			!unfinishedRecord(e.record)
		);
	}
	/** Lets go of the oldest-read ended sessions beyond the cache. */
	private trim(): void {
		let ended = 0;
		for (const e of this.entries.values()) if (this.evictable(e)) ended++;
		if (ended <= CACHED_ENDED) return;
		for (const [key, e] of this.entries) {
			if (ended <= CACHED_ENDED) break;
			if (!this.evictable(e)) continue;
			this.entries.delete(key);
			ended--;
		}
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
