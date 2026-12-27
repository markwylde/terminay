import type {
	FileObservationClient,
	FileWatchHandle,
} from '@terminay/client-core';

type WatchClient = Pick<
	FileObservationClient,
	'startWatch' | 'stopWatch' | 'subscribeWatch'
>;

type Watch = {
	readonly resource: string;
	stopped: boolean;
	/** Set once the watch is subscribed. */
	release?: () => void;
};

export type DirectoryWatches = {
	/** Watch exactly these directories; one already watched is left alone. */
	sync(paths: readonly string[]): void;
	dispose(): void;
};

/**
 * One server-owned watch for each directory on screen. Showing or hiding a
 * directory starts or stops that directory's watch and no other.
 */
export function createDirectoryWatches({
	client,
	projectId,
	resourceFor,
	onChange,
	onWatching,
	onUnavailable,
}: {
	client: WatchClient;
	projectId: string;
	resourceFor: (path: string) => string;
	onChange: (path: string) => void;
	/** The watch is in place; anything listed before now may be out of date. */
	onWatching: (path: string) => void;
	/** Called once for a directory that cannot be watched, until it is hidden. */
	onUnavailable: (path: string) => void;
}): DirectoryWatches {
	const watches = new Map<string, Watch>();
	const unavailable = new Set<string>();

	// A stop has nobody to report a failure to.
	const stopHandle = (handle: FileWatchHandle) => {
		void client.stopWatch(handle.subscriptionId).catch(() => undefined);
	};

	const close = (path: string) => {
		const watch = watches.get(path);
		if (watch === undefined) return;
		watches.delete(path);
		watch.stopped = true;
		watch.release?.();
	};

	const open = async (path: string) => {
		const watch: Watch = { resource: resourceFor(path), stopped: false };
		watches.set(path, watch);
		let handle: FileWatchHandle | undefined;
		try {
			handle = await client.startWatch(projectId, watch.resource);
			const started = handle;
			// Whatever hid this directory while its watch was starting had
			// nothing to release yet, so the watch is stopped here instead.
			if (watch.stopped) {
				stopHandle(started);
				return;
			}
			const unsubscribe = await client.subscribeWatch(
				started,
				(event) => {
					if (watch.stopped) return;
					reopenReplaced(path, event.resource);
					onChange(path);
				},
				() => {
					if (!watch.stopped) onChange(path);
				},
			);
			if (watch.stopped) {
				unsubscribe();
				stopHandle(started);
				return;
			}
			watch.release = () => {
				unsubscribe();
				stopHandle(started);
			};
			unavailable.delete(path);
			onWatching(path);
		} catch {
			// A watch that was started but never subscribed is still running on
			// the server.
			if (handle !== undefined) stopHandle(handle);
			if (watch.stopped) return;
			watch.stopped = true;
			watches.delete(path);
			if (unavailable.has(path)) return;
			unavailable.add(path);
			onUnavailable(path);
		}
	};

	// A directory deleted and made again under the same name leaves its watch on
	// the one that has gone. Only its parent's watch can tell, by naming it.
	// The reopen can land while the directory is still gone and fail, so a
	// directory that could not be watched is tried again when named once more.
	const reopenReplaced = (parent: string, resource: string) => {
		for (const [path, watch] of watches) {
			if (path === parent || watch.resource !== resource) continue;
			close(path);
			void open(path);
			return;
		}
		for (const path of unavailable) {
			if (path === parent || watches.has(path)) continue;
			if (resourceFor(path) !== resource) continue;
			void open(path);
			return;
		}
	};

	return {
		sync(paths) {
			const wanted = new Set(paths);
			for (const path of [...watches.keys()])
				if (!wanted.has(path)) close(path);
			for (const path of [...unavailable])
				if (!wanted.has(path)) unavailable.delete(path);
			for (const path of wanted) if (!watches.has(path)) void open(path);
		},
		dispose() {
			for (const path of [...watches.keys()]) close(path);
			unavailable.clear();
		},
	};
}
