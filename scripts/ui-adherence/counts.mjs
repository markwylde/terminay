#!/usr/bin/env node
/**
 * Counts the things the UI rules forbid in product source and compares each
 * count with the recorded one. A count may fall, never rise.
 *
 *   node scripts/ui-adherence/counts.mjs            compare
 *   node scripts/ui-adherence/counts.mjs --update   record the present counts
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHECKS = [
	{
		id: 'native-select',
		rule: 28,
		files: /\.tsx$/,
		pattern: /<select\b/g,
		use: '`Choice` from @terminay/design-system',
	},
	{
		id: 'browser-dialog',
		rule: 31,
		files: /\.tsx?$/,
		// `window.confirm(…)`, or a bare `confirm('…')` asked with words of its own.
		pattern: /\bwindow\.(?:confirm|alert|prompt)\(|(?<![.\w])(?:confirm|alert|prompt)\(\s*['"`]/g,
		use: '`useConfirm` or `useToast` from @terminay/design-system',
	},
	{
		id: 'raw-colour',
		rule: 39,
		files: /\.css$/,
		pattern: /#[0-9a-fA-F]{3,8}\b|\brgba?\(\s*\d/g,
		use: 'a `--tds-*` colour token',
	},
	{
		id: 'window-breakpoint',
		rule: 26,
		files: /\.css$/,
		// `(width <= 599px)`, `(400px < width)` and `(min-width: 600px)` alike.
		pattern: /@media[^{]*(?<![\w-])(?:min-width\s*:|width\s*[<>=:]|[<>=]\s*width\b)/g,
		use: 'a container query on the `Page`',
	},
	{
		id: 'raw-layer',
		rule: 30,
		files: /\.css$/,
		pattern: /z-index:\s*-?\d/g,
		use: 'the `DesignRoot` layer',
	},
];

const ROOTS = ['src'];
const SKIPPED = /(?:\.test\.|\.spec\.|\/__fixtures__\/|\/vendor\/)/;

function* walk(directory) {
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== 'node_modules' && entry.name !== 'dist') yield* walk(path);
		} else yield path;
	}
}

/** Comments are prose about the code, so what they mention is not counted. */
function withoutComments(text) {
	return text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

export function count(root) {
	const totals = Object.fromEntries(CHECKS.map((check) => [check.id, 0]));
	const places = Object.fromEntries(CHECKS.map((check) => [check.id, {}]));
	for (const base of ROOTS) {
		for (const path of walk(join(root, base))) {
			const name = relative(root, path).split('\\').join('/');
			if (SKIPPED.test(name)) continue;
			const checks = CHECKS.filter((check) => check.files.test(name));
			if (checks.length === 0) continue;
			const text = withoutComments(readFileSync(path, 'utf8'));
			for (const check of checks) {
				const found = text.match(check.pattern)?.length ?? 0;
				if (found === 0) continue;
				totals[check.id] += found;
				places[check.id][name] = found;
			}
		}
	}
	return { totals, places };
}

/** What to say about each count: `[problems, notes]`. */
export function compare(recorded, totals) {
	const problems = [];
	for (const check of CHECKS) {
		const before = recorded[check.id];
		const now = totals[check.id];
		if (before === undefined) problems.push(`${check.id} has no recorded count. Run with --update.`);
		else if (now > before)
			problems.push(`${check.id} rose from ${before} to ${now} (rule ${check.rule}). Use ${check.use}.`);
		else if (now < before)
			problems.push(`${check.id} fell from ${before} to ${now}. Record it: npm run check:ui -- --update`);
	}
	return problems;
}

const here = fileURLToPath(new URL('.', import.meta.url));
const recordedPath = join(here, 'counts.json');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = join(here, '..', '..');
	const { totals, places } = count(root);
	if (process.argv.includes('--update')) {
		writeFileSync(recordedPath, `${JSON.stringify(totals, null, '\t')}\n`);
		console.log('Recorded', totals);
	} else {
		const problems = compare(JSON.parse(readFileSync(recordedPath, 'utf8')), totals);
		if (process.argv.includes('--where')) {
			for (const check of CHECKS) {
				console.log(`\n${check.id} (${totals[check.id]})`);
				for (const [file, found] of Object.entries(places[check.id]).sort((a, b) => b[1] - a[1])) console.log(`  ${found}\t${file}`);
			}
		}
		for (const problem of problems) console.error(`✖ ${problem}`);
		if (problems.length > 0) process.exit(1);
		console.log('UI counts OK', totals);
	}
}
