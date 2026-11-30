/** Runs tasks for one owner one at a time, in order. */
const tails = new WeakMap<object, Promise<unknown>>();

/**
 * Attachment bytes are read one at a time per connection. A response can be
 * 7 MiB and a connection's outbound queue holds 16 MiB, so several at once
 * over a slow link would overflow it and drop the whole connection.
 */
export function serialRead<T>(
	owner: object,
	read: () => Promise<T>,
	signal?: AbortSignal,
): Promise<T> {
	const run = () => {
		signal?.throwIfAborted();
		return read();
	};
	const result = (tails.get(owner) ?? Promise.resolve()).then(run, run);
	tails.set(
		owner,
		result.catch(() => undefined),
	);
	return result;
}
