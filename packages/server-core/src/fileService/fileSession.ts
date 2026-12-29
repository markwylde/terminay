import { createHmac, randomBytes } from 'node:crypto';
import {
	type ExpectedDiskState,
	type ExternalDiskChange,
	type FileMetadata,
	type FileMutationResult,
	type FileReadRange,
	FileServiceError,
	type FileSessionMetadata,
	type FileSessionOptions,
	type FileSessionState,
	type FileSessionStorage,
	type FileWatchState,
	type ReloadOptions,
	type SaveOptions,
} from './types.js';

const DEFAULT_MAX_RANGE_BYTES = 1024 * 1024;
const DEFAULT_MAX_DRAFT_BYTES = 100 * 1024 * 1024;

export interface ApplyDraftOptions {
	readonly expectedDraftRevision?: number;
}

export interface ApplyDraftPatchOptions extends ApplyDraftOptions {
	readonly offset: number;
}

export interface FileSessionOpenOptions extends FileSessionOptions {
	readonly loadInitialBytes?: boolean;
}

/** One canonical path's server-owned disk/draft lifecycle. */
export class FileSession {
	readonly canonicalPath: string;
	readonly storage: FileSessionStorage;
	readonly maxRangeBytes: number;
	readonly maxDraftBytes: number;

	private diskRevisionValue: number;
	private draftRevisionValue = 0;
	private baseDraftRevisionValue = 0;
	private draftBaseDiskRevisionValue: number;
	private diskIdentityValue: string | undefined;
	private diskMtimeMsValue: number | undefined;
	private diskModeValue: number | undefined;
	private sizeValue: number | undefined;
	private draftBytes: Uint8Array | undefined;
	private diskBytes: Uint8Array | undefined;
	private dirtyValue = false;
	private conflictValue = false;
	private watchStateValue: FileWatchState = 'watching';
	/** A save is between its disk check and recording what it wrote. */
	private savingValue = false;
	/** A watch event arrived during a save and is rechecked once it settles. */
	private refreshAfterSave = false;
	/** Saves run one at a time: each checks the disk the previous one left. */
	private saveTail: Promise<unknown> = Promise.resolve();
	/** Moves whenever a save or a refresh starts, so a refresh whose stat was
	 * overtaken by either applies nothing. */
	private diskCheckGeneration = 0;
	/** The session no longer knows its disk state (the file vanished or could
	 * not be read). Until it reads it again, a save that declares no base is
	 * refused rather than trusted. */
	private diskStateLost = false;

	constructor(
		canonicalPath: string,
		storage: FileSessionStorage,
		options: FileSessionOptions = {},
	) {
		if (
			typeof canonicalPath !== 'string' ||
			canonicalPath.length === 0 ||
			canonicalPath.includes('\0')
		)
			throw new FileServiceError(
				'invalid_path',
				'canonical file path is invalid',
			);
		if (typeof storage.atomicWrite !== 'function')
			throw new TypeError('file session storage must provide atomicWrite');
		this.canonicalPath = canonicalPath;
		this.storage = storage;
		this.maxRangeBytes = boundedLimit(
			options.maxRangeBytes ?? DEFAULT_MAX_RANGE_BYTES,
			'maxRangeBytes',
		);
		this.maxDraftBytes = boundedLimit(
			options.maxDraftBytes ?? DEFAULT_MAX_DRAFT_BYTES,
			'maxDraftBytes',
		);
		this.diskRevisionValue = boundedRevision(
			options.diskRevision ?? 1,
			'diskRevision',
		);
		this.draftBaseDiskRevisionValue = this.diskRevisionValue;
		this.setDiskMetadata(options.initialMetadata);
		if (options.initialBytes !== undefined) {
			const initial = copyBytes(options.initialBytes);
			if (initial.byteLength > this.maxDraftBytes)
				throw new FileServiceError(
					'draft_too_large',
					'initial file exceeds draft limit',
					{ max: this.maxDraftBytes },
				);
			this.diskBytes = initial;
			this.sizeValue = initial.byteLength;
		}
	}

	static async open(
		canonicalPath: string,
		storage: FileSessionStorage,
		options: FileSessionOpenOptions = {},
	): Promise<FileSession> {
		const metadata =
			options.initialMetadata ?? (await storage.stat?.(canonicalPath));
		let initialBytes = options.initialBytes;
		if (initialBytes === undefined && options.loadInitialBytes === true) {
			if (storage.readFile === undefined)
				throw new FileServiceError(
					'write_failed',
					'storage cannot load initial bytes',
				);
			initialBytes = await storage.readFile(canonicalPath);
		}
		return new FileSession(canonicalPath, storage, {
			...options,
			...(metadata === undefined ? {} : { initialMetadata: metadata }),
			...(initialBytes === undefined ? {} : { initialBytes }),
		});
	}

	get state(): FileSessionState {
		return this.snapshot();
	}
	get diskRevision(): number {
		return this.diskRevisionValue;
	}
	get draftRevision(): number {
		return this.draftRevisionValue;
	}
	get dirty(): boolean {
		return this.dirtyValue;
	}
	get conflict(): boolean {
		return this.conflictValue;
	}

	/**
	 * Return canonical, bounded metadata for the current session revision.
	 *
	 * Metadata is deliberately read from the server-owned session state. A
	 * client cannot turn an arbitrary path or stale stat response into file
	 * authority, and no content bytes are included in this response.
	 */
	metadata(): FileSessionMetadata {
		const checked = this.ensureOpen();
		if (!checked.ok) throw checked.error;
		return {
			canonicalPath: this.canonicalPath,
			...(this.sizeValue === undefined ? {} : { size: this.sizeValue }),
			...(this.draftBytes === undefined
				? {}
				: { draftSize: this.draftBytes.byteLength }),
			...(this.diskMtimeMsValue === undefined
				? {}
				: { mtimeMs: this.diskMtimeMsValue }),
			...(this.diskModeValue === undefined ? {} : { mode: this.diskModeValue }),
			...(this.diskIdentityValue === undefined
				? {}
				: { diskIdentity: this.diskIdentityValue }),
			diskRevision: this.diskRevisionValue,
			draftRevision: this.draftRevisionValue,
			dirty: this.dirtyValue,
			conflict: this.conflictValue,
			watchState: this.watchStateValue,
		};
	}

	snapshot(): FileSessionState {
		return {
			canonicalPath: this.canonicalPath,
			diskRevision: this.diskRevisionValue,
			draftRevision: this.draftRevisionValue,
			baseDraftRevision: this.baseDraftRevisionValue,
			draftBaseDiskRevision: this.draftBaseDiskRevisionValue,
			dirty: this.dirtyValue,
			conflict: this.conflictValue,
			watchState: this.watchStateValue,
			...(this.sizeValue === undefined ? {} : { size: this.sizeValue }),
			...(this.draftBytes === undefined
				? {}
				: { draftSize: this.draftBytes.byteLength }),
			...(this.diskIdentityValue === undefined
				? {}
				: { diskIdentity: this.diskIdentityValue }),
		};
	}

	/** Apply a complete text/HEX draft while checking the client's ordered revision. */
	applyDraft(
		bytes: Uint8Array,
		options: ApplyDraftOptions | number = {},
	): FileMutationResult<FileSessionState> {
		const checked = this.ensureOpen();
		if (!checked.ok) return checked;
		if (!(bytes instanceof Uint8Array))
			throw new TypeError('draft must be a Uint8Array');
		const expected =
			typeof options === 'number' ? options : options.expectedDraftRevision;
		const revision = expected ?? this.draftRevisionValue;
		if (!Number.isSafeInteger(revision) || revision < 0)
			throw new RangeError(
				'expectedDraftRevision must be a non-negative safe integer',
			);
		if (revision !== this.draftRevisionValue)
			return this.revisionFailure(
				'draft revision is stale',
				revision,
				this.draftRevisionValue,
			);
		if (bytes.byteLength > this.maxDraftBytes)
			return {
				ok: false,
				error: new FileServiceError(
					'draft_too_large',
					'draft exceeds the configured limit',
					{ max: this.maxDraftBytes },
				),
			};
		this.draftBytes = copyBytes(bytes);
		this.draftRevisionValue += 1;
		this.dirtyValue = true;
		this.draftBaseDiskRevisionValue = this.diskRevisionValue;
		this.watchStateValue = this.conflictValue ? 'conflict' : 'watching';
		return { ok: true, value: this.snapshot() };
	}

	edit(
		bytes: Uint8Array,
		options?: ApplyDraftOptions | number,
	): FileMutationResult<FileSessionState> {
		return this.applyDraft(bytes, options);
	}

	async applyDraftPatch(
		bytes: Uint8Array,
		options: ApplyDraftPatchOptions | number,
	): Promise<FileMutationResult<FileSessionState>> {
		const checked = this.ensureOpen();
		if (!checked.ok) return checked;
		if (!(bytes instanceof Uint8Array))
			throw new TypeError('draft patch must be a Uint8Array');
		const offset = typeof options === 'number' ? options : options.offset;
		const expected =
			typeof options === 'number' ? undefined : options.expectedDraftRevision;
		if (!Number.isSafeInteger(offset) || offset < 0)
			throw new FileServiceError(
				'invalid_range',
				'draft patch offset is invalid',
			);
		const current =
			this.draftBytes === undefined
				? await this.readWholeForDraft()
				: copyBytes(this.draftBytes);
		if (offset + bytes.byteLength > this.maxDraftBytes)
			return {
				ok: false,
				error: new FileServiceError(
					'draft_too_large',
					'draft exceeds the configured limit',
					{ max: this.maxDraftBytes },
				),
			};
		const nextLength = Math.max(current.byteLength, offset + bytes.byteLength);
		if (nextLength > this.maxDraftBytes)
			return {
				ok: false,
				error: new FileServiceError(
					'draft_too_large',
					'draft exceeds the configured limit',
					{ max: this.maxDraftBytes },
				),
			};
		const next = new Uint8Array(nextLength);
		next.set(current);
		next.set(bytes, offset);
		return this.applyDraft(next, { expectedDraftRevision: expected });
	}

	async readRange(
		offset: number,
		length: number,
		signal?: AbortSignal,
	): Promise<FileReadRange> {
		const checked = this.ensureOpen();
		if (!checked.ok) throw checked.error;
		validateRange(offset, length, this.maxRangeBytes);
		throwIfAborted(signal);
		const source = this.draftBytes;
		let bytes: Uint8Array;
		let totalSize = this.sizeValue;
		if (source !== undefined) {
			totalSize = source.byteLength;
			bytes = source.slice(
				offset,
				Math.min(source.byteLength, offset + length),
			);
		} else {
			if (
				this.storage.readRange === undefined &&
				this.storage.readFile === undefined
			)
				throw new Error('storage cannot read file content');
			bytes =
				this.storage.readRange !== undefined
					? await this.storage.readRange(
							this.canonicalPath,
							offset,
							length,
							signal,
						)
					: (await this.storage.readFile!(this.canonicalPath, signal)).slice(
							offset,
							offset + length,
						);
			if (bytes.byteLength > length) bytes = bytes.slice(0, length);
			// Ended while the read was pending (ADR-0205): return nothing it read.
			const stillOpen = this.ensureOpen();
			if (!stillOpen.ok) throw stillOpen.error;
			if (totalSize === undefined && this.storage.stat !== undefined) {
				totalSize = (await this.storage.stat(this.canonicalPath, signal)).size;
			}
		}
		throwIfAborted(signal);
		return {
			canonicalPath: this.canonicalPath,
			offset,
			requestedLength: length,
			bytes: copyBytes(bytes),
			...(totalSize === undefined ? {} : { totalSize }),
			diskRevision: this.diskRevisionValue,
			draftRevision: this.draftRevisionValue,
			dirty: this.dirtyValue,
			conflict: this.conflictValue,
		};
	}

	readBytes(
		offset: number,
		length: number,
		signal?: AbortSignal,
	): Promise<FileReadRange> {
		return this.readRange(offset, length, signal);
	}

	/** Apply a server watch/stat notification without ever dropping a dirty draft. */
	observeDiskChange(change: ExternalDiskChange = {}): FileSessionState {
		const checked = this.ensureOpen();
		if (!checked.ok) throw checked.error;
		const nextRevision = change.diskRevision ?? this.diskRevisionValue + 1;
		if (
			!Number.isSafeInteger(nextRevision) ||
			nextRevision <= this.diskRevisionValue
		)
			throw new FileServiceError(
				'revision_conflict',
				'disk revision is stale',
				{ expected: this.diskRevisionValue + 1, actual: nextRevision },
			);
		this.diskRevisionValue = nextRevision;
		// A watch event without fresh host metadata must not expose the previous
		// file identity or timestamps after an atomic replacement.
		this.clearHostMetadata();
		this.setDiskMetadata(change.metadata);
		if (change.bytes !== undefined) {
			this.diskBytes = copyBytes(change.bytes);
			this.sizeValue = change.bytes.byteLength;
		} else {
			this.diskBytes = undefined;
			if (change.metadata === undefined) this.sizeValue = undefined;
		}
		if (this.dirtyValue) {
			this.conflictValue = true;
			this.watchStateValue = 'conflict';
		} else {
			this.conflictValue = false;
			this.watchStateValue = 'watching';
			this.draftBaseDiskRevisionValue = this.diskRevisionValue;
		}
		return this.snapshot();
	}

	onExternalChange(change?: ExternalDiskChange): FileSessionState {
		return this.observeDiskChange(change);
	}

	/** Explicitly rebase the retained local draft onto the latest disk revision. */
	keepLocal(): FileMutationResult<FileSessionState> {
		const checked = this.ensureOpen();
		if (!checked.ok) return checked;
		if (!this.dirtyValue) {
			this.conflictValue = false;
			this.watchStateValue = 'watching';
			return { ok: true, value: this.snapshot() };
		}
		this.conflictValue = false;
		this.watchStateValue = 'watching';
		return { ok: true, value: this.snapshot() };
	}

	async reload(
		options: ReloadOptions = {},
	): Promise<FileMutationResult<FileSessionState>> {
		const checked = this.ensureOpen();
		if (!checked.ok) return checked;
		if (this.dirtyValue && options.confirm !== true)
			return {
				ok: false,
				error: new FileServiceError(
					'confirmation_required',
					'reloading would discard local edits',
				),
			};
		const revisionFailure = this.checkExpected(
			options.expectedDiskRevision,
			this.diskRevisionValue,
			'disk revision is stale',
		);
		if (revisionFailure !== undefined) return revisionFailure;
		const draftFailure = this.checkExpected(
			options.expectedDraftRevision,
			this.draftRevisionValue,
			'draft revision is stale',
		);
		if (draftFailure !== undefined) return draftFailure;
		let metadata: FileMetadata | undefined;
		if (this.storage.stat !== undefined)
			metadata = await this.storage.stat(this.canonicalPath);
		// Closed or disposed while the stat was pending: stay closed (ADR-0205).
		const stillOpen = this.ensureOpen();
		if (!stillOpen.ok) return stillOpen;
		// A cleanup for an earlier save cannot discard an edit made during stat.
		const latestDraftFailure = this.checkExpected(
			options.expectedDraftRevision,
			this.draftRevisionValue,
			'draft revision is stale',
		);
		if (latestDraftFailure !== undefined) return latestDraftFailure;
		this.diskBytes = undefined;
		this.draftBytes = undefined;
		this.sizeValue = undefined;
		this.clearHostMetadata();
		this.dirtyValue = false;
		this.conflictValue = false;
		this.baseDraftRevisionValue = this.draftRevisionValue;
		this.draftBaseDiskRevisionValue = this.diskRevisionValue;
		this.watchStateValue = 'watching';
		this.setDiskMetadata(metadata);
		return { ok: true, value: this.snapshot() };
	}

	save(
		options: SaveOptions | number = {},
	): Promise<FileMutationResult<FileSessionState>> {
		const run = this.saveTail.then(() => this.saveNow(options));
		this.saveTail = run.catch(() => undefined);
		return run;
	}

	private async saveNow(
		options: SaveOptions | number,
	): Promise<FileMutationResult<FileSessionState>> {
		const checked = this.ensureOpen();
		if (!checked.ok) return checked;
		const normalized: SaveOptions =
			typeof options === 'number' ? { expectedDiskRevision: options } : options;
		const diskFailure = this.checkExpected(
			normalized.expectedDiskRevision,
			this.diskRevisionValue,
			'disk revision save precondition failed',
		);
		if (diskFailure !== undefined)
			return {
				ok: false,
				error: new FileServiceError(
					'save_precondition',
					diskFailure.error.message,
					diskFailure.error.details,
				),
			};
		const draftFailure = this.checkExpected(
			normalized.expectedDraftRevision,
			this.draftRevisionValue,
			'draft revision save precondition failed',
		);
		if (draftFailure !== undefined)
			return {
				ok: false,
				error: new FileServiceError(
					'save_precondition',
					draftFailure.error.message,
					{ ...draftFailure.error.details, reason: 'draft_revision' },
				),
			};
		if (!this.dirtyValue || this.draftBytes === undefined)
			return {
				ok: false,
				error: new FileServiceError('not_dirty', 'file has no local edits'),
			};
		const expectedDisk = validExpectedDiskState(normalized.expectedDiskState);
		if (this.storage.stat === undefined) {
			if (this.conflictValue) return unresolvedConflict();
			return this.write();
		}
		// Every await below runs with the session marked as saving, so a watch
		// event for this file is rechecked only once the save has recorded what
		// it wrote.
		this.savingValue = true;
		this.diskCheckGeneration += 1;
		try {
			let fresh: FileMetadata;
			try {
				fresh = await this.storage.stat(this.canonicalPath);
			} catch (error) {
				// Fail closed without inventing a conflict. The cause stays attached,
				// so a storage permission failure is still named (ADR-0150).
				return {
					ok: false,
					error: new FileServiceError(
						'save_precondition',
						'the file on disk could not be checked before saving',
						{ reason: 'disk_unchecked' },
						{ cause: error },
					),
				};
			}
			// The session may have closed, or the pinned draft moved on, while
			// stat was pending.
			const reopened = this.ensureOpen();
			if (!reopened.ok) return reopened;
			const pinnedDraft = this.checkExpected(
				normalized.expectedDraftRevision,
				this.draftRevisionValue,
				'draft revision save precondition failed',
			);
			if (pinnedDraft !== undefined)
				return {
					ok: false,
					error: new FileServiceError(
						'save_precondition',
						pinnedDraft.error.message,
						{ ...pinnedDraft.error.details, reason: 'draft_revision' },
					),
				};
			if (expectedDisk !== undefined) {
				if (
					!sameDiskState(fresh, expectedDisk) ||
					this.replacedUnder(fresh, expectedDisk)
				)
					return this.changedOnDisk(fresh);
				// The client's draft is based on the disk as it is now: rebase onto it.
				if (this.diskStateLost || !this.matchesRecorded(fresh))
					this.recordDiskState(fresh);
				this.conflictValue = false;
				this.watchStateValue = 'watching';
			} else {
				if (this.conflictValue) return unresolvedConflict();
				if (this.diskStateLost || !this.matchesRecorded(fresh))
					return this.changedOnDisk(fresh);
			}
			return await this.write();
		} finally {
			this.savingValue = false;
			if (this.refreshAfterSave) {
				this.refreshAfterSave = false;
				void this.refreshFromDisk().catch(() => undefined);
			}
		}
	}

	/**
	 * Read the file's disk state again after a watch event and apply it as an
	 * external change only when it differs from what the session last read or
	 * wrote. The watch event of the session's own save therefore changes nothing.
	 */
	async refreshFromDisk(): Promise<FileSessionState> {
		if (this.watchStateValue === 'closed' || this.storage.stat === undefined)
			return this.snapshot();
		if (this.savingValue) {
			this.refreshAfterSave = true;
			return this.snapshot();
		}
		const generation = ++this.diskCheckGeneration;
		let fresh: FileMetadata | undefined;
		try {
			fresh = await this.storage.stat(this.canonicalPath);
		} catch {
			fresh = undefined;
		}
		// The session may have closed while stat was pending. A save or a newer
		// refresh that started meanwhile has read the disk since, so this older
		// stat is dropped instead of recorded over theirs.
		if (this.isClosed()) return this.snapshot();
		if (generation !== this.diskCheckGeneration) {
			if (this.savingValue) this.refreshAfterSave = true;
			return this.snapshot();
		}
		if (fresh === undefined) {
			// Gone or unreadable: one external change, not one per event.
			if (this.diskStateLost || !this.hasRecordedDiskState())
				return this.snapshot();
			this.observeDiskChange({});
			this.diskStateLost = true;
			return this.snapshot();
		}
		if (
			!this.diskStateLost &&
			this.hasRecordedDiskState() &&
			this.matchesRecorded(fresh)
		)
			return this.snapshot();
		return this.observeDiskChange({ metadata: fresh });
	}

	private async write(): Promise<FileMutationResult<FileSessionState>> {
		// A reload or close during the disk check may have discarded the draft.
		if (this.isClosed() || !this.dirtyValue || this.draftBytes === undefined)
			return {
				ok: false,
				error: new FileServiceError('not_dirty', 'file has no local edits'),
			};
		const savedDraftRevision = this.draftRevisionValue;
		const bytes = copyBytes(this.draftBytes);
		try {
			await this.storage.atomicWrite(this.canonicalPath, bytes);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : 'atomic save failed';
			return {
				ok: false,
				error: new FileServiceError('write_failed', message, undefined, {
					cause: error,
				}),
			};
		}
		this.diskRevisionValue += 1;
		// A clean session keeps no file content (ADR-0205): the next read that
		// needs the whole file reads the disk.
		this.diskBytes = undefined;
		this.sizeValue = bytes.byteLength;
		this.clearHostMetadata();
		// Record what this save left on disk, so neither the next save nor this
		// save's own watch event counts it as an external change. The bytes have
		// landed, so the save succeeded: a failed restat keeps the size and drops
		// the rest, and a session disposed with its project meanwhile (ADR-0205)
		// stays closed and reads its storage no more.
		if (this.isClosed()) return { ok: true, value: this.snapshot() };
		if (this.storage.stat !== undefined) {
			try {
				const written = await this.storage.stat(this.canonicalPath);
				if (this.isClosed()) return { ok: true, value: this.snapshot() };
				this.setDiskMetadata(written);
			} catch {
				// Only the size is known, so the next save that declares no base
				// fails closed instead of trusting a same-size rewrite.
				this.sizeValue = bytes.byteLength;
				this.diskStateLost = true;
			}
			if (this.isClosed()) return { ok: true, value: this.snapshot() };
		}
		this.conflictValue = false;
		this.baseDraftRevisionValue = savedDraftRevision;
		this.draftBaseDiskRevisionValue = this.diskRevisionValue;
		this.watchStateValue = 'watching';
		if (this.draftRevisionValue === savedDraftRevision) {
			this.draftBytes = undefined;
			this.dirtyValue = false;
		}
		// Otherwise a newer draft arrived while this one was written; it stays dirty.
		return { ok: true, value: this.snapshot() };
	}

	private changedOnDisk(
		fresh: FileMetadata,
	): FileMutationResult<FileSessionState> {
		this.observeDiskChange({ metadata: fresh });
		return {
			ok: false,
			error: new FileServiceError(
				'save_precondition',
				'the file changed on disk since it was read; reload from disk or keep local edits',
				{ reason: 'changed_on_disk' },
			),
		};
	}

	/** The declared base names the file this session recorded, but that file
	 * was since replaced by another with the same size and mtime. */
	private replacedUnder(
		fresh: FileMetadata,
		expected: ExpectedDiskState,
	): boolean {
		return (
			this.diskIdentityValue !== undefined &&
			fresh.identity !== undefined &&
			fresh.identity !== this.diskIdentityValue &&
			this.sizeValue === expected.size &&
			this.diskMtimeMsValue === expected.mtimeMs
		);
	}

	private recordDiskState(fresh: FileMetadata): void {
		this.diskRevisionValue += 1;
		this.diskBytes = undefined;
		this.clearHostMetadata();
		this.setDiskMetadata(fresh);
		this.draftBaseDiskRevisionValue = this.diskRevisionValue;
	}

	private isClosed(): boolean {
		return this.watchStateValue === 'closed';
	}

	private hasRecordedDiskState(): boolean {
		return this.sizeValue !== undefined;
	}

	/** True when `fresh` agrees with every field the session recorded. A session
	 * that never learned its disk state has nothing to disagree with. */
	private matchesRecorded(fresh: FileMetadata): boolean {
		if (this.sizeValue !== undefined && fresh.size !== this.sizeValue)
			return false;
		if (
			this.diskMtimeMsValue !== undefined &&
			fresh.mtimeMs !== undefined &&
			fresh.mtimeMs !== this.diskMtimeMsValue
		)
			return false;
		if (
			this.diskIdentityValue !== undefined &&
			fresh.identity !== undefined &&
			fresh.identity !== this.diskIdentityValue
		)
			return false;
		return true;
	}

	setWatchState(state: Exclude<FileWatchState, 'closed'>): FileSessionState {
		const checked = this.ensureOpen();
		if (!checked.ok) throw checked.error;
		this.watchStateValue = state;
		return this.snapshot();
	}

	close(): FileMutationResult<FileSessionState> {
		if (this.watchStateValue === 'closed')
			return { ok: true, value: this.snapshot() };
		if (this.dirtyValue)
			return {
				ok: false,
				error: new FileServiceError(
					'save_precondition',
					'dirty file requires explicit save, reload, or keep-local before close',
				),
			};
		this.watchStateValue = 'closed';
		this.diskBytes = undefined;
		this.draftBytes = undefined;
		return { ok: true, value: this.snapshot() };
	}

	/**
	 * End the session even with an unsaved draft, which is discarded. Its
	 * project was released (ADR-0205): an operation in flight sees the session
	 * closed and starts no further storage access. A write already handed to
	 * storage completes and is reported as saved.
	 */
	dispose(): void {
		this.watchStateValue = 'closed';
		this.dirtyValue = false;
		this.conflictValue = false;
		this.diskBytes = undefined;
		this.draftBytes = undefined;
	}

	private ensureOpen(): FileMutationResult<FileSessionState> {
		if (this.watchStateValue === 'closed')
			return {
				ok: false,
				error: new FileServiceError('session_closed', 'file session is closed'),
			};
		return { ok: true, value: this.snapshot() };
	}

	private checkExpected(
		expected: number | undefined,
		actual: number,
		message: string,
	): FileMutationFailureOrUndefined {
		if (expected === undefined) return undefined;
		if (!Number.isSafeInteger(expected) || expected < 0)
			throw new RangeError(
				'expected revision must be a non-negative safe integer',
			);
		if (expected !== actual)
			return this.revisionFailure(message, expected, actual);
		return undefined;
	}

	private revisionFailure(
		message: string,
		expected: number,
		actual: number,
	): FileMutationFailure {
		return {
			ok: false,
			error: new FileServiceError('revision_conflict', message, {
				expected,
				actual,
			}),
		};
	}

	private setDiskMetadata(metadata: FileMetadata | undefined): void {
		if (metadata === undefined) return;
		this.diskStateLost = false;
		if (!Number.isSafeInteger(metadata.size) || metadata.size < 0)
			throw new TypeError('file metadata size is invalid');
		if (
			metadata.mtimeMs !== undefined &&
			(!Number.isFinite(metadata.mtimeMs) || metadata.mtimeMs < 0)
		)
			throw new TypeError('file metadata mtime is invalid');
		if (
			metadata.mode !== undefined &&
			(!Number.isSafeInteger(metadata.mode) || metadata.mode < 0)
		)
			throw new TypeError('file metadata mode is invalid');
		if (
			metadata.identity !== undefined &&
			(typeof metadata.identity !== 'string' ||
				metadata.identity.length > 256 ||
				metadata.identity.includes('\0'))
		)
			throw new TypeError('file metadata identity is invalid');
		this.sizeValue = metadata.size;
		this.diskIdentityValue = metadata.identity;
		this.diskMtimeMsValue = metadata.mtimeMs;
		this.diskModeValue = metadata.mode;
	}

	private clearHostMetadata(): void {
		this.diskIdentityValue = undefined;
		this.diskMtimeMsValue = undefined;
		this.diskModeValue = undefined;
	}

	private async readWholeForDraft(): Promise<Uint8Array> {
		if (this.diskBytes !== undefined) return copyBytes(this.diskBytes);
		if (this.storage.readFile !== undefined) {
			const bytes = await this.storage.readFile(this.canonicalPath);
			if (bytes.byteLength > this.maxDraftBytes)
				throw new FileServiceError(
					'draft_too_large',
					'file exceeds the draft limit',
					{ max: this.maxDraftBytes },
				);
			return copyBytes(bytes);
		}
		if (this.storage.readRange === undefined)
			throw new Error('storage cannot read complete file for draft patch');
		const size = this.sizeValue;
		if (size === undefined || size > this.maxDraftBytes)
			throw new FileServiceError(
				'draft_too_large',
				'file exceeds the draft limit',
				{ max: this.maxDraftBytes },
			);
		const bytes = await this.storage.readRange(this.canonicalPath, 0, size);
		if (bytes.byteLength > this.maxDraftBytes)
			throw new FileServiceError(
				'draft_too_large',
				'file exceeds the draft limit',
				{ max: this.maxDraftBytes },
			);
		return copyBytes(bytes);
	}
}

type FileMutationFailure = {
	readonly ok: false;
	readonly error: FileServiceError;
};

function unresolvedConflict(): FileMutationFailure {
	return {
		ok: false,
		error: new FileServiceError(
			'save_precondition',
			'file has an unresolved external conflict',
			{ reason: 'changed_on_disk' },
		),
	};
}

function validExpectedDiskState(
	value: ExpectedDiskState | undefined,
): ExpectedDiskState | undefined {
	if (value === undefined) return undefined;
	if (
		!Number.isSafeInteger(value.size) ||
		value.size < 0 ||
		!Number.isFinite(value.mtimeMs) ||
		value.mtimeMs < 0
	)
		throw new RangeError('expected disk state is invalid');
	return { size: value.size, mtimeMs: value.mtimeMs };
}

function sameDiskState(
	fresh: FileMetadata,
	expected: ExpectedDiskState,
): boolean {
	return (
		fresh.size === expected.size &&
		(fresh.mtimeMs === undefined || fresh.mtimeMs === expected.mtimeMs)
	);
}
type FileMutationFailureOrUndefined = FileMutationFailure | undefined;

export interface FileSessionRegistryOptions {
	readonly maxSessions?: number;
}

/** Keeps one canonical session per project-scoped path and retains dirty drafts
 * when a client disconnects. Hosts release entries only after panel lifecycle. */
export class FileSessionRegistry {
	private readonly sessions = new Map<string, FileSession>();
	private readonly maxSessions: number;

	constructor(options: FileSessionRegistryOptions = {}) {
		this.maxSessions = boundedLimit(options.maxSessions ?? 1024, 'maxSessions');
	}

	open(
		canonicalPath: string,
		storage: FileSessionStorage,
		options?: FileSessionOptions,
	): FileSession {
		const existing = this.sessions.get(canonicalPath);
		if (existing !== undefined) return existing;
		if (this.sessions.size >= this.maxSessions)
			throw new FileServiceError(
				'draft_too_large',
				'file session limit reached',
				{ max: this.maxSessions },
			);
		const session = new FileSession(canonicalPath, storage, options);
		this.sessions.set(canonicalPath, session);
		return session;
	}

	get(canonicalPath: string): FileSession | undefined {
		return this.sessions.get(canonicalPath);
	}
	values(): readonly FileSession[] {
		return [...this.sessions.values()];
	}
	release(
		canonicalPath: string,
		confirmDirty = false,
	): FileMutationResult<FileSessionState> {
		const session = this.sessions.get(canonicalPath);
		if (session === undefined)
			return {
				ok: false,
				error: new FileServiceError('path_missing', 'file session not found', {
					canonical: canonicalPath,
				}),
			};
		if (session.dirty && !confirmDirty)
			return {
				ok: false,
				error: new FileServiceError(
					'save_precondition',
					'dirty file requires explicit close confirmation',
				),
			};
		if (session.dirty && confirmDirty) {
			const reloaded = session.reload({ confirm: true });
			if (reloaded instanceof Promise)
				return {
					ok: false,
					error: new FileServiceError(
						'save_precondition',
						'asynchronous close requires releaseAsync',
					),
				};
		}
		const closed = session.close();
		if (closed.ok) this.sessions.delete(canonicalPath);
		return closed;
	}

	async releaseAsync(
		canonicalPath: string,
		confirmDirty = false,
	): Promise<FileMutationResult<FileSessionState>> {
		const session = this.sessions.get(canonicalPath);
		if (session === undefined)
			return {
				ok: false,
				error: new FileServiceError('path_missing', 'file session not found', {
					canonical: canonicalPath,
				}),
			};
		if (session.dirty && !confirmDirty)
			return {
				ok: false,
				error: new FileServiceError(
					'save_precondition',
					'dirty file requires explicit close confirmation',
				),
			};
		if (session.dirty) {
			const reloaded = await session.reload({ confirm: true });
			if (!reloaded.ok) return reloaded;
		}
		const closed = session.close();
		if (closed.ok) this.sessions.delete(canonicalPath);
		return closed;
	}

	/** Disconnecting clients does not release sessions; panel lifecycle must. */
	disconnect(): readonly FileSession[] {
		return this.values();
	}
}

function copyBytes(bytes: Uint8Array): Uint8Array {
	return new Uint8Array(bytes);
}

function boundedLimit(value: number, name: string): number {
	if (!Number.isSafeInteger(value) || value <= 0)
		throw new RangeError(`${name} must be a positive safe integer`);
	return value;
}

function boundedRevision(value: number, name: string): number {
	if (!Number.isSafeInteger(value) || value < 0)
		throw new RangeError(`${name} must be a non-negative safe integer`);
	return value;
}

function validateRange(offset: number, length: number, max: number): void {
	if (
		!Number.isSafeInteger(offset) ||
		offset < 0 ||
		!Number.isSafeInteger(length) ||
		length < 0
	)
		throw new FileServiceError('invalid_range', 'byte range is invalid');
	if (length > max)
		throw new FileServiceError(
			'range_too_large',
			'byte range exceeds the configured limit',
			{ requested: String(length), max },
		);
}

function throwIfAborted(signal: AbortSignal | undefined): void {
	if (signal?.aborted === true)
		throw signal.reason instanceof Error
			? signal.reason
			: new DOMException('The operation was aborted', 'AbortError');
}

const identityKey = randomBytes(32);

/**
 * A host's file identity (device and inode) as an opaque token. It tells an
 * atomic replacement apart from the file the session read, and it reaches
 * clients in session metadata, so the host's device and inode numbers do not:
 * the token is keyed per process and means nothing outside it.
 */
export function opaqueFileIdentity(
	device: number | bigint,
	inode: number | bigint,
): string {
	return createHmac('sha256', identityKey)
		.update(`${device}:${inode}`)
		.digest('base64url')
		.slice(0, 22);
}
