// electron-builder can rebuild shared node_modules while packaging. That case
// must own its container; ordinary fixture profiles, ports and renderer copies
// are isolated per worker and can run concurrently.
/** Workers of an ordinary shard. Runners share a host, so this times the runners
 * that are busy at once is what the host carries, however many shards there are:
 * three took a 24-CPU host to a load of 100 and timed tests out. */
export const SHARD_WORKERS = 2;

export function shardWorkerPolicy(lines, requested = SHARD_WORKERS) {
	if (!Number.isInteger(requested) || requested < 1) throw new Error('workers must be a positive integer');
	const packagesNativeModules = lines.some((line) =>
		/^canonical-runtime-executable-parity\.spec\.ts(?:\s*›|$)/u.test(line),
	);
	return {
		workers: packagesNativeModules ? 1 : requested,
		reason: packagesNativeModules ? 'native packaging requires exclusive access' : 'isolated worker fixtures',
	};
}
