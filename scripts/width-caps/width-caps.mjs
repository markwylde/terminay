#!/usr/bin/env node
/**
 * Fails when source caps a width. Content fills its pane (rule 20, ADR-0225).
 *
 *   node scripts/width-caps/width-caps.mjs
 *
 * It needs no install and no build.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILES = /\.(?:css|html|[cm]?[jt]sx?)$/;
/** The app, its hosts, the shared packages, and the scripts and tests around them. */
const ROOTS = ['src', 'packages', 'apps', 'electron', 'extensions', 'e2e', 'scripts', 'public'];
const SKIPPED_DIRECTORY = /^(?:node_modules|dist|vendor|\..*)$/;
/** This check and its test spell out the caps they look for. */
const SKIPPED_FILE = /^width-caps(?:\.test)?\.mjs$/;

/** A length, or a variable that may hold one. A percentage alone caps nothing. */
const LENGTH = /\d(?:px|rem|em|ch|ex|[dsl]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max)|pt|cm|mm|in)\b|\bvar\(/;

/** The text inside a bracket, whatever brackets it holds. */
function insideAt(text, open) {
	const [start, end] = text[open] === '{' ? '{}' : '()';
	let depth = 0;
	for (let index = open; index < text.length; index += 1) {
		if (text[index] === start) depth += 1;
		else if (text[index] === end) {
			depth -= 1;
			if (depth === 0) return text.slice(open + 1, index);
		}
	}
	return text.slice(open + 1);
}

/** Comments are prose about the code, so what they mention is not a cap. */
function withoutComments(text) {
	return text
		.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '))
		.replace(/(^|[^:'"`(])\/\/.*$/gm, '$1');
}

/** Every cap in one file's text, as `{ line, found }`. */
export function widthCaps(source) {
	const text = withoutComments(source);
	const caps = [];
	const add = (index, found) => {
		const end = index + found.length;
		// One cap can match two patterns; it is one cap.
		if (caps.some((cap) => index < cap.end && cap.index < end)) return;
		caps.push({ index, end, line: text.slice(0, index).split('\n').length, found: found.trim().replace(/\s+/g, ' ') });
	};

	// `max-width: …` in a rule, an inline style or a query. A query is written
	// as a range, `(width <= 599px)`, so the property has no honest use left.
	for (const match of text.matchAll(/(?<![\w-])max-(?:width|inline-size)\s*:[^;{})]*/g)) add(match.index, match[0]);
	// The same property from script: `style={{ maxWidth: … }}`, `style.maxWidth = …`.
	for (const match of text.matchAll(/\bstyle\s*(?:=\s*\{\s*\{|:\s*\{)|\bCSSProperties\b[^={;\n]*=\s*\{/g)) {
		const open = match.index + match[0].length - 1;
		for (const cap of insideAt(text, open).matchAll(/\bmax(?:Width|InlineSize)\b[^,}\n]*/g)) add(open + 1 + cap.index, cap[0]);
	}
	for (const match of text.matchAll(/\.style\.max(?:Width|InlineSize)\b|setProperty\(\s*['"]max-(?:width|inline-size)/g)) add(match.index, match[0]);
	// A style object kept apart from its element; a number of protocol pixels is not a string.
	for (const match of text.matchAll(/\bmax(?:Width|InlineSize)\s*:\s*['"`][^,}\n]*/g)) add(match.index, match[0]);
	// Utility classes.
	for (const match of text.matchAll(/(?<![\w-])max-w-[\w[]/g)) add(match.index, match[0]);
	// `width: min(640px, 100%)` and its kin: the cap under another name.
	// A variable a width reads is a width too.
	const names = ['width', 'inline-size', 'inlineSize', 'flex-basis', 'flexBasis'];
	for (const match of text.matchAll(/(?<![\w-])(?:width|inline-size|flex-basis|flex)\s*:[^;{}]*?\bvar\(\s*(--[\w-]+)/g)) names.push(match[1]);
	const sized = new RegExp(`(?<![\\w-])(?:(?:${[...new Set(names)].join('|')})\\s*:\\s*['"\`]?|flex\\s*:\\s*['"\`]?[\\d.]+\\s+[\\d.]+\\s+)(?:calc\\(\\s*)?(?:min|clamp|fit-content)\\(`, 'g');
	for (const match of text.matchAll(sized)) {
		const inside = insideAt(text, match.index + match[0].length - 1);
		if (LENGTH.test(inside)) add(match.index, `${match[0]}${inside})`);
	}
	return caps.sort((a, b) => a.index - b.index);
}

function* walk(directory) {
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) {
			if (!SKIPPED_DIRECTORY.test(entry.name)) yield* walk(path);
		} else if (FILES.test(entry.name) && !SKIPPED_FILE.test(entry.name)) yield path;
	}
}

export function scannedFiles(root) {
	const pages = readdirSync(root).filter((name) => name.endsWith('.html'));
	const sources = ROOTS.flatMap((base) => [...walk(join(root, base))]);
	return [...pages, ...sources.map((path) => relative(root, path).split('\\').join('/'))].sort();
}

export function scan(root) {
	const problems = [];
	for (const path of scannedFiles(root)) {
		const text = readFileSync(join(root, path), 'utf8');
		for (const cap of widthCaps(text)) problems.push(`${path}:${cap.line}  ${cap.found}`);
	}
	return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const problems = scan(fileURLToPath(new URL('../..', import.meta.url)));
	if (problems.length > 0) {
		console.error(problems.join('\n'));
		console.error(`\n✖ ${problems.length} width caps. Nothing caps a width: content fills its pane (rule 20).`);
		process.exit(1);
	}
	console.log('No width caps.');
}
