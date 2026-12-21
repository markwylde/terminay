import fs from 'node:fs';
import { dirname, join } from 'node:path';
import {
	type DurableFileOps,
	PREVIOUS_SUFFIX,
	preserveCorruptFile,
	readStateFileSync,
	writeFileDurablySync,
} from '../durableFile.js';
import { WorkflowServiceError } from './errors.js';
import { validateSessionRecord, validateWorkflowRecord } from './normalize.js';
import {
	applyStepUpdate,
	finishedAt,
	isUnfinished,
	readyStepIds,
	resumeStepId,
} from './steps.js';
import {
	type SessionWorkflowRecord,
	type SessionWorkflowView,
	WORKFLOW_LIMITS,
	WORKFLOW_RECORD_SCHEMA_VERSION,
	type Workflow,
	type WorkflowOwner,
	type WorkflowRecord,
	type WorkflowStepStatus,
} from './types.js';

/** Directory under the data root holding workflow files. */
export const WORKFLOW_RECORDS_DIRECTORY = 'workflows';
/**
 * Under it, a directory per owner with a file per workflow. Files directly in
 * `workflows` are from when a terminal had one; an older server leaves this
 * subdirectory alone.
 */
const OWNERS = 'owners';

export interface WorkflowChange {
	readonly id: string;
	readonly owner: WorkflowOwner;
	/** `none` once deleted, or no longer on its terminal. */
	readonly state: 'attached' | 'unrestorable' | 'none';
}

export interface WorkflowStoreOptions {
	/** Directory for the workflow files; omitted keeps workflows in memory. */
	readonly directory?: string;
	readonly now?: () => number;
	/** The project a terminal is in now. */
	readonly sessionProject?: (sessionId: string) => string | undefined;
	/** File operations for durable writes; tests inject failures here. */
	readonly fileOps?: DurableFileOps;
}

/**
 * Which owners still exist, asked once on restore. Left out, every owner is
 * taken to exist, and nothing is deleted.
 */
export interface WorkflowOwners {
	/** Whether a terminal that is not running is still open in the workspace. */
	readonly terminalExists?: (sessionId: string) => boolean;
	readonly botExists?: (botId: string) => boolean;
}

interface Entry {
	readonly id: string;
	readonly owner: WorkflowOwner;
	readonly projectId: string;
	readonly endedAt: number | null;
	/** Absent when neither copy of its file could be read. */
	readonly workflow?: Workflow;
	/** Where its file is; absent without a directory. */
	readonly path?: string;
}
type Readable = Entry & { readonly workflow: Workflow };

/** Ids are opaque; a file name must be safe on every platform. */
export function workflowFileName(id: string): string {
	return `${encoded(id)}.json`;
}

function encoded(id: string): string {
	return Buffer.from(id, 'utf8').toString('base64url');
}

function decoded(name: string): string | undefined {
	const id = Buffer.from(name, 'base64url').toString('utf8');
	return id !== '' && encoded(id) === name ? id : undefined;
}

export function sameOwner(a: WorkflowOwner, b: WorkflowOwner): boolean {
	return ownerKey(a) === ownerKey(b);
}

function ownerKey(owner: WorkflowOwner): string {
	return owner.kind === 'terminal'
		? `t-${encoded(owner.sessionId)}`
		: `b-${encoded(owner.botId)}`;
}

function ownerOfKey(key: string): WorkflowOwner | undefined {
	const id = decoded(key.slice(2));
	if (id === undefined) return undefined;
	if (key.startsWith('t-')) return { kind: 'terminal', sessionId: id };
	if (key.startsWith('b-')) return { kind: 'bot', botId: id };
	return undefined;
}

/** The ids of the files in a directory, whichever copy of each is there. */
function fileIds(directory: string): Set<string> {
	const ids = new Set<string>();
	for (const name of namesIn(directory)) {
		const base = name.endsWith(PREVIOUS_SUFFIX)
			? name.slice(0, -PREVIOUS_SUFFIX.length)
			: name;
		if (!base.endsWith('.json')) continue;
		const id = decoded(base.slice(0, -5));
		if (id !== undefined) ids.add(id);
	}
	return ids;
}

function namesIn(directory: string): string[] {
	try {
		return fs.readdirSync(directory);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
		throw error;
	}
}

/**
 * Every workflow of this server, each with one owner (ADR-0097, ADR-0221),
 * deleted with it (ADR-0228).
 * Each workflow's file is canonical state (ADR-0088): a change is written
 * durably before it is acknowledged, and a failed write leaves the workflow as
 * it was. A terminal session that ends while its terminal is still open only
 * ends its workflows, which can still be read, changed and deleted by id.
 */
export class WorkflowStore {
	private readonly entries = new Map<string, Entry>();
	private readonly listeners = new Set<(change: WorkflowChange) => void>();
	private readonly now: () => number;

	constructor(private readonly options: WorkflowStoreOptions = {}) {
		this.now = options.now ?? Date.now;
	}

	onChange(listener: (change: WorkflowChange) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/**
	 * Load every workflow, after held sessions are reattached. Those of a
	 * terminal session that is not running have ended, and those whose owner
	 * no longer exists are deleted.
	 */
	restore(
		runningSessionIds: Iterable<string>,
		owners: WorkflowOwners = {},
	): void {
		this.entries.clear();
		const directory = this.options.directory;
		if (directory === undefined) return;
		const running = new Set(runningSessionIds);
		const exists = (owner: WorkflowOwner): boolean =>
			owner.kind === 'bot'
				? (owners.botExists?.(owner.botId) ?? true)
				: running.has(owner.sessionId) ||
					(owners.terminalExists?.(owner.sessionId) ?? true);
		const found: Entry[] = [];
		for (const key of namesIn(join(directory, OWNERS))) {
			const owner = ownerOfKey(key);
			if (owner === undefined) continue;
			const kept = exists(owner);
			for (const id of fileIds(join(directory, OWNERS, key))) {
				if (!kept) {
					this.discard(this.pathOf(owner, id) as string, (raw) =>
						recordAt(raw, id, owner),
					);
					continue;
				}
				const entry = this.readEntry(id, owner, running);
				if (entry !== undefined) found.push(entry);
			}
		}
		for (const sessionId of fileIds(directory)) {
			if (!exists({ kind: 'terminal', sessionId })) {
				this.discard(join(directory, workflowFileName(sessionId)), (raw) =>
					sessionRecordAt(raw, sessionId),
				);
				continue;
			}
			const entry = this.readSessionFile(sessionId, running);
			if (entry !== undefined) found.push(entry);
		}
		found.sort(
			(a, b) =>
				(a.workflow?.createdAt ?? 0) - (b.workflow?.createdAt ?? 0) ||
				(a.id < b.id ? -1 : 1),
		);
		for (const entry of found) this.entries.set(entry.id, entry);
		this.prune();
	}

	/**
	 * Delete a file whose owner has gone. Corrupt copies are kept for
	 * diagnosis, out of the way; what cannot be read or deleted now is left for
	 * the next start.
	 */
	private discard(
		path: string,
		validate: (raw: unknown) => unknown | undefined,
	): void {
		try {
			const read = readStateFileSync(path, {
				kind: 'canonical',
				mode: 0o600,
				validate,
			});
			if (read.status === 'corrupt') this.setAside(path);
			else this.deleteFiles(path);
		} catch {
			// Tried again at the next start.
		}
	}

	private readEntry(
		id: string,
		owner: WorkflowOwner,
		running: ReadonlySet<string>,
	): Entry | undefined {
		const path = this.pathOf(owner, id) as string;
		const read = readStateFileSync<WorkflowRecord>(path, {
			kind: 'canonical',
			mode: 0o600,
			validate: (raw) => recordAt(raw, id, owner),
		});
		if (read.status === 'missing') return undefined;
		const over = owner.kind === 'terminal' && !running.has(owner.sessionId);
		// The path says whose it was. Both copies stay where they are until the
		// workflow is removed, by the user or with its owner.
		if (read.status === 'corrupt')
			return {
				id,
				owner,
				projectId: '',
				endedAt: over ? this.lastWritten(path) : null,
				path,
			};
		const { projectId, endedAt, workflow } = read.value;
		const entry: Readable = { id, owner, projectId, endedAt, workflow, path };
		return over && endedAt === null ? this.ended(entry) : entry;
	}

	/** When an unreadable workflow was last written: nothing in it says when it
	 * ended, and the time of this start would make it new at every one. */
	private lastWritten(path: string): number {
		for (const copy of [path, `${path}${PREVIOUS_SUFFIX}`])
			try {
				return Math.trunc(fs.statSync(copy).mtimeMs);
			} catch {
				// The other copy.
			}
		return this.now();
	}

	/** A file from when a terminal had one workflow moves to the new layout. */
	private readSessionFile(
		sessionId: string,
		running: ReadonlySet<string>,
	): Entry | undefined {
		const path = join(
			this.options.directory as string,
			workflowFileName(sessionId),
		);
		const owner: WorkflowOwner = { kind: 'terminal', sessionId };
		const read = readStateFileSync<SessionWorkflowRecord>(path, {
			kind: 'canonical',
			mode: 0o600,
			validate: (raw) => sessionRecordAt(raw, sessionId),
		});
		const isRunning = running.has(sessionId);
		if (read.status === 'missing') return undefined;
		if (read.status === 'corrupt')
			return {
				id: `unreadable-${encoded(sessionId)}`.slice(0, 128),
				owner,
				projectId: '',
				endedAt: isRunning ? null : this.lastWritten(path),
				path,
			};
		const { workflow } = read.value;
		if (workflow === null) {
			this.deleteFiles(path);
			return undefined;
		}
		const moved = this.pathOf(owner, workflow.id) as string;
		const entry: Readable = {
			id: workflow.id,
			owner,
			projectId: this.options.sessionProject?.(sessionId) ?? '',
			endedAt: isRunning ? null : this.now(),
			workflow,
			path: moved,
		};
		try {
			this.write(entry);
			this.deleteFiles(path);
		} catch {
			// Left where it was; the next start moves it.
		}
		return entry;
	}

	get(id: string): SessionWorkflowView | undefined {
		const entry = this.entries.get(id);
		return entry === undefined ? undefined : this.view(entry);
	}

	/** Every workflow, oldest first. */
	list(): SessionWorkflowView[] {
		return [...this.entries.values()].map((entry) => this.view(entry));
	}

	/** The workflows of one owner that have not ended, oldest first. */
	openOf(owner: WorkflowOwner): SessionWorkflowView[] {
		return this.openEntries(owner).map((entry) => this.view(entry));
	}

	/**
	 * Add a workflow. `replaceWorkflowId` names one of the owner's to delete
	 * once the new one is stored. On a terminal whose workflows are all
	 * finished, those end: the new one is a fresh start.
	 */
	create(
		owner: WorkflowOwner,
		workflow: Workflow,
		replaceWorkflowId?: string,
	): SessionWorkflowView {
		this.assertCanCreate(owner, replaceWorkflowId);
		const open = this.openEntries(owner).filter(isReadable);
		const newest = open.at(-1)?.workflow.createdAt ?? -1;
		const entry: Readable = {
			id: workflow.id,
			owner,
			projectId: this.projectOf(owner, ''),
			endedAt: null,
			workflow: {
				...workflow,
				createdAt: Math.max(workflow.createdAt, newest + 1),
			},
			...pathField(this.pathOf(owner, workflow.id)),
		};
		const view = this.commit(entry);
		if (replaceWorkflowId !== undefined) this.remove(replaceWorkflowId);
		else if (
			owner.kind === 'terminal' &&
			open.every((other) => !isUnfinished(other.workflow))
		)
			for (const other of open) this.end(other);
		return view;
	}

	/** Refuse a creation that would fail, before anything else is done. */
	assertCanCreate(owner: WorkflowOwner, replaceWorkflowId?: string): void {
		const open = this.openEntries(owner);
		if (
			replaceWorkflowId !== undefined &&
			!open.some((entry) => entry.id === replaceWorkflowId)
		)
			throw noWorkflow('the workflow to replace is not one of these');
		const unfinished = open.filter(
			(entry) =>
				entry.id !== replaceWorkflowId &&
				entry.workflow !== undefined &&
				isUnfinished(entry.workflow),
		).length;
		if (unfinished >= WORKFLOW_LIMITS.maxOpenPerOwner)
			throw new WorkflowServiceError(
				'invalid_workflow',
				`at most ${WORKFLOW_LIMITS.maxOpenPerOwner} workflows may be unfinished at once; finish or delete one first`,
				{ limit: WORKFLOW_LIMITS.maxOpenPerOwner },
			);
	}

	/**
	 * The open workflow of `owner` a request means: the one it names, else the
	 * one holding the step it names, else the only unfinished one, else the
	 * newest. Several unfinished and no name is refused, listing them.
	 */
	resolve(
		owner: WorkflowOwner,
		named: { readonly workflowId?: string; readonly stepId?: string } = {},
	): Workflow {
		const open = this.openEntries(owner);
		if (named.workflowId !== undefined) {
			const entry = open.find((each) => each.id === named.workflowId);
			if (entry === undefined)
				throw noWorkflow('that workflow is not one of these, or it has ended');
			return readable(entry).workflow;
		}
		const workflows = open.flatMap((entry) => entry.workflow ?? []);
		if (workflows.length === 0)
			throw noWorkflow(
				open.length === 0
					? 'there is no workflow here'
					: 'the workflow here could not be restored',
			);
		if (named.stepId !== undefined) {
			const holder = workflows.find((workflow) =>
				workflow.steps.some((step) => step.id === named.stepId),
			);
			if (holder === undefined)
				throw new WorkflowServiceError(
					'step_not_found',
					'that step is not in any workflow here',
					{ stepId: named.stepId },
				);
			return holder;
		}
		const unfinished = workflows.filter(isUnfinished);
		if (unfinished.length > 1)
			throw new WorkflowServiceError(
				'invalid_workflow',
				`several workflows are unfinished; name one by its id: ${unfinished
					.map((each) => `${each.id} (${each.title || each.name})`)
					.join(', ')}`,
				{ workflowIds: unfinished.map((each) => each.id) },
			);
		return (unfinished[0] ?? workflows.at(-1)) as Workflow;
	}

	updateStep(
		id: string,
		stepId: string,
		status: WorkflowStepStatus,
		note: unknown,
		expectedStatus?: WorkflowStepStatus,
	): SessionWorkflowView {
		return this.change(id, (workflow) =>
			applyStepUpdate(
				workflow,
				stepId,
				status,
				note,
				this.now(),
				expectedStatus,
			),
		);
	}

	/** Change a workflow, ended or not; returning the same one writes nothing. */
	change(
		id: string,
		next: (workflow: Workflow) => Workflow,
	): SessionWorkflowView {
		const entry = this.entries.get(id);
		if (entry === undefined) throw noWorkflow('that workflow does not exist');
		const { workflow } = readable(entry);
		const changed = next(workflow);
		if (changed === workflow) return this.view(entry);
		const view = this.commit({
			...entry,
			projectId: this.projectOf(entry.owner, entry.projectId),
			workflow: changed,
		});
		this.prune();
		return view;
	}

	/** Delete a workflow; its owner is untouched. */
	remove(id: string): void {
		const entry = this.entries.get(id);
		if (entry === undefined) return;
		try {
			this.removeFiles(entry);
		} catch (error) {
			throw writeFailed(error);
		}
		this.entries.delete(id);
		this.emit(entry, 'none');
	}

	private removeFiles(entry: Entry): void {
		if (entry.path === undefined) return;
		// Unreadable copies are kept for diagnosis, out of the way.
		if (entry.workflow === undefined) this.setAside(entry.path);
		else this.deleteFiles(entry.path);
	}

	/** The session ended, and its terminal is still open. */
	endSession(sessionId: string): void {
		for (const entry of this.openEntries({ kind: 'terminal', sessionId })) {
			if (isReadable(entry)) this.end(entry);
			else {
				this.entries.set(entry.id, { ...entry, endedAt: this.now() });
				this.emit(entry, 'none');
			}
		}
		this.prune();
	}

	/** The terminal closed. */
	removeTerminal(sessionId: string): void {
		this.removeOwner({ kind: 'terminal', sessionId });
	}

	/** The bot was deleted. */
	removeBot(botId: string): void {
		this.removeOwner({ kind: 'bot', botId });
	}

	/** Nobody is left to refuse, so a file that cannot be deleted stops
	 * nothing: the next start finds no owner for it and deletes it. */
	private removeOwner(owner: WorkflowOwner): void {
		for (const entry of [...this.entries.values()]) {
			if (!sameOwner(entry.owner, owner)) continue;
			try {
				this.removeFiles(entry);
			} catch {}
			this.entries.delete(entry.id);
			this.emit(entry, 'none');
		}
	}

	private openEntries(owner: WorkflowOwner): Entry[] {
		return [...this.entries.values()].filter(
			(entry) => entry.endedAt === null && sameOwner(entry.owner, owner),
		);
	}

	private end(entry: Readable): void {
		this.entries.set(entry.id, this.ended(entry));
		this.emit(entry, 'none');
	}

	/** A session that ended has ended, so this holds even if it is not written:
	 * the next start finds no such session and marks it again. */
	private ended(entry: Readable): Readable {
		const ended: Readable = {
			...entry,
			projectId: this.projectOf(entry.owner, entry.projectId),
			endedAt: this.now(),
		};
		try {
			this.write(ended);
		} catch {}
		return ended;
	}

	/** Keep the latest ended terminal workflows and finished bot ones. */
	private prune(): void {
		const groups = new Map<string, [id: string, at: number][]>();
		for (const entry of this.entries.values()) {
			const at =
				entry.owner.kind === 'terminal'
					? entry.endedAt
					: entry.workflow === undefined
						? null
						: finishedAt(entry.workflow);
			if (at === null) continue;
			const key = entry.owner.kind === 'terminal' ? 't' : ownerKey(entry.owner);
			const group = groups.get(key) ?? [];
			group.push([entry.id, at]);
			groups.set(key, group);
		}
		for (const group of groups.values()) {
			if (group.length <= WORKFLOW_LIMITS.maxKept) continue;
			group.sort((a, b) => b[1] - a[1]);
			for (const [id] of group.slice(WORKFLOW_LIMITS.maxKept))
				try {
					this.remove(id);
				} catch {
					// Tried again after the next change.
				}
		}
	}

	private projectOf(owner: WorkflowOwner, last: string): string {
		if (owner.kind === 'bot') return '';
		return this.options.sessionProject?.(owner.sessionId) ?? last;
	}

	private commit(entry: Readable): SessionWorkflowView {
		this.write(entry);
		// Only a durable write changes what the server holds.
		this.entries.set(entry.id, entry);
		this.emit(entry, entry.endedAt === null ? 'attached' : 'none');
		return this.view(entry);
	}

	/** With the project its terminal is in now, wherever it was last stored. */
	private view(entry: Entry): SessionWorkflowView {
		return viewOf({
			...entry,
			projectId: this.projectOf(entry.owner, entry.projectId),
		});
	}

	private write(entry: Readable): void {
		if (entry.path === undefined) return;
		const record: WorkflowRecord = {
			schemaVersion: WORKFLOW_RECORD_SCHEMA_VERSION,
			owner: entry.owner,
			projectId: entry.projectId,
			endedAt: entry.endedAt,
			workflow: entry.workflow,
		};
		try {
			fs.mkdirSync(dirname(entry.path), { recursive: true, mode: 0o700 });
			writeFileDurablySync(
				entry.path,
				JSON.stringify(record),
				{ mode: 0o600, keepPrevious: true },
				...(this.options.fileOps === undefined ? [] : [this.options.fileOps]),
			);
		} catch (error) {
			throw writeFailed(error);
		}
	}

	/** The older copy goes first, so a crash between the two cannot leave only
	 * it and bring the workflow back. */
	private deleteFiles(path: string): void {
		fs.rmSync(`${path}${PREVIOUS_SUFFIX}`, { force: true });
		fs.rmSync(path, { force: true });
		try {
			if (dirname(path) !== this.options.directory) fs.rmdirSync(dirname(path));
		} catch {
			// Its owner has other workflows.
		}
	}

	private setAside(path: string): void {
		for (const copy of [`${path}${PREVIOUS_SUFFIX}`, path])
			if (fs.existsSync(copy)) preserveCorruptFile(copy);
	}

	private pathOf(owner: WorkflowOwner, id: string): string | undefined {
		return this.options.directory === undefined
			? undefined
			: join(
					this.options.directory,
					OWNERS,
					ownerKey(owner),
					workflowFileName(id),
				);
	}

	private emit(entry: Entry, state: WorkflowChange['state']): void {
		for (const listener of this.listeners) {
			try {
				listener({ id: entry.id, owner: entry.owner, state });
			} catch {}
		}
	}
}

function pathField(path: string | undefined): { readonly path?: string } {
	return path === undefined ? {} : { path };
}

function isReadable(entry: Entry): entry is Readable {
	return entry.workflow !== undefined;
}

function readable(entry: Entry): Readable {
	if (isReadable(entry)) return entry;
	throw noWorkflow('that workflow could not be restored');
}

function noWorkflow(message: string): WorkflowServiceError {
	return new WorkflowServiceError('no_workflow', message);
}

function writeFailed(cause: unknown): WorkflowServiceError {
	return new WorkflowServiceError(
		'write_failed',
		'the workflow could not be saved',
		undefined,
		{ cause },
	);
}

function viewOf(entry: Entry): SessionWorkflowView {
	const base = {
		id: entry.id,
		sessionId: entry.owner.kind === 'terminal' ? entry.owner.sessionId : '',
		owner: entry.owner,
		projectId: entry.projectId,
		endedAt: entry.endedAt,
	};
	if (entry.workflow === undefined) return { ...base, state: 'unrestorable' };
	return {
		...base,
		state: 'attached',
		workflow: structuredClone(entry.workflow),
		resumeStepId: resumeStepId(entry.workflow),
		readyStepIds: readyStepIds(entry.workflow),
		unfinished: isUnfinished(entry.workflow),
	};
}

/** A stored record, if it is the one its path says it is. */
function recordAt(
	raw: unknown,
	id: string,
	owner: WorkflowOwner,
): WorkflowRecord | undefined {
	const record = validateWorkflowRecord(raw);
	return record?.workflow.id === id && sameOwner(record.owner, owner)
		? record
		: undefined;
}

function sessionRecordAt(
	raw: unknown,
	sessionId: string,
): SessionWorkflowRecord | undefined {
	const record = validateSessionRecord(raw);
	return record?.sessionId === sessionId ? record : undefined;
}
