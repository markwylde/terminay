import { parse } from 'smol-toml';
import type { McpServerCommand } from './types.js';

/** The Codex TOML table name we register. */
export const CODEX_TABLE = 'mcp_servers.terminay';

/** Per-terminal capability variables Codex must forward to the stdio child. */
export const CODEX_TERMINAY_ENV_VARS = [
	'TERMINAY_CONTROL_SOCKET',
	'TERMINAY_CONTROL_TOKEN',
] as const;

const HEADER = '[mcp_servers.terminay]';

/** Escape a string value for embedding inside a TOML basic (double-quoted) string. */
function escapeTomlString(value: string): string {
	return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Render a TOML array of quoted strings, e.g. `["a", "b"]`. */
function renderTomlStringArray(values: string[]): string {
	const items = values.map((value) => `"${escapeTomlString(value)}"`);
	return `[${items.join(', ')}]`;
}

/** Render an inline TOML table of string values, e.g. `{ A = "1" }`. */
function renderTomlInlineTable(values: Record<string, string>): string {
	const pairs = Object.entries(values).map(
		([key, value]) => `${key} = "${escapeTomlString(value)}"`,
	);
	return `{ ${pairs.join(', ')} }`;
}

/**
 * Build the `[mcp_servers.terminay]` block for the given launch command. The
 * returned string has no trailing newline.
 */
export function renderCodexBlock(server: McpServerCommand): string {
	return renderTomlMcpBlock(server, { envVars: [...CODEX_TERMINAY_ENV_VARS] });
}

/**
 * Build the `[mcp_servers.terminay]` block for Grok. Grok stdio MCP children
 * inherit the terminal environment, so the entry does not whitelist capability
 * variables the way Codex does.
 */
export function renderGrokBlock(server: McpServerCommand): string {
	return renderTomlMcpBlock(server);
}

function renderTomlMcpBlock(
	server: McpServerCommand,
	options: { envVars?: readonly string[] } = {},
): string {
	const lines = [
		HEADER,
		`command = "${escapeTomlString(server.command)}"`,
		`args = ${renderTomlStringArray(server.args)}`,
	];
	if (options.envVars !== undefined) {
		lines.push(`env_vars = ${renderTomlStringArray([...options.envVars])}`);
	}
	if (server.env !== undefined) {
		lines.push(`env = ${renderTomlInlineTable(server.env)}`);
	}
	return lines.join('\n');
}

/** A table header and the lines that belong to it, as `[start, end)`. */
interface Table {
	/** Unquoted key path of the header, e.g. `['mcp_servers', 'terminay']`. */
	path: string[];
	array: boolean;
	start: number;
	/** Excludes trailing blank and comment lines, which introduce what follows. */
	end: number;
}

/** Parse TOML; integers beyond JavaScript's safe range are valid TOML. */
function parseToml(content: string): Record<string, unknown> {
	return parse(content.replace(/^\uFEFF/, ''), { integersAsBigInt: true });
}

/** The key path of a table header line, however it is quoted or spaced. */
function readHeaderPath(header: string): string[] {
	let value: unknown;
	try {
		value = parseToml(header);
	} catch {
		return [];
	}
	const path: string[] = [];
	for (;;) {
		const table = (Array.isArray(value) ? value[0] : value) as object;
		const entries = Object.entries(table);
		if (entries.length !== 1) return path;
		const [key, child] = entries[0]!;
		path.push(key);
		value = child;
	}
}

/**
 * Find every table in the file. A line beginning with `[` is a header only
 * outside a multi-line string, array or inline table.
 */
function findTables(lines: string[]): Table[] {
	const tables: Table[] = [];
	/** Whether each line starts outside any multi-line value. */
	const topLevel: boolean[] = [];
	let multiline: string | null = null;
	let depth = 0;
	for (const [index, line] of lines.entries()) {
		topLevel[index] = multiline === null && depth === 0;
		const trimmed = line.trim();
		if (topLevel[index] && trimmed.startsWith('[')) {
			tables.push({
				path: readHeaderPath(trimmed),
				array: trimmed.startsWith('[['),
				start: index,
				end: lines.length,
			});
			continue;
		}
		let i = 0;
		while (i < line.length) {
			if (multiline !== null) {
				// Only basic (double-quoted) strings have escapes.
				if (multiline === '"""' && line[i] === '\\') {
					i += 2;
				} else if (line.startsWith(multiline, i)) {
					// Up to two more quotes may belong to the closing delimiter.
					i += 3;
					while (line[i] === multiline[0]) i += 1;
					multiline = null;
				} else {
					i += 1;
				}
				continue;
			}
			const opening = line.slice(i, i + 3);
			if (opening === '"""' || opening === "'''") {
				multiline = opening;
				i += 3;
				continue;
			}
			// Strings and comments are skipped whole so their brackets do not count.
			const skipped = /^(?:"(?:\\.|[^"\\])*"|'[^']*'|#.*)/.exec(line.slice(i));
			if (skipped) {
				i += skipped[0].length;
				continue;
			}
			if (line[i] === '[' || line[i] === '{') depth += 1;
			if (line[i] === ']' || line[i] === '}') depth = Math.max(0, depth - 1);
			i += 1;
		}
	}

	for (const [i, table] of tables.entries()) {
		let end = tables[i + 1]?.start ?? lines.length;
		while (end > table.start + 1 && topLevel[end - 1]) {
			const trimmed = (lines[end - 1] ?? '').trim();
			if (trimmed !== '' && !trimmed.startsWith('#')) break;
			end -= 1;
		}
		table.end = end;
	}
	return tables;
}

function isTerminayPath(path: string[]): boolean {
	return path[0] === 'mcp_servers' && path[1] === 'terminay';
}

/** True for the `[mcp_servers.terminay]` table itself. */
function isEntry(table: Table): boolean {
	return !table.array && table.path.length === 2 && isTerminayPath(table.path);
}

/** True for any `[mcp_servers.terminay.*]` table. */
function isSubTable(table: Table): boolean {
	return table.path.length > 2 && isTerminayPath(table.path);
}

/** True when the content contains a `[mcp_servers.terminay]` table header. */
export function hasCodexBlock(content: string): boolean {
	return findTables(content.split('\n')).some(isEntry);
}

/**
 * Every Terminay table without separator lines, its header in canonical
 * spelling so that quoting, spacing or a comment does not make an otherwise
 * identical entry look changed. Throws when the registration cannot be read.
 * A file whose only fault is defining the table more than once is still read,
 * because replacing or removing the entry repairs it.
 */
export function readCodexEntries(content: string): string[] {
	const lines = content.split('\n');
	const blocks = findTables(lines)
		.filter(isEntry)
		.map(({ start, end }) =>
			[HEADER, ...lines.slice(start + 1, end)]
				.map((line) => line.replace(/\r$/, ''))
				.join('\n'),
		);
	if (blocks.length > 1) {
		// Throws if something else is wrong with the file too.
		removeCodexBlock(content);
		return blocks;
	}
	assertToml(content);
	if (definesOutsideTables(content)) {
		throw new Error(
			`mcp_servers.terminay is defined without a ${HEADER} table; edit it by hand`,
		);
	}
	return blocks;
}

/** Where and why parsing failed, without the lines of the file it quotes. */
function parseFailure(cause: unknown): string {
	const { message, line, column } = cause as Error & {
		line?: number;
		column?: number;
	};
	return `line ${line}, column ${column}: ${message.split('\n')[0]}`;
}

/** Throw unless the file as it stands parses. */
function assertToml(content: string): void {
	try {
		parseToml(content);
	} catch (cause) {
		throw new Error(
			`The configuration file is not valid TOML (${parseFailure(cause)})`,
		);
	}
}

/** Throw rather than hand back a file the client could not load. */
function checkedResult(content: string): string {
	try {
		parseToml(content);
	} catch (cause) {
		throw new Error(
			`The configuration was not changed because the result would not be valid TOML (${parseFailure(cause)})`,
		);
	}
	return content;
}

/** Remove whole tables and the blank lines that followed them. */
function removeTables(lines: string[], tables: Table[]): string[] {
	const dropped = new Set<number>();
	for (const { start, end } of tables) {
		for (let i = start; i < end; i++) dropped.add(i);
		for (let i = end; i < lines.length && lines[i]?.trim() === ''; i++) {
			dropped.add(i);
		}
	}
	const kept = lines.filter((_, i) => !dropped.has(i));
	if (!dropped.has(lines.length - 1)) return kept;
	while (kept.length > 0 && kept.at(-1)?.trim() === '') kept.pop();
	return kept.length > 0 ? [...kept, ''] : [];
}

/**
 * Insert or replace the `[mcp_servers.terminay]` table in `content`, preserving
 * the rest of the file. An `env` sub-table is removed when `block` sets `env`,
 * since TOML allows only one definition of it. Throws if the result would not
 * parse.
 */
export function upsertCodexBlock(content: string, block: string): string {
	let lines = content.split('\n');
	if (/^env = /m.test(block)) {
		lines = removeTables(
			lines,
			findTables(lines).filter(
				(table) => isSubTable(table) && table.path[2] === 'env',
			),
		);
	}

	// Only one definition of the table may remain.
	lines = removeTables(lines, findTables(lines).filter(isEntry).slice(1));

	const found = findTables(lines).find(isEntry);
	if (found) {
		return checkedResult(
			[
				...lines.slice(0, found.start),
				...block.split('\n'),
				...lines.slice(found.end),
			].join('\n'),
		);
	}

	// Append, ensuring a blank line separates the new block from existing content.
	const trimmed = lines.join('\n').replace(/\n+$/, '');
	return checkedResult(
		trimmed === '' ? `${block}\n` : `${trimmed}\n\n${block}\n`,
	);
}

/**
 * True when something other than a table header defines the server: inline or
 * dotted keys, or an array of tables. False when the file does not parse.
 */
function definesOutsideTables(content: string): boolean {
	const lines = content.split('\n');
	const tables = findTables(lines);
	if (tables.some(isEntry)) return false;
	try {
		const rest = removeTables(lines, tables.filter(isSubTable)).join('\n');
		const servers = parseToml(rest).mcp_servers as
			| Record<string, unknown>
			| undefined;
		return servers?.terminay !== undefined;
	} catch {
		return false;
	}
}

/**
 * Remove `[mcp_servers.terminay]` and all its sub-tables from `content`,
 * preserving the rest of the file. Returns `content` unchanged when there is
 * nothing to remove. Throws if the result would not parse.
 */
export function removeCodexBlock(content: string): string {
	const lines = content.split('\n');
	const tables = findTables(lines);
	const owned = tables.filter((table) => isEntry(table) || isSubTable(table));
	if (owned.length === 0 || definesOutsideTables(content)) {
		return content;
	}
	return checkedResult(removeTables(lines, owned).join('\n'));
}
