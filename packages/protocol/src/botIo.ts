export const BOT_IO_OPERATIONS = Object.freeze({
	image: 'bots.image.read',
	filesOpen: 'bots.files.open',
	filesList: 'bots.files.list',
	filesStat: 'bots.files.stat',
	filesMkdir: 'bots.files.mkdir',
	filesRename: 'bots.files.rename',
	filesDelete: 'bots.files.delete',
	filesRead: 'bots.files.read',
	filesWrite: 'bots.files.write',
	filesWatch: 'bots.files.watch',
	desktopOpen: 'bots.desktop.open',
	shellOpen: 'bots.shell.open',
	shellResize: 'bots.shell.resize',
	read: 'bots.io.read',
	write: 'bots.io.write',
	finish: 'bots.io.finish',
	close: 'bots.io.close',
});
export interface BotFileEntry {
	readonly name: string;
	readonly kind: 'file' | 'dir' | 'link' | 'credential-link' | 'other';
	readonly size: number;
	readonly mtime: number;
}
export interface BotFileListing {
	readonly entries: readonly BotFileEntry[];
	readonly truncated: boolean;
}
export interface BotIoHandle {
	readonly streamId: string;
	readonly botId: string;
	readonly generation: number;
}
export const BOT_CREDENTIAL_OPERATIONS = Object.freeze({
	options: 'bots.credentials.options',
	save: 'bots.credentials.save',
	copy: 'bots.credentials.copy',
	remove: 'bots.credentials.remove',
	deviceSignOut: 'bots.credentials.device-sign-out',
	deviceCopy: 'bots.credentials.device-copy',
	customSave: 'bots.credentials.custom.save',
	customCopy: 'bots.credentials.custom.copy',
	customRemove: 'bots.credentials.custom.remove',
	customModels: 'bots.credentials.custom.models',
});

/** Ends in a row, with no change between them, after which a bot file watch
 * is no longer watched again. */
export const BOT_WATCH_EMPTY_ENDS = 5;

/**
 * Keeps a bot file watch up across ends. `open` starts one watch: it calls
 * `changed` for each change and `ended` once if the watch ends without being
 * stopped. After an end the watch is opened again and only then `changed` is
 * called, so a read made for it covers anything missed while nothing watched.
 * Watching again stops when opening fails, or after `BOT_WATCH_EMPTY_ENDS`
 * ends in a row with no change between them. `failed` is called once if the
 * first open fails. The returned function stops the watch, including one
 * still being opened.
 */
export function keepBotWatch(
	open: (changed: () => void, ended: () => void) => Promise<() => void>,
	changed: () => void,
	failed?: (error: unknown) => void,
): () => void {
	let closed = false;
	let stop: (() => void) | undefined;
	let emptyEnds = 0;
	const notify = (listener: () => void) => {
		try {
			listener();
		} catch {
			/* a listener's failure never ends the watch */
		}
	};
	const start = async (again: boolean): Promise<void> => {
		// One attempt: an end or change from a superseded attempt is ignored,
		// and an end may arrive before `open` resolves.
		let active = true;
		let current: () => void;
		try {
			current = await open(
				() => {
					if (!active) return;
					emptyEnds = 0;
					if (!closed) notify(changed);
				},
				() => {
					if (!active) return;
					active = false;
					stop = undefined;
					if (closed || ++emptyEnds >= BOT_WATCH_EMPTY_ENDS) return;
					void start(true);
				},
			);
		} catch (error) {
			if (!again && !closed) notify(() => failed?.(error));
			return;
		}
		if (closed || !active) {
			current();
			return;
		}
		stop = current;
		if (again) notify(changed);
	};
	void start(false);
	return () => {
		closed = true;
		stop?.();
		stop = undefined;
	};
}
