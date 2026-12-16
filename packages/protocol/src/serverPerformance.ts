/**
 * Server performance (the `server-performance.v1` capability).
 *
 * A client asks a server to measure itself: its own process and its own
 * terminals' process trees. The server measures only when asked, over a
 * bounded window, and holds no timer between requests (ADR-0028, ADR-0211).
 * A snapshot is values only: no title, command line, argument, working
 * directory, environment value, PTY byte, path, or other host process.
 */

export const SERVER_PERFORMANCE_CAPABILITY = 'server-performance.v1' as const;

export const SERVER_PERFORMANCE_OPERATIONS = Object.freeze({
	snapshot: 'server-performance.snapshot',
} as const);

/** At most this many terminal sessions are reported in one snapshot, which
 * keeps the answer under the 64 KB header limit for a client that cannot take
 * a body-carried result (ADR-0179). */
export const SERVER_PERFORMANCE_MAX_SESSIONS = 200;

/** The server process is measured over this window. */
export const SERVER_PERFORMANCE_MEASURE_MS = 500;

export type ServerPerformanceProcess = {
	/** Percent of one CPU over the measurement window. */
	readonly cpuPercent: number;
	readonly rssBytes: number;
	readonly heapUsedBytes: number;
	/** Absent when the runtime could not measure event-loop delay. */
	readonly eventLoop?: { readonly meanMs: number; readonly p99Ms: number };
};

export type ServerPerformanceTerminalUsage =
	| {
			readonly available: true;
			readonly cpuPercent: number;
			readonly rssBytes: number;
			/** Since the previous snapshot; absent on the first. */
			readonly diskReadBytesPerSecond?: number;
			readonly diskWriteBytesPerSecond?: number;
			readonly processCount: number;
	  }
	| {
			readonly available: false;
			readonly reason: 'not-running' | 'unreadable';
	  };

export type ServerPerformanceTerminal = {
	readonly sessionId: string;
	readonly projectId: string;
	readonly usage: ServerPerformanceTerminalUsage;
};

export type ServerPerformanceSnapshot = {
	/** Milliseconds since the epoch on the server's clock. */
	readonly at: number;
	readonly process: ServerPerformanceProcess;
	readonly terminals: {
		readonly diskAvailable: boolean;
		readonly sessions: readonly ServerPerformanceTerminal[];
		/** Sessions left out because the list reached its bound. */
		readonly omitted: number;
	};
};

function record(value: unknown): Record<string, unknown> | null {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function finiteNonNegative(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

const ID = /^[A-Za-z0-9._:-]{1,256}$/;

function parseUsage(value: unknown): ServerPerformanceTerminalUsage | null {
	const input = record(value);
	if (input === null) return null;
	if (input.available === false)
		return input.reason === 'not-running' || input.reason === 'unreadable'
			? { available: false, reason: input.reason }
			: null;
	if (
		input.available !== true ||
		!finiteNonNegative(input.cpuPercent) ||
		!finiteNonNegative(input.rssBytes) ||
		!finiteNonNegative(input.processCount)
	)
		return null;
	return {
		available: true,
		cpuPercent: input.cpuPercent,
		rssBytes: input.rssBytes,
		processCount: input.processCount,
		...(finiteNonNegative(input.diskReadBytesPerSecond)
			? { diskReadBytesPerSecond: input.diskReadBytesPerSecond }
			: {}),
		...(finiteNonNegative(input.diskWriteBytesPerSecond)
			? { diskWriteBytesPerSecond: input.diskWriteBytesPerSecond }
			: {}),
	};
}

/**
 * A snapshot as a server sent it, or null when its required shape is wrong.
 * Unknown fields are dropped, a malformed terminal row is dropped, and the
 * row list is cut to its bound, so nothing outside the declared shape reaches
 * the page.
 */
export function parseServerPerformanceSnapshot(
	value: unknown,
): ServerPerformanceSnapshot | null {
	const input = record(value);
	const usage = record(input?.process);
	const terminals = record(input?.terminals);
	if (
		input === null ||
		usage === null ||
		terminals === null ||
		!finiteNonNegative(input.at) ||
		!finiteNonNegative(usage.cpuPercent) ||
		!finiteNonNegative(usage.rssBytes) ||
		!finiteNonNegative(usage.heapUsedBytes) ||
		!Array.isArray(terminals.sessions)
	)
		return null;
	const eventLoop = record(usage.eventLoop);
	const sessions: ServerPerformanceTerminal[] = [];
	for (const entry of terminals.sessions.slice(
		0,
		SERVER_PERFORMANCE_MAX_SESSIONS,
	)) {
		const row = record(entry);
		if (row === null) continue;
		const { sessionId, projectId } = row;
		const parsed = parseUsage(row.usage);
		if (
			typeof sessionId !== 'string' ||
			!ID.test(sessionId) ||
			typeof projectId !== 'string' ||
			!ID.test(projectId) ||
			parsed === null
		)
			continue;
		sessions.push({ sessionId, projectId, usage: parsed });
	}
	return {
		at: input.at,
		process: {
			cpuPercent: usage.cpuPercent,
			rssBytes: usage.rssBytes,
			heapUsedBytes: usage.heapUsedBytes,
			...(eventLoop !== null &&
			finiteNonNegative(eventLoop.meanMs) &&
			finiteNonNegative(eventLoop.p99Ms)
				? { eventLoop: { meanMs: eventLoop.meanMs, p99Ms: eventLoop.p99Ms } }
				: {}),
		},
		terminals: {
			diskAvailable: terminals.diskAvailable === true,
			sessions,
			omitted: finiteNonNegative(terminals.omitted)
				? Math.floor(terminals.omitted)
				: 0,
		},
	};
}
