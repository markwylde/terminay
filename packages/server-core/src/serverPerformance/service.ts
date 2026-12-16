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
import type { OperationRegistries, QueryRequest } from '../types.js';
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

/** Terminals one connection may not see (ADR-0030's automation space). */
export interface ServerPerformanceHiddenIds {
	readonly projectIds: ReadonlySet<string>;
	readonly sessionIds: ReadonlySet<string>;
}

export interface ServerPerformanceServiceOptions {
	readonly listSessions: () => readonly ServerPerformanceSession[];
	/** Terminals withheld from this request's connection, if any. */
	readonly hiddenFor?: (
		request: QueryRequest,
	) => ServerPerformanceHiddenIds | undefined;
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
	private readonly hiddenFor: ServerPerformanceServiceOptions['hiddenFor'];
	private inFlight: Promise<Measurement> | undefined;

	constructor(options: ServerPerformanceServiceOptions) {
		this.listSessions = options.listSessions;
		this.hiddenFor = options.hiddenFor;
		this.terminalSampler = options.terminals;
		this.measureProcess = options.measureProcess ?? measureThisProcess;
		this.now = options.now ?? (() => Date.now());
		this.maxSessions = options.maxSessions ?? SERVER_PERFORMANCE_MAX_SESSIONS;
		this.measureMs = options.measureMs ?? SERVER_PERFORMANCE_MEASURE_MS;
	}

	/** One measurement of the process and every terminal, shared by every
	 * request that arrives while it runs. */
	private measurement(): Promise<Measurement> {
		if (this.inFlight !== undefined) return this.inFlight;
		const measurement = this.measure().finally(() => {
			if (this.inFlight === measurement) this.inFlight = undefined;
		});
		this.inFlight = measurement;
		return measurement;
	}

	/** The snapshot one connection sees: only the terminals it may list,
	 * capped after that filter so hidden terminals neither take a row nor
	 * show in the omitted count. */
	async snapshot(request?: QueryRequest): Promise<ServerPerformanceSnapshot> {
		const measured = await this.measurement();
		const visible = this.visibilityFor(request);
		const shown: ServerPerformanceSession[] = [];
		let visibleCount = 0;
		for (const session of measured.sessions) {
			if (!visible(session)) continue;
			visibleCount += 1;
			if (shown.length < this.maxSessions) shown.push(session);
		}
		return {
			at: measured.at,
			process: measured.process,
			terminals: {
				diskAvailable: measured.terminals.diskAvailable,
				sessions: shown.map((session) =>
					terminalRow(session, measured.terminals),
				),
				omitted: visibleCount - shown.length,
			},
		};
	}

	/** One request's view, worked out once: the same boundary terminal.list
	 * draws (a credential bound to one project or one session sees only that
	 * project or session), then the automation space (ADR-0030). */
	private visibilityFor(
		request: QueryRequest | undefined,
	): (session: ServerPerformanceSession) => boolean {
		if (request === undefined) return () => true;
		const claims = request.context.claims;
		const claimed =
			typeof claims === 'object' && claims !== null && !Array.isArray(claims)
				? claims
				: undefined;
		const projectId =
			typeof claimed?.projectId === 'string' ? claimed.projectId : undefined;
		const sessionId =
			typeof claimed?.sessionId === 'string' ? claimed.sessionId : undefined;
		const hidden = this.hiddenFor?.(request);
		return (session) =>
			(projectId === undefined || session.projectId === projectId) &&
			(sessionId === undefined || session.sessionId === sessionId) &&
			(hidden === undefined ||
				(!hidden.projectIds.has(session.projectId) &&
					!hidden.sessionIds.has(session.sessionId)));
	}

	private async measure(): Promise<Measurement> {
		const sessions = this.listSessions();
		// The sampler keeps the previous answer's disk counters as the baseline
		// for its rates, so it lives as long as the service.
		this.terminalSampler ??= new TerminalResourceSampler();
		const sampled = sessions.map(sampledSession);
		// Read the process table at both ends of the window. The Linux reader
		// derives CPU from tick deltas against its previous read and the disk
		// rates use the previous read's counters, so the second read describes
		// the window itself, even on the first request.
		await this.terminalSampler.sample(sampled);
		const processUsage = await this.measureProcess(this.measureMs);
		// Read the sessions again: one that ended during the window reports
		// not running rather than unreadable, and one that started is listed.
		const after = this.listSessions();
		const terminals = await this.terminalSampler.sample(
			after.map(sampledSession),
		);
		return {
			at: this.now(),
			process: processUsage,
			sessions: after,
			terminals,
		};
	}

	operations(): OperationRegistries {
		return {
			queries: {
				[SERVER_PERFORMANCE_OPERATIONS.snapshot]: async (request) =>
					(await this.snapshot(request)) as unknown as JsonValue,
			},
			commands: {},
			policies: {
				// Rows are filtered to the terminals this connection may list.
				[SERVER_PERFORMANCE_OPERATIONS.snapshot]: { scope: 'read' },
			},
		};
	}
}

interface Measurement {
	readonly at: number;
	readonly process: ServerPerformanceProcess;
	readonly sessions: readonly ServerPerformanceSession[];
	readonly terminals: TerminalResourceSnapshot;
}

function sampledSession(
	session: ServerPerformanceSession,
): SampledTerminalSession {
	return {
		sessionId: session.sessionId,
		status: session.status,
		...(session.pid === undefined ? {} : { pid: session.pid }),
	};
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
