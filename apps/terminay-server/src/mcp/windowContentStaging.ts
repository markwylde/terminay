import { randomBytes } from 'node:crypto';

/**
 * Parts of a large window document or data on their way from a terminal's
 * stdio adapter to `show_window` (ADR-0213).
 *
 * A document has no size limit, but a control request does. The adapter sends
 * a large document as parts, each its own request, and then names the upload
 * in `show_window`. One store serves the whole MCP host: the per-request window
 * adapters it is handed to come and go with each request.
 *
 * An upload belongs to the terminal and project whose capability sent its
 * first part: only they may add to it or use it, and only once. An upload no
 * request uses is let go a minute after its terminal last sent a part, unless
 * a `show_window` naming it is still being dispatched (waiting on the user's
 * approval, say). Such an upload is sealed: no part is added to what the user
 * is asked about.
 *
 * Sending parts never asks the user, so what waits here is bounded: a few
 * uploads a terminal, and a total a terminal and the whole server may keep.
 * An upload in use is never dropped to make room; the new part is refused.
 */

export const WINDOW_CONTENT_STAGING_IDLE_MS = 60_000;
export const MAX_STAGED_UPLOADS_PER_TERMINAL = 4;
/** UTF-16 code units one terminal may keep waiting for its windows. */
export const MAX_STAGED_CHARS_PER_TERMINAL = 256 * 1024 * 1024;
/** UTF-16 code units the whole server may keep waiting for windows. */
export const MAX_STAGED_CHARS = 512 * 1024 * 1024;

export type StagingAppend =
	| { readonly ok: true; readonly upload: string; readonly length: number }
	| {
			readonly ok: false;
			/** `not_found`: no such upload of this owner; `sealed`: a window waiting on approval uses it; `limit_exceeded`: no room. */
			readonly reason: 'not_found' | 'sealed' | 'limit_exceeded';
	  };

export interface StagingOwner {
	readonly terminalSessionId: string;
	readonly projectId: string;
}

interface Upload {
	readonly id: string;
	readonly owner: StagingOwner;
	readonly parts: string[];
	length: number;
	touched: number;
	holds: number;
}

export interface WindowContentStagingOptions {
	readonly now?: () => number;
	readonly idleMs?: number;
	readonly maxPerTerminal?: number;
	readonly maxCharsPerTerminal?: number;
	readonly maxChars?: number;
	readonly generateId?: () => string;
}

export class WindowContentStaging {
	private readonly uploads = new Map<string, Upload>();
	private readonly now: () => number;
	private readonly idleMs: number;
	private readonly maxPerTerminal: number;
	private readonly maxCharsPerTerminal: number;
	private readonly maxChars: number;
	private readonly generateId: () => string;
	private sweeper: ReturnType<typeof setTimeout> | undefined;

	constructor(options: WindowContentStagingOptions = {}) {
		this.now = options.now ?? Date.now;
		this.idleMs = options.idleMs ?? WINDOW_CONTENT_STAGING_IDLE_MS;
		this.maxPerTerminal = options.maxPerTerminal ?? MAX_STAGED_UPLOADS_PER_TERMINAL;
		this.maxCharsPerTerminal = options.maxCharsPerTerminal ?? MAX_STAGED_CHARS_PER_TERMINAL;
		this.maxChars = options.maxChars ?? MAX_STAGED_CHARS;
		this.generateId =
			options.generateId ?? (() => `upl_${randomBytes(12).toString('base64url')}`);
	}

	/** Add a part, starting an upload when `upload` is absent. */
	append(owner: StagingOwner, upload: string | undefined, text: string): StagingAppend {
		this.sweep();
		let entry: Upload | undefined;
		if (upload !== undefined) {
			entry = this.owned(owner, upload);
			if (entry === undefined) return { ok: false, reason: 'not_found' };
			if (entry.holds > 0) return { ok: false, reason: 'sealed' };
		}
		const mine = this.ownedBy(owner);
		const total = [...this.uploads.values()].reduce((sum, each) => sum + each.length, 0);
		const terminalTotal = mine.reduce((sum, each) => sum + each.length, 0);
		if (terminalTotal + text.length > this.maxCharsPerTerminal || total + text.length > this.maxChars)
			return { ok: false, reason: 'limit_exceeded' };
		if (entry === undefined) {
			if (!this.makeRoom(mine)) return { ok: false, reason: 'limit_exceeded' };
			let id = this.generateId();
			while (this.uploads.has(id)) id = this.generateId();
			entry = { id, owner, parts: [], length: 0, touched: this.now(), holds: 0 };
			this.uploads.set(id, entry);
		}
		entry.parts.push(text);
		entry.length += text.length;
		// A terminal still sending parts keeps all of its uploads: a window's
		// document waits while its data follows.
		const now = this.now();
		for (const each of this.ownedBy(owner)) each.touched = now;
		this.schedule();
		return { ok: true, upload: entry.id, length: entry.length };
	}

	/** The whole text of an upload, which ends with this. Undefined when it is not this owner's. */
	take(owner: StagingOwner, upload: string): string | undefined {
		this.sweep();
		const entry = this.owned(owner, upload);
		if (entry === undefined) return undefined;
		this.uploads.delete(upload);
		this.schedule();
		return entry.parts.join('');
	}

	/** Keep these uploads of this owner from expiring until the release is called. */
	hold(owner: StagingOwner, uploads: readonly string[]): () => void {
		// An upload already past its minute is not brought back by being named.
		this.sweep();
		const held = uploads
			.map((id) => this.owned(owner, id))
			.filter((entry): entry is Upload => entry !== undefined);
		for (const entry of held) entry.holds += 1;
		this.schedule();
		let released = false;
		return () => {
			if (released) return;
			released = true;
			for (const entry of held) {
				entry.holds -= 1;
				entry.touched = this.now();
			}
			this.schedule();
		};
	}

	/** Uploads held now, for tests and diagnostics. */
	get size(): number {
		this.sweep();
		return this.uploads.size;
	}

	/** Let every upload go. */
	clear(): void {
		this.uploads.clear();
		if (this.sweeper !== undefined) clearTimeout(this.sweeper);
		this.sweeper = undefined;
	}

	private owned(owner: StagingOwner, upload: string): Upload | undefined {
		const entry = this.uploads.get(upload);
		return entry !== undefined &&
			entry.owner.terminalSessionId === owner.terminalSessionId &&
			entry.owner.projectId === owner.projectId
			? entry
			: undefined;
	}

	private ownedBy(owner: StagingOwner): Upload[] {
		return [...this.uploads.values()].filter(
			(entry) => entry.owner.terminalSessionId === owner.terminalSessionId,
		);
	}

	/**
	 * Room for one more upload of a terminal: past its few, its oldest upload no
	 * window holds is let go. False when every one is in use.
	 */
	private makeRoom(mine: Upload[]): boolean {
		if (mine.length < this.maxPerTerminal) return true;
		const idle = mine.filter((entry) => entry.holds === 0).sort((left, right) => left.touched - right.touched);
		const excess = mine.length - this.maxPerTerminal + 1;
		if (idle.length < excess) return false;
		for (const entry of idle.slice(0, excess)) this.uploads.delete(entry.id);
		return true;
	}

	private sweep(): void {
		const now = this.now();
		for (const entry of this.uploads.values())
			if (entry.holds === 0 && now - entry.touched >= this.idleMs)
				this.uploads.delete(entry.id);
	}

	/** Sweep when the next upload no window holds expires, so an abandoned one does not wait for the next request. */
	private schedule(): void {
		if (this.sweeper !== undefined) clearTimeout(this.sweeper);
		this.sweeper = undefined;
		let next: number | undefined;
		for (const entry of this.uploads.values())
			if (entry.holds === 0) next = Math.min(next ?? Infinity, entry.touched + this.idleMs);
		if (next === undefined) return;
		this.sweeper = setTimeout(() => {
			this.sweeper = undefined;
			this.sweep();
			this.schedule();
		}, Math.max(0, next - this.now()));
		this.sweeper.unref?.();
	}
}
