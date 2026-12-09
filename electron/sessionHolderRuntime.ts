import { createHash, randomBytes } from 'node:crypto'
import {
	closeSync,
	cpSync,
	existsSync,
	fsyncSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	readSync,
	renameSync,
	rmSync,
	statSync,
} from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { writeFileDurablySync } from '../packages/server-core/src/durableFile.ts'

/** The renamed runtime, so it is never mistaken for Terminay or killed as it. */
export const HOLDER_RUNTIME_EXECUTABLE = 'terminay-session-holder.exe'
const COMPLETE_MARKER = '.complete'
const MANIFEST = 'manifest.json'

export interface HolderRuntimeOptions {
	/** The installed `Terminay.exe`. */
	readonly executablePath: string
	/** The installation's `resources` directory. */
	readonly resourcesPath: string
	readonly dataRoot: string
	readonly buildId: string
}

export interface HolderRuntime {
	/** The copy this launch runs holders from. */
	readonly directory: string
	readonly executablePath: string
	readonly entryPath: string
	/** How this launch obtained the copy, and how long checking it took. */
	readonly verification: {
		readonly outcome: 'reused' | 'copied' | 'recopied-corrupt'
		readonly durationMs: number
		/** The copy is one made beside a damaged copy still in use (ADR-0189). */
		readonly beside: boolean
	}
}

interface ManifestEntry {
	readonly path: string
	readonly size: number
	readonly sha256: string
}

/**
 * Windows: the runtime a holder runs from, copied out of the installation
 * (persistent-terminal-sessions, design decision 4). A running image cannot be
 * replaced, so a holder run from the installation would block every update,
 * and the installer kills processes by Terminay's name. The copy holds the
 * executable and its runtime files, the holder bundle, and the unpacked
 * `node-pty` and the headless presentation packages. Holders of a build run
 * from its copy; it is made beside its final name and renamed into place, so a
 * half-made copy is never run.
 *
 * ADR-0189: a damaged copy that a holder still runs from cannot be moved, so
 * until it is free the runtime is copied again beside it, under a name of its
 * own, and holders of the build start from that copy instead.
 */
export function prepareHolderRuntime(options: HolderRuntimeOptions): HolderRuntime {
	const started = Date.now()
	const root = holderRuntimeRoot(options.dataRoot)
	const key = holderRuntimeKey(options.buildId)
	const target = join(root, key)
	const done = (
		directory: string,
		outcome: HolderRuntime['verification']['outcome'],
	): HolderRuntime => ({
		directory,
		executablePath: join(directory, HOLDER_RUNTIME_EXECUTABLE),
		entryPath: join(directory, 'app', 'dist-electron', 'sessionHolderEntry.js'),
		verification: { outcome, durationMs: Date.now() - started, beside: directory !== target },
	})
	let outcome: HolderRuntime['verification']['outcome'] = 'copied'
	let destination = target
	if (existsSync(target)) {
		if (existsSync(join(target, COMPLETE_MARKER))) {
			// ADR-0088: a copy proves itself before it runs. After a power loss its
			// files can be the right size and all zeros.
			if (verifyHolderRuntime(target, options.buildId)) return done(target, 'reused')
			outcome = 'recopied-corrupt'
		}
		if (!setAside(target)) {
			// A holder still runs from it, and Windows will not move it.
			const sibling = verifiedSibling(root, key, options.buildId)
			if (sibling) return done(sibling, 'reused')
			destination = join(root, `${key}${SIBLING_INFIX}${randomBytes(4).toString('hex')}`)
		}
	}
	mkdirSync(root, { recursive: true })
	const staging = `${target}.${randomBytes(4).toString('hex')}.tmp`
	try {
		copyHolderRuntime(options, staging)
		const files = listFiles(staging)
		const manifest: ManifestEntry[] = files.map((path) => ({
			path: relative(staging, path).split(sep).join('/'),
			size: statSync(path).size,
			sha256: hashFile(path),
		}))
		// Flush every copied file and directory before the copy is marked
		// complete, so the marker can never outlive the bytes it vouches for.
		for (const path of files) flushFile(path)
		writeFileDurablySync(
			join(staging, MANIFEST),
			JSON.stringify({ buildId: options.buildId, files: manifest }),
		)
		writeFileDurablySync(join(staging, COMPLETE_MARKER), options.buildId)
		flushDirectories(staging)
		// Never delete what is there: it can only be a copy another server of
		// this build has just made, and a holder may already run from it. The
		// rename then fails, and that copy is used below.
		renameSync(staging, destination)
		flushDirectory(root)
	} catch (error) {
		try {
			rmSync(staging, { recursive: true, force: true })
		} catch {
			// Left for pruning; the copy's own failure is what to report.
		}
		// Another server of this build finished first.
		if (isUsable(target, options.buildId)) return done(target, 'reused')
		if (destination !== target) {
			const sibling = verifiedSibling(root, key, options.buildId)
			if (sibling) return done(sibling, 'reused')
		}
		throw error
	}
	return done(destination, outcome)
}

const SIBLING_INFIX = '.alt-'
/** How long a copy being made, or just made beside a damaged one, is spared. */
export const PRUNE_GRACE_MS = 10 * 60 * 1000

/** Move a damaged or unfinished copy out of the way, to be pruned once nothing
 * runs from it. False when it cannot be moved because it is in use; Windows
 * reports that as EBUSY, EPERM or EACCES. Gone already is not in use. */
function setAside(directory: string): boolean {
	try {
		renameSync(directory, `${directory}.corrupt-${Date.now()}-${randomBytes(4).toString('hex')}`)
		return true
	} catch (error) {
		return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
	}
}

/** A complete, verified copy made beside the canonical one, in name order so
 * every server of the build picks the same one. */
function verifiedSibling(root: string, key: string, buildId: string): string | undefined {
	let names: string[]
	try {
		names = readdirSync(root)
	} catch {
		return undefined
	}
	for (const name of names.filter((entry) => entry.startsWith(`${key}${SIBLING_INFIX}`)).sort()) {
		const directory = join(root, name)
		if (isUsable(directory, buildId)) return directory
	}
	return undefined
}

/** A copy is used only once it is complete and verified. */
function isUsable(directory: string, buildId: string): boolean {
	return existsSync(join(directory, COMPLETE_MARKER)) && verifyHolderRuntime(directory, buildId)
}

/** True when every file the copy's manifest lists has its recorded size and
 * digest. A missing or unreadable manifest fails, so the copy is made again. */
export function verifyHolderRuntime(target: string, buildId: string): boolean {
	let manifest: { buildId?: unknown; files?: unknown }
	try {
		manifest = JSON.parse(readFileSync(join(target, MANIFEST), 'utf8'))
	} catch {
		return false
	}
	if (manifest.buildId !== buildId || !Array.isArray(manifest.files)) return false
	if (manifest.files.length === 0) return false
	for (const entry of manifest.files as ManifestEntry[]) {
		if (typeof entry?.path !== 'string' || entry.path.includes('..')) return false
		const path = join(target, ...entry.path.split('/'))
		try {
			if (statSync(path).size !== entry.size) return false
			if (hashFile(path) !== entry.sha256) return false
		} catch {
			return false
		}
	}
	return true
}

function listFiles(directory: string): string[] {
	const files: string[] = []
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name)
		if (entry.isDirectory()) files.push(...listFiles(path))
		else if (entry.isFile()) files.push(path)
	}
	return files.sort()
}

function hashFile(path: string): string {
	const hash = createHash('sha256')
	const fd = openSync(path, 'r')
	try {
		const buffer = Buffer.allocUnsafe(1 << 20)
		for (;;) {
			const read = readSync(fd, buffer, 0, buffer.length, null)
			if (read === 0) break
			hash.update(buffer.subarray(0, read))
		}
	} finally {
		closeSync(fd)
	}
	return hash.digest('hex')
}

function flushFile(path: string): void {
	// Windows flushes a file only through a handle that may write it.
	const fd = openSync(path, 'r+')
	try {
		fsyncSync(fd)
	} finally {
		closeSync(fd)
	}
}

function flushDirectory(directory: string): void {
	if (process.platform === 'win32') return
	try {
		const fd = openSync(directory, 'r')
		try {
			fsyncSync(fd)
		} finally {
			closeSync(fd)
		}
	} catch {
		/* a directory flush is not available everywhere */
	}
}

function flushDirectories(directory: string): void {
	for (const entry of readdirSync(directory, { withFileTypes: true }))
		if (entry.isDirectory()) flushDirectories(join(directory, entry.name))
	flushDirectory(directory)
}

/**
 * Remove every copy nothing runs from, except this build's copy and the one
 * this launch chose (`keepDirectory`, which may be a copy made beside it).
 * Windows refuses to delete an image a process is running, so the executable
 * is removed first, and a copy whose executable will not go is still in use
 * and kept whole. A copy that will not delete never fails a holder start.
 * A copy still being made, or one of this build made beside the canonical copy
 * a moment ago, may be about to start a holder for another server, so it is
 * left until it is older than `PRUNE_GRACE_MS`.
 */
export function pruneHolderRuntimes(
	dataRoot: string,
	keepBuildId: string,
	keepDirectory?: string,
): void {
	const root = holderRuntimeRoot(dataRoot)
	const keep = new Set([holderRuntimeKey(keepBuildId)])
	if (keepDirectory) keep.add(basename(keepDirectory))
	let names: string[]
	try {
		names = readdirSync(root)
	} catch {
		return
	}
	const now = Date.now()
	for (const name of names) {
		if (keep.has(name)) continue
		const directory = join(root, name)
		const mayBeStarting = name.endsWith('.tmp') || name.startsWith(`${holderRuntimeKey(keepBuildId)}${SIBLING_INFIX}`)
		try {
			if (mayBeStarting && now - statSync(directory).mtimeMs < PRUNE_GRACE_MS) continue
		} catch {
			continue
		}
		try {
			rmSync(join(directory, HOLDER_RUNTIME_EXECUTABLE), { force: true })
			rmSync(directory, { recursive: true, force: true })
		} catch {
			// Something still holds it; it goes once nothing does.
		}
	}
}

export function holderRuntimeRoot(dataRoot: string): string {
	return join(dataRoot, 'holder-runtime')
}

function holderRuntimeKey(buildId: string): string {
	return createHash('sha256').update(buildId).digest('hex').slice(0, 16)
}

function copyHolderRuntime(options: HolderRuntimeOptions, target: string): void {
	const installation = dirname(options.executablePath)
	const executable = basename(options.executablePath).toLowerCase()
	mkdirSync(target, { recursive: true })
	// The executable's own directory holds the runtime it needs as plain Node:
	// its DLLs, ICU data and V8 snapshots. Folders hold the app and its locales.
	for (const name of readdirSync(installation)) {
		const source = join(installation, name)
		if (!statSync(source).isFile()) continue
		const lower = name.toLowerCase()
		if (lower.startsWith('uninstall')) continue
		cpSync(
			source,
			join(target, lower === executable ? HOLDER_RUNTIME_EXECUTABLE : name),
		)
	}
	const unpacked = join(options.resourcesPath, 'app.asar.unpacked')
	const app = join(target, 'app')
	cpSync(join(unpacked, 'dist-electron'), join(app, 'dist-electron'), {
		recursive: true,
	})
	for (const dependency of ['node-pty', '@xterm/headless', '@xterm/addon-serialize']) {
		cpSync(
			join(unpacked, 'node_modules', dependency),
			join(app, 'node_modules', dependency),
			{ recursive: true },
		)
	}
}
