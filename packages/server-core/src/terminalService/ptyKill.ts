import type { NodePtyProcessLike } from './nodePty.js';

export type PtyKill = (
	child: NodePtyProcessLike,
	signal?: number | string,
) => void;

/**
 * Signal a node-pty process. On Windows node-pty takes no signal: it queues the
 * call until the terminal's first output and then throws where nothing catches
 * it. There `kill()` closes the console, which ends the process at once, and
 * closing one twice is not safe, so only the first call reaches node-pty.
 */
export function createPtyKill(platform: NodeJS.Platform): PtyKill {
	const closedConsoles = new WeakSet<NodePtyProcessLike>();
	return (child, signal) => {
		if (platform !== 'win32') {
			child.kill(signal);
			return;
		}
		if (closedConsoles.has(child)) return;
		closedConsoles.add(child);
		child.kill();
	};
}
