import {
	createRampSchedule,
	type RampScheduleOptions,
} from '../activity/rampSchedule.js';
import { randomUUID } from 'node:crypto';
import {
	reportShellAsForeground,
	type SessionPlacement,
} from '../serviceCgroup/index.js';
import type {
	PtyDataListener,
	PtyExitListener,
	PtyProcess,
	PtySpawnOptions,
	TerminalDimensions,
	Unsubscribe,
} from './types.js';

/**
 * Node-PTY-specific observation of the process currently in the foreground.
 *
 * It remains server-internal lifecycle evidence: the terminal stream contract
 * never publishes it to renderers or remote clients.
 */
export interface NodePtyForegroundProcess {
	readonly processName: string;
	readonly shellForeground: boolean;
	readonly observation: 'available' | 'limited';
}

export type NodePtyForegroundListener = (
	event: NodePtyForegroundProcess,
) => void;

/** Extra, host-neutral capabilities supplied by the node-pty adapter. */
export interface NodePtyProcess extends PtyProcess {
	readonly onForegroundProcess: (
		listener: NodePtyForegroundListener,
	) => Unsubscribe;
}

export interface NodePtyForegroundPollingOptions {
	/** Poll cadence for node-pty's `process` property. Defaults to 1.5 seconds. */
	readonly intervalMs?: number;
	/** Injectable only so adapter tests do not need wall-clock timers. */
	readonly setInterval?: (callback: () => void, delayMs: number) => unknown;
	readonly clearInterval?: (timer: unknown) => void;
	/** The shared ramp that spaces output-driven samples (ADR-0028). Injectable
	 * only so adapter tests do not need wall-clock timers. */
	readonly outputRamp?: RampScheduleOptions;
}

export interface NodePtyFactoryOptions {
	readonly foregroundPolling?: NodePtyForegroundPollingOptions;
	readonly resolveCwd?: (
		pid: number,
		signal?: AbortSignal,
	) => Promise<string | null>;
	readonly resolveForegroundProcess?: (
		pid: number,
		signal?: AbortSignal,
	) => Promise<string | null>;
	/**
	 * Where each terminal's process tree runs, when the server's control group
	 * is delegated (ADR-0194). Absent, shells are spawned directly.
	 */
	readonly sessionCgroups?: SessionPlacement;
	/** Injectable only so adapter tests cover Windows elsewhere. */
	readonly platform?: NodeJS.Platform;
}

/**
 * The small subset of node-pty consumed by the server terminal authority.
 *
 * Keeping this structural interface here means server-core does not need to
 * import Electron (or a concrete node-pty module) and makes the privileged
 * host responsible for choosing/loading its PTY implementation.
 */
export interface NodePtyProcessLike {
	readonly pid?: number;
	readonly process?: string;
	readonly onData: (
		listener: (data: string) => void,
	) => NodePtyDisposable | undefined;
	readonly onExit: (
		listener: (event: {
			readonly exitCode: number;
			readonly signal?: number;
		}) => void,
	) => NodePtyDisposable | undefined;
	readonly write: (data: string | Buffer) => void;
	readonly resize: (cols: number, rows: number) => void;
	readonly kill: (signal?: number | string) => void;
	readonly pause?: () => void;
	readonly resume?: () => void;
}

export interface NodePtyDisposable {
	readonly dispose: () => void;
}

export interface NodePtyModuleLike {
	readonly spawn: (
		file: string,
		args: readonly string[],
		options: NodePtySpawnOptions,
	) => NodePtyProcessLike;
}

export interface NodePtySpawnOptions extends TerminalDimensions {
	readonly name?: string;
	readonly cols: number;
	readonly rows: number;
	readonly cwd: string;
	readonly env?: Readonly<Record<string, string>>;
}

export interface NodePtyEndAllOptions {
	/** How long a hung-up process has before it is killed. */
	readonly killAfterMs?: number;
	/** How long to wait in all, from the hang-up. */
	readonly giveUpAfterMs?: number;
}

export interface NodePtyFactory {
	readonly spawn: (options: PtySpawnOptions) => NodePtyProcess;
	/**
	 * End every process this factory started and wait until node-pty has
	 * delivered each end, including those already disposed. Never rejects.
	 *
	 * An Electron host must await this before it quits. node-pty calls into
	 * JavaScript from native code when a process ends, and an end that arrives
	 * while Node is being torn down aborts the whole application.
	 */
	readonly endAll: (options?: NodePtyEndAllOptions) => Promise<void>;
}

const END_ALL_KILL_AFTER_MS = 1_000;
const END_ALL_GIVE_UP_AFTER_MS = 2_000;

/**
 * Adapt node-pty to the server-owned PTY contract.
 *
 * There is deliberately no webContents/window/client argument here. The
 * returned factory can be installed once when the embedded or standalone
 * server starts, and TerminalService keeps the process alive independently of
 * any attaching client.
 */
export function createNodePtyFactory(
	module: NodePtyModuleLike,
	factoryOptions: NodePtyFactoryOptions = {},
): NodePtyFactory {
	if (module === undefined || typeof module.spawn !== 'function')
		throw new TypeError('node-pty module must provide spawn');
	const foregroundPolling = createForegroundPolling(
		factoryOptions.foregroundPolling,
	);
	// Every process whose end node-pty has not delivered yet. A terminal's own
	// listeners go when it is disposed; this record does not.
	const unended = new Set<NodePtyProcessLike>();
	const endObservers = new Set<() => void>();
	const platform = factoryOptions.platform ?? process.platform;
	const closedConsoles = new WeakSet<NodePtyProcessLike>();
	/**
	 * Signal a process. On Windows node-pty takes no signal: it queues the call
	 * until the terminal's first output and then throws where nothing catches
	 * it. There `kill()` closes the console, which ends the process at once, and
	 * closing one twice is not safe, so only the first call reaches node-pty.
	 */
	const kill = (child: NodePtyProcessLike, signal?: number | string): void => {
		if (platform !== 'win32') {
			child.kill(signal);
			return;
		}
		if (closedConsoles.has(child)) return;
		closedConsoles.add(child);
		child.kill();
	};
	return {
		endAll: ({
			killAfterMs = END_ALL_KILL_AFTER_MS,
			giveUpAfterMs = END_ALL_GIVE_UP_AFTER_MS,
		} = {}) =>
			new Promise<void>((resolve) => {
				const signalAll = (signal?: string): void => {
					for (const child of [...unended]) {
						if (!unended.has(child)) continue;
						try {
							kill(child, signal);
						} catch {
							// It ended first, or cannot be signalled; the wait is bounded.
						}
					}
				};
				const timers: ReturnType<typeof setTimeout>[] = [];
				const finish = (): void => {
					for (const timer of timers) clearTimeout(timer);
					endObservers.delete(finishIfEnded);
					resolve();
				};
				const finishIfEnded = (): void => {
					if (unended.size === 0) finish();
				};
				if (unended.size === 0) {
					resolve();
					return;
				}
				endObservers.add(finishIfEnded);
				timers.push(setTimeout(finish, giveUpAfterMs));
				timers.push(setTimeout(() => signalAll('SIGKILL'), killAfterMs));
				signalAll('SIGHUP');
			}),
		spawn(options: PtySpawnOptions): NodePtyProcess {
			const cgroupName = options.sessionId ?? randomUUID();
			const command = factoryOptions.sessionCgroups?.spawnCommand(
				cgroupName,
				options.shellPath,
				options.args,
				options.env === undefined ? process.env.PATH : options.env.PATH,
			) ?? { file: options.shellPath, args: options.args };
			let spawned: ReturnType<typeof module.spawn>;
			try {
				spawned = module.spawn(command.file, [...command.args], {
					name: options.name,
					cols: options.cols,
					rows: options.rows,
					cwd: options.cwd,
					...(options.env === undefined
						? {}
						: { env: cleanEnvironment(options.env) }),
				});
			} catch (error) {
				factoryOptions.sessionCgroups?.release(cgroupName);
				throw error;
			}
			const child = reportShellAsForeground(
				spawned,
				command.file,
				options.shellPath,
			);
			unended.add(child);
			child.onExit(() => {
				unended.delete(child);
				for (const observer of [...endObservers]) observer();
			});
			const foreground = createForegroundObserver(
				child,
				shellName(options.shellPath),
				foregroundPolling,
				factoryOptions.resolveForegroundProcess,
			);
			const dataListeners = new Set<(data: string) => void>();
			const exitListeners = new Set<
				(event: { readonly exitCode: number; readonly signal?: number }) => void
			>();
			const pendingData: string[] = [];
			let pendingExit:
				| { readonly exitCode: number; readonly signal?: number }
				| undefined;
			const childData = child.onData((data) => {
				// Output is an authoritative indication that the PTY advanced. Tell
				// the foreground observer at the same host boundary, so output after
				// quiet refreshes the projection without waiting for a delayed or
				// starved interval. Sustained output is spaced by the shared ramp.
				// The interval remains necessary for silent foreground processes.
				foreground.noteOutput();
				if (dataListeners.size === 0) {
					pendingData.push(data);
					return;
				}
				for (const listener of [...dataListeners]) listener(data);
			});
			const childExit = child.onExit((event) => {
				foreground.dispose();
				factoryOptions.sessionCgroups?.release(cgroupName);
				if (exitListeners.size === 0) {
					pendingExit = event;
					return;
				}
				for (const listener of [...exitListeners]) listener(event);
			});
			return {
				...(typeof child.pid === 'number' ? { pid: child.pid } : {}),
				write: (bytes) => child.write(Buffer.from(bytes)),
				resize: (dimensions) => child.resize(dimensions.cols, dimensions.rows),
				kill: (signal) => kill(child, signal),
				...(typeof child.pause === 'function'
					? { pause: () => child.pause?.() }
					: {}),
				...(typeof child.resume === 'function'
					? { resume: () => child.resume?.() }
					: {}),
				onData: (listener: PtyDataListener) => {
					const forward = (data: string) =>
						listener(new TextEncoder().encode(data));
					dataListeners.add(forward);
					if (pendingData.length > 0) {
						const initial = pendingData.splice(0);
						for (const data of initial) forward(data);
					}
					return () => dataListeners.delete(forward);
				},
				onExit: (listener: PtyExitListener) => {
					const forward = (event: {
						readonly exitCode: number;
						readonly signal?: number;
					}) =>
						listener({
							exitCode: event.exitCode,
							signal: event.signal ?? null,
						});
					exitListeners.add(forward);
					if (pendingExit !== undefined) {
						const initial = pendingExit;
						pendingExit = undefined;
						forward(initial);
					}
					return () => exitListeners.delete(forward);
				},
				...(typeof child.pid === 'number' &&
				factoryOptions.resolveCwd !== undefined
					? {
							getCwd: (signal?: AbortSignal) =>
								factoryOptions.resolveCwd!(child.pid!, signal),
						}
					: {}),
				onForegroundProcess: foreground.subscribe,
				refreshForegroundProcess: foreground.observeFresh,
				// TerminalService may authoritatively finish a session before
				// node-pty delivers its exit callback (for example while shutting
				// down a wedged child).  Its generic process disposal hook must also
				// release this adapter-owned interval; waiting only for `onExit`
				// leaves the Node event loop alive.
				dispose: () => {
					foreground.dispose();
					childData?.dispose();
					childExit?.dispose();
					dataListeners.clear();
					exitListeners.clear();
					pendingData.splice(0);
					pendingExit = undefined;
				},
			};
		},
	};
}

/** Alias that makes host composition read naturally at the server boundary. */
export const createServerPtyFactory = createNodePtyFactory;

/** @internal */
export function cleanEnvironment(
	value: Readonly<Record<string, string | undefined>>,
): Readonly<Record<string, string>> {
	const result: Record<string, string> = {};
	for (const [key, entry] of Object.entries(value))
		if (entry !== undefined) result[key] = entry;
	return result;
}

export interface ForegroundPolling {
	readonly intervalMs: number;
	readonly setInterval: (callback: () => void, delayMs: number) => unknown;
	readonly clearInterval: (timer: unknown) => void;
	readonly outputRamp?: RampScheduleOptions;
}

/** @internal Shared with the session-holder PTY adapter. */
export function createForegroundPolling(
	options: NodePtyForegroundPollingOptions | undefined,
): ForegroundPolling {
	const intervalMs = options?.intervalMs ?? 1_500;
	if (!Number.isFinite(intervalMs) || intervalMs <= 0)
		throw new RangeError(
			'foreground polling intervalMs must be a positive finite number',
		);
	const setTimer =
		options?.setInterval ??
		((callback: () => void, delay: number) =>
			globalThis.setInterval(callback, delay));
	const clearTimer =
		options?.clearInterval ??
		((timer: unknown) =>
			globalThis.clearInterval(timer as ReturnType<typeof setInterval>));
	return {
		intervalMs,
		setInterval: setTimer,
		clearInterval: clearTimer,
		...(options?.outputRamp === undefined
			? {}
			: { outputRamp: options.outputRamp }),
	};
}

interface FreshObservationWaiter {
	needEpoch: number;
	abortListener?: () => void;
	readonly resolve: () => void;
	readonly reject: (reason: unknown) => void;
	readonly signal?: AbortSignal;
}

/** @internal Shared with the session-holder PTY adapter, which observes a
 * shell by pid without holding its node-pty handle. */
export function createForegroundObserver(
	child: Pick<NodePtyProcessLike, 'pid' | 'process'>,
	shellProcess: string,
	polling: ForegroundPolling,
	resolveProcess: NodePtyFactoryOptions['resolveForegroundProcess'],
): {
	readonly subscribe: (listener: NodePtyForegroundListener) => Unsubscribe;
	readonly poll: (signal?: AbortSignal) => Promise<void>;
	/** PTY output arrived. It is evidence that the foreground may have changed,
	 * not a unit of work: samples it causes are spaced by the shared ramp. */
	readonly noteOutput: () => void;
	readonly observeFresh: (signal?: AbortSignal) => Promise<void>;
	readonly dispose: () => void;
} {
	const listeners = new Set<NodePtyForegroundListener>();
	const freshWaiters = new Set<FreshObservationWaiter>();
	let timer: unknown | undefined;
	let lastProcess: string | undefined;
	let lastObservation: 'available' | 'limited' | undefined;
	let disposed = false;
	let inFlight: Promise<void> | undefined;
	let pending = false;
	let latestSignal: AbortSignal | undefined;
	let sampleAbort: AbortController | undefined;
	let epoch = 0;
	let completedEpoch = 0;

	const stop = (): void => {
		if (timer === undefined) return;
		polling.clearInterval(timer);
		timer = undefined;
	};
	const publish = (
		processName: string | undefined,
		observation: 'available' | 'limited',
	): void => {
		if (disposed || listeners.size === 0) return;
		if (observation === 'available') {
			if (processName === undefined) return;
			if (processName === lastProcess && lastObservation === 'available')
				return;
			lastProcess = processName;
		} else if (lastObservation === 'limited') {
			return;
		}
		lastObservation = observation;
		const publishedName = processName ?? lastProcess ?? '';
		const event = Object.freeze({
			processName: publishedName,
			shellForeground:
				publishedName.length > 0 &&
				isConfiguredShellProcess(publishedName, shellProcess),
			observation,
		});
		for (const listener of [...listeners]) listener(event);
	};
	const detachWaiter = (waiter: FreshObservationWaiter): boolean => {
		if (!freshWaiters.delete(waiter)) return false;
		if (waiter.abortListener !== undefined) {
			waiter.signal?.removeEventListener('abort', waiter.abortListener);
		}
		return true;
	};
	const settleWaiters = (): void => {
		for (const waiter of [...freshWaiters]) {
			if (completedEpoch < waiter.needEpoch) continue;
			if (detachWaiter(waiter)) waiter.resolve();
		}
	};
	const rejectWaiter = (
		waiter: FreshObservationWaiter,
		reason: unknown,
	): void => {
		if (detachWaiter(waiter)) waiter.reject(reason);
	};
	const runSample = async (
		sampleEpoch: number,
		signal: AbortSignal | undefined,
	): Promise<void> => {
		if (resolveProcess === undefined || child.pid === undefined) {
			if (sampleEpoch !== epoch) return;
			publish(foregroundProcessName(child), 'available');
			return;
		}
		try {
			const processName = await resolveProcess(child.pid, signal);
			if (disposed || sampleEpoch !== epoch) return;
			publish(processName?.trim() || foregroundProcessName(child), 'available');
		} catch {
			if (disposed || sampleEpoch !== epoch || signal?.aborted) return;
			publish(foregroundProcessName(child), 'limited');
		}
	};
	const startSample = (): void => {
		if (disposed || inFlight !== undefined || listeners.size === 0) return;
		const sampleEpoch = epoch;
		const controller = new AbortController();
		sampleAbort = controller;
		const onLatestAbort = (): void => {
			controller.abort(
				latestSignal?.reason ?? new Error('foreground observation aborted'),
			);
		};
		if (latestSignal?.aborted) onLatestAbort();
		else latestSignal?.addEventListener('abort', onLatestAbort, { once: true });
		inFlight = (async () => {
			try {
				await runSample(sampleEpoch, controller.signal);
				if (!disposed && sampleEpoch === epoch && !controller.signal.aborted) {
					completedEpoch = sampleEpoch;
					settleWaiters();
				}
			} catch (error) {
				for (const waiter of [...freshWaiters]) {
					if (waiter.needEpoch === sampleEpoch) rejectWaiter(waiter, error);
				}
			} finally {
				latestSignal?.removeEventListener('abort', onLatestAbort);
				if (sampleAbort === controller) sampleAbort = undefined;
				inFlight = undefined;
				if (pending && !disposed) {
					pending = false;
					startSample();
				}
			}
		})();
	};
	const requestSample = (signal?: AbortSignal): void => {
		if (disposed || listeners.size === 0) return;
		if (signal !== undefined) latestSignal = signal;
		if (resolveProcess === undefined || child.pid === undefined) {
			publish(foregroundProcessName(child), 'available');
			completedEpoch = epoch;
			settleWaiters();
			return;
		}
		if (inFlight !== undefined) {
			pending = true;
			return;
		}
		startSample();
	};
	const poll = (signal?: AbortSignal): Promise<void> => {
		requestSample(signal);
		return inFlight ?? Promise.resolve();
	};
	const observeFresh = (signal?: AbortSignal): Promise<void> => {
		if (disposed || listeners.size === 0) return Promise.resolve();
		if (signal?.aborted) {
			return Promise.reject(
				signal.reason ?? new Error('foreground observation aborted'),
			);
		}
		return new Promise((resolve, reject) => {
			epoch += 1;
			const waiter: FreshObservationWaiter = {
				needEpoch: epoch,
				resolve,
				reject,
				signal,
			};
			const abortListener = (): void => {
				rejectWaiter(
					waiter,
					signal?.reason ?? new Error('foreground observation aborted'),
				);
			};
			waiter.abortListener = abortListener;
			signal?.addEventListener('abort', abortListener, { once: true });
			freshWaiters.add(waiter);
			sampleAbort?.abort(
				signal?.reason ?? new Error('foreground observation replaced'),
			);
			pending = false;
			queueMicrotask(() => {
				if (!freshWaiters.has(waiter)) return;
				requestSample(signal);
				settleWaiters();
			});
		});
	};
	// Output is an observed event, so the sample that follows it runs behind the
	// shared ramp (ADR-0028 decision 5): at once after a quiet period, then no
	// more often than the ramp allows however fast the terminal prints. A fresh
	// observation for destructive close never comes through here.
	const outputRamp = createRampSchedule(
		() => requestSample(),
		polling.outputRamp,
	);
	const noteOutput = (): void => {
		if (disposed || listeners.size === 0) return;
		outputRamp.request();
	};
	const start = (): void => {
		if (!disposed && timer === undefined)
			timer = polling.setInterval(() => {
				void poll();
			}, polling.intervalMs);
	};

	return {
		poll,
		noteOutput,
		observeFresh,
		subscribe(listener: NodePtyForegroundListener): Unsubscribe {
			if (typeof listener !== 'function')
				throw new TypeError('foreground listener must be a function');
			if (disposed) return () => {};
			listeners.add(listener);
			start();
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0) stop();
			};
		},
		dispose(): void {
			if (disposed) return;
			disposed = true;
			sampleAbort?.abort(new Error('foreground observation disposed'));
			for (const waiter of [...freshWaiters]) {
				rejectWaiter(waiter, new Error('foreground observation disposed'));
			}
			listeners.clear();
			outputRamp.dispose();
			stop();
		},
	};
}

function foregroundProcessName(
	child: Pick<NodePtyProcessLike, 'process'>,
): string | undefined {
	try {
		const value = child.process;
		const processName = typeof value === 'string' ? value.trim() : '';
		return processName.length === 0 ? undefined : processName;
	} catch {
		return undefined;
	}
}

/** @internal */
export function shellName(path: string): string {
	const normalized = path.replace(/\\/g, '/');
	return normalized.slice(normalized.lastIndexOf('/') + 1);
}

function isConfiguredShellProcess(
	processName: string,
	configuredShell: string,
): boolean {
	// Linux node-pty reports argv[0], which may be an absolute path;
	// macOS reports the executable name. Compare the name on both hosts.
	const name = shellName(processName);
	const normalized = name.startsWith('-') ? name.slice(1) : name;
	if (normalized === configuredShell || normalized === 'login') return true;
	// Windows names the foreground by its command (`powershell`), and the
	// configured shell by its file (`powershell.exe`), in any case.
	if (WINDOWS_EXECUTABLE.test(configuredShell))
		return (
			normalized.toLowerCase() ===
			configuredShell.replace(WINDOWS_EXECUTABLE, '').toLowerCase()
		);
	return configuredShell === 'sh' && normalized === 'dash';
}

const WINDOWS_EXECUTABLE = /\.(exe|com|bat|cmd)$/iu;
