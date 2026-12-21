/**
 * A bot message's MDX (bot-live-messages, ADR-0229).
 *
 * The server checks and compiles it, and never runs it: a client runs the
 * compiled code in a sandboxed frame that has no network. Compiling here is
 * what lets a bot hear of a mistake when it posts, with its line.
 */

import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import { compile } from '@mdx-js/mdx';
import {
	BOT_MESSAGE_MDX_BYTES,
	BOT_MESSAGE_MDX_REACT,
} from '@terminay/protocol';
import { BotError } from './store.js';

/** The most compiled code one message may have. */
const CODE_BYTES = 512 * 1024;
const CACHED = 32;
/** All control characters but tab and line feed. */
const CONTROL = new RegExp('[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f]', 'u');

const refuse = (reason: string): BotError =>
	new BotError('validation', reason);

/** MDX as a bot may store it: its size and characters, not its meaning. */
export function messageMdx(value: unknown): string {
	if (typeof value !== 'string' || !value.trim())
		throw refuse('mdx must be MDX text that is not blank');
	if (CONTROL.test(value))
		throw refuse(
			'mdx may hold no control character other than a tab or line break',
		);
	if (Buffer.byteLength(value) > BOT_MESSAGE_MDX_BYTES)
		throw refuse(`mdx is over ${BOT_MESSAGE_MDX_BYTES} bytes`);
	return value;
}

/**
 * Bots write `<style>` as in HTML, where MDX would read each `{` as
 * JavaScript. Its contents become one string, on the same lines, so an error
 * further down still names the right one. Fenced code is left alone.
 */
export function styleAsText(source: string): string {
	return source
		.split(/(^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\2[ \t]*$)/mu)
		.filter((_, index) => index % 3 !== 2)
		.map((part, index) =>
			index % 2 === 1
				? part
				: part.replace(
						/(<style(?:\s[^>]*)?>)([\s\S]*?)(<\/style\s*>)/giu,
						(whole, open: string, css: string, close: string) =>
							css.trim() === '' || css.trimStart().startsWith('{')
								? whole
								: `${open}{\`${css.replace(/[\\`]|\$(?=\{)/gu, '\\$&')}\`}${close}`,
					),
		)
		.join('');
}

interface Node {
	type: string;
	[key: string]: unknown;
}
const identifier = (name: string): Node => ({ type: 'Identifier', name });

/** `import { useState as s } from 'react'` as a constant read from the frame's React. */
function fromReact(statement: Node): Node[] {
	const constant = (id: Node, init: Node): Node => ({
		type: 'VariableDeclaration',
		kind: 'const',
		declarations: [{ type: 'VariableDeclarator', id, init }],
	});
	const react = identifier(BOT_MESSAGE_MDX_REACT);
	return (statement.specifiers as Node[]).map((each) => {
		const local = each.local as Node;
		if (each.type !== 'ImportSpecifier') return constant(local, react);
		const imported = each.imported as Node;
		const name = String(imported.name ?? imported.value);
		return constant(
			local,
			name === 'default'
				? react
				: {
						type: 'MemberExpression',
						object: react,
						property: identifier(name),
						computed: false,
						optional: false,
					},
		);
	});
}

/** Rewrites imports of `react`, before MDX lowers them, and refuses the rest. */
function onlyReact() {
	return (tree: { children: Node[] }): void => {
		for (const node of tree.children) {
			if (node.type !== 'mdxjsEsm') continue;
			const program = (node.data as { estree?: { body: Node[] } } | undefined)
				?.estree;
			if (program === undefined) continue;
			program.body = program.body.flatMap((statement) => {
				const source = (statement.source as Node | null | undefined)?.value;
				if (source === undefined) return [statement];
				if (statement.type !== 'ImportDeclaration')
					throw refuse(
						`mdx cannot re-export from "${source}"; only react can be imported`,
					);
				if (source !== 'react')
					throw refuse(
						`mdx cannot import "${source}"; only react can be imported`,
					);
				return fromReact(statement);
			});
		}
	};
}

function compileError(error: unknown): BotError {
	if (error instanceof BotError) return error;
	const { reason, message, line, column } = error as {
		reason?: unknown;
		message?: unknown;
		line?: unknown;
		column?: unknown;
	};
	const why = String(reason ?? message ?? 'unknown error').slice(0, 500);
	// A message about an unclosed tag carries its own position.
	const at =
		typeof line === 'number'
			? ` at line ${line}${typeof column === 'number' ? `, column ${column}` : ''}`
			: '';
	return refuse(`mdx does not compile${at}: ${why}`);
}

/** The body of an async function that takes the JSX runtime and returns the content. */
export async function compileMessageMdx(source: string): Promise<string> {
	let code: string;
	try {
		code = String(
			await compile(styleAsText(source), {
				outputFormat: 'function-body',
				remarkPlugins: [onlyReact],
			}),
		);
	} catch (error) {
		throw compileError(error);
	}
	// MDX adds this only for code that loads a module or asks for its address.
	if (/\b_importMetaUrl\b/u.test(code))
		throw refuse('mdx cannot use import() or import.meta');
	const missing = /\b_missingMdxReference\("([^"]+)"/u.exec(code)?.[1];
	if (missing !== undefined)
		throw refuse(
			`mdx uses <${missing}>, which it does not define; write it with export const ${missing.split('.')[0]} = …`,
		);
	try {
		// Parsed only, never run: some code is valid in a module and not here.
		new Script(`(async function(){${code}\n})`);
	} catch (error) {
		throw compileError(error);
	}
	if (Buffer.byteLength(code) > CODE_BYTES)
		throw refuse(`mdx compiles to over ${CODE_BYTES} bytes`);
	return code;
}

/** Compiled content by its source, for the messages read most recently. */
export class MessageMdxCompiler {
	private readonly cache = new Map<string, string>();

	async compile(source: string): Promise<string> {
		const key = createHash('sha256').update(source).digest('hex');
		const code = this.cache.get(key) ?? (await compileMessageMdx(source));
		this.cache.delete(key);
		this.cache.set(key, code);
		if (this.cache.size > CACHED)
			this.cache.delete(this.cache.keys().next().value!);
		return code;
	}
}
