/**
 * How a terminal's shell reads a quoted path (ADR-0190). The terminal's server
 * classifies the shell it spawned; every path Terminay inserts into that
 * terminal is quoted for it with {@link quoteTerminalPath}.
 */
export type TerminalPathQuoting = 'posix' | 'fish' | 'powershell' | 'cmd';

export const TERMINAL_PATH_QUOTINGS: readonly TerminalPathQuoting[] = Object.freeze([
	'posix',
	'fish',
	'powershell',
	'cmd',
]);

export function isTerminalPathQuoting(value: unknown): value is TerminalPathQuoting {
	return (
		typeof value === 'string' &&
		(TERMINAL_PATH_QUOTINGS as readonly string[]).includes(value)
	);
}

/** A received quoting, or `posix` for one that is missing or unknown. */
export function terminalPathQuotingOrPosix(value: unknown): TerminalPathQuoting {
	return isTerminalPathQuoting(value) ? value : 'posix';
}

/** The executable's name without directory or `.exe`, read the same way on
 * every host: `node:path` would not split a Windows path on POSIX. */
function executableName(executable: string): string {
	return (
		executable
			.replace(/\\/gu, '/')
			.split('/')
			.at(-1)
			?.replace(/\.exe$/iu, '')
			.toLocaleLowerCase('en-US') ?? ''
	);
}

/**
 * Classify the shell a terminal runs. `args` matter only for the WSL launcher,
 * whose `--exec` (or `-e`) names the shell run inside it; with none it runs the
 * distribution's default shell, which is a POSIX shell.
 */
export function terminalPathQuotingForShell(
	executable: string,
	args: readonly string[] = [],
): TerminalPathQuoting {
	const name = executableName(executable);
	if (name === 'wsl') {
		const exec = args.findIndex((arg) => arg === '--exec' || arg === '-e');
		const inner = exec === -1 ? undefined : args[exec + 1];
		if (inner === undefined || executableName(inner) === 'wsl') return 'posix';
		return terminalPathQuotingForShell(inner);
	}
	if (name === 'pwsh' || name === 'powershell') return 'powershell';
	if (name === 'cmd') return 'cmd';
	if (name === 'fish') return 'fish';
	return 'posix';
}

/** Characters no Windows file name contains, and that would let text end
 * cmd.exe's quoting or the command line. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes
const CMD_UNQUOTABLE = /["\u0000-\u001f\u007f]/gu;

/**
 * Quote `path` so the terminal's shell reads it as one argument naming it.
 *
 * - `posix`: single quotes; `'` is written `'\''`.
 * - `fish`: single quotes; fish reads `\\` and `\'` inside them, so both are
 *   escaped with a backslash.
 * - `powershell`: single quotes; PowerShell ends them at any of five
 *   single-quote characters, each of which is doubled. The string is
 *   verbatim, so a trailing backslash is left as it is.
 * - `cmd`: double quotes. `"` and control characters are removed first; a run
 *   of backslashes before the closing quote is doubled so a program reading
 *   MSVC argument rules does not take it as an escaped quote.
 */
export function quoteTerminalPath(path: string, quoting: TerminalPathQuoting): string {
	switch (quoting) {
		case 'fish':
			return `'${path.replace(/[\\']/gu, '\\$&')}'`;
		case 'powershell':
			return `'${path.replace(/['‘’‚‛]/gu, '$&$&')}'`;
		case 'cmd': {
			const plain = path.replace(CMD_UNQUOTABLE, '');
			return `"${plain.replace(/(\\+)$/u, '$1$1')}"`;
		}
		default:
			return `'${path.replace(/'/gu, `'\\''`)}'`;
	}
}

/**
 * Whether `value` holds a C0 control character (U+0000 to U+001F) or DEL.
 * A terminal's line editor acts on such a byte before its shell reads any
 * quoting, so a path holding one is never inserted into a terminal, whether
 * it arrives by a drop or a paste.
 */
export function hasTerminalControlCharacters(value: string): boolean {
	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		if (code <= 0x1f || code === 0x7f) return true;
	}
	return false;
}

/** Desktop's answer to a terminal paste whose copied files it refused to name. */
export type TerminalClipboardRefusal = Readonly<{ kind: 'refused' }>;

export function isTerminalClipboardRefusal(
	value: unknown,
): value is TerminalClipboardRefusal {
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as { kind?: unknown }).kind === 'refused'
	);
}
