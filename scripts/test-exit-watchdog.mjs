// Preloaded with `--import` into `node --test` runs (see
// openspec/adr/0215-test-file-processes-that-hang-while-exiting-are-killed-by-an-out-of-process-watchdog.md).
//
// A test-file process ends with process.exit() under --test-force-exit. Node
// can deadlock there: platform shutdown joins a V8 worker that waits for a GC
// the blocked main thread never runs (#1297). Nothing inside the process can
// run once that happens, so a test-file process hands a pipe to a detached
// shell as it begins to exit. The pipe reaches EOF when the process dies. If it
// is still open after a one-shot deadline (not a poll; ADR-0028), the shell
// prints the process's threads and kills it, and the runner fails the file.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const DEFAULT_GRACE_SECONDS = 30;

const self = fileURLToPath(import.meta.url);

/** Remove this module's preload flag so fork()ed children never load it. */
export function withoutWatchdog(execArgv, path = self) {
	const out = [];
	for (let i = 0; i < execArgv.length; i++) {
		const arg = execArgv[i];
		if (
			(arg === '--import' || arg === '--require') &&
			isSelf(execArgv[i + 1], path)
		) {
			i++;
			continue;
		}
		const eq = /^--(?:import|require)=(.*)$/u.exec(arg);
		if (eq && isSelf(eq[1], path)) continue;
		out.push(arg);
	}
	return out;
}

function isSelf(value, path) {
	if (typeof value !== 'string') return false;
	const plain = value.replace(/^"(.*)"$/u, '$1');
	return (
		plain === path ||
		plain.endsWith('/scripts/test-exit-watchdog.mjs') ||
		plain === `file://${path}`
	);
}

/** The grace period, from TERMINAY_TEST_EXIT_GRACE_SECONDS when it is a positive integer. */
export function graceSeconds(env = process.env) {
	const value = env.TERMINAY_TEST_EXIT_GRACE_SECONDS;
	return value && /^[1-9]\d{0,4}$/u.test(value)
		? Number(value)
		: DEFAULT_GRACE_SECONDS;
}

// $1 is the pid, $2 the grace period. stdin is a pipe whose only writer is the
// watched process, so `cat` ends when that process ends. `set +e`: a failing
// diagnostic must never skip the kill.
export const WATCH_SCRIPT = `set +e
pid=$1
grace=$2
timeout "$grace" cat >/dev/null
status=$?
# 0: the pipe closed because the process exited. 126/127: no usable timeout.
# Anything else is the deadline (GNU timeout: 124; BusyBox: 143).
case $status in 0 | 126 | 127) exit 0 ;; esac
{
	echo "test-exit-watchdog: pid $pid did not finish exiting within $grace s; killing it (#1297)"
	echo "  command: $(tr '\\0' ' ' < /proc/$pid/cmdline 2>/dev/null)"
	[ -d "/proc/$pid" ] && for task in /proc/$pid/task/*; do
		echo "  thread $(cat "$task/comm" 2>/dev/null) state=$(sed -n 's/^State:[[:space:]]*\\([A-Z]\\).*/\\1/p' "$task/status" 2>/dev/null) wchan=$(cat "$task/wchan" 2>/dev/null)"
	done
	if command -v gdb >/dev/null 2>&1; then
		echo "  native stack (gdb):"
		timeout -k 5 20 gdb -p "$pid" -batch -ex 'thread apply all bt 40' 2>&1 | sed 's/^/  /'
	else
		echo "  (no gdb on this runner: native stacks unavailable)"
	fi
} >&2
kill -KILL "$pid" 2>/dev/null
`;

/**
 * The shell's environment, fixed when the watchdog loads. A test that changes
 * PATH, or exports shell options such as errexit, cannot disarm it.
 */
export function watchEnvironment(env = process.env) {
	return { PATH: env.PATH || '/usr/local/bin:/usr/bin:/bin', LC_ALL: 'C' };
}

function arm() {
	const grace = String(graceSeconds());
	const env = watchEnvironment();
	process.once('exit', () => {
		try {
			spawn(
				'/bin/sh',
				['-c', WATCH_SCRIPT, 'test-exit-watchdog', String(process.pid), grace],
				{ detached: true, env, stdio: ['pipe', 'ignore', 'inherit'] },
			).unref();
		} catch {
			// Watching is best-effort; never change how a test file exits.
		}
	});
}

// NODE_TEST_CONTEXT is set by the test runner in test-file processes only. The
// runner keeps the flag so it passes it on to each file; a test file drops it
// so the processes its tests fork never load it.
if (process.env.NODE_TEST_CONTEXT) {
	process.execArgv.splice(
		0,
		process.execArgv.length,
		...withoutWatchdog(process.execArgv),
	);
	if (process.platform === 'linux') arm();
}
