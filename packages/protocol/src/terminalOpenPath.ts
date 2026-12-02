/**
 * Opening a path selected in a terminal (`terminal-open-path.v1`, ADR-0160).
 *
 * The terminal's own server resolves the selected text. A file inside the
 * requesting panel's folder is answered with its path; any other readable
 * regular file is answered with a single-file, read-only grant that a fixed
 * set of file reads accept in place of a project path.
 */
export const TERMINAL_OPEN_PATH_OPERATIONS = Object.freeze({
	open: 'terminal.open-path',
	release: 'terminal.open-path-release',
} as const);

/** The only file operations that accept a `grantId`. Every other file
 * operation refuses a request that carries one. */
export const TERMINAL_PATH_GRANT_READ_OPERATIONS: readonly string[] =
	Object.freeze([
		'files.preview-metadata',
		'files.content-capabilities',
		'files.content-range',
		'files.content-text',
		'files.content-hex',
		'files.content-preview',
		'file.text-metadata',
		'file.text-lines',
	]);

export type TerminalOpenPathResult =
	| Readonly<{ kind: 'folder'; path: string }>
	| Readonly<{ kind: 'grant'; grantId: string; path: string }>;

/** Why a selected path could not be opened, in `details.reason`. */
export const TERMINAL_OPEN_PATH_REFUSALS = Object.freeze({
	notFound: 'open_path_not_found',
	notFile: 'open_path_not_file',
	unreadable: 'open_path_unreadable',
	invalid: 'open_path_invalid',
} as const);
