import { execFile } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000];
// A signature needs Apple's timestamp server, which can also stall.
const ATTEMPT_TIMEOUT_MS = 60_000;

/** Sign one macOS binary with a secure timestamp. Every failed attempt is
 * reported, because a release runner is gone by the time anyone looks.
 * `--force` makes a repeat attempt replace whatever the last one left. */
export async function codesignWithRetry(
	file,
	identity,
	{
		run = runFile,
		wait = sleep,
		log = (line) => process.stderr.write(`${line}\n`),
		delays = RETRY_DELAYS_MS,
	} = {},
) {
	const attempts = delays.length + 1;
	for (let attempt = 1; ; attempt += 1) {
		try {
			await run(
				'codesign',
				[
					'--force',
					'--options',
					'runtime',
					'--timestamp',
					'--sign',
					identity,
					file,
				],
				{ timeout: ATTEMPT_TIMEOUT_MS },
			);
			return;
		} catch (error) {
			const reason = describeFailure(error);
			log(`codesign attempt ${attempt}/${attempts} failed: ${file}: ${reason}`);
			if (attempt === attempts)
				throw new Error(
					`codesign failed after ${attempts} attempts: ${file}: ${reason}`,
					{ cause: error },
				);
			await wait(delays[attempt - 1]);
		}
	}
}

function describeFailure(error) {
	if (error?.killed) return `timed out after ${ATTEMPT_TIMEOUT_MS / 1000}s`;
	return (
		String(error?.stderr ?? '').trim() || String(error?.message ?? error).trim()
	);
}
