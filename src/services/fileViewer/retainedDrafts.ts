import type {
	FileInfo,
	FileSaveBase,
	FileViewerEngine,
	FileViewerMode,
} from '../../types/fileViewer';
import type { FileViewerSparseFileEdit } from '../../types/terminay';
import type { FileDraftBuffer } from './draftBuffer';

/**
 * Unsaved edits held outside their file panel, so a workspace that is mounted
 * again can show them. They live in this window's memory only: file contents
 * are never written to device storage.
 */

/** The folder a draft's file tab belongs to. */
export type RetainedDraftScope = Readonly<{
	serverId: string;
	projectId: string;
	/** Plain folders of a project share its root, so the folder is named too. */
	folderId: string | undefined;
	projectRoot: string;
}>;

export type RetainedDraftLocation = RetainedDraftScope &
	Readonly<{ filePath: string }>;

export type RetainedDraft = Readonly<{
	buffer: FileDraftBuffer;
	/** The disk state the draft was read from or last saved as. */
	base: FileSaveBase | null;
	/** The disk state Keep local edits accepted, until the next save. */
	keptBase: FileSaveBase | null;
	byteOrderMark: boolean;
	conflict: boolean;
	contentLoaded: boolean;
	engine: FileViewerEngine;
	fileInfo: FileInfo | null;
	mode: FileViewerMode;
	sparseEdits: Map<string, FileViewerSparseFileEdit>;
	sparseLineDeltas: Map<string, number>;
	sparseOriginalBytes: Map<string, number>;
}>;

const drafts = new Map<
	string,
	{ location: RetainedDraftLocation; draft: RetainedDraft }
>();

function keyOf(location: RetainedDraftLocation): string {
	return JSON.stringify([
		location.serverId,
		location.projectId,
		location.folderId ?? null,
		location.projectRoot,
		location.filePath,
	]);
}

export function retainDraft(
	location: RetainedDraftLocation,
	draft: RetainedDraft,
): void {
	drafts.set(keyOf(location), { location, draft });
}

export function retainedDraft(
	location: RetainedDraftLocation,
): RetainedDraft | undefined {
	return drafts.get(keyOf(location))?.draft;
}

export function dropRetainedDraft(location: RetainedDraftLocation): void {
	drafts.delete(keyOf(location));
}

/** The files of one folder whose tabs held unsaved edits. */
export function retainedDraftFiles(
	scope: RetainedDraftScope,
): { filePath: string; mode: FileViewerMode }[] {
	return [...drafts.values()]
		.filter(
			({ location }) =>
				location.serverId === scope.serverId &&
				location.projectId === scope.projectId &&
				location.folderId === scope.folderId &&
				location.projectRoot === scope.projectRoot,
		)
		.map(({ location, draft }) => ({
			filePath: location.filePath,
			mode: draft.mode,
		}));
}
