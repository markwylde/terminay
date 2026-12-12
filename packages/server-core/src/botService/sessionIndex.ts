/**
 * A derived SQLite index of a server's bot sessions (ADR-0200).
 *
 * The session directories stay canonical. This index holds one row per
 * session with the columns that lists, filters, retention and recovery need,
 * a session summary, and an FTS5 trigram table of the committed transcript
 * segments. A session whose files may be ahead of its row is marked before
 * the files are written, and re-indexed from them on the next open.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type {
	BotSessionRecord,
	BotSessionSummary,
	JsonValue,
} from '@terminay/protocol';
import { botTriggerOrigin } from '@terminay/protocol';
import { preserveCorruptFile } from '../durableFile.js';

const SCHEMA = 1;
/** Transcript rows are keyed `seq << SEGMENT_BITS | segment`. */
const SEGMENT_BITS = 20;
export const BOT_SESSION_INDEX_SEGMENT_LIMIT = 2 ** SEGMENT_BITS;
export const BOT_SESSION_INDEX_FILE = 'index.sqlite';
/** States listed in the active group, above every other session. */
export const LISTED_ACTIVE_STATES = ['queued', 'running', 'needs-you'];
/** States of a session that has not ended. */
export const UNENDED_STATES = ['queued', 'running', 'needs-you', 'suspended'];

/** Whether startup recovery or remember resume must see this session. */
export function unfinishedRecord(r: BotSessionRecord): boolean {
	return (
		UNENDED_STATES.includes(r.state) ||
		r.firing === 'pending' ||
		r.permission !== null ||
		r.permissions.length > 0 ||
		r.queuedMessage?.status === 'queued' ||
		(r.remember !== undefined &&
			r.remember.step !== 'done' &&
			r.remember.step !== 'dropped')
	);
}

/** The id a session's origin names: the message it answers or reads, or
 * the session a check-in watches. */
function originRef(r: BotSessionRecord): string | null {
	const o = r.origin as {
		messageId?: unknown;
		watchedSessionId?: unknown;
	};
	const ref = r.origin.kind === 'check-in' ? o.watchedSessionId : o.messageId;
	return typeof ref === 'string' ? ref : null;
}

/** The notice startup replays for this ended session, if any. */
export type BotSessionNotice = 'server-stopped' | 'background-stopped';

/** A session as a list shows it: no runner output, runtime or context. */
export function sessionSummary(r: BotSessionRecord): BotSessionSummary {
	const {
		runnerOutput: _output,
		runtime: _runtime,
		permissions: _permissions,
		snapshot,
		...rest
	} = r;
	return {
		...rest,
		snapshot: {
			agentId: snapshot?.agentId,
			modelId: snapshot?.modelId ?? null,
			approvalMode: snapshot?.approvalMode,
		},
	};
}

/** Transcript search text: updates without the server's admission time. */
export function searchableText(updates: readonly JsonValue[]): string {
	return JSON.stringify(
		updates.map((update) => {
			if (
				typeof update !== 'object' ||
				update === null ||
				Array.isArray(update)
			)
				return update;
			const { receivedAt: _, ...rest } = update;
			return rest;
		}),
	);
}

export interface BotSessionIndexFilter {
	readonly origin?: string;
	/** Leave remember sessions out, except `include`. */
	readonly hideRemember?: boolean;
	readonly include?: string;
	readonly state?: string;
	/** Any of these states. */
	readonly states?: readonly string[];
	/** Leave out the listed active states (the list's second group). */
	readonly notListedActive?: boolean;
	readonly triggerId?: string;
	/** The id the origin names (see `originRef`). */
	readonly ref?: string;
	readonly startedSince?: number;
	readonly endedSince?: number;
	readonly notice?: BotSessionNotice;
	readonly canLoad?: boolean;
	readonly search?: string;
}

interface Row {
	seq: number;
	id: string;
	summary: string;
}

function isCorrupt(error: unknown): boolean {
	const e = error as { errcode?: number; code?: string; message?: string };
	// SQLITE_CORRUPT (11) and SQLITE_NOTADB (26), with extended codes.
	const primary = typeof e?.errcode === 'number' ? e.errcode & 0xff : -1;
	return (
		primary === 11 ||
		primary === 26 ||
		/malformed|not a database|file is not a database/i.test(
			String(e?.message ?? ''),
		)
	);
}

/** FTS5 phrase literal. */
function phrase(text: string): string {
	return `"${text.replaceAll('"', '""')}"`;
}

function likePattern(text: string): string {
	return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export class BotSessionIndex {
	private readonly db: DatabaseSync;
	/** True when this open created the index and it must be filled. */
	readonly needsBuild: boolean;

	constructor(root: string) {
		const path = join(root, BOT_SESSION_INDEX_FILE);
		let opened: { db: DatabaseSync; build: boolean } | undefined;
		try {
			opened = BotSessionIndex.open(path);
		} catch (error) {
			if (!isCorrupt(error)) throw error;
			BotSessionIndex.setAside(path);
			opened = BotSessionIndex.open(path);
		}
		this.db = opened.db;
		this.needsBuild = opened.build;
	}

	private static setAside(path: string): void {
		for (const suffix of ['-wal', '-shm'])
			if (existsSync(path + suffix)) preserveCorruptFile(path + suffix);
		if (existsSync(path)) preserveCorruptFile(path);
	}

	private static open(path: string): { db: DatabaseSync; build: boolean } {
		const existed = existsSync(path);
		let db = new DatabaseSync(path);
		try {
			db.exec('PRAGMA journal_mode = WAL');
			db.exec('PRAGMA synchronous = FULL');
			db.exec('PRAGMA busy_timeout = 5000');
			const version = Number(
				(db.prepare('PRAGMA user_version').get() as { user_version: number })
					.user_version,
			);
			let built = false;
			if (version === SCHEMA)
				built =
					(
						db.prepare("SELECT value FROM meta WHERE key = 'built'").get() as
							| { value?: string }
							| undefined
					)?.value === '1';
			if (!built && existed) {
				// A foreign or half-built index is replaced, never trusted.
				db.close();
				BotSessionIndex.setAside(path);
				db = new DatabaseSync(path);
				db.exec('PRAGMA journal_mode = WAL');
				db.exec('PRAGMA synchronous = FULL');
				db.exec('PRAGMA busy_timeout = 5000');
			}
			if (!built) BotSessionIndex.create(db);
			return { db, build: !built };
		} catch (error) {
			try {
				db.close();
			} catch {}
			throw error;
		}
	}

	private static create(db: DatabaseSync): void {
		db.exec(`
			BEGIN;
			CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
			CREATE TABLE sessions (
				seq INTEGER PRIMARY KEY AUTOINCREMENT,
				id TEXT NOT NULL UNIQUE,
				bot_id TEXT NOT NULL,
				started_at INTEGER NOT NULL,
				ended_at INTEGER,
				state TEXT NOT NULL,
				origin_kind TEXT NOT NULL,
				trigger_id TEXT,
				ref_id TEXT,
				can_load INTEGER NOT NULL,
				runtime_order INTEGER NOT NULL,
				unfinished INTEGER NOT NULL,
				notice TEXT,
				summary TEXT NOT NULL
			);
			CREATE INDEX sessions_bot ON sessions (bot_id);
			CREATE INDEX sessions_bot_state ON sessions (bot_id, state);
			CREATE INDEX sessions_bot_origin ON sessions (bot_id, origin_kind);
			CREATE INDEX sessions_bot_trigger ON sessions (bot_id, trigger_id);
			CREATE INDEX sessions_bot_state_ended ON sessions (bot_id, state, ended_at);
			CREATE INDEX sessions_bot_order ON sessions (bot_id, runtime_order, id);
			CREATE INDEX sessions_unfinished ON sessions (unfinished);
			CREATE INDEX sessions_bot_notice ON sessions (bot_id, notice, ended_at);
			CREATE INDEX sessions_bot_load ON sessions (bot_id, can_load);
			CREATE INDEX sessions_bot_ref ON sessions (bot_id, origin_kind, ref_id);
			CREATE TABLE marks (id TEXT PRIMARY KEY);
			CREATE VIRTUAL TABLE transcripts USING fts5 (bot, body, tokenize = 'trigram');
			PRAGMA user_version = ${SCHEMA};
			COMMIT;
		`);
	}

	/** Records that the index now covers every session directory. */
	markBuilt(): void {
		this.db
			.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('built', '1')")
			.run();
	}

	close(): void {
		try {
			this.db.close();
		} catch {}
	}

	private transaction<T>(work: () => T): T {
		this.db.exec('BEGIN IMMEDIATE');
		try {
			const result = work();
			this.db.exec('COMMIT');
			return result;
		} catch (error) {
			try {
				this.db.exec('ROLLBACK');
			} catch {}
			throw error;
		}
	}

	/** Marks a session whose files are about to move ahead of its row. */
	mark(id: string): void {
		this.db.prepare('INSERT OR IGNORE INTO marks (id) VALUES (?)').run(id);
	}

	marked(): string[] {
		return (
			this.db.prepare('SELECT id FROM marks').all() as { id: string }[]
		).map((r) => r.id);
	}

	has(id: string): boolean {
		return (
			this.db.prepare('SELECT 1 AS x FROM sessions WHERE id = ?').get(id) !==
			undefined
		);
	}

	botOf(id: string): string | undefined {
		return (
			this.db.prepare('SELECT bot_id FROM sessions WHERE id = ?').get(id) as
				| { bot_id: string }
				| undefined
		)?.bot_id;
	}

	private upsert(r: BotSessionRecord): number {
		const trigger = botTriggerOrigin(r.origin);
		const notice: BotSessionNotice | null =
			r.state === 'interrupted'
				? 'server-stopped'
				: r.state === 'failed'
					? 'background-stopped'
					: null;
		const values: SQLInputValue[] = [
			r.id,
			r.botId,
			r.startedAt,
			r.endedAt,
			r.state,
			r.origin.kind,
			trigger?.triggerId ?? null,
			originRef(r),
			r.canLoad ? 1 : 0,
			r.runtime?.order ?? 0,
			unfinishedRecord(r) ? 1 : 0,
			notice,
			JSON.stringify(sessionSummary(r)),
		];
		this.db
			.prepare(
				`INSERT INTO sessions (id, bot_id, started_at, ended_at, state,
					origin_kind, trigger_id, ref_id, can_load, runtime_order,
					unfinished, notice, summary)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT (id) DO UPDATE SET
					bot_id = excluded.bot_id, started_at = excluded.started_at,
					origin_kind = excluded.origin_kind,
					trigger_id = excluded.trigger_id, ref_id = excluded.ref_id,
					ended_at = excluded.ended_at, state = excluded.state,
					can_load = excluded.can_load,
					runtime_order = excluded.runtime_order,
					unfinished = excluded.unfinished, notice = excluded.notice,
					summary = excluded.summary`,
			)
			.run(...values);
		return (
			this.db.prepare('SELECT seq FROM sessions WHERE id = ?').get(r.id) as {
				seq: number;
			}
		).seq;
	}

	private addSegment(
		seq: number,
		botId: string,
		segment: number,
		updates: readonly JsonValue[],
	): void {
		if (segment >= BOT_SESSION_INDEX_SEGMENT_LIMIT) return;
		this.db
			.prepare(
				`INSERT INTO transcripts (rowid, bot, body) VALUES ((? << ${SEGMENT_BITS}) | ?, ?, ?)`,
			)
			.run(seq, segment, botId, searchableText(updates));
	}

	/**
	 * After a commit: the row as the files now hold it, the segment just
	 * written, and the mark cleared when nothing about the session is left
	 * unfinished.
	 */
	committed(
		r: BotSessionRecord,
		segment:
			| { readonly n: number; readonly updates: readonly JsonValue[] }
			| undefined,
		unmark: boolean,
	): void {
		this.transaction(() => {
			const seq = this.upsert(r);
			if (segment) {
				this.db
					.prepare(
						'DELETE FROM transcripts WHERE rowid = (? << ' +
							SEGMENT_BITS +
							') | ?',
					)
					.run(seq, segment.n);
				this.addSegment(seq, r.botId, segment.n, segment.updates);
			}
			if (unmark) this.db.prepare('DELETE FROM marks WHERE id = ?').run(r.id);
		});
	}

	/** Replaces a session's row and transcript rows from its files. */
	reindex(
		r: BotSessionRecord,
		segments: readonly (readonly JsonValue[])[],
		unmark: boolean,
	): void {
		this.transaction(() => {
			const seq = this.upsert(r);
			this.db
				.prepare(
					`DELETE FROM transcripts WHERE rowid >= (? << ${SEGMENT_BITS}) AND rowid < ((? + 1) << ${SEGMENT_BITS})`,
				)
				.run(seq, seq);
			for (const [n, updates] of segments.entries())
				this.addSegment(seq, r.botId, n, updates);
			if (unmark) this.db.prepare('DELETE FROM marks WHERE id = ?').run(r.id);
		});
	}

	/** Forgets a session whose directory is gone or about to go. */
	remove(id: string): void {
		this.transaction(() => {
			const row = this.db
				.prepare('SELECT seq FROM sessions WHERE id = ?')
				.get(id) as { seq: number } | undefined;
			if (row)
				this.db
					.prepare(
						`DELETE FROM transcripts WHERE rowid >= (? << ${SEGMENT_BITS}) AND rowid < ((? + 1) << ${SEGMENT_BITS})`,
					)
					.run(row.seq, row.seq);
			this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
			this.db.prepare('DELETE FROM marks WHERE id = ?').run(id);
		});
	}

	/** Every session startup recovery or remember resume must see. */
	unfinished(): { id: string; botId: string }[] {
		return (
			this.db
				.prepare('SELECT id, bot_id FROM sessions WHERE unfinished = 1')
				.all() as { id: string; bot_id: string }[]
		).map((r) => ({ id: r.id, botId: r.bot_id }));
	}

	private where(
		botId: string,
		f: BotSessionIndexFilter,
		alias = '',
	): { sql: string; values: SQLInputValue[] } {
		const c = (column: string) => `${alias}${column}`;
		const parts = [`${c('bot_id')} = ?`];
		const values: SQLInputValue[] = [botId];
		if (f.origin) {
			parts.push(`${c('origin_kind')} = ?`);
			values.push(f.origin);
		}
		if (f.hideRemember) {
			parts.push(`(${c('origin_kind')} <> 'remember' OR ${c('id')} = ?)`);
			values.push(f.include ?? '');
		}
		if (f.state) {
			parts.push(`${c('state')} = ?`);
			values.push(f.state);
		}
		if (f.states) {
			parts.push(`${c('state')} IN (${f.states.map(() => '?').join(', ')})`);
			values.push(...f.states);
		}
		if (f.notListedActive)
			parts.push(
				`${c('state')} NOT IN (${LISTED_ACTIVE_STATES.map((s) => `'${s}'`).join(', ')})`,
			);
		if (f.triggerId !== undefined) {
			parts.push(`${c('trigger_id')} = ?`);
			values.push(f.triggerId);
		}
		if (f.ref !== undefined) {
			parts.push(`${c('ref_id')} = ?`);
			values.push(f.ref);
		}
		if (f.startedSince !== undefined) {
			parts.push(`${c('started_at')} >= ?`);
			values.push(f.startedSince);
		}
		if (f.endedSince !== undefined) {
			parts.push(`${c('ended_at')} >= ?`);
			values.push(f.endedSince);
		}
		if (f.notice !== undefined) {
			parts.push(`${c('notice')} = ?`);
			values.push(f.notice);
		}
		if (f.canLoad !== undefined) {
			parts.push(`${c('can_load')} = ?`);
			values.push(f.canLoad ? 1 : 0);
		}
		return { sql: parts.join(' AND '), values };
	}

	/**
	 * Sessions matching `filter`, newest first by creation, strictly below
	 * `beforeSeq`. A text search reads the transcript index in the same order.
	 */
	rows(
		botId: string,
		filter: BotSessionIndexFilter,
		limit: number,
		beforeSeq?: number,
	): Row[] {
		const search = filter.search ?? '';
		if (search === '') {
			const w = this.where(botId, filter);
			return this.db
				.prepare(
					`SELECT seq, id, summary FROM sessions WHERE ${w.sql}
					${beforeSeq === undefined ? '' : 'AND seq < ?'}
					ORDER BY seq DESC LIMIT ?`,
				)
				.all(
					...w.values,
					...(beforeSeq === undefined ? [] : [beforeSeq]),
					limit,
				) as unknown as Row[];
		}
		const out: Row[] = [];
		const long = [...search].length >= 3;
		const match = long
			? `bot : ${phrase(botId)} AND body : ${phrase(search)}`
			: `bot : ${phrase(botId)}`;
		const candidates = this.db.prepare(
			`SELECT DISTINCT rowid >> ${SEGMENT_BITS} AS seq FROM transcripts
			WHERE transcripts MATCH ? ${long ? '' : "AND body LIKE ? ESCAPE '\\'"}
			AND rowid < (? << ${SEGMENT_BITS})
			ORDER BY rowid DESC LIMIT ?`,
		);
		const w = this.where(botId, filter);
		// `seq << 20` stays inside SQLite's 64 bits for any seq below 2^43.
		let below = beforeSeq ?? 2 ** 43 - 1;
		const batch = Math.max(limit * 2, 64);
		for (;;) {
			const seqs = (
				candidates.all(
					match,
					...(long ? [] : [likePattern(search)]),
					below,
					batch,
				) as { seq: number }[]
			).map((r) => r.seq);
			if (seqs.length === 0) break;
			const found = this.db
				.prepare(
					`SELECT seq, id, summary FROM sessions WHERE ${w.sql}
					AND seq IN (${seqs.map(() => '?').join(', ')})
					ORDER BY seq DESC`,
				)
				.all(...w.values, ...seqs) as unknown as Row[];
			for (const row of found) {
				out.push(row);
				if (out.length >= limit) return out;
			}
			below = seqs.at(-1) as number;
			if (seqs.length < batch) break;
		}
		return out;
	}

	/** Ids matching `filter`, in creation order. */
	ids(
		botId: string,
		filter: BotSessionIndexFilter,
		options: {
			readonly limit: number;
			readonly ascending?: boolean;
			readonly afterSeq?: number;
			readonly byEnd?: boolean;
		},
	): { seq: number; id: string }[] {
		const w = this.where(botId, filter);
		const after =
			options.afterSeq === undefined
				? ''
				: options.ascending
					? 'AND seq > ?'
					: 'AND seq < ?';
		const order = options.byEnd
			? 'ORDER BY ended_at DESC, seq DESC'
			: `ORDER BY seq ${options.ascending ? 'ASC' : 'DESC'}`;
		return this.db
			.prepare(
				`SELECT seq, id FROM sessions WHERE ${w.sql} ${after} ${order} LIMIT ?`,
			)
			.all(
				...w.values,
				...(options.afterSeq === undefined ? [] : [options.afterSeq]),
				options.limit,
			) as unknown as { seq: number; id: string }[];
	}

	exists(botId: string, filter: BotSessionIndexFilter): boolean {
		const w = this.where(botId, filter);
		return (
			this.db
				.prepare(`SELECT 1 AS x FROM sessions WHERE ${w.sql} LIMIT 1`)
				.get(...w.values) !== undefined
		);
	}

	/**
	 * Sessions by runtime order, newest first: those strictly below
	 * `(order, id)` and at or under `through`.
	 */
	byOrder(
		botId: string,
		options: {
			readonly activeOnly: boolean;
			readonly includeRemember?: boolean;
			readonly through: number;
			readonly order: number;
			readonly afterId?: string;
			readonly limit: number;
		},
	): string[] {
		return (
			this.db
				.prepare(
					`SELECT id FROM sessions WHERE bot_id = ?
					${options.includeRemember ? '' : "AND origin_kind <> 'remember'"}
					${options.activeOnly ? "AND state IN ('queued', 'running', 'needs-you')" : ''}
					AND runtime_order <= ?
					AND (runtime_order < ? OR (runtime_order = ? AND id < ?))
					ORDER BY runtime_order DESC, id DESC LIMIT ?`,
				)
				.all(
					botId,
					options.through,
					options.order,
					options.order,
					options.afterId ?? '',
					options.limit,
				) as { id: string }[]
		).map((r) => r.id);
	}

	/**
	 * Ended sessions retention may remove: older than the newest `keep` of
	 * their kind and started before `cutoff`, oldest first.
	 */
	expired(
		botId: string,
		remember: boolean,
		keep: number,
		cutoff: number,
		limit: number,
	): string[] {
		const kind = remember
			? "origin_kind = 'remember'"
			: "origin_kind <> 'remember'";
		const boundary = this.db
			.prepare(
				`SELECT seq FROM sessions WHERE bot_id = ? AND ${kind}
				ORDER BY seq DESC LIMIT 1 OFFSET ?`,
			)
			.get(botId, keep - 1) as { seq: number } | undefined;
		if (!boundary) return [];
		return (
			this.db
				.prepare(
					`SELECT id FROM sessions WHERE bot_id = ? AND ${kind}
					AND seq < ? AND started_at < ? AND unfinished = 0
					AND state NOT IN ('running', 'needs-you', 'suspended', 'queued')
					ORDER BY seq ASC LIMIT ?`,
				)
				.all(botId, boundary.seq, cutoff, limit) as { id: string }[]
		).map((r) => r.id);
	}

	summary(id: string): BotSessionSummary | undefined {
		const row = this.db
			.prepare('SELECT summary FROM sessions WHERE id = ?')
			.get(id) as { summary: string } | undefined;
		return row ? (JSON.parse(row.summary) as BotSessionSummary) : undefined;
	}

	seqOf(id: string): number | undefined {
		return (
			this.db.prepare('SELECT seq FROM sessions WHERE id = ?').get(id) as
				| { seq: number }
				| undefined
		)?.seq;
	}
}
