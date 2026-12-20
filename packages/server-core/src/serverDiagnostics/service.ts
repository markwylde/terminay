import {
	type JsonValue,
	normalizeLayoutReport,
	SERVER_DIAGNOSTICS_OPERATIONS,
	SERVER_PERFORMANCE_MEASURE_MS,
	type ServerPerformanceProcess,
} from '@terminay/protocol';
import { measureThisProcess } from '../serverPerformance/service.js';
import type { CommandRequest, OperationRegistries } from '../types.js';

/** Reports one connection may have recorded in a minute. */
export const SERVER_DIAGNOSTICS_REPORTS_PER_MINUTE = 240;
const MINUTE_MS = 60_000;

/** Where records go: this server's own log, or its host's. */
export interface ServerDiagnosticsSink {
	/** The folder a person finds the records in. */
	readonly directory: string;
	write(event: string, fields: Readonly<Record<string, unknown>>): void;
	prune?(): Promise<void>;
	flush?(): Promise<void>;
}

export interface ServerDiagnosticsServiceOptions {
	readonly log: ServerDiagnosticsSink;
	/** The switch, read whenever something could be recorded. */
	readonly enabled: () => boolean;
	readonly terminalCount: () => number;
	readonly measureProcess?: (windowMs: number) => Promise<ServerPerformanceProcess>;
	readonly now?: () => number;
	readonly reportsPerMinute?: number;
}

type Connection = {
	readonly label: string;
	windowStart: number;
	recorded: number;
	dropped: number;
};

/** Read the Record diagnostics switch from the server settings object. */
export function serverDiagnosticsEnabledFrom(settings: unknown): boolean {
	if (typeof settings !== 'object' || settings === null) return false;
	const diagnostics = (settings as { diagnostics?: unknown }).diagnostics;
	return (
		typeof diagnostics === 'object' &&
		diagnostics !== null &&
		(diagnostics as { enabled?: unknown }).enabled === true
	);
}

/**
 * What a server records while its diagnostics are on (ADR-0224). It works only
 * when something happens: the switch turning, a client coming or going, a
 * report arriving. It holds no timer (ADR-0028).
 */
export class ServerDiagnosticsService {
	private readonly connections = new Map<string, Connection>();
	private readonly measure: (windowMs: number) => Promise<ServerPerformanceProcess>;
	private readonly now: () => number;
	private readonly limit: number;
	private nextLabel = 0;
	private recording = false;
	private lastMeasuredAt: number | undefined;
	private measuring: Promise<void> | undefined;
	private disposed = false;

	constructor(private readonly options: ServerDiagnosticsServiceOptions) {
		this.measure = options.measureProcess ?? measureThisProcess;
		this.now = options.now ?? Date.now;
		this.limit = options.reportsPerMinute ?? SERVER_DIAGNOSTICS_REPORTS_PER_MINUTE;
	}

	/** At start, whether or not diagnostics are on: old records still expire. */
	start(): void {
		if (!this.options.enabled()) void this.options.log.prune?.();
		this.settingsChanged();
	}

	/** Follow the switch whenever the settings change. */
	settingsChanged(): void {
		const wanted = !this.disposed && this.options.enabled();
		if (wanted === this.recording) return;
		this.recording = wanted;
		void this.options.log.prune?.();
		if (wanted) {
			this.options.log.write('diagnostics.started', {});
			this.lastMeasuredAt = undefined;
			this.measureSoon('started');
		} else {
			this.options.log.write('diagnostics.stopped', {});
		}
	}

	connectionOpened(connectionId: string): void {
		const label = this.connection(connectionId).label;
		if (!this.recording) return;
		this.options.log.write('client.connected', { client: label });
		this.measureSoon('client-connected');
	}

	connectionClosed(connectionId: string): void {
		const connection = this.connections.get(connectionId);
		this.connections.delete(connectionId);
		if (connection === undefined || !this.recording) return;
		this.noteDropped(connection);
		this.options.log.write('client.disconnected', { client: connection.label });
		this.measureSoon('client-disconnected');
	}

	/** Record one untrusted report. False when it was not recorded. */
	report(connectionId: string, payload: unknown): boolean {
		if (!this.recording) return false;
		const report = normalizeLayoutReport(payload);
		if (report === undefined) return false;
		const connection = this.connection(connectionId);
		const now = this.now();
		if (now - connection.windowStart >= MINUTE_MS || now < connection.windowStart) {
			this.noteDropped(connection);
			connection.windowStart = now;
			connection.recorded = 0;
		}
		if (connection.recorded >= this.limit) {
			connection.dropped += 1;
			return false;
		}
		connection.recorded += 1;
		this.options.log.write('client.layout', { client: connection.label, ...report });
		return true;
	}

	async dispose(): Promise<void> {
		if (this.disposed) return;
		this.disposed = true;
		this.settingsChanged();
		this.connections.clear();
		await this.options.log.flush?.();
	}

	/** Resolves once a measurement in progress has been recorded. */
	async settled(): Promise<void> {
		await this.measuring;
		await this.options.log.flush?.();
	}

	operations(): OperationRegistries {
		return {
			queries: {
				[SERVER_DIAGNOSTICS_OPERATIONS.status]: () =>
					({
						enabled: this.recording,
						folder: this.options.log.directory,
					}) as JsonValue,
			},
			commands: {
				[SERVER_DIAGNOSTICS_OPERATIONS.report]: (request: CommandRequest) => ({
					result: {
						recorded: this.report(
							request.context.connectionId,
							request.envelope.payload,
						),
					},
				}),
			},
			policies: {
				[SERVER_DIAGNOSTICS_OPERATIONS.status]: { scope: 'read' },
				[SERVER_DIAGNOSTICS_OPERATIONS.report]: { scope: 'read' },
			},
		};
	}

	/** A label that means nothing outside this run and this connection. */
	private connection(connectionId: string): Connection {
		let connection = this.connections.get(connectionId);
		if (connection === undefined) {
			this.nextLabel += 1;
			connection = {
				label: `client-${this.nextLabel}`,
				windowStart: this.now(),
				recorded: 0,
				dropped: 0,
			};
			this.connections.set(connectionId, connection);
		}
		return connection;
	}

	private noteDropped(connection: Connection): void {
		if (connection.dropped === 0) return;
		this.options.log.write('client.layout-dropped', {
			client: connection.label,
			count: connection.dropped,
		});
		connection.dropped = 0;
	}

	private measureSoon(reason: string): void {
		const now = this.now();
		if (this.measuring !== undefined) return;
		if (
			this.lastMeasuredAt !== undefined &&
			now >= this.lastMeasuredAt &&
			now - this.lastMeasuredAt < MINUTE_MS
		)
			return;
		this.lastMeasuredAt = now;
		this.measuring = this.measure(SERVER_PERFORMANCE_MEASURE_MS)
			.then((usage) => {
				if (!this.recording) return;
				this.options.log.write('server.performance', {
					reason,
					process: usage,
					terminals: this.options.terminalCount(),
				});
			})
			.catch(() => {
				// A measurement that fails is missing, not a fault.
			})
			.finally(() => {
				this.measuring = undefined;
			});
	}
}
