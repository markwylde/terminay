import type { NodePtyProcessLike } from './nodePty.js';

export interface PtyKill {
	(child: NodePtyProcessLike, signal?: number | string): void;
	/** A Windows console already asked to close, which takes no further calls. */
	closed(child: NodePtyProcessLike): boolean;
}

/**
 * Signal a node-pty process. On Windows node-pty takes no signal: it queues the
 * call until the terminal's first output and then throws where nothing catches
 * it. There `kill()` closes the console, which ends the process at once, and
 * closing one twice is not safe, so only the first call reaches node-pty.
 */
export function createPtyKill(platform: NodeJS.Platform): PtyKill {
	const closedConsoles = new WeakSet<NodePtyProcessLike>();
	const kill = (child: NodePtyProcessLike, signal?: number | string): void => {
		if (platform !== 'win32') {
			child.kill(signal);
			return;
		}
		if (closedConsoles.has(child)) return;
		closedConsoles.add(child);
		child.kill();
	};
	return Object.assign(kill, {
		closed: (child: NodePtyProcessLike) => closedConsoles.has(child),
	});
}
