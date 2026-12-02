/**
 * Whether a terminal selection looks enough like a file path to offer
 * "Open in tab". This only decides whether to offer the item: the terminal's
 * server unquotes and resolves the text and says whether it is a file
 * (ADR-0160), so a false positive costs a notice, never a wrong file.
 */
export const MAX_SELECTED_PATH_LENGTH = 4096;

const URL_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;
const FILE_EXTENSION = /\.[A-Za-z0-9_-]{1,16}$/;
const LINE_SUFFIX = /(?::\d+){1,2}:?$/;
const SURROUNDING_QUOTES = /^(['"`])([\s\S]*)\1$/;

export function selectedPathCandidate(selection: string): string | null {
	const text = selection.trim();
	if (
		text.length === 0 ||
		text.length > MAX_SELECTED_PATH_LENGTH ||
		/[\r\n\0]/.test(text) ||
		URL_SCHEME.test(text)
	)
		return null;
	const unquoted = text.match(SURROUNDING_QUOTES)?.[2] ?? text;
	if (URL_SCHEME.test(unquoted)) return null;
	const bare = unquoted.replace(LINE_SUFFIX, '').replace(/['"`]+$/, '');
	if (
		bare.includes('/') ||
		bare.includes('\\') ||
		bare.startsWith('~') ||
		FILE_EXTENSION.test(bare)
	)
		return text;
	return null;
}
