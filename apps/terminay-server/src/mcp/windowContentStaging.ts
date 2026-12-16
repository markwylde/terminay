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
 * request uses is let go a minute after its last part, unless a `show_window`
 * naming it is still being dispatched (waiting on the user's approval, say).
 * A terminal holds a few at most.
 */

export const WINDOW_CONTENT_STAGING_IDLE_MS = 60_000;
export const MAX_STAGED_UPLOADS_PER_TERMINAL = 4;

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
	readonly generateId?: () => string;
}

export class WindowContentStaging {
	private readonly uploads = new Map<string, Upload>();
	private readonly now: () => number;
	private readonly idleMs: number;
	private readonly maxPerTerminal: number;
	private readonly generateId: () => string;
	private sweeper: ReturnType<typeof setTimeout> | undefined;

	constructor(options: WindowContentStagingOptions = {}) {
		this.now = options.now ?? Date.now;
		this.idleMs = options.idleMs ?? WINDOW_CONTENT_STAGING_IDLE_MS;
		this.maxPerTerminal = options.maxPerTerminal ?? MAX_STAGED_UPLOADS_PER_TERMINAL;
		this.generateId =
			options.generateId ?? (() => `upl_${randomBytes(12).toString('base64url')}`);
	}

	/**
	 * Add a part, starting an upload when `upload` is absent. Undefined when the
	 * upload does not exist for this owner.
	 */
	append(
		owner: StagingOwner,
		upload: string | undefined,
		text: string,
	): { readonly upload: string; readonly length: number } | undefined {
		this.sweep();
		let entry: Upload | undefined;
		if (upload === undefined) {
			this.makeRoom(owner);
			let id = this.generateId();
			while (this.uploads.has(id)) id = this.generateId();
			entry = { id, owner, parts: [], length: 0, touched: this.now(), holds: 0 };
			this.uploads.set(id, entry);
		} else {
			entry = this.owned(owner, upload);
			if (entry === undefined) return undefined;
		}
		entry.parts.push(text);
		entry.length += text.length;
		entry.touched = this.now();
		this.schedule();
		return { upload: entry.id, length: entry.length };
	}

	/** The whole text of an upload, which ends with this. Undefined when it is not this owner's. */
	take(owner: StagingOwner, upload: string): string | undefined {
		this.sweep();
		const entry = this.owned(owner, upload);
		if (entry === undefined) return undefined;
		this.uploads.delete(upload);
		return entry.parts.join('');
	}

	/** Keep these uploads of this owner from expiring until the release is called. */
	hold(owner: StagingOwner, uploads: readonly string[]): () => void {
		const held = uploads
			.map((id) => this.owned(owner, id))
			.filter((entry): entry is Upload => entry !== undefined);
		for (const entry of held) entry.holds += 1;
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

	/** A terminal starting one more upload than it may hold loses its oldest. */
	private makeRoom(owner: StagingOwner): void {
		const mine = [...this.uploads.values()]
			.filter((entry) => entry.owner.terminalSessionId === owner.terminalSessionId)
			.sort((left, right) => left.touched - right.touched);
		for (const entry of mine.slice(0, Math.max(0, mine.length - this.maxPerTerminal + 1)))
			this.uploads.delete(entry.id);
	}

	private sweep(): void {
		const now = this.now();
		for (const entry of this.uploads.values())
			if (entry.holds === 0 && now - entry.touched >= this.idleMs)
				this.uploads.delete(entry.id);
	}

	/** Sweep once the oldest upload could have expired, so an abandoned one does not wait for the next request. */
	private schedule(): void {
		if (this.sweeper !== undefined) clearTimeout(this.sweeper);
		this.sweeper = undefined;
		if (this.uploads.size === 0) return;
		this.sweeper = setTimeout(() => {
			this.sweeper = undefined;
			this.sweep();
			this.schedule();
		}, this.idleMs);
		this.sweeper.unref?.();
	}
}
