import { fileURLToPath } from 'node:url';
import {
	hasTerminalControlCharacters,
	quoteTerminalPath,
	type TerminalClipboardRefusal,
	type TerminalPathQuoting,
} from '@terminay/protocol';

/**
 * A Desktop paste into a terminal on this machine's Local server. Copied files
 * paste as their native paths, quoted for the terminal's shell (ADR-0190);
 * otherwise the clipboard's text, otherwise a copied image written to a file.
 *
 * A copied path holding a control character refuses the whole paste (#1137):
 * the shell's line editor acts on the byte before it reads the quoting, so a
 * line feed in a file name would submit the line. A refused paste never falls
 * back to the clipboard's text or image.
 */
export type TerminalClipboardPasteSources = Readonly<{
	/** Each clipboard item's `text/uri-list`, in order; Electron maps copied files to it on every platform. */
	readUriLists: () => Promise<readonly string[]>;
	readText: () => Promise<string> | string;
	readImagePath: () => Promise<string | null>;
}>;

/** What a Local terminal paste inserts: text, or a refusal. */
export type TerminalClipboardPaste = string | TerminalClipboardRefusal;

const REFUSED: TerminalClipboardRefusal = Object.freeze({ kind: 'refused' });

/** The file paths one `text/uri-list` names, decoded. */
export function clipboardUriListPaths(value: string): string[] {
	return value
		.split(/\r?\n/)
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0 && !entry.startsWith('#'))
		.map((entry) => {
			if (!/^file:\/\//i.test(entry)) return entry;
			try {
				return fileURLToPath(entry);
			} catch {
				return entry;
			}
		});
}

/** The copied file paths of the first clipboard item that names any. */
export async function readClipboardFilePaths(
	readUriLists: TerminalClipboardPasteSources['readUriLists'],
): Promise<string[]> {
	for (const value of await readUriLists()) {
		const paths = clipboardUriListPaths(value);
		if (paths.length > 0) return paths;
	}
	return [];
}

/** Terminal-ready clipboard contents, with any path quoted for the terminal's shell. */
export async function readTerminalClipboardPaste(
	sources: TerminalClipboardPasteSources,
	pathQuoting: TerminalPathQuoting,
): Promise<TerminalClipboardPaste> {
	const filePaths = await readClipboardFilePaths(sources.readUriLists);
	if (filePaths.length > 0) {
		if (filePaths.some(hasTerminalControlCharacters)) return REFUSED;
		return filePaths
			.map((path) => quoteTerminalPath(path, pathQuoting))
			.join(' ');
	}
	const text = await sources.readText();
	if (text.length > 0) return text;
	const imagePath = await sources.readImagePath();
	return imagePath === null ? '' : quoteTerminalPath(imagePath, pathQuoting);
}
