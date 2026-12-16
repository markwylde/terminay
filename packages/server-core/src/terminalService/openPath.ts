import { constants } from 'node:fs';
import { access, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import nodePath from 'node:path';
import { TerminalServiceError } from './errors.js';

/** The longest selection the server will try to read as a path. */
export const MAX_SELECTED_PATH_LENGTH = 4096;

/** A `:line`, `:line:column`, or either followed by `:`, as compilers, grep
 * and stack traces print after a path. */
const LINE_SUFFIX = /:\d+(?::\d+)?:?$/u;

export interface SelectedPathFilesystem {
	readonly realpath: (path: string) => Promise<string>;
	readonly isFile: (path: string) => Promise<boolean>;
	readonly canRead: (path: string) => Promise<boolean>;
}

export const NODE_SELECTED_PATH_FILESYSTEM: SelectedPathFilesystem =
	Object.freeze({
		realpath: (path: string) => realpath(path),
		isFile: async (path: string) => (await stat(path)).isFile(),
		canRead: async (path: string) => {
			try {
				await access(path, constants.R_OK);
				return true;
			} catch {
				return false;
			}
		},
	});

export interface ResolveSelectedPathOptions {
	/** The text the person selected, as the client sent it. */
	readonly text: string;
	/** The terminal session's current working directory. */
	readonly cwd: string;
	/** The server account's home directory. */
	readonly home?: string;
	readonly platform?: NodeJS.Platform;
	readonly fs?: SelectedPathFilesystem;
}

/**
 * Resolve selected terminal text to the canonical path of a readable regular
 * file on this server (ADR-0160). The text is unquoted with this platform's
 * shell rules, a leading `~` or `~/` is expanded against the server account's
 * home, a relative path is resolved against the terminal's working directory,
 * and symlinks are followed. When the whole text names no such file and ends
 * in a line suffix, it is tried again without the suffix.
 */
export async function resolveSelectedPath(
	options: ResolveSelectedPathOptions,
): Promise<string> {
	const platform = options.platform ?? process.platform;
	const path = platform === 'win32' ? nodePath.win32 : nodePath.posix;
	const fs = options.fs ?? NODE_SELECTED_PATH_FILESYSTEM;
	const home = options.home ?? homedir();
	const text = typeof options.text === 'string' ? options.text.trim() : '';
	if (
		text.length === 0 ||
		text.length > MAX_SELECTED_PATH_LENGTH ||
		/[\0\r\n]/u.test(text)
	)
		throw new TerminalServiceError(
			'open_path_invalid',
			'The selection is not a file path.',
		);
	const words = selectedPathCandidates(text, platform);
	const candidates: string[] = [];
	for (const word of words) {
		candidates.push(word);
		const stripped = word.replace(LINE_SUFFIX, '');
		if (stripped !== word && stripped.length > 0) candidates.push(stripped);
	}
	let firstFailure: TerminalServiceError | undefined;
	for (const candidate of new Set(candidates)) {
		const expanded = expandHome(candidate, home, platform);
		if (expanded === undefined) {
			firstFailure ??= notFound();
			continue;
		}
		const absolute = path.resolve(options.cwd, expanded);
		try {
			return await readableFile(absolute, fs);
		} catch (error) {
			if (!(error instanceof TerminalServiceError)) throw error;
			// A candidate that exists says more than one that does not: for
			// `secret.txt:12`, "unreadable" beats "not found".
			if (
				firstFailure === undefined ||
				(firstFailure.code === 'open_path_not_found' &&
					error.code !== 'open_path_not_found')
			)
				firstFailure = error;
		}
	}
	throw firstFailure ?? notFound();
}

/**
 * The words a selection may stand for, most literal reading first: the text
 * as a shell would read it when it parses as exactly one word, and the text
 * as it is (a path printed with spaces and no quoting).
 */
export function selectedPathCandidates(
	text: string,
	platform: NodeJS.Platform = process.platform,
): readonly string[] {
	const words: string[] = [];
	const parsed =
		platform === 'win32' ? windowsWord(text) : posixShellWord(text);
	if (parsed !== undefined && parsed.length > 0) words.push(parsed);
	if (!words.includes(text)) words.push(text);
	return words;
}

/** One POSIX shell word: single quotes, double quotes with their backslash
 * escapes, and bare backslash escapes. Undefined when the text is not exactly
 * one word (unbalanced quotes, or unquoted whitespace between words). */
function posixShellWord(text: string): string | undefined {
	let result = '';
	let index = 0;
	while (index < text.length) {
		const char = text[index] as string;
		if (char === "'") {
			const end = text.indexOf("'", index + 1);
			if (end === -1) return undefined;
			result += text.slice(index + 1, end);
			index = end + 1;
		} else if (char === '"') {
			index += 1;
			let closed = false;
			while (index < text.length) {
				const inner = text[index] as string;
				if (inner === '"') {
					closed = true;
					index += 1;
					break;
				}
				if (inner === '\\' && index + 1 < text.length) {
					const next = text[index + 1] as string;
					if ('$`"\\'.includes(next)) {
						result += next;
						index += 2;
						continue;
					}
				}
				result += inner;
				index += 1;
			}
			if (!closed) return undefined;
		} else if (char === '\\') {
			if (index + 1 >= text.length) return undefined;
			result += text[index + 1];
			index += 2;
		} else if (/\s/u.test(char)) {
			return undefined;
		} else {
			result += char;
			index += 1;
		}
	}
	return result;
}

/** Windows paths are only ever wrapped in double quotes. */
function windowsWord(text: string): string | undefined {
	if (text.length >= 2 && text.startsWith('"') && text.endsWith('"'))
		return text.slice(1, -1);
	return text;
}

/** Expand `~` and `~/…` (or `~\…` on Windows) against the server account's
 * home. Any other `~` form, such as `~user`, is not expanded and names
 * nothing. */
function expandHome(
	candidate: string,
	home: string,
	platform: NodeJS.Platform,
): string | undefined {
	if (!candidate.startsWith('~')) return candidate;
	if (candidate === '~') return home;
	const separator = candidate[1];
	if (separator === '/' || (platform === 'win32' && separator === '\\'))
		return `${home}${candidate.slice(1)}`;
	return undefined;
}

/**
 * The canonical path of the readable regular file an absolute path names, or
 * a `TerminalServiceError` saying why there is none. Symlinks are followed.
 */
export function readableFilePath(
	absolute: string,
	fs: SelectedPathFilesystem = NODE_SELECTED_PATH_FILESYSTEM,
): Promise<string> {
	return readableFile(absolute, fs);
}

async function readableFile(
	absolute: string,
	fs: SelectedPathFilesystem,
): Promise<string> {
	let canonical: string;
	try {
		canonical = await fs.realpath(absolute);
	} catch (error) {
		if (errorCode(error) === 'EACCES' || errorCode(error) === 'EPERM')
			throw unreadable();
		throw notFound();
	}
	let isFile: boolean;
	try {
		isFile = await fs.isFile(canonical);
	} catch {
		throw notFound();
	}
	if (!isFile)
		throw new TerminalServiceError(
			'open_path_not_file',
			'The selection names a folder or device, not a file.',
		);
	if (!(await fs.canRead(canonical))) throw unreadable();
	return canonical;
}

function notFound(): TerminalServiceError {
	return new TerminalServiceError(
		'open_path_not_found',
		'No file exists at that path.',
	);
}

function unreadable(): TerminalServiceError {
	return new TerminalServiceError(
		'open_path_unreadable',
		'The server cannot read that file.',
	);
}

function errorCode(error: unknown): string | undefined {
	return typeof error === 'object' && error !== null && 'code' in error
		? String((error as { code: unknown }).code)
		: undefined;
}
