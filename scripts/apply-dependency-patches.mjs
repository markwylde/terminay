import { lstat, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Applies patches/<name>@<version>.patch to every installed copy of that exact
// package version (ADR-0185). npm's own patchedDependencies would rewrite the
// lockfile as lockfileVersion 4, which Dependabot does not read, so the patches
// are applied here, from the root postinstall. Hunks apply with exact context
// and no fuzz, a patch that matches no installed copy fails the install, and a
// file already in its patched form is left alone.

export class DependencyPatchError extends Error {
	constructor(message) {
		super(message);
		this.name = 'DependencyPatchError';
	}
}

/** Split `@scope/name@1.2.3` or `name@1.2.3` into its name and version. */
export function patchTarget(relativePath) {
	const posix = relativePath.split(sep).join('/');
	const match = /^((?:@[^/@]+\/)?[^/@]+)@([^/@]+)\.patch$/u.exec(posix);
	if (match === null) {
		throw new DependencyPatchError(
			`patch file must be named <name>@<version>.patch: ${posix}`,
		);
	}
	return { name: match[1], version: match[2] };
}

function safeRelativePath(path, patchName) {
	const cleaned = path.replace(/^[ab]\//u, '').replace(/\t.*$/u, '').trim();
	const normalized = normalize(cleaned);
	if (
		cleaned.length === 0 ||
		isAbsolute(cleaned) ||
		normalized.split(/[\\/]/u).includes('..')
	) {
		throw new DependencyPatchError(
			`${patchName} names a file outside its package: ${cleaned}`,
		);
	}
	return normalized;
}

/** Parse a unified diff into files and hunks. */
export function parsePatch(text, patchName = 'patch') {
	const lines = text.split('\n');
	const files = [];
	let file;
	let hunk;
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index];
		if (line.startsWith('--- ') && lines[index + 1]?.startsWith('+++ ')) {
			const target = lines[index + 1].slice(4);
			if (/^\/dev\/null\b/u.test(target) || /^\/dev\/null\b/u.test(line.slice(4))) {
				throw new DependencyPatchError(
					`${patchName} adds or removes a file; only edits are supported`,
				);
			}
			file = { path: safeRelativePath(target, patchName), hunks: [] };
			files.push(file);
			hunk = undefined;
			index += 1;
			continue;
		}
		const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(line);
		if (header !== null) {
			if (file === undefined) {
				throw new DependencyPatchError(`${patchName} has a hunk before a file header`);
			}
			hunk = {
				oldStart: Number(header[1]),
				oldCount: header[2] === undefined ? 1 : Number(header[2]),
				newStart: Number(header[3]),
				newCount: header[4] === undefined ? 1 : Number(header[4]),
				before: [],
				after: [],
			};
			file.hunks.push(hunk);
			continue;
		}
		if (hunk === undefined) continue;
		if (line.startsWith('\\')) continue;
		const op = line[0];
		const body = line.slice(1);
		if (op === ' ') {
			hunk.before.push(body);
			hunk.after.push(body);
		} else if (op === '-') {
			hunk.before.push(body);
		} else if (op === '+') {
			hunk.after.push(body);
		} else if (line === '' && hunk.before.length < hunk.oldCount) {
			// Some writers drop the space of an empty context line.
			hunk.before.push('');
			hunk.after.push('');
		}
	}
	for (const { path, hunks } of files) {
		if (hunks.length === 0) {
			throw new DependencyPatchError(`${patchName} has no hunks for ${path}`);
		}
		for (const h of hunks) {
			if (h.before.length !== h.oldCount || h.after.length !== h.newCount) {
				throw new DependencyPatchError(
					`${patchName} has a malformed hunk for ${path} at line ${h.oldStart}`,
				);
			}
		}
	}
	if (files.length === 0) {
		throw new DependencyPatchError(`${patchName} changes no files`);
	}
	return files;
}

function positionsOf(lines, needle) {
	const found = [];
	if (needle.length === 0) return found;
	for (let start = 0; start + needle.length <= lines.length; start += 1) {
		let match = true;
		for (let offset = 0; offset < needle.length; offset += 1) {
			if (lines[start + offset] !== needle[offset]) {
				match = false;
				break;
			}
		}
		if (match) found.push(start);
	}
	return found;
}

function nearest(positions, expected) {
	return positions.reduce((best, position) =>
		Math.abs(position - expected) < Math.abs(best - expected) ? position : best,
	);
}

/**
 * Replace each hunk's `from` lines with its `to` lines, each at the match
 * nearest the hunk's own line. Returns undefined when a hunk has no match.
 */
function replaceHunks(lines, hunks, from, to, label) {
	const located = [];
	for (const hunk of hunks) {
		const positions = positionsOf(lines, hunk[from]);
		if (positions.length === 0) return undefined;
		const expected = from === 'before' ? hunk.oldStart : hunk.newStart;
		located.push({ at: nearest(positions, expected - 1), hunk });
	}
	located.sort((a, b) => b.at - a.at);
	for (let index = 1; index < located.length; index += 1) {
		if (located[index].at + located[index].hunk[from].length > located[index - 1].at) {
			throw new DependencyPatchError(`${label} has overlapping hunks`);
		}
	}
	const result = [...lines];
	for (const { at, hunk } of located) result.splice(at, hunk[from].length, ...hunk[to]);
	return result;
}

/**
 * Apply a file's hunks to its text. Returns the new text, or `undefined` when
 * the file is already exactly in its patched form. Throws when it is in
 * neither form.
 */
export function applyHunks(text, hunks, label) {
	const lines = text.split('\n');
	// Patched already: undoing the patch and redoing it gives this exact text.
	const original = replaceHunks(lines, hunks, 'after', 'before', label);
	if (original !== undefined) {
		const redone = replaceHunks(original, hunks, 'before', 'after', label);
		if (redone !== undefined && redone.join('\n') === text) return undefined;
	}
	const patched = replaceHunks(lines, hunks, 'before', 'after', label);
	if (patched === undefined) {
		const missing = hunks.find((hunk) => positionsOf(lines, hunk.before).length === 0);
		throw new DependencyPatchError(
			`${label}: hunk at line ${missing.oldStart} does not match the installed file`,
		);
	}
	return patched.join('\n');
}

async function listPatchFiles(directory, prefix = '') {
	const entries = await readdir(join(directory, prefix), { withFileTypes: true }).catch(
		(error) => {
			// An install without the patches would leave dependents unpatched.
			if (error?.code === 'ENOENT' && prefix === '') {
				throw new DependencyPatchError(`no patches directory at ${directory}`);
			}
			throw error;
		},
	);
	const files = [];
	for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
		const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
		if (entry.isDirectory()) files.push(...(await listPatchFiles(directory, path)));
		else if (entry.isFile() && entry.name.endsWith('.patch')) files.push(path);
		else throw new DependencyPatchError(`unexpected entry in patches: ${path}`);
	}
	return files;
}

/** Every installed copy of `name@version`, from the v3 lockfile's packages map. */
export function installedCopies(lockfile, name, version) {
	const copies = [];
	for (const [key, entry] of Object.entries(lockfile.packages ?? {})) {
		if (!key.startsWith('node_modules/') && !key.includes('/node_modules/')) continue;
		if (entry.link === true) continue;
		const installedAs = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
		if ((entry.name ?? installedAs) === name && entry.version === version) copies.push(key);
	}
	return copies.sort();
}

/** The file must be a regular file whose real directory is inside the package. */
async function regularFileInside(path, packageDirectory, label) {
	const realPackage = await realpath(packageDirectory);
	const realParent = await realpath(dirname(path)).catch((error) => {
		if (error?.code === 'ENOENT') return undefined;
		throw error;
	});
	const inside = realParent === undefined ? '..' : relative(realPackage, realParent);
	if (inside.startsWith('..') || isAbsolute(inside)) {
		throw new DependencyPatchError(`${label} is not inside its package`);
	}
	await regularFile(path, label);
}

async function regularFile(path, label) {
	const details = await lstat(path).catch((error) => {
		if (error?.code === 'ENOENT') return undefined;
		throw error;
	});
	if (details === undefined || !details.isFile()) {
		throw new DependencyPatchError(`${label} is not a regular file`);
	}
}

/**
 * Apply every patch under `patchesDirectory` to the install at `root`.
 * Returns one report per patch and installed copy.
 */
export async function applyDependencyPatches({
	root = process.cwd(),
	patchesDirectory = join(root, 'patches'),
} = {}) {
	const lockfile = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
	const reports = [];
	for (const patchPath of await listPatchFiles(patchesDirectory)) {
		const { name, version } = patchTarget(patchPath);
		const label = `${name}@${version}`;
		const files = parsePatch(await readFile(join(patchesDirectory, patchPath), 'utf8'), patchPath);
		const copies = [];
		for (const key of installedCopies(lockfile, name, version)) {
			const directory = resolve(root, key);
			const manifest = await readFile(join(directory, 'package.json'), 'utf8').catch(
				(error) => {
					if (error?.code === 'ENOENT') return undefined;
					throw error;
				},
			);
			// An optional dependency for another platform is in the lockfile only.
			if (manifest === undefined) continue;
			const installed = JSON.parse(manifest);
			if (installed.name !== name || installed.version !== version) {
				throw new DependencyPatchError(
					`${key} holds ${installed.name}@${installed.version}, not ${label}`,
				);
			}
			copies.push({ key, directory });
		}
		if (copies.length === 0) {
			throw new DependencyPatchError(
				`${patchPath} matches no installed package; update or remove the patch`,
			);
		}
		for (const { key, directory } of copies) {
			const changed = [];
			const results = [];
			for (const file of files) {
				const target = resolve(directory, file.path);
				const inside = relative(directory, target);
				if (inside.startsWith('..') || isAbsolute(inside)) {
					throw new DependencyPatchError(`${patchPath} names a file outside ${key}`);
				}
				await regularFileInside(target, directory, `${key}/${file.path}`);
				const next = applyHunks(await readFile(target, 'utf8'), file.hunks, `${key}/${file.path}`);
				results.push({ target, next });
				if (next !== undefined) changed.push(file.path);
			}
			// Check every file before writing any, so a failure leaves a copy untouched.
			for (const { target, next } of results) {
				if (next !== undefined) await writeFile(target, next);
			}
			reports.push({ patch: patchPath, copy: key, changed, files: files.length });
		}
	}
	return reports;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	try {
		const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
		for (const report of await applyDependencyPatches({ root })) {
			const state =
				report.changed.length === 0
					? 'already patched'
					: `patched ${report.changed.length}/${report.files} files`;
			console.log(`dependency patch ${report.patch}: ${report.copy} ${state}`);
		}
	} catch (error) {
		console.error(`dependency patches failed: ${error.message}`);
		process.exitCode = 1;
	}
}
