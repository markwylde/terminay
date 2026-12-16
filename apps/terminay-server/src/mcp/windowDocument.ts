import { constants } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

/**
 * Reads the document an agent names for `show_window` (ADR-0045).
 *
 * This runs in the stdio adapter, which the agent's CLI spawned: it has the
 * agent's own filesystem authority and nothing more. The path never leaves this
 * process, and what is read goes to the user's window, never into a tool
 * result. It is the only file read in Terminay's own MCP surface.
 */

export type WindowDocument =
	| { readonly ok: true; readonly html: string }
	| {
			readonly ok: false;
			readonly code: 'bad_request' | 'not_found';
			readonly message: string;
	  };

const refused = (
	message: string,
	code: 'bad_request' | 'not_found' = 'bad_request',
): WindowDocument => ({ ok: false, code, message });

/**
 * Read the document at `path`, of any size (ADR-0213). It is read from the
 * file that was opened and checked, never opened again by path, so what was
 * checked is what is read.
 */
export async function readWindowDocument(path: string): Promise<WindowDocument> {
	if (path.length === 0 || path.includes('\0') || !isAbsolute(path))
		return refused('html_file must be an absolute path');
	let handle: FileHandle;
	try {
		// Non-blocking, so naming a pipe nobody writes to cannot hang the call.
		handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		return code === 'ENOENT' || code === 'ENOTDIR'
			? refused('html_file does not exist', 'not_found')
			: refused('html_file could not be opened');
	}
	try {
		// Asked of the open file, so what was checked is what is read.
		const stat = await handle.stat();
		if (!stat.isFile()) return refused('html_file must be a regular file');
		let bytes: Buffer;
		try {
			bytes = await handle.readFile();
		} catch (error) {
			return (error as NodeJS.ErrnoException).code === 'ERR_FS_FILE_TOO_LARGE'
				? refused('html_file is too large to read')
				: refused('html_file could not be read');
		}
		if (bytes.byteLength === 0) return refused('html_file is empty');
		try {
			return {
				ok: true,
				html: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
			};
		} catch (error) {
			// Text that is not UTF-8 is a TypeError; anything else is a file past
			// the longest string JavaScript can hold.
			return error instanceof TypeError
				? refused('html_file must be UTF-8 text')
				: refused('html_file is too large to read');
		}
	} catch {
		return refused('html_file could not be read');
	} finally {
		await handle.close().catch(() => undefined);
	}
}
