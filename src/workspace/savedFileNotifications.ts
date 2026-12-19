/**
 * Files this window saved from a message attachment, as rows of the header
 * Notifications list (ADR-0203).
 *
 * A row lives in this window only: no server published it, dismissing it
 * tells no server anything, and a reload forgets it. Its only handle on the
 * file is the host's saved-file token (ADR-0202), which is released whenever
 * the row goes.
 */

import type { TerminalActivityOverviewItem } from './activityStates';

export const SAVED_FILE_NOTIFICATIONS_MAX = 20;
export const SAVED_FILE_HEADLINE = 'File saved';

/** How the row's open action reads, or none for a file the host never opens. */
export type SavedFileOpenKind = 'browser' | 'open';

export type SavedFileNotice = Readonly<{
	id: string;
	/** The suggested name: the renderer never learns the name actually used. */
	name: string;
	savedAt: number;
	token: string;
	openKind?: SavedFileOpenKind;
	/** Set when an action was refused. */
	problem?: 'missing' | 'unopenable';
}>;

const HTML = new Set(['html', 'htm', 'xhtml']);
const OPENABLE = new Set([
	'pdf',
	'png',
	'jpg',
	'jpeg',
	'gif',
	'webp',
	'svg',
	'md',
	'markdown',
]);

/** Open in browser for HTML, Open for other documents and images the host
 * will open, nothing for anything else. The host decides again from the
 * name the file was really saved under. */
export function savedFileOpenKind(name: string): SavedFileOpenKind | undefined {
	const dot = name.lastIndexOf('.');
	// A leading dot names a hidden file, not an extension, as the host reads it.
	const extension = dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
	if (HTML.has(extension)) return 'browser';
	return OPENABLE.has(extension) ? 'open' : undefined;
}

export type RevealPlatform = 'mac' | 'windows' | 'linux';

export function revealPlatform(userAgent: string): RevealPlatform {
	if (/Mac/u.test(userAgent)) return 'mac';
	if (/Windows/u.test(userAgent)) return 'windows';
	return 'linux';
}

export function revealLabel(platform: RevealPlatform): string {
	return platform === 'mac'
		? 'Show in Finder'
		: platform === 'windows'
			? 'Show in Explorer'
			: 'Show in Files';
}

export function openLabel(kind: SavedFileOpenKind): string {
	return kind === 'browser' ? 'Open in browser' : 'Open';
}

export function savedFileProblemText(
	problem: NonNullable<SavedFileNotice['problem']>,
): string {
	return problem === 'missing' ? 'Moved or deleted' : "Can't open this file";
}

type Listener = () => void;

export type SavedFileNotifications = Readonly<{
	list(): readonly SavedFileNotice[];
	subscribe(listener: Listener): () => void;
	add(input: Readonly<{ name: string; token: string; savedAt?: number }>): void;
	dismiss(id: string): void;
	clear(): void;
	setProblem(id: string, problem: SavedFileNotice['problem']): void;
}>;

/** The store; `release` is the host call that forgets a token. */
export function createSavedFileNotifications(
	release: (token: string) => unknown,
	max = SAVED_FILE_NOTIFICATIONS_MAX,
): SavedFileNotifications {
	let rows: readonly SavedFileNotice[] = [];
	let next = 0;
	const listeners = new Set<Listener>();
	const set = (value: readonly SavedFileNotice[]) => {
		rows = value;
		for (const listener of listeners) listener();
	};
	const drop = (gone: readonly SavedFileNotice[]) => {
		for (const row of gone) void release(row.token);
	};
	return {
		list: () => rows,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		add({ name, token, savedAt = Date.now() }) {
			next += 1;
			const openKind = savedFileOpenKind(name);
			const row: SavedFileNotice = {
				id: `saved-file-${next}`,
				name,
				savedAt,
				token,
				...(openKind ? { openKind } : {}),
			};
			const all = [row, ...rows];
			drop(all.slice(max));
			set(all.slice(0, max));
		},
		dismiss(id) {
			const gone = rows.filter((row) => row.id === id);
			if (gone.length === 0) return;
			drop(gone);
			set(rows.filter((row) => row.id !== id));
		},
		clear() {
			if (rows.length === 0) return;
			drop(rows);
			set([]);
		},
		setProblem(id, problem) {
			set(
				rows.map((row) => {
					if (row.id !== id) return row;
					const { problem: _previous, ...rest } = row;
					return problem ? { ...rest, problem } : rest;
				}),
			);
		},
	};
}

export function savedFileNotificationItem(
	notice: SavedFileNotice,
): TerminalActivityOverviewItem {
	return {
		category: 'file',
		color: '',
		emoji: '',
		isAgentStatus: false,
		notificationId: notice.id,
		panelId: '',
		projectEmoji: '',
		projectId: '',
		projectTitle: '',
		sessionId: '',
		savedFile: notice,
		since: notice.savedAt,
		state: 'unviewed',
		title: SAVED_FILE_HEADLINE,
	};
}

/** The list with this window's saved files after every other row, newest
 * first among themselves, and counted with them (ADR-0203). */
export function withSavedFileNotifications<
	T extends Readonly<{
		items: TerminalActivityOverviewItem[];
		notifications: TerminalActivityOverviewItem[];
		notificationCount: number;
	}>,
>(overview: T, notices: readonly SavedFileNotice[]): T {
	if (notices.length === 0) return overview;
	const saved = [...notices]
		.sort((a, b) => b.savedAt - a.savedAt)
		.map(savedFileNotificationItem);
	const notifications = [...overview.notifications, ...saved];
	return {
		...overview,
		items: [...overview.items, ...saved],
		notifications,
		notificationCount: notifications.length,
	};
}
