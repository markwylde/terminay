#!/usr/bin/env node
// Checks that every main-specification requirement names the tests that
// verify it, or is a listed gap, and that the gap list only shrinks.
//
// A test file declares a requirement it verifies with a comment:
//
//   // @covers terminay-bots: Bot creation
//
// naming the capability (its directory under openspec/specs) and the
// requirement as its `### Requirement:` heading reads. Requirements that no
// test declares are listed under their capability in
// openspec/coverage-gaps.json.
//
// Usage:
//   node scripts/spec-coverage.mjs                 check, print counts
//   node scripts/spec-coverage.mjs --write-gaps    rewrite the gap list to match
//   node scripts/spec-coverage.mjs --uncovered CAP print CAP's uncovered requirements
//
// It reads only repository files and needs no install or build.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

export const TEST_ROOTS = ['e2e', 'scripts', 'src', 'electron', 'packages', 'apps', 'extensions'];
const SKIP = new Set(['node_modules', 'dist', 'dist-electron', 'dist-web', 'release', '.git', '.turbo', 'test-results', 'coverage', 'build']);
const TEST_FILE = /(?:\.(?:test|spec)\.[cm]?[jt]sx?|\.e2e\.[cm]?[jt]sx?)$/u;
// A declaration is a comment line of its own: `// @covers ...`, `/* @covers ... */`
// or ` * @covers ...` inside a block comment.
const TAG = /^[ \t]*(?:\/\/+|\/?\*+)[ \t]*@covers[ \t]+([a-z0-9][a-z0-9-]*)[ \t]*:[ \t]*(.+?)[ \t]*(?:\*\/[ \t]*)?$/gmu;

/** capability -> requirement titles, from openspec/specs/<capability>/spec.md. */
export function readRequirements(root) {
	const specs = join(root, 'openspec', 'specs');
	const requirements = new Map();
	for (const capability of readdirSync(specs).sort()) {
		const file = join(specs, capability, 'spec.md');
		if (!existsSync(file)) continue;
		const titles = [];
		for (const match of readFileSync(file, 'utf8').matchAll(/^### Requirement:\s*(.+?)\s*$/gmu)) titles.push(match[1]);
		requirements.set(capability, titles);
	}
	return requirements;
}

function* walk(dir) {
	let entries;
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch {
		return;
	}
	for (const entry of entries) {
		if (SKIP.has(entry.name)) continue;
		const path = join(dir, entry.name);
		if (entry.isDirectory()) yield* walk(path);
		else if (entry.isFile() && TEST_FILE.test(entry.name)) yield path;
	}
}

/** Every `@covers` declaration in the repository's test files. */
export function readDeclarations(root, roots = TEST_ROOTS) {
	const declarations = [];
	for (const top of roots) {
		for (const file of walk(join(root, top))) {
			const text = readFileSync(file, 'utf8');
			if (!text.includes('@covers')) continue;
			for (const match of text.matchAll(TAG)) {
				const line = text.slice(0, match.index).split('\n').length;
				declarations.push({ file: relative(root, file), line, capability: match[1], requirement: match[2] });
			}
		}
	}
	return declarations;
}

export function readGaps(root) {
	const file = join(root, 'openspec', 'coverage-gaps.json');
	if (!existsSync(file)) return {};
	return JSON.parse(readFileSync(file, 'utf8'));
}

/** Compares declarations and the gap list with the specifications. */
export function checkCoverage({ requirements, declarations, gaps }) {
	const errors = [];
	const covered = new Map([...requirements.keys()].map((capability) => [capability, new Set()]));
	for (const declaration of declarations) {
		const titles = requirements.get(declaration.capability);
		const where = `${declaration.file}:${declaration.line}`;
		if (!titles) errors.push(`${where}: @covers names unknown capability "${declaration.capability}"`);
		else if (!titles.includes(declaration.requirement))
			errors.push(`${where}: @covers names unknown requirement "${declaration.capability}: ${declaration.requirement}"`);
		else covered.get(declaration.capability).add(declaration.requirement);
	}
	for (const [capability, listed] of Object.entries(gaps)) {
		const titles = requirements.get(capability);
		if (!titles) {
			errors.push(`coverage-gaps.json lists unknown capability "${capability}"`);
			continue;
		}
		if (!Array.isArray(listed)) {
			errors.push(`coverage-gaps.json: "${capability}" must list requirement titles`);
			continue;
		}
		for (const title of listed) {
			if (!titles.includes(title)) errors.push(`coverage-gaps.json lists unknown requirement "${capability}: ${title}"`);
			else if (covered.get(capability).has(title))
				errors.push(`coverage-gaps.json lists "${capability}: ${title}", which a test now covers: remove it`);
		}
	}
	const summary = [];
	for (const [capability, titles] of requirements) {
		const listed = new Set(Array.isArray(gaps[capability]) ? gaps[capability] : []);
		const uncovered = titles.filter((title) => !covered.get(capability).has(title));
		for (const title of uncovered)
			if (!listed.has(title))
				errors.push(`"${capability}: ${title}" has no test that declares it and is not in coverage-gaps.json`);
		summary.push({ capability, total: titles.length, covered: titles.length - uncovered.length, uncovered });
	}
	return { errors, summary };
}

/**
 * Errors for a gap list that grew against `base`, the list on the branch a
 * pull request merges into. A capability may not list more gaps than it did:
 * a renamed requirement keeps its count, a new one brings its own test.
 */
export function growthErrors(gaps, base) {
	const errors = [];
	for (const [capability, listed] of Object.entries(gaps)) {
		if (!Array.isArray(listed)) continue;
		const before = Array.isArray(base?.[capability]) ? base[capability] : [];
		if (listed.length > before.length) {
			const added = listed.filter((title) => !before.includes(title));
			errors.push(
				`coverage-gaps.json lists ${listed.length} gaps for "${capability}", more than the base's ${before.length}: give ${added.map((title) => `"${title}"`).join(', ')} a test instead`,
			);
		}
	}
	return errors;
}

/** The gap list that matches the current declarations. */
export function gapsFor(summary) {
	const gaps = {};
	for (const { capability, uncovered } of summary) if (uncovered.length) gaps[capability] = uncovered;
	return gaps;
}

export function main(args, root = process.cwd(), out = process.stdout) {
	const requirements = readRequirements(root);
	const declarations = readDeclarations(root);
	const gaps = readGaps(root);
	const { errors, summary } = checkCoverage({ requirements, declarations, gaps });
	if (args[0] === '--base') {
		if (!args[1]) {
			out.write('usage: spec-coverage.mjs --base BASE_GAPS_JSON\n');
			return 1;
		}
		errors.push(...growthErrors(gaps, JSON.parse(readFileSync(args[1], 'utf8'))));
	}
	if (args[0] === '--write-gaps') {
		writeFileSync(join(root, 'openspec', 'coverage-gaps.json'), `${JSON.stringify(gapsFor(summary), null, '\t')}\n`);
		const rest = errors.filter((error) => error.includes('@covers'));
		for (const error of rest) out.write(`${error}\n`);
		return rest.length ? 1 : 0;
	}
	if (args[0] === '--uncovered') {
		const entry = summary.find((item) => item.capability === args[1]);
		for (const title of entry?.uncovered ?? []) out.write(`${title}\n`);
		return entry ? 0 : 1;
	}
	let total = 0;
	let done = 0;
	for (const { capability, total: count, covered } of summary) {
		total += count;
		done += covered;
		out.write(`${String(covered).padStart(4)} / ${String(count).padEnd(4)} ${capability}\n`);
	}
	out.write(`${done} of ${total} requirements name a test (${total ? Math.round((100 * done) / total) : 100}%).\n`);
	for (const error of errors) out.write(`error: ${error}\n`);
	return errors.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
