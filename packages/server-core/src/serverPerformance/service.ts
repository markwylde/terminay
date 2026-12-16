import { monitorEventLoopDelay } from 'node:perf_hooks';
import {
	type JsonValue,
	SERVER_PERFORMANCE_MAX_SESSIONS,
	SERVER_PERFORMANCE_MEASURE_MS,
	SERVER_PERFORMANCE_OPERATIONS,
	type ServerPerformanceProcess,
	type ServerPerformanceSnapshot,
	type ServerPerformanceTerminal,
} from '@terminay/protocol';
import type { OperationRegistries } from '../types.js';
import {
	type SampledTerminalSession,
	TerminalResourceSampler,
	type TerminalResourceSnapshot,
} from './terminalResources.js';

/** The session facts the service reads; never a title, command or path. */
export interface ServerPerformanceSession extends SampledTerminalSession {
	readonly projectId: string;
}

/** Measures this process over one bounded window. */
export type ProcessMeasurer = (
	windowMs: number,
) => Promise<ServerPerformanceProcess>;

export interface ServerPerformanceServiceOptions {
	readonly listSessions: () => readonly ServerPerformanceSession[];
	readonly terminals?: Pick<TerminalResourceSampler, 'sample'>;
	readonly measureProcess?: ProcessMeasurer;
	readonly now?: () => number;
	readonly maxSessions?: number;
	readonly measureMs?: number;
}

function wait(milliseconds: number): Promise<void> {
	return new Promise((resolve) => {
		// A one-shot deadline for this measurement, not a poll (ADR-0028).
		const timer = setTimeout(resolve, milliseconds);
		timer.unref?.();
	});
}

/** CPU, memory and event-loop delay of this process over `windowMs`. The
 * histogram exists only for the window it measures. */
export async function measureThisProcess(
	windowMs: number,
): Promise<ServerPerformanceProcess> {
	let histogram: ReturnType<typeof monitorEventLoopDelay> | undefined;
	try {
		histogram = monitorEventLoopDelay({ resolution: 10 });
		histogram.enable();
	} catch {
		histogram = undefined;
	}
	const startedAt = process.hrtime.bigint();
	const startCpu = process.cpuUsage();
	try {
		await wait(windowMs);
		const cpu = process.cpuUsage(startCpu);
		const elapsedMicros = Number(process.hrtime.bigint() - startedAt) / 1000;
		const cpuPercent =
			elapsedMicros > 0
				? Math.round(((cpu.user + cpu.system) / elapsedMicros) * 10_000) / 100
				: 0;
		const memory = process.memoryUsage();
		let eventLoop: ServerPerformanceProcess['eventLoop'];
		if (histogram !== undefined && histogram.count > 0) {
			eventLoop = {
				meanMs: Math.round((histogram.mean / 1e6) * 100) / 100,
				p99Ms: Math.round((histogram.percentile(99) / 1e6) * 100) / 100,
			};
		}
		return {
			cpuPercent,
			rssBytes: memory.rss,
			heapUsedBytes: memory.heapUsed,
			...(eventLoop === undefined ? {} : { eventLoop }),
		};
	} finally {
		histogram?.disable();
	}
}

/**
 * A server's own performance, measured only when a client asks (ADR-0211).
 * It holds no timer: concurrent requests share the one measurement in flight,
 * and nothing runs between requests.
 */
export class ServerPerformanceService {
	private readonly listSessions: ServerPerformanceServiceOptions['listSessions'];
	private terminalSampler: Pick<TerminalResourceSampler, 'sample'> | undefined;
	private readonly measureProcess: ProcessMeasurer;
	private readonly now: () => number;
	private readonly maxSessions: number;
	private readonly measureMs: number;
	private inFlight: Promise<ServerPerformanceSnapshot> | undefined;

	constructor(options: ServerPerformanceServiceOptions) {
		this.listSessions = options.listSessions;
		this.terminalSampler = options.terminals;
		this.measureProcess = options.measureProcess ?? measureThisProcess;
		this.now = options.now ?? (() => Date.now());
		this.maxSessions = options.maxSessions ?? SERVER_PERFORMANCE_MAX_SESSIONS;
		this.measureMs = options.measureMs ?? SERVER_PERFORMANCE_MEASURE_MS;
	}

	/** One measurement, shared by every request that arrives while it runs. */
	snapshot(): Promise<ServerPerformanceSnapshot> {
		if (this.inFlight !== undefined) return this.inFlight;
		const measurement = this.measure().finally(() => {
			if (this.inFlight === measurement) this.inFlight = undefined;
		});
		this.inFlight = measurement;
		return measurement;
	}

	private async measure(): Promise<ServerPerformanceSnapshot> {
		const all = this.listSessions();
		const shown = all.slice(0, this.maxSessions);
		// The sampler keeps the previous answer's disk counters as the baseline
		// for its rates, so it lives as long as the service.
		this.terminalSampler ??= new TerminalResourceSampler();
		const sampled = shown.map((session) => ({
			sessionId: session.sessionId,
			status: session.status,
			...(session.pid === undefined ? {} : { pid: session.pid }),
		}));
		// Read the process table at both ends of the window. The Linux reader
		// derives CPU from tick deltas against its previous read and the disk
		// rates use the previous read's counters, so the second read describes
		// the window itself, even on the first request.
		await this.terminalSampler.sample(sampled);
		const processUsage = await this.measureProcess(this.measureMs);
		const terminals = await this.terminalSampler.sample(sampled);
		return {
			at: this.now(),
			process: processUsage,
			terminals: {
				diskAvailable: terminals.diskAvailable,
				sessions: shown.map((session) =>
					terminalRow(session, terminals),
				),
				omitted: all.length - shown.length,
			},
		};
	}

	operations(): OperationRegistries {
		return {
			queries: {
				[SERVER_PERFORMANCE_OPERATIONS.snapshot]: async () =>
					(await this.snapshot()) as unknown as JsonValue,
			},
			commands: {},
			policies: {
				// The rows name only sessions and projects a read client can
				// already list.
				[SERVER_PERFORMANCE_OPERATIONS.snapshot]: { scope: 'read' },
			},
		};
	}
}

function terminalRow(
	session: ServerPerformanceSession,
	terminals: TerminalResourceSnapshot,
): ServerPerformanceTerminal {
	return {
		sessionId: session.sessionId,
		projectId: session.projectId,
		usage: terminals.sessions[session.sessionId] ?? {
			available: false,
			reason: 'unreadable',
		},
	};
}
