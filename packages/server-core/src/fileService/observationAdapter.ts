import type { JsonValue } from '@terminay/protocol';
import { scopeAllows } from '../auth.js';
import type {
	AuthenticatedClient,
	CommandRequest,
	OperationRegistries,
	OrderedEvent,
	OrderedEventJournalLike,
	QueryRequest,
} from '../types.js';
import {
	type FolderScopeResolver,
	folderIdField,
	resolveFolderScope,
} from './folderScope.js';
import { FileServiceError } from './types.js';
import {
	type FileWatchEvent,
	type FileWatchEventInput,
	FileWatchRegistry,
} from './watchRegistry.js';

export const FILE_OBSERVATION_OPERATIONS = Object.freeze({
	watchStart: 'files.watch.start',
	watchRead: 'files.watch.read',
	watchStop: 'files.watch.stop',
	watchEvent: 'files.watch',
	folderSizeStart: 'files.folder-size.start',
	folderSizeCancel: 'files.folder-size.cancel',
	folderSizeEvent: 'files.folder-size',
} as const);

export interface FileObservationHost {
	/** Begin observing. A returned promise settles once the host is observing,
	 * or rejects when it cannot: a watch start is answered only then. */
	watch(input: {
		readonly projectId: string;
		readonly resource: string;
		readonly signal: AbortSignal;
		readonly publish: (event: Omit<FileWatchEventInput, 'projectId'>) => void;
	}): void | Promise<void>;
	calculateFolderSize(input: {
		readonly projectId: string;
		readonly resource: string;
		readonly signal: AbortSignal;
		readonly progress: (value: {
			readonly bytes: number;
			readonly files: number;
			readonly directories: number;
		}) => void;
	}): Promise<{
		readonly bytes: number;
		readonly files: number;
		readonly directories: number;
	}>;
}

/** The host that observes one folder's root. It receives the same
 * root-relative resources the project's host does. */
export interface FileObservationFolderContext {
	readonly projectId: string;
	readonly host: FileObservationHost;
}

export interface FileObservationAdapterOptions {
	readonly serverId: string;
	readonly host: FileObservationHost;
	/** The observation host for one folder of a project, resolved by the server
	 * when a watch or folder-size job starts (ADR-0050). Absent means requests
	 * may not name a folder. */
	readonly folderScope?: FolderScopeResolver<FileObservationFolderContext>;
	readonly eventJournal: OrderedEventJournalLike;
	readonly maxWatches?: number;
	readonly maxFolderSizeJobs?: number;
}

/** One shared watch may be consumed by several connections of the same client.
 * Consumers are counted per connection so a closing connection releases only
 * its own share and a live sibling connection keeps the subscription open. */
interface WatchState {
	readonly projectId: string;
	readonly clientId: string;
	readonly controller: AbortController;
	readonly consumersByConnection: Map<string, number>;
	/** Settles once the host is observing, or has said that it cannot. A
	 * start is answered only then, so whatever a client reads after the answer
	 * was read with the watch already in place. */
	armed: Promise<void>;
	/** The host could not observe, or has stopped observing. A later start of
	 * the same watch arms the host again rather than sharing this one. */
	lost?: boolean;
}
interface SizeJob {
	readonly projectId: string;
	readonly clientId: string;
	readonly connectionId: string;
	readonly controller: AbortController;
}

/** Canonical project-scoped directory observation and cancellable folder-size
 * authority. Host filesystem APIs stay behind FileObservationHost; clients see
 * only relative resources, bounded counters, opaque ids, and ordered events. */
export class ServerFileObservationAdapter {
	readonly operations: OperationRegistries;
	private readonly watches: FileWatchRegistry;
	private readonly watchStates = new Map<string, WatchState>();
	private readonly jobs = new Map<string, SizeJob>();
	private readonly maxFolderSizeJobs: number;
	private jobSequence = 0;

	constructor(private readonly options: FileObservationAdapterOptions) {
		validId(options.serverId, 'serverId');
		if (
			typeof options.host?.watch !== 'function' ||
			typeof options.host?.calculateFolderSize !== 'function'
		)
			throw new TypeError('file observation host is invalid');
		this.maxFolderSizeJobs = positive(
			options.maxFolderSizeJobs ?? 128,
			'maxFolderSizeJobs',
		);
		this.watches = new FileWatchRegistry({
			serverId: options.serverId,
			maxSubscriptions: options.maxWatches ?? 1024,
		});
		this.operations = {
			queries: {
				[FILE_OBSERVATION_OPERATIONS.watchRead]: (request) =>
					this.read(request),
			},
			commands: {
				[FILE_OBSERVATION_OPERATIONS.watchStart]: (request) =>
					this.startWatch(request),
				[FILE_OBSERVATION_OPERATIONS.watchStop]: (request) =>
					this.stopWatch(request),
				[FILE_OBSERVATION_OPERATIONS.folderSizeStart]: (request) =>
					this.startFolderSize(request),
				[FILE_OBSERVATION_OPERATIONS.folderSizeCancel]: (request) =>
					this.cancelFolderSize(request),
			},
			policies: {
				[FILE_OBSERVATION_OPERATIONS.watchRead]: { scope: 'read' },
				[FILE_OBSERVATION_OPERATIONS.watchStart]: { scope: 'read' },
				[FILE_OBSERVATION_OPERATIONS.watchStop]: { scope: 'read' },
				[FILE_OBSERVATION_OPERATIONS.folderSizeStart]: { scope: 'read' },
				[FILE_OBSERVATION_OPERATIONS.folderSizeCancel]: { scope: 'read' },
			},
		};
	}

	/** Observe every canonical change this server publishes, for server-owned
	 * consumers such as a language session that must be told a file it did not
	 * open changed on disk. Observers are not client subscriptions. */
	observe(listener: (event: FileWatchEvent) => void): () => void {
		return this.watches.observe(listener);
	}

	closeConnection(connectionId: string): void {
		for (const [id, state] of this.watchStates) {
			if (!state.consumersByConnection.delete(connectionId)) continue;
			if (state.consumersByConnection.size === 0) this.closeWatch(id, state);
		}
		for (const [id, job] of this.jobs)
			if (job.connectionId === connectionId) this.closeJob(id, job);
	}

	/** Stop every watch and folder-size job of a closed project, whichever
	 *  connections still hold them. */
	closeProject(projectId: string): void {
		for (const [id, state] of this.watchStates)
			if (state.projectId === projectId) this.closeWatch(id, state);
		for (const [id, job] of this.jobs)
			if (job.projectId === projectId) this.closeJob(id, job);
	}

	close(): void {
		for (const [id, state] of this.watchStates) this.closeWatch(id, state);
		for (const [id, job] of this.jobs) this.closeJob(id, job);
		this.watches.close();
	}

	private startWatch(request: CommandRequest): JsonValue | Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		const projectId = this.project(request, payload.projectId);
		const resource = relativeResource(payload.resource);
		const { folderId } = folderIdField(payload.folderId);
		if (folderId === undefined)
			return this.watch(request, projectId, resource, this.options.host);
		return this.folderHost(request, projectId, folderId).then((host) =>
			this.watch(request, projectId, resource, host, folderId),
		);
	}

	private watch(
		request: CommandRequest,
		projectId: string,
		resource: string,
		host: FileObservationHost,
		folderId?: string,
	): Promise<JsonValue> {
		const folder: { readonly folderId?: string } =
			folderId === undefined ? {} : { folderId };
		const subscription = this.watches.subscribe({
			clientId: request.context.clientId,
			projectId,
			...folder,
			resource,
		});
		const existing = this.watchStates.get(subscription.subscriptionId);
		if (existing !== undefined && existing.lost !== true) {
			// A start that is still arming may yet fail, as when the directory
			// is made again just after it was asked for: this start is answered
			// only with a watch that is observing, or arms its own.
			return existing.armed.then(() => {
				if (request.context.signal?.aborted === true)
					throw new Error('file observation request was cancelled');
				if (
					this.watchStates.get(subscription.subscriptionId) !== existing ||
					existing.lost === true
				)
					return this.watch(request, projectId, resource, host, folderId);
				addConsumer(existing, request.context.connectionId);
				return {
					subscriptionId: subscription.subscriptionId,
					projectId,
					...folder,
					resource,
					cursor: this.watches.sequence,
				};
			});
		}
		// Whoever shared a lost watch still holds it, and now shares this one.
		existing?.controller.abort();
		const consumersByConnection = existing?.consumersByConnection ?? new Map();
		addConsumer({ consumersByConnection }, request.context.connectionId);
		const controller = new AbortController();
		const state: WatchState = {
			projectId,
			clientId: request.context.clientId,
			controller,
			consumersByConnection,
			armed: Promise.resolve(),
		};
		this.watchStates.set(subscription.subscriptionId, state);
		state.armed = Promise.resolve()
			.then(() =>
			host.watch({
				projectId,
				resource,
				signal: controller.signal,
				publish: (event) => {
					if (controller.signal.aborted) return;
					if (event.kind === 'unavailable' && event.resource === resource)
						state.lost = true;
					const result = this.watches.publish({
						...event,
						projectId,
						...folder,
					});
					if (!result.accepted || result.sequence === undefined) return;
					for (const matched of result.subscriptions) {
						this.options.eventJournal.append(
							FILE_OBSERVATION_OPERATIONS.watchEvent,
							{
								subscriptionId: matched.subscriptionId,
								clientId: matched.clientId,
								projectId,
								...folder,
								resource: event.resource,
								kind: event.kind,
								sequence: result.sequence,
								...(event.relatedResource === undefined
									? {}
									: { relatedResource: event.relatedResource }),
							},
						);
					}
				},
			}),
		).catch(() => {
			if (controller.signal.aborted) return;
			state.lost = true;
			const result = this.watches.publish({
				projectId,
				...folder,
				resource,
				kind: 'unavailable',
			});
			if (result.accepted && result.sequence !== undefined) {
				for (const matched of result.subscriptions) {
					this.options.eventJournal.append(
						FILE_OBSERVATION_OPERATIONS.watchEvent,
						{
							subscriptionId: matched.subscriptionId,
							clientId: matched.clientId,
							projectId,
							...folder,
							resource,
							kind: 'unavailable',
							sequence: result.sequence,
						},
					);
				}
			}
		});
		return state.armed.then(() => ({
			subscriptionId: subscription.subscriptionId,
			projectId,
			...folder,
			resource,
			cursor: this.watches.sequence,
		}));
	}

	private async read(request: QueryRequest): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		const id = text(payload.subscriptionId, 'subscriptionId', 128);
		const state = this.requireWatch(id, request.context.clientId);
		this.project(request, state.projectId);
		return (await this.watches.read(id, {
			signal: request.context.signal,
		})) as unknown as JsonValue;
	}

	private stopWatch(request: CommandRequest): JsonValue {
		const payload = objectPayload(request.envelope.payload);
		const id = text(payload.subscriptionId, 'subscriptionId', 128);
		const state = this.requireWatch(id, request.context.clientId);
		this.project(request, state.projectId);
		if (removeConsumer(state, request.context.connectionId) === 0)
			this.closeWatch(id, state);
		return null;
	}

	private startFolderSize(
		request: CommandRequest,
	): JsonValue | Promise<JsonValue> {
		if (this.jobs.size >= this.maxFolderSizeJobs)
			throw new Error('folder-size job limit reached');
		const payload = objectPayload(request.envelope.payload);
		const projectId = this.project(request, payload.projectId);
		const resource = relativeResource(payload.resource);
		const { folderId } = folderIdField(payload.folderId);
		if (folderId === undefined)
			return this.folderSize(request, projectId, resource, this.options.host);
		return this.folderHost(request, projectId, folderId).then((host) => {
			// Other jobs may have started while the folder was being resolved.
			if (this.jobs.size >= this.maxFolderSizeJobs)
				throw new Error('folder-size job limit reached');
			return this.folderSize(request, projectId, resource, host, folderId);
		});
	}

	private folderSize(
		request: CommandRequest,
		projectId: string,
		resource: string,
		host: FileObservationHost,
		folderId?: string,
	): JsonValue {
		const folder: { readonly folderId?: string } =
			folderId === undefined ? {} : { folderId };
		const jobId = `size-${(++this.jobSequence).toString(36)}`;
		const controller = new AbortController();
		const job = {
			projectId,
			clientId: request.context.clientId,
			connectionId: request.context.connectionId,
			controller,
		};
		this.jobs.set(jobId, job);
		const emit = (
			phase: 'progress' | 'completed' | 'cancelled' | 'failed',
			value?: {
				readonly bytes: number;
				readonly files: number;
				readonly directories: number;
			},
		): void => {
			this.options.eventJournal.append(
				FILE_OBSERVATION_OPERATIONS.folderSizeEvent,
				{
					jobId,
					clientId: request.context.clientId,
					projectId,
					...folder,
					resource,
					phase,
					...(value === undefined ? {} : counters(value)),
				},
			);
		};
		void Promise.resolve()
			.then(() =>
				host.calculateFolderSize({
					projectId,
					resource,
					signal: controller.signal,
					progress: (value) => {
						if (!controller.signal.aborted) emit('progress', value);
					},
				}),
			)
			.then((value) => {
				if (!controller.signal.aborted) emit('completed', value);
			})
			.catch(() => emit(controller.signal.aborted ? 'cancelled' : 'failed'))
			.finally(() => {
				this.jobs.delete(jobId);
			});
		return { jobId, projectId, ...folder, resource };
	}

	private cancelFolderSize(request: CommandRequest): JsonValue {
		const payload = objectPayload(request.envelope.payload);
		const id = text(payload.jobId, 'jobId', 128);
		const job = this.jobs.get(id);
		if (job === undefined || job.clientId !== request.context.clientId)
			return null;
		this.project(request, job.projectId);
		this.closeJob(id, job);
		return null;
	}

	private project(
		request: QueryRequest | CommandRequest,
		candidate: unknown,
	): string {
		if (!scopeAllows(request.context.authScope, 'read'))
			throw new Error('file observation requires read scope');
		const projectId = text(candidate, 'projectId', 128);
		const claim =
			typeof request.context.claims === 'object' &&
			request.context.claims !== null &&
			!Array.isArray(request.context.claims)
				? (request.context.claims as Record<string, unknown>).projectId
				: undefined;
		if (typeof claim === 'string' && claim !== projectId)
			throw new Error(
				'file observation is outside authenticated project scope',
			);
		return projectId;
	}

	/** The caller has already authorized the project. The folder only chooses
	 * which of the project's roots is observed; a failed resolution never falls
	 * back to the project's own host. */
	private async folderHost(
		request: CommandRequest,
		projectId: string,
		folderId: string,
	): Promise<FileObservationHost> {
		const context = await resolveFolderScope(
			this.options.folderScope,
			projectId,
			folderId,
			request.context.signal,
		);
		if (
			typeof context?.host?.watch !== 'function' ||
			typeof context.host.calculateFolderSize !== 'function'
		)
			throw new FileServiceError('path_escape', 'project is not authorized');
		// The connection may have closed while the folder was being resolved;
		// nothing would then release what this request is about to start.
		if (request.context.signal?.aborted === true)
			throw new Error('file observation request was cancelled');
		return context.host;
	}

	private requireWatch(id: string, clientId: string): WatchState {
		const state = this.watchStates.get(id);
		if (state === undefined || state.clientId !== clientId)
			throw new Error('file watch subscription is unavailable');
		return state;
	}
	private closeWatch(id: string, state: WatchState): void {
		state.controller.abort();
		this.watches.unsubscribe(id);
		this.watchStates.delete(id);
	}
	private closeJob(id: string, job: SizeJob): void {
		job.controller.abort();
		this.jobs.delete(id);
	}
}

function addConsumer(
	state: Pick<WatchState, 'consumersByConnection'>,
	connectionId: string,
): void {
	state.consumersByConnection.set(
		connectionId,
		(state.consumersByConnection.get(connectionId) ?? 0) + 1,
	);
}

/** Release one consumer held by this connection and report the remaining total. */
function removeConsumer(state: WatchState, connectionId: string): number {
	const held = state.consumersByConnection.get(connectionId) ?? 0;
	if (held <= 1) state.consumersByConnection.delete(connectionId);
	else state.consumersByConnection.set(connectionId, held - 1);
	let total = 0;
	for (const count of state.consumersByConnection.values()) total += count;
	return total;
}

function objectPayload(value: unknown): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw new TypeError('file observation payload is invalid');
	return value as Record<string, unknown>;
}
function text(value: unknown, name: string, max: number): string {
	if (
		typeof value !== 'string' ||
		value.length === 0 ||
		value.length > max ||
		value.includes('\0')
	)
		throw new TypeError(`${name} is invalid`);
	return value;
}
function validId(value: unknown, name: string): string {
	const result = text(value, name, 128);
	if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(result))
		throw new TypeError(`${name} is invalid`);
	return result;
}
/** Filters the globally ordered journal before replay/live delivery. File
 * observation facts are private to the exact client that created the handle,
 * in addition to remaining inside the authenticated project claim. */
export function createFileObservationEventProjector(
	event: OrderedEvent,
	client: AuthenticatedClient | undefined,
): OrderedEvent | undefined {
	if (
		event.event !== FILE_OBSERVATION_OPERATIONS.watchEvent &&
		event.event !== FILE_OBSERVATION_OPERATIONS.folderSizeEvent
	)
		return event;
	if (
		client === undefined ||
		typeof event.payload !== 'object' ||
		event.payload === null ||
		Array.isArray(event.payload)
	)
		return undefined;
	const payload = event.payload as Record<string, JsonValue>;
	if (payload.clientId !== client.clientId) return undefined;
	const claim =
		typeof client.claims === 'object' &&
		client.claims !== null &&
		!Array.isArray(client.claims)
			? (client.claims as Record<string, unknown>).projectId
			: undefined;
	return typeof claim === 'string' && payload.projectId !== claim
		? undefined
		: event;
}

function relativeResource(value: unknown): string {
	if (value === '') return '';
	const result = text(value, 'resource', 4096);
	if (
		result.startsWith('/') ||
		result.includes('\\') ||
		result
			.split('/')
			.some((part) => part === '' || part === '.' || part === '..')
	)
		throw new TypeError('resource must be project-relative');
	return result;
}
function positive(value: number, name: string): number {
	if (!Number.isSafeInteger(value) || value <= 0)
		throw new RangeError(`${name} is invalid`);
	return value;
}
function counters(value: {
	readonly bytes: number;
	readonly files: number;
	readonly directories: number;
}): Record<string, number> {
	for (const number of [value.bytes, value.files, value.directories])
		if (!Number.isSafeInteger(number) || number < 0)
			throw new RangeError('folder-size counters are invalid');
	return {
		bytes: value.bytes,
		files: value.files,
		directories: value.directories,
	};
}
