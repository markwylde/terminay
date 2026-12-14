/**
 * Which folder workspaces a window holds, and how they are found.
 *
 * A project is presented by one workspace per folder: each owns one panel
 * layout and is exactly one folder scope, so its Files pane, its new-terminal
 * action, and its panel area cannot disagree about which folder they mean.
 * Only the selected folder's workspace is on screen; the others keep their
 * terminals running behind it, as a background project's workspace does.
 *
 * Everything here is a pure function of the workspace projection and of what
 * this device has selected. Nothing decides where a panel belongs: the server
 * does, and this only reads it.
 */

import type {
	ServerWorkspaceFolder,
	ServerWorkspacePanel,
	ServerWorkspaceProject,
} from '../shared/serverWorkspaceReconciliation.ts';
import { resolveSelectedFolderId } from './folderTreeModel.ts';
import type { WorkspaceInventoryEntry } from './workspaceInventory.ts';

type FolderMap = Readonly<Record<string, ServerWorkspaceFolder>>;

/** The folder a project is given while no projection describes it yet. Its
 * workspace is replaced by the real General folder's once one arrives. */
export const UNPROJECTED_FOLDER_ID = 'general';

/** One workspace's identity. `/` is in neither id's alphabet, so two different
 * pairs cannot produce the same key. */
export function folderWorkspaceKey(
	projectId: string,
	folderId: string,
): string {
	return `${projectId}/${folderId}`;
}

export function unprojectedGeneralFolder(
	projectId: string,
): ServerWorkspaceFolder {
	return {
		id: UNPROJECTED_FOLDER_ID,
		projectId,
		name: 'General',
		kind: 'general',
		panelIds: [],
	};
}

/** The project's folders in order, skipping any the projection does not hold. */
export function orderedProjectFolders(
	project: Pick<ServerWorkspaceProject, 'folderIds'> | undefined,
	folders: FolderMap,
): ServerWorkspaceFolder[] {
	return (project?.folderIds ?? [])
		.map((folderId) => folders[folderId])
		.filter((folder): folder is ServerWorkspaceFolder => folder !== undefined);
}

export type FolderMountInput = {
	projectId: string;
	/** Undefined while the projection does not describe the project. */
	project: Pick<ServerWorkspaceProject, 'folderIds'> | undefined;
	folders: FolderMap;
	/** What this device remembers showing; resolved against what exists. */
	rememberedFolderId: string | undefined;
	/** Folder ids this window already holds a workspace for. */
	mounted: ReadonlySet<string>;
	/** Whether a mounted workspace still shows a panel only it knows about,
	 * such as a file opened on this device. */
	holdsLocalPanels?: (folderId: string) => boolean;
};

/**
 * The folders that get a workspace, in folder order.
 *
 * A repository can have dozens of worktrees, so an empty folder nobody is
 * looking at gets none. A folder is mounted while it is selected or holds a
 * panel; one already mounted also stays while it still shows a panel of its
 * own, so deselecting a folder never discards a file left open in it.
 */
export function foldersToMount(
	input: FolderMountInput,
): ServerWorkspaceFolder[] {
	if (input.project === undefined)
		return [unprojectedGeneralFolder(input.projectId)];
	const selectedFolderId = resolveSelectedFolderId(
		input.project,
		input.folders,
		input.rememberedFolderId,
	);
	return orderedProjectFolders(input.project, input.folders).filter(
		(folder) =>
			folder.id === selectedFolderId ||
			folder.panelIds.length > 0 ||
			(input.mounted.has(folder.id) &&
				input.holdsLocalPanels?.(folder.id) === true),
	);
}

/** The folder whose workspace answers a project-level command, such as the
 * new-terminal shortcut: the one this device has selected. */
export function commandFolderId(
	project: Pick<ServerWorkspaceProject, 'folderIds'> | undefined,
	folders: FolderMap,
	rememberedFolderId: string | undefined,
): string {
	if (project === undefined) return UNPROJECTED_FOLDER_ID;
	return (
		resolveSelectedFolderId(project, folders, rememberedFolderId) ??
		UNPROJECTED_FOLDER_ID
	);
}

/** Where the projection places a terminal session. */
export function folderOfSession(
	panels: Readonly<Record<string, ServerWorkspacePanel>>,
	sessionId: string,
): ServerWorkspacePanel | undefined {
	for (const panel of Object.values(panels))
		if (panel.type === 'terminal' && panel.sessionId === sessionId)
			return panel;
	return undefined;
}

/** A terminal this device follows out of the folder it was showing. */
export type FollowedTerminal = Readonly<{
	panelId: string;
	sessionId: string;
	folderId: string;
}>;

/**
 * The terminal this device had in front of the folder it was showing, once
 * that folder is gone and the terminal has been moved to another folder of
 * the same project.
 *
 * A deleted folder's panels are moved before the folder goes, one revision at
 * a time, and each arrives in its new folder behind whatever is in front
 * there, since it was not moved by this device. Once the folder itself is
 * gone the device has nothing left to show of it; the one terminal it was
 * working in is the one to put in front. Nothing else follows: a folder that
 * still exists, a terminal that was behind, or a front that was a file tab
 * leaves this device's view as it is.
 */
export function terminalToFollowOutOfDeletedFolder(input: {
	projectId: string;
	project: Pick<ServerWorkspaceProject, 'folderIds'> | undefined;
	folders: FolderMap;
	panels: Readonly<Record<string, ServerWorkspacePanel>>;
	/** The folder this device remembers showing for the project. */
	rememberedFolderId: string | undefined;
	/**
	 * What this device had in front of a folder's layout, by its
	 * `activeSessionMemoryKey`: a terminal's session, `null` for another kind
	 * of tab, `undefined` when it does not know.
	 */
	frontOf: (memoryKey: string) => string | null | undefined;
}): FollowedTerminal | undefined {
	const { project, folders, rememberedFolderId } = input;
	if (project === undefined || rememberedFolderId === undefined) return;
	if (
		project.folderIds.includes(rememberedFolderId) &&
		folders[rememberedFolderId] !== undefined
	)
		return;
	// General is never deleted, so a gone folder was remembered apart from
	// the project, under its own key.
	const sessionId = input.frontOf(
		folderWorkspaceKey(input.projectId, rememberedFolderId),
	);
	if (sessionId === undefined || sessionId === null) return;
	const panel = folderOfSession(input.panels, sessionId);
	if (
		panel === undefined ||
		panel.projectId !== input.projectId ||
		!project.folderIds.includes(panel.folderId) ||
		folders[panel.folderId] === undefined
	)
		return;
	return { panelId: panel.id, sessionId, folderId: panel.folderId };
}

/** How long a terminal that left a folder's front still counts as its front. */
export const HANDED_OVER_FRONT_MS = 60_000;

type FrontEntry =
	| { readonly front: string | null }
	| {
			readonly departed: string;
			readonly next: string | null;
			readonly at: number;
	  };

/**
 * What this window had in front of each folder's layout, in memory.
 *
 * Local storage records what Dockview shows, which is right for restoring a
 * reload. When the panel in front leaves for another folder, Dockview brings a
 * neighbour forward and storage records it. When the folder is deleted, its
 * panels leave one at a time, and storage ends up naming a neighbour the user
 * never chose. This record keeps the departing terminal as the front for a
 * short while, long enough for the folder's own deletion to follow its
 * panels out, and then lets the neighbour take over.
 */
export class FolderFrontRecord {
	private readonly entries = new Map<string, FrontEntry>();
	private readonly now: () => number;

	constructor(now: () => number = Date.now) {
		this.now = now;
	}

	/** The user, or this device, put this tab in front: a terminal's session,
	 * or `null` for another kind of tab, or for none. */
	shown(memoryKey: string, sessionId: string | null): void {
		this.entries.set(memoryKey, { front: sessionId });
	}

	/** The terminal in front left the layout because the server placed it
	 * elsewhere, and Dockview brought `next` forward in its place. A folder
	 * being emptied hands over each panel in turn: until the user chooses
	 * something, the first terminal that left is still the one they were in. */
	handedOver(memoryKey: string, departed: string, next: string | null): void {
		const previous = this.entries.get(memoryKey);
		const now = this.now();
		if (
			previous !== undefined &&
			'departed' in previous &&
			now - previous.at <= HANDED_OVER_FRONT_MS
		) {
			this.entries.set(memoryKey, { ...previous, next });
			return;
		}
		this.entries.set(memoryKey, { departed, next, at: now });
	}

	/** What is in front: a session, `null` for another kind of tab, or
	 * `undefined` when this window has not seen the layout. */
	front(memoryKey: string): string | null | undefined {
		const entry = this.entries.get(memoryKey);
		if (entry === undefined) return undefined;
		if ('front' in entry) return entry.front;
		return this.now() - entry.at <= HANDED_OVER_FRONT_MS
			? entry.departed
			: entry.next;
	}
}

/** This window's record. */
export const folderFronts = new FolderFrontRecord();

/**
 * The key under which a device remembers its active tab.
 *
 * The General folder keeps the project's own key, so what a device remembered
 * before a project had folders still restores. Every other folder remembers
 * separately: each has its own layout, and so its own tab in front.
 */
export function activeSessionMemoryKey(
	projectId: string,
	folder: Pick<ServerWorkspaceFolder, 'id' | 'kind'>,
): string {
	return folder.kind === 'general'
		? projectId
		: folderWorkspaceKey(projectId, folder.id);
}

/**
 * One project's inventory from its folders' inventories.
 *
 * The dashboard, the switcher, and the activity badges read a project as one
 * list, whichever folders its panels are in. Each folder has a panel in front
 * of its own layout; only the selected folder's is in front of the project, so
 * the others give that mark up here.
 */
export function mergeFolderInventories(
	folderIds: readonly string[],
	inventoryOfFolder: (
		folderId: string,
	) => readonly WorkspaceInventoryEntry[] | undefined,
	selectedFolderId: string | undefined,
): WorkspaceInventoryEntry[] {
	const merged: WorkspaceInventoryEntry[] = [];
	for (const folderId of folderIds) {
		for (const entry of inventoryOfFolder(folderId) ?? []) {
			if (folderId === selectedFolderId || entry.isActivePanel !== true) {
				merged.push(
					entry.folderId === folderId ? entry : { ...entry, folderId },
				);
				continue;
			}
			const { isActivePanel: _behindAnotherFolder, ...rest } = entry;
			void _behindAnotherFolder;
			merged.push({ ...rest, folderId });
		}
	}
	return merged;
}

/** What each folder's workspace has published, by project and then folder. */
export type FolderInventories = Readonly<
	Record<string, Readonly<Record<string, WorkspaceInventoryEntry[]>>>
>;

/**
 * Whether a project has no panel in any of its folders: none the projection
 * knows, and none a folder's workspace on this device has published.
 */
export function projectHoldsNoPanels(
	project: Pick<ServerWorkspaceProject, 'folderIds'> | undefined,
	folders: Readonly<Record<string, Pick<ServerWorkspaceFolder, 'panelIds'>>>,
	inventories: FolderInventories,
	projectId: string,
): boolean {
	const projected = (project?.folderIds ?? []).some(
		(folderId) => (folders[folderId]?.panelIds.length ?? 0) > 0,
	);
	if (projected) return false;
	return Object.values(inventories[projectId] ?? {}).every(
		(entries) => entries.length === 0,
	);
}

/**
 * Record what one folder's workspace published. An empty list is a workspace
 * with nothing to show, or one that has unmounted, and leaves no entry behind.
 * Returns the same object when nothing changed.
 */
export function withFolderInventory(
	current: FolderInventories,
	projectId: string,
	folderId: string,
	entries: WorkspaceInventoryEntry[],
): FolderInventories {
	const ofProject = current[projectId];
	if (entries.length > 0)
		return { ...current, [projectId]: { ...ofProject, [folderId]: entries } };
	if (ofProject === undefined || !(folderId in ofProject)) return current;
	const { [folderId]: _removed, ...remaining } = ofProject;
	void _removed;
	if (Object.keys(remaining).length > 0)
		return { ...current, [projectId]: remaining };
	const { [projectId]: _emptied, ...others } = current;
	void _emptied;
	return others;
}

/**
 * Every project's inventory, each merged from its folders in folder order.
 *
 * `folderOrder` is the project's folders as the projection lists them; a
 * project it does not describe is merged in the order its workspaces
 * published. A project with nothing to show has no entry.
 *
 * The folder a device shows when it remembers none is General, which
 * `generalFolderId` names; a project it does not name falls back to the first
 * folder listed.
 */
export function mergeProjectInventories(
	inventories: FolderInventories,
	folderOrder: (projectId: string) => readonly string[] | undefined,
	rememberedFolderId: (projectId: string) => string | undefined,
	generalFolderId: (projectId: string) => string | undefined = () => undefined,
): Record<string, WorkspaceInventoryEntry[]> {
	const merged: Record<string, WorkspaceInventoryEntry[]> = {};
	for (const [projectId, byFolder] of Object.entries(inventories)) {
		const folderIds = folderOrder(projectId) ?? Object.keys(byFolder);
		const remembered = rememberedFolderId(projectId);
		const entries = mergeFolderInventories(
			folderIds,
			(folderId) => byFolder[folderId],
			remembered !== undefined && folderIds.includes(remembered)
				? remembered
				: (generalFolderId(projectId) ?? folderIds[0]),
		);
		if (entries.length > 0) merged[projectId] = entries;
	}
	return merged;
}

/** The folder an inventory places a panel in. A file opened on this device is
 * in no projection, so the inventory is the only thing that knows. */
export function folderIdOfInventoryPanel(
	entries: readonly WorkspaceInventoryEntry[] | undefined,
	panelId: string,
): string | undefined {
	return entries?.find((entry) => entry.panelId === panelId)?.folderId;
}

/**
 * The workspaces a window holds, by project and folder.
 *
 * A terminal is looked up through the folder the projection places it in; a
 * project-level command through the folder this device has selected. Neither
 * lookup is the registry's to decide, so it only stores and finds.
 */
export class FolderWorkspaceRegistry<Handle> {
	private readonly byProject = new Map<string, Map<string, Handle>>();

	/** Record a workspace, or forget it when it has unmounted. */
	set(projectId: string, folderId: string, handle: Handle | null): void {
		const folders = this.byProject.get(projectId);
		if (handle === null) {
			folders?.delete(folderId);
			if (folders?.size === 0) this.byProject.delete(projectId);
			return;
		}
		if (folders === undefined)
			this.byProject.set(projectId, new Map([[folderId, handle]]));
		else folders.set(folderId, handle);
	}

	get(projectId: string, folderId: string | undefined): Handle | undefined {
		if (folderId === undefined) return undefined;
		return this.byProject.get(projectId)?.get(folderId);
	}

	has(projectId: string, folderId: string): boolean {
		return this.byProject.get(projectId)?.has(folderId) === true;
	}

	/** Every workspace of one project, in the order they were recorded. */
	ofProject(projectId: string): Handle[] {
		return [...(this.byProject.get(projectId)?.values() ?? [])];
	}

	all(): Handle[] {
		return [...this.byProject.values()].flatMap((folders) => [
			...folders.values(),
		]);
	}
}
