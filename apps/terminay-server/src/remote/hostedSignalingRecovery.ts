/** How a hosted server notices and retries a signaling registration it lost. */

export const REGISTER_TIMEOUT_MS = 10_000;
export const SIGNALING_RETRY_MS = 2_000;
/** The retry delay doubles up to this many times the first one: 30 s. */
const RETRY_CEILING = 15;
/** Twice the hosted relay's 30 s ping interval, and a margin. */
export const SIGNALING_SILENCE_MS = 75_000;
/** A deadline this late came due while the process was not running. */
const SUSPEND_TOLERANCE_MS = 5_000;

export type SignalingFailureClass =
	| 'unreachable'
	| 'closed'
	| 'timed-out'
	| 'refused'
	| 'other';

export class SignalingFailure extends Error {
	constructor(
		readonly failureClass: SignalingFailureClass,
		message: string,
	) {
		super(message);
	}
}

export function signalingFailureClass(error: unknown): SignalingFailureClass {
	return error instanceof SignalingFailure ? error.failureClass : 'other';
}

/** The delay before the retry that follows `failures` consecutive failures. */
export function signalingRetryDelayMs(
	failures: number,
	firstMs: number,
): number {
	return firstMs * Math.min(2 ** Math.max(0, failures - 1), RETRY_CEILING);
}

type SilenceSocket = Readonly<{
	on(event: 'open' | 'ping' | 'close', listener: () => void): unknown;
	terminate(): void;
}>;

export type SilenceClock = Readonly<{
	now(): number;
	setTimeout(callback: () => void, ms: number): unknown;
	clearTimeout(timer: unknown): void;
}>;

const systemClock: SilenceClock = {
	now: () => Date.now(),
	setTimeout: (callback, ms) => {
		const timer = setTimeout(callback, ms);
		timer.unref?.();
		return timer;
	},
	clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

/**
 * Drop a signaling socket whose path has died without a close. The relay pings
 * every socket, so each ping re-arms one deadline; nothing is sent and nothing
 * is sampled (ADR-0028). A relay that has never pinged is not judged; one that
 * has pinged on any socket is expected on every later one, from when it opens,
 * so a path that dies before the first ping is still noticed.
 */
export function dropSocketWhenSilent(
	socket: SilenceSocket,
	silenceMs: number,
	relay: { pings: boolean },
	clock: SilenceClock = systemClock,
): void {
	let timer: unknown;
	const arm = () => {
		clock.clearTimeout(timer);
		const armedAt = clock.now();
		timer = clock.setTimeout(() => {
			// The relay had no chance to be heard while this process slept, so
			// give it one deadline measured while the server is awake (ADR-0041).
			if (clock.now() - armedAt - silenceMs > SUSPEND_TOLERANCE_MS) arm();
			else socket.terminate();
		}, silenceMs);
	};
	socket.on('open', () => {
		if (relay.pings) arm();
	});
	socket.on('ping', () => {
		relay.pings = true;
		arm();
	});
	socket.on('close', () => clock.clearTimeout(timer));
}
