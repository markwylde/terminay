export type DocumentationAutosaveState =
	| 'idle'
	| 'dirty'
	| 'saving'
	| 'saved'
	| 'conflict'
	| 'failed';

/**
 * The file session an autosave writes through. It owns the session's draft
 * and disk revisions: each call edits or saves at the revisions it last
 * learned from the server, whoever moved them, so the controller never holds
 * a copy that can fall behind.
 */
export interface DocumentationAutosaveSession {
	edit(text: string): Promise<unknown>;
	save(): Promise<unknown>;
}

export interface DocumentationAutosaveOptions {
	readonly delayMs?: number;
	readonly setTimeoutFn?: (callback: () => void, ms: number) => number;
	readonly clearTimeoutFn?: (id: number) => void;
}

/** Ordered, one-second documentation autosave around existing edit/save. */
export class DocumentationAutosaveController {
	private newestText: string | undefined;
	private pendingText: string | undefined;
	private generation = 0;
	private pipeline: Promise<boolean> | undefined;
	private timer: number | undefined;
	private disposed = false;
	private automatic = true;
	private state: DocumentationAutosaveState = 'idle';
	private readonly session: DocumentationAutosaveSession;
	private readonly onState: (
		state: DocumentationAutosaveState,
		error?: unknown,
	) => void;
	private readonly delayMs: number;
	private readonly setTimeoutFn: (callback: () => void, ms: number) => number;
	private readonly clearTimeoutFn: (id: number) => void;

	constructor(
		session: DocumentationAutosaveSession,
		onState: (state: DocumentationAutosaveState, error?: unknown) => void,
		options: DocumentationAutosaveOptions = {},
	) {
		this.session = session;
		this.onState = onState;
		this.delayMs = options.delayMs ?? 1_000;
		this.setTimeoutFn =
			options.setTimeoutFn ??
			((callback, ms) => globalThis.setTimeout(callback, ms) as unknown as number);
		this.clearTimeoutFn =
			options.clearTimeoutFn ?? ((id) => globalThis.clearTimeout(id));
	}

	get currentState(): DocumentationAutosaveState {
		return this.state;
	}

	changed(text: string, initial = false): void {
		if (this.disposed || initial) return;
		this.newestText = text;
		this.pendingText = text;
		this.generation += 1;
		this.setState('dirty');
		if (!this.automatic || this.pipeline !== undefined) return;
		this.arm();
	}

	/**
	 * Saves every pending edit, including one made while an earlier save was
	 * in flight, and resolves once nothing is pending or a save has failed.
	 */
	async flush(): Promise<boolean> {
		for (;;) {
			if (this.disposed) return this.state !== 'failed' && this.state !== 'conflict';
			this.disarm();
			if (this.pipeline !== undefined) {
				if (!(await this.pipeline)) return false;
				continue;
			}
			if (this.pendingText === undefined) return this.state !== 'failed' && this.state !== 'conflict';
			if (!(await this.run())) return false;
		}
	}

	/**
	 * The user chose Reload from disk or Keep local edits. `resolved` says
	 * whether the server accepted the choice; one it refused leaves the
	 * conflict, and Retry save, in place. The session already holds whatever
	 * revisions the choice left.
	 */
	resolveConflict(kind: 'reload' | 'keep-local', resolved: boolean): void {
		if (!resolved) return;
		if (kind === 'reload') {
			this.pendingText = undefined;
			this.newestText = undefined;
		}
		this.automatic = true;
		this.setState(this.pendingText === undefined ? 'idle' : 'dirty');
		if (this.pendingText !== undefined) this.arm();
	}

	dispose(): void {
		this.disposed = true;
		this.disarm();
		this.pipeline = undefined;
	}

	private arm(): void {
		this.disarm();
		this.timer = this.setTimeoutFn(() => {
			this.timer = undefined;
			void this.run();
		}, this.delayMs);
	}

	private disarm(): void {
		if (this.timer === undefined) return;
		this.clearTimeoutFn(this.timer);
		this.timer = undefined;
	}

	private run(): Promise<boolean> {
		const text = this.pendingText;
		if (text === undefined || this.pipeline !== undefined) {
			return this.pipeline ?? Promise.resolve(true);
		}
		const started = this.generation;
		this.pendingText = undefined;
		this.setState('saving');
		const pipeline = this.saveText(text)
			.then((ok) => {
				if (this.disposed) return ok;
				if (!ok) return false;
				if (started !== this.generation || this.pendingText !== undefined) {
					this.setState('dirty');
					return true;
				}
				this.setState('saved');
				return true;
			})
			.finally(() => {
				if (this.pipeline === pipeline) this.pipeline = undefined;
				if (
					!this.disposed &&
					this.automatic &&
					this.pendingText !== undefined &&
					this.state !== 'conflict' &&
					this.state !== 'failed'
				) {
					void this.run();
				}
			});
		this.pipeline = pipeline;
		return pipeline;
	}

	private async saveText(text: string): Promise<boolean> {
		try {
			await this.session.edit(text);
			await this.session.save();
			// A save that succeeds, a user's Retry included, resumes saving
			// automatically.
			this.automatic = true;
			return true;
		} catch (error) {
			if (this.disposed) return false;
			this.pendingText = this.newestText;
			this.automatic = false;
			this.setState(isConflict(error) ? 'conflict' : 'failed', error);
			return false;
		}
	}

	private setState(state: DocumentationAutosaveState, error?: unknown): void {
		this.state = state;
		this.onState(state, error);
	}
}

function isConflict(error: unknown): boolean {
	return /conflict|reload|keep local|stale|revision/iu.test(
		error instanceof Error ? error.message : String(error),
	);
}
