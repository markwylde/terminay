// Waiting for a pinned native CLI to finish a conformance turn.
//
// The native CLIs complete their turn and then shut down the MCP servers they
// started. That shutdown can outlast a fixed exit budget on a loaded machine, so
// a check's evidence is the completed turn, not a clean process exit within a
// budget. These helpers report a kill clearly and never compare a killed
// process's `null` exit code against zero.

/**
 * Kill the child's whole process group, so a CLI's MCP server does not linger
 * between the sequential checks in one container. The child must be spawned
 * `detached` to lead its own group; otherwise this falls back to the child.
 */
function killProcessGroup(child) {
	try {
		process.kill(-child.pid, 'SIGKILL');
	} catch {
		try {
			child.kill('SIGKILL');
		} catch {}
	}
}

/**
 * Wait for a native CLI child to finish its turn.
 *
 * Resolves `{ code, signal, timedOut, settled, message }`:
 *  - `code`/`signal` are the process exit, or `null`/`'SIGKILL'` when killed;
 *  - `timedOut` is true when the check killed the process;
 *  - `settled` is true when `settle()` was called (the terminal marker was seen);
 *  - `message` names a timeout when the process was killed.
 *
 * Call `settle()` when the driver's terminal marker is observed. The process is
 * then given `graceMs` to exit on its own, after which it is killed and the turn
 * is accepted. If the marker is not seen within `timeoutMs`, the process is
 * killed and the result carries a message naming the timeout.
 */
export function waitForNativeCliExit(
	child,
	{ timeoutMs, graceMs = 10_000, label = 'native CLI' } = {},
) {
	let settled = false;
	let finished = false;
	let grace;
	let resolvePromise;
	const startedAt = Date.now();
	const promise = new Promise((resolve) => {
		resolvePromise = resolve;
	});
	const finish = (result) => {
		if (finished) return;
		finished = true;
		clearTimeout(hard);
		clearTimeout(grace);
		resolvePromise(result);
	};
	const killed = (message) => {
		killProcessGroup(child);
		finish({ code: null, signal: 'SIGKILL', timedOut: true, settled, message });
	};
	// The hard timer is the absolute per-check cap: it fires whether or not the
	// turn settled, so a check never runs longer than `timeoutMs`.
	const hard = setTimeout(
		() =>
			killed(
				settled
					? `${label} completed its turn but did not exit within ${timeoutMs}ms`
					: `${label} did not complete its turn within ${timeoutMs}ms`,
			),
		timeoutMs,
	);
	child.once('close', (code, signal) =>
		finish({ code, signal, timedOut: false, settled }),
	);
	if (child.exitCode !== null || child.signalCode !== null)
		finish({
			code: child.exitCode,
			signal: child.signalCode,
			timedOut: false,
			settled,
		});
	return {
		promise,
		settle() {
			if (settled || finished) return;
			settled = true;
			// The turn is done; allow only a short grace to exit, bounded by what is
			// left of the per-check cap.
			const remaining = Math.max(0, timeoutMs - (Date.now() - startedAt));
			grace = setTimeout(
				() =>
					killed(
						`${label} completed its turn but did not exit within ${graceMs}ms`,
					),
				Math.min(graceMs, remaining),
			);
		},
	};
}

/**
 * Map a `waitForNativeCliExit` result to a failure message for an ordinary
 * check, or `null` when it should pass. A turn that settled is accepted even
 * when the process had to be killed; a process that exited on its own with a
 * non-zero status fails.
 */
export function nativeCliExitFailure(
	{ code, signal, timedOut, settled, message },
	label = 'native CLI',
) {
	if (timedOut) return settled ? null : (message ?? `${label} timed out`);
	if (code !== 0)
		return `${label} exited with code ${code}${signal ? ` (signal ${signal})` : ''}`;
	return null;
}

/**
 * Map a `waitForNativeCliExit` result to a failure message for an
 * authentication-rejection check, or `null` when it should pass. Rejection
 * requires the CLI to exit non-zero on its own, so a process the check had to
 * kill (or one that exited 0) fails, with a message that names the timeout.
 */
export function nativeCliRejectionFailure(
	{ code, timedOut, message },
	label = 'native CLI',
) {
	if (timedOut || code === null)
		return message ?? `${label} did not reject authentication within its budget`;
	if (code === 0) return `${label} did not reject authentication (exited 0)`;
	return null;
}
