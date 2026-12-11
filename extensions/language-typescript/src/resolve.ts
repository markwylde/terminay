import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** Which TypeScript a session ended up using, and where it came from. */
export interface ResolvedTypeScript {
	source: 'project' | 'bundled';
	/** Absolute real path to `tsserver.js`. */
	tsserverPath: string;
	version: string;
	/** Bounded, safe text for the session, e.g. `project typescript 5.6.2`. */
	description: string;
}

export interface ResolveTypeScriptOptions {
	/**
	 * Whether this project may be served by its own TypeScript. Only a grant
	 * kept outside the project — see `isProjectTypeScriptAllowed` — may set it.
	 */
	allowProjectTypeScript?: boolean;
}

/** The opt-in file, in the extension's own configuration directory. */
export const PROJECT_TYPESCRIPT_OPT_IN_FILE = 'project-typescript.json';
const MAX_OPT_IN_BYTES = 64 * 1024;
const MAX_OPT_IN_PROJECTS = 256;
const MAX_PACKAGE_JSON_BYTES = 64 * 1024;
const MAX_VERSION_LENGTH = 64;
const IDENTIFIERS = '[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*';
const VERSION = new RegExp(
	`^(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)(?:-${IDENTIFIERS})?(?:\\+${IDENTIFIERS})?$`,
	'u',
);

/** The real, canonical path (canonical case on Windows and macOS), or nothing. */
function realPath(path: string): string | undefined {
	try {
		return realpathSync.native(path);
	} catch {
		return undefined;
	}
}

function regularFileSize(
	path: string,
	options: { singleLink?: boolean } = {},
): number | undefined {
	try {
		const stats = statSync(path);
		if (!stats.isFile()) return undefined;
		// A hard link is another name for the same file, possibly one a project
		// can write.
		if (options.singleLink === true && stats.nlink !== 1) return undefined;
		return stats.size;
	} catch {
		return undefined;
	}
}

function isInside(root: string, path: string): boolean {
	const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
	return path.startsWith(prefix);
}

/**
 * The checked TypeScript a real `tsserver.js` path belongs to: a regular file
 * named `tsserver.js` whose package's `package.json` is a regular, bounded file
 * with a valid, bounded version. That is the test `typescript-language-server`
 * applies before using a path, so a path that passes is never replaced by the
 * language server's own search of the project. `within`, when given, is a real
 * directory both files must be inside.
 */
function checkedTypeScript(
	tsserverPath: string | undefined,
	within?: string,
): { tsserverPath: string; version: string } | undefined {
	if (tsserverPath === undefined || basename(tsserverPath) !== 'tsserver.js')
		return undefined;
	if (within !== undefined && !isInside(within, tsserverPath)) return undefined;
	if (regularFileSize(tsserverPath) === undefined) return undefined;
	const packageJsonPath = realPath(
		join(dirname(dirname(tsserverPath)), 'package.json'),
	);
	if (packageJsonPath === undefined) return undefined;
	if (within !== undefined && !isInside(within, packageJsonPath))
		return undefined;
	const size = regularFileSize(packageJsonPath);
	if (size === undefined || size > MAX_PACKAGE_JSON_BYTES) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
	} catch {
		return undefined;
	}
	const version =
		typeof parsed === 'object' && parsed !== null
			? (parsed as { version?: unknown }).version
			: undefined;
	if (
		typeof version !== 'string' ||
		version.length > MAX_VERSION_LENGTH ||
		!VERSION.test(version)
	)
		return undefined;
	return { tsserverPath, version };
}

/**
 * The TypeScript bundled with this extension: its own production dependency,
 * resolved from this package's `node_modules`, never from the project or from
 * an ambient global install. It must pass the same checks as a project's, and
 * a launch fails rather than hand the language server a path it would discard
 * in favour of searching the project.
 */
export function bundledTypeScript(): ResolvedTypeScript {
	const packageJsonPath = require.resolve('typescript/package.json');
	const checked = checkedTypeScript(
		realPath(join(dirname(packageJsonPath), 'lib', 'tsserver.js')),
	);
	if (checked === undefined)
		throw new Error('the bundled TypeScript is missing or invalid');
	return {
		source: 'bundled',
		tsserverPath: checked.tsserverPath,
		version: checked.version,
		description: `bundled typescript ${checked.version}`,
	};
}

/**
 * Refuses a project whose real root contains this extension's install. The
 * bundled `tsserver` resolves `tsconfig` plugins from beside the bundled
 * TypeScript, and Node's resolution walks up through every ancestor's
 * `node_modules`, so in such a project it would reach the project's own
 * packages and run them.
 */
export function assertProjectOutsideExtension(projectRoot: string): void {
	if (!isAbsolute(projectRoot))
		throw new Error('projectRoot must be an absolute path');
	const root = realPath(projectRoot);
	// tsserver resolves plugins from `<tsserver.js>/../../..`: the
	// `node_modules` directory the bundled TypeScript is installed in.
	const install = dirname(dirname(dirname(bundledTypeScript().tsserverPath)));
	if (root !== undefined && (install === root || isInside(root, install)))
		throw new Error(
			'the project contains the TypeScript extension, so no language server is started for it',
		);
}

/**
 * The TypeScript a project is served by: the bundled one, unless the project
 * was opted in to its own. Then the project's `node_modules/typescript`, when
 * its real `tsserver.js` and `package.json` pass the checks above and lie
 * inside the project's real root; otherwise still the bundled one. Opening a
 * file must never by itself run code the project ships, so the presence of a
 * TypeScript in the project is not a grant.
 */
export function resolveTypeScript(
	projectRoot: string,
	options: ResolveTypeScriptOptions = {},
): ResolvedTypeScript {
	if (!isAbsolute(projectRoot))
		throw new Error('projectRoot must be an absolute path');
	if (options.allowProjectTypeScript !== true) return bundledTypeScript();
	const root = realPath(projectRoot);
	const checked =
		root === undefined
			? undefined
			: checkedTypeScript(
					realPath(
						join(
							projectRoot,
							'node_modules',
							'typescript',
							'lib',
							'tsserver.js',
						),
					),
					root,
				);
	if (checked === undefined) return bundledTypeScript();
	return {
		source: 'project',
		tsserverPath: checked.tsserverPath,
		version: checked.version,
		description: `project typescript ${checked.version}`,
	};
}

/**
 * Whether `projectRoot` is opted in to its own TypeScript: listed under
 * `projects` in `project-typescript.json` in the extension's configuration
 * directory, as an absolute path naming the same real directory. That directory
 * is on the Terminay Server account and outside every project, so no project
 * can opt itself in. The file is read on every call; anything missing,
 * oversized or malformed — a single bad entry included — opts in nothing.
 */
export function isProjectTypeScriptAllowed(
	configurationDirectory: string | undefined,
	projectRoot: string,
): boolean {
	if (
		typeof configurationDirectory !== 'string' ||
		!isAbsolute(configurationDirectory) ||
		!isAbsolute(projectRoot)
	)
		return false;
	const root = realPath(projectRoot);
	const configuration = realPath(configurationDirectory);
	if (root === undefined || configuration === undefined) return false;
	// A configuration directory in the project would let the project write
	// its own grant.
	if (configuration === root || isInside(root, configuration)) return false;
	const file = realPath(join(configuration, PROJECT_TYPESCRIPT_OPT_IN_FILE));
	if (
		file === undefined ||
		!isInside(configuration, file) ||
		isInside(root, file)
	)
		return false;
	const size = regularFileSize(file, { singleLink: true });
	if (size === undefined || size > MAX_OPT_IN_BYTES) return false;
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(file, 'utf8'));
	} catch {
		return false;
	}
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
		return false;
	const projects = (parsed as { projects?: unknown }).projects;
	if (
		!Array.isArray(projects) ||
		projects.length > MAX_OPT_IN_PROJECTS ||
		!projects.every((entry) => typeof entry === 'string' && isAbsolute(entry))
	)
		return false;
	return projects.some((entry) => realPath(entry) === root);
}

/**
 * The `typescript-language-server` CLI shipped with this extension. It is
 * resolved from this package's own `node_modules`: the release closure packs
 * it, so a server never depends on one being installed on the machine.
 */
export function languageServerCliPath(): string {
	const packageJsonPath = require.resolve(
		'typescript-language-server/package.json',
	);
	const parsed: unknown = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
	const bin = (parsed as { bin?: unknown }).bin;
	const relative =
		typeof bin === 'string'
			? bin
			: typeof bin === 'object' && bin !== null
				? (bin as Record<string, unknown>)['typescript-language-server']
				: undefined;
	if (typeof relative !== 'string')
		throw new Error('typescript-language-server declares no bin');
	const cliPath = join(packageJsonPath, '..', relative);
	if (regularFileSize(cliPath) === undefined)
		throw new Error(`typescript-language-server bin is missing: ${cliPath}`);
	return cliPath;
}
