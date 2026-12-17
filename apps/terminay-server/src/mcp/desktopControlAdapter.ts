import { spawn } from 'node:child_process';
import type { ControlError, ControlRequestContext } from './controlEndpoint.js';
import {
	actResult,
	type DesktopActParams,
	type DesktopControlAdapter,
	type DesktopScreenshotParams,
	type DesktopToolResult,
	type DesktopWindowsParams,
	screenshotResult,
	windowsResult,
} from './desktopControlTools.js';
import { DESKTOP_NOTES, desktopStateOf } from './workspaceViewAdapter.js';

/**
 * Runs the server desktop tools (ADR-0215) through the bot desktop's control
 * program, once per call: no listener, no long-lived helper. Calls from every
 * caller run one at a time, so two batches never interleave their input.
 */

/** What the server desktop service hands the tools while it runs. */
export interface DesktopControlTarget {
	readonly display: number;
	readonly environment: { readonly DISPLAY: string; readonly XAUTHORITY: string };
	readonly python: string;
	readonly program: string;
}

/** One request to the control program, as `--once` reads it. */
export interface DesktopProgramRequest {
	readonly method: 'GET' | 'POST';
	readonly route: 'screenshot' | 'windows' | 'act';
	readonly params?: Readonly<Record<string, string>>;
	readonly body?: unknown;
}

/** The program's answer: an HTTP-like status and its JSON payload. */
export interface DesktopProgramReply {
	readonly status: number;
	readonly payload: unknown;
}

export type DesktopProgramRunner = (
	target: DesktopControlTarget,
	request: DesktopProgramRequest,
	signal: AbortSignal,
) => Promise<DesktopProgramReply>;

export interface DesktopControlAdapterOptions {
	/** Whether this server has a desktop at all. */
	readonly hasDesktop: () => boolean;
	/** The running desktop, or undefined. Never starts or examines one. */
	readonly target: () => DesktopControlTarget | undefined;
	/** The desktop's last known status, for the refusal's wording only. */
	readonly status: () => { readonly state: string } | undefined;
	/** Replaces the process runner; tests use it. */
	readonly run?: DesktopProgramRunner;
	/** Home for the program's environment. */
	readonly home?: string;
}

/** The PNG budget given to the program: under the large reply limit once
 * base64 and the text beside it are added. */
export const DESKTOP_MAX_PNG_BYTES = 1024 * 1024;
/** Under the control request's 120 s limit, so the call says `timeout`. */
export const DESKTOP_CALL_TIMEOUT_MS = 100_000;
const KILL_GRACE_MS = 2_000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const MAX_ERROR_BYTES = 2_000;

export const NO_DESKTOP_ENVIRONMENT = 'There is no desktop environment on this server.';

export function noDesktopReason(
	hasDesktop: boolean,
	status: { readonly state: string } | undefined,
): string {
	if (!hasDesktop) return NO_DESKTOP_ENVIRONMENT;
	const state = desktopStateOf(status);
	const note = state === 'ready' ? DESKTOP_NOTES.unknown : DESKTOP_NOTES[state];
	return `There is no desktop environment to use: the server desktop is ${state === 'ready' ? 'not running' : state}. ${note}`;
}

class DesktopCallError extends Error {
	constructor(
		readonly code: ControlError['code'],
		message: string,
	) {
		super(message);
	}
}

function fail(code: ControlError['code'], message: string): {
	readonly ok: false;
	readonly error: ControlError;
} {
	return { ok: false, error: { code, message: message.slice(0, MAX_ERROR_BYTES) } };
}

function payloadError(payload: unknown): string {
	return typeof payload === 'object' &&
		payload !== null &&
		typeof (payload as { error?: unknown }).error === 'string'
		? (payload as { error: string }).error
		: 'The desktop control program failed.';
}

/** The default runner: `python -I -B program --once`, request on stdin. */
export function createDesktopProgramRunner(home = '/'): DesktopProgramRunner {
	return (target, request, signal) =>
		new Promise<DesktopProgramReply>((resolve, reject) => {
			if (signal.aborted) {
				reject(new DesktopCallError('cancelled', 'The desktop call was cancelled.'));
				return;
			}
			const child = spawn(
				target.python,
				[
					'-I',
					'-B',
					target.program,
					'--once',
					'--display',
					target.environment.DISPLAY,
					'--max-png-bytes',
					String(DESKTOP_MAX_PNG_BYTES),
				],
				{
					env: {
						DISPLAY: target.environment.DISPLAY,
						XAUTHORITY: target.environment.XAUTHORITY,
						HOME: home,
						PATH: '/usr/bin:/bin',
					} as unknown as NodeJS.ProcessEnv,
					stdio: ['pipe', 'pipe', 'pipe'],
					shell: false,
				},
			);
			const stdout: Buffer[] = [];
			let stdoutBytes = 0;
			let stderr = '';
			let ending: 'cancelled' | 'timeout' | 'overflow' | undefined;
			let killTimer: NodeJS.Timeout | undefined;
			const stop = (why: 'cancelled' | 'timeout' | 'overflow') => {
				if (ending !== undefined) return;
				ending = why;
				child.kill('SIGTERM');
				killTimer = setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS);
				killTimer.unref?.();
			};
			const onAbort = () => stop('cancelled');
			signal.addEventListener('abort', onAbort, { once: true });
			const deadline = setTimeout(() => stop('timeout'), DESKTOP_CALL_TIMEOUT_MS);
			deadline.unref?.();
			child.stdout.on('data', (chunk: Buffer) => {
				stdoutBytes += chunk.length;
				if (stdoutBytes > MAX_OUTPUT_BYTES) stop('overflow');
				else stdout.push(chunk);
			});
			child.stderr.on('data', (chunk: Buffer) => {
				if (stderr.length < MAX_ERROR_BYTES) stderr += chunk.toString('utf8');
			});
			child.stdin.on('error', () => {});
			child.on('error', (error) => {
				clearTimeout(deadline);
				signal.removeEventListener('abort', onAbort);
				reject(new DesktopCallError('internal', `The desktop control program could not start: ${error.message}`));
			});
			child.on('close', (code) => {
				clearTimeout(deadline);
				if (killTimer !== undefined) clearTimeout(killTimer);
				signal.removeEventListener('abort', onAbort);
				if (ending === 'cancelled') {
					reject(new DesktopCallError('cancelled', 'The desktop call was cancelled.'));
					return;
				}
				if (ending === 'timeout') {
					reject(
						new DesktopCallError(
							'timeout',
							'The server desktop did not answer in time, and the call was stopped.',
						),
					);
					return;
				}
				if (ending === 'overflow') {
					reject(new DesktopCallError('limit_exceeded', 'The desktop reply was too large.'));
					return;
				}
				try {
					const reply = JSON.parse(Buffer.concat(stdout).toString('utf8')) as DesktopProgramReply;
					if (typeof reply?.status !== 'number') throw new TypeError('no status');
					resolve(reply);
				} catch {
					const detail = stderr.trim().split('\n').at(-1) ?? '';
					reject(
						new DesktopCallError(
							'internal',
							`The desktop control program failed (exit ${code})${detail === '' ? '' : `: ${detail}`}`,
						),
					);
				}
			});
			child.stdin.end(JSON.stringify(request));
		});
}

export function createDesktopControlAdapter(
	options: DesktopControlAdapterOptions,
): DesktopControlAdapter {
	const run = options.run ?? createDesktopProgramRunner(options.home);
	let queue: Promise<unknown> = Promise.resolve();
	const hasDesktop = () => {
		try {
			return options.hasDesktop();
		} catch {
			return false;
		}
	};
	const available = () => hasDesktop() && options.target() !== undefined;
	const unavailableReason = () => noDesktopReason(hasDesktop(), options.status());

	/** One call, after every earlier one has finished. The target is read
	 * again here, after any approval, so a desktop that stopped meanwhile is
	 * refused the same way as before. */
	const call = (
		request: DesktopProgramRequest,
		signal: AbortSignal,
		format: (payload: unknown) => DesktopToolResult,
	): Promise<unknown> => {
		const turn = queue.then(async () => {
			if (signal.aborted) return fail('cancelled', 'The desktop call was cancelled.');
			const target = hasDesktop() ? options.target() : undefined;
			if (target === undefined) return fail('unsupported_op', unavailableReason());
			try {
				const reply = await run(target, request, signal);
				if (reply.status === 200) return format(reply.payload);
				const message = payloadError(reply.payload);
				if (reply.status === 400 || reply.status === 404 || reply.status === 413)
					return fail(reply.status === 413 ? 'limit_exceeded' : 'bad_request', message);
				if (reply.status === 424) return fail('unsupported_op', message);
				return fail('internal', message);
			} catch (error) {
				if (error instanceof DesktopCallError) return fail(error.code, error.message);
				return fail('internal', error instanceof Error ? error.message : String(error));
			}
		});
		queue = turn.catch(() => undefined);
		return turn;
	};

	return {
		available,
		unavailableReason,
		screenshot: (params: DesktopScreenshotParams, _context: ControlRequestContext, signal) =>
			call(
				{
					method: 'GET',
					route: 'screenshot',
					params:
						params.window !== undefined
							? { window: params.window }
							: params.region !== undefined
								? {
										x: String(params.region.x),
										y: String(params.region.y),
										width: String(params.region.width),
										height: String(params.region.height),
									}
								: {},
				},
				signal,
				screenshotResult,
			),
		windows: (params: DesktopWindowsParams, _context, signal) =>
			call(
				params.action === 'list'
					? { method: 'GET', route: 'windows' }
					: {
							method: 'POST',
							route: 'windows',
							body: {
								action: params.action,
								windowId: params.windowId,
								...(params.x === undefined ? {} : { x: params.x }),
								...(params.y === undefined ? {} : { y: params.y }),
								...(params.width === undefined ? {} : { width: params.width }),
								...(params.height === undefined ? {} : { height: params.height }),
							},
						},
				signal,
				(payload) => windowsResult(params, payload),
			),
		act: (params: DesktopActParams, _context, signal) =>
			call(
				{
					method: 'POST',
					route: 'act',
					body: { actions: params.actions, screenshot: params.screenshot },
				},
				signal,
				actResult,
			),
	};
}
