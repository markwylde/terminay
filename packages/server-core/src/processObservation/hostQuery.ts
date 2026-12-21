import { execFile } from 'node:child_process';

export interface HostQueryOptions {
	readonly signal?: AbortSignal | undefined;
	readonly maxBuffer?: number;
	readonly timeout?: number;
}

/**
 * Ask a host tool (`ps`, `lsof`, …) one question and read its answer.
 *
 * Abandoning the query stops the process and leaves its pipes to close by
 * themselves. `execFile` given a signal destroys them on abort, and Node throws
 * out of its read callback, past every handler, when a stream is destroyed
 * inside it. An attached inspector can run the abort exactly there.
 *
 * A failure carries the output so far as `stdout`.
 */
export function runHostQuery(
	command: string,
	args: readonly string[],
	{ signal, ...limits }: HostQueryOptions = {},
): Promise<{ readonly stdout: string }> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(signal.reason);
			return;
		}
		const abandon = (): void => {
			reject(signal?.reason);
			child.kill();
		};
		const child = execFile(command, [...args], limits, (error, stdout) => {
			signal?.removeEventListener('abort', abandon);
			if (error === null) resolve({ stdout: String(stdout) });
			else reject(Object.assign(error, { stdout: String(stdout) }));
		});
		signal?.addEventListener('abort', abandon, { once: true });
	});
}
