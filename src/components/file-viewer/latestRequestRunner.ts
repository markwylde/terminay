/**
 * Runs overlapping asynchronous work and decides which result is delivered.
 *
 * The file viewer refreshes a diff whenever the file changes, the view opens,
 * or a save finishes. Those refreshes overlap: a second one can start while the
 * first is still waiting on the server. The runner exists so the panel can
 * deliver only the newest result, whichever order the responses arrive in.
 */
export function createLatestRequestRunner() {
	let latestRequest = 0;
	return async function run<T>(
		task: () => Promise<T>,
		handlers: Readonly<{
			onResult: (result: T) => void;
			onError?: (error: unknown) => void;
		}>,
	): Promise<void> {
		const request = ++latestRequest;
		try {
			const result = await task();
			if (request !== latestRequest) {
				return;
			}
			handlers.onResult(result);
		} catch (error) {
			if (request !== latestRequest) {
				return;
			}
			handlers.onError?.(error);
		}
	};
}
