/**
 * Compiles a bot message's MDX (ADR-0229). It runs in `messageMdxWorker.ts`,
 * because MDX takes quadratic time on some short input, and it never runs what
 * it compiles.
 */

import { Script } from 'node:vm';
import { compile } from '@mdx-js/mdx';
import { BOT_MESSAGE_MDX_REACT } from '@terminay/protocol';

/** The most compiled code one message may have. */
const CODE_BYTES = 512 * 1024;

/** Why some MDX is refused, in words for the bot that wrote it. */
export class MdxRefusal extends Error {}

/**
 * Bots write `<style>` as in HTML, where MDX would read each `{` as
 * JavaScript. Its contents become one string, on the same lines, so an error
 * further down still names the right one. Code, fenced or inline, is left
 * alone, and so is an element that closes itself.
 */
export function styleAsText(source: string): string {
	return source.replace(
		/^[ \t>*+\-\d.)]*(`{3,}|~{3,})[^\n]*\n(?:[\s\S]*?^[ \t>]*\1[`~]*[ \t]*$|[\s\S]*)|(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\2(?!`)|<style(?:\s[^>]*)?\/>|(<style(?:\s[^>]*)?>)([\s\S]*?)(<\/style\s*>)/gimu,
		(whole, _fence, _ticks, open?: string, css = '', close = '') =>
			open === undefined || css.trim() === '' || css.trimStart().startsWith('{')
				? whole
				: `${open}{\`${css.replace(/[\\`]|\$(?=\{)/gu, '\\$&')}\`}${close}`,
	);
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
						// A name may be a string: import { 'use-state' as s }.
						property: { type: 'Literal', value: name },
						computed: true,
						optional: false,
					},
		);
	});
}

/** Every object under `value`, itself included. */
function* within(value: unknown): Generator<Node> {
	if (Array.isArray(value)) {
		for (const each of value) yield* within(each);
	} else if (typeof value === 'object' && value !== null) {
		yield value as Node;
		for (const each of Object.values(value)) yield* within(each);
	}
}

/** The names a pattern binds: `a`, `{ a, b: c = 1 }`, `[a, ...b]`. */
function* bound(pattern: Node | null | undefined): Generator<string> {
	if (!pattern) return;
	if (pattern.type === 'Identifier') yield pattern.name as string;
	else if (pattern.type === 'ObjectPattern')
		for (const each of pattern.properties as Node[])
			yield* bound((each.value ?? each.argument) as Node);
	else if (pattern.type === 'ArrayPattern')
		for (const each of pattern.elements as (Node | null)[]) yield* bound(each);
	else if (pattern.type === 'AssignmentPattern')
		yield* bound(pattern.left as Node);
	else if (pattern.type === 'RestElement')
		yield* bound(pattern.argument as Node);
}

/** The name a component is looked up by: `Card` of `Card.Title`; none for an HTML element. */
function component(name: unknown): string | undefined {
	if (typeof name === 'string') {
		const [first, member] = name.split('.');
		return member !== undefined || !/^[a-z]|[-:]/u.test(name)
			? first
			: undefined;
	}
	const node = name as Node;
	if (node.type === 'JSXIdentifier') return component(node.name);
	if (node.type !== 'JSXMemberExpression') return undefined;
	let object = node.object as Node;
	while (object.type === 'JSXMemberExpression') object = object.object as Node;
	return object.name as string;
}

const at = (node: Node): string => {
	const line = (
		(node.loc ?? node.position) as { start?: { line?: number } } | undefined
	)?.start?.line;
	return line === undefined ? '' : ` at line ${line}`;
};

/**
 * Refuses what the frame could not run: a module that is loaded, and a
 * component that nothing in the message defines. A name counts as defined
 * wherever it is bound, so that nothing valid is refused.
 */
function onlyWhatRuns(tree: unknown): void {
	const defined = new Set(['props', 'this']);
	const used = new Map<string, Node>();
	for (const node of within(tree)) {
		switch (node.type) {
			case 'ImportExpression':
			case 'MetaProperty':
				if (
					node.type === 'ImportExpression' ||
					(node.meta as Node).name === 'import'
				)
					throw new MdxRefusal(
						`mdx cannot use import() or import.meta${at(node)}`,
					);
				break;
			case 'VariableDeclarator':
			case 'ClassDeclaration':
			case 'ClassExpression':
				for (const name of bound(node.id as Node)) defined.add(name);
				break;
			case 'FunctionDeclaration':
			case 'FunctionExpression':
			case 'ArrowFunctionExpression':
				for (const each of [node.id, ...(node.params as Node[])])
					for (const name of bound(each as Node)) defined.add(name);
				break;
			case 'CatchClause':
				for (const name of bound(node.param as Node)) defined.add(name);
				break;
			case 'JSXOpeningElement':
			case 'mdxJsxFlowElement':
			case 'mdxJsxTextElement': {
				const name = node.name ? component(node.name) : undefined;
				if (name !== undefined && !used.has(name)) used.set(name, node);
			}
		}
	}
	for (const [name, node] of used)
		if (!defined.has(name))
			throw new MdxRefusal(
				`mdx uses <${name}>${at(node)}, which it does not define; write it with export const ${name} = …`,
			);
}

/** Rewrites imports of `react`, before MDX lowers them, and checks the rest. */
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
					throw new MdxRefusal(
						`mdx cannot re-export from "${source}"; only react can be imported`,
					);
				if (source !== 'react')
					throw new MdxRefusal(
						`mdx cannot import "${source}"; only react can be imported`,
					);
				return fromReact(statement);
			});
		}
		onlyWhatRuns(tree);
	};
}

function refusal(error: unknown): MdxRefusal {
	if (error instanceof MdxRefusal) return error;
	const { reason, message, line, column } = error as {
		reason?: unknown;
		message?: unknown;
		line?: unknown;
		column?: unknown;
	};
	const why = String(reason ?? message ?? 'unknown error').slice(0, 500);
	// A message about an unclosed tag carries its own position.
	const place =
		typeof line === 'number'
			? ` at line ${line}${typeof column === 'number' ? `, column ${column}` : ''}`
			: '';
	return new MdxRefusal(`mdx does not compile${place}: ${why}`);
}

/** The body of an async function that takes the JSX runtime and returns the content. */
export async function compileMessageMdx(source: string): Promise<string> {
	try {
		const code = String(
			await compile(styleAsText(source), {
				outputFormat: 'function-body',
				remarkPlugins: [onlyReact],
			}),
		);
		// Parsed only, never run: some code is valid in a module and not here.
		new Script(`(async function(){${code}\n})`);
		if (Buffer.byteLength(code) > CODE_BYTES)
			throw new MdxRefusal(`mdx compiles to over ${CODE_BYTES} bytes`);
		return code;
	} catch (error) {
		throw refusal(error);
	}
}
