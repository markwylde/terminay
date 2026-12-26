import type { FileExplorerEntry } from '../types/terminay';

type Listings = Readonly<Record<string, readonly FileExplorerEntry[]>>;

/** Walk the tree from its root through the listings that hold each directory. */
function directoriesInTree(
	rootPath: string,
	listings: Listings,
	include: (path: string) => boolean,
): string[] {
	const found: string[] = [];
	const pending = [rootPath];
	for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
		if (!include(path)) continue;
		found.push(path);
		for (const entry of listings[path] ?? [])
			if (entry.isDirectory) pending.push(entry.path);
	}
	return found.sort();
}

/**
 * The directories whose rows are on screen: expanded, and reached from the root
 * through expanded directories that still list them. A directory that has been
 * deleted, or sits inside a collapsed one, is expanded in name only.
 */
export function shownDirectories(
	rootPath: string,
	expandedPaths: Readonly<Record<string, boolean>>,
	listings: Listings,
): string[] {
	return directoriesInTree(
		rootPath,
		listings,
		(path) => expandedPaths[path] === true,
	);
}

/** Every directory the tree holds a listing for and still contains. */
export function listedDirectories(
	rootPath: string,
	listings: Listings,
): string[] {
	return directoriesInTree(
		rootPath,
		listings,
		(path) => path === rootPath || path in listings,
	);
}

/** The directory whose listing holds `path`, never above the root. */
export function parentDirectory(path: string, rootPath: string): string {
	const end = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
	return end <= rootPath.length ? rootPath : path.slice(0, end);
}
