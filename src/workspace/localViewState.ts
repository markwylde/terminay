/**
 * Per-device view state.
 *
 * The workspace's contents are shared: which terminals exist, what they are
 * called, which project they belong to, and every byte they produce. Which one
 * you happen to be looking at is not. Two devices attached to the same
 * workspace are two people reading the same book at different pages.
 *
 * This module owns the small amount of state that must never travel: the tab
 * each device last had selected, and the rule for what a device selects when it
 * has no opinion yet.
 *
 * Persistence is deliberately best-effort. A device can reconnect to a
 * workspace whose projects and terminals have completely changed, so a
 * remembered session is a hint to be validated against what actually exists,
 * never a instruction to be obeyed. Storage that is unavailable, full, or
 * disabled is a normal condition, not an error worth surfacing.
 */

import {
	type DashboardViewMode,
	DEFAULT_DASHBOARD_VIEW_MODE,
	isDashboardViewMode,
} from './dashboardViewMode.ts';
import {
	DEFAULT_HOME_SECTION,
	type HomeSection,
	isHomeSection,
} from './homeSection.ts';
import { type HomeTabDescriptor, sanitizeHomeLayout } from './homeTabs.ts';

const STORAGE_KEY = 'terminay.view.active-session.v1';
/** Bounded so a long-lived browser profile cannot accumulate dead projects. */
const MAX_REMEMBERED_PROJECTS = 64;

type RememberedSessions = Record<string, string>;

function readAll(): RememberedSessions {
	try {
		const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
		if (raw === null || raw === undefined) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
			return {};
		const entries = Object.entries(parsed).filter(
			(entry): entry is [string, string] => typeof entry[1] === 'string',
		);
		return Object.fromEntries(entries);
	} catch {
		return {};
	}
}

function writeAll(value: RememberedSessions): void {
	try {
		const entries = Object.entries(value).slice(-MAX_REMEMBERED_PROJECTS);
		globalThis.localStorage?.setItem(
			STORAGE_KEY,
			JSON.stringify(Object.fromEntries(entries)),
		);
	} catch {
		/* A device that cannot remember still works; it just starts fresh. */
	}
}

export function rememberActiveSession(
	projectId: string,
	sessionId: string,
): void {
	if (projectId.length === 0 || sessionId.length === 0) return;
	const all = readAll();
	if (all[projectId] === sessionId) return;
	// Re-inserting moves this project to the end, so the bound above evicts the
	// least recently used project rather than an arbitrary one.
	delete all[projectId];
	all[projectId] = sessionId;
	writeAll(all);
}

export function recallActiveSession(projectId: string): string | undefined {
	if (projectId.length === 0) return undefined;
	return readAll()[projectId];
}

export function forgetActiveSession(projectId: string): void {
	const all = readAll();
	if (!(projectId in all)) return;
	delete all[projectId];
	writeAll(all);
}

/**
 * Which folder of a project this device was last showing.
 *
 * Folders and what they hold are shared; which one a device looks at is not,
 * exactly as with the selected terminal. The value is a hint: a folder that has
 * since been deleted, or a device with no memory, shows General.
 */
const SELECTED_FOLDER_STORAGE_KEY = 'terminay.view.selected-folder.v1';

function readSelectedFolders(): Record<string, string> {
	try {
		const raw = globalThis.localStorage?.getItem(SELECTED_FOLDER_STORAGE_KEY);
		if (raw === null || raw === undefined) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
			return {};
		return Object.fromEntries(
			Object.entries(parsed).filter(
				(entry): entry is [string, string] => typeof entry[1] === 'string',
			),
		);
	} catch {
		return {};
	}
}

function writeSelectedFolders(value: Record<string, string>): void {
	try {
		const entries = Object.entries(value).slice(-MAX_REMEMBERED_PROJECTS);
		globalThis.localStorage?.setItem(
			SELECTED_FOLDER_STORAGE_KEY,
			JSON.stringify(Object.fromEntries(entries)),
		);
	} catch {
		/* A device that cannot remember shows General. */
	}
}

export function rememberSelectedFolder(
	projectId: string,
	folderId: string,
): void {
	if (projectId.length === 0 || folderId.length === 0) return;
	const all = readSelectedFolders();
	if (all[projectId] === folderId) return;
	delete all[projectId];
	all[projectId] = folderId;
	writeSelectedFolders(all);
}

export function recallSelectedFolder(projectId: string): string | undefined {
	if (projectId.length === 0) return undefined;
	return readSelectedFolders()[projectId];
}

export function forgetSelectedFolder(projectId: string): void {
	const all = readSelectedFolders();
	if (!(projectId in all)) return;
	delete all[projectId];
	writeSelectedFolders(all);
}

/**
 * Whether this device was last showing the Home dashboard rather than a
 * project.
 *
 * The selected view is this device's business in exactly the way the selected
 * terminal is: two devices attached to one workspace can sit on Home and on a
 * project without either dragging the other. It is scoped per workspace view so
 * two windows onto the same server keep their own answer, and it is a hint like
 * every other value in this module — a device that cannot read it, or that
 * reconnects to a workspace where Home cannot be shown, simply selects a
 * project.
 */
const HOME_SELECTION_STORAGE_KEY = 'terminay.view.home-selected.v1';

function homeSelectionKey(serverId: string, viewId: string): string {
	return `${serverId}:${viewId}`;
}

function readHomeSelections(): Record<string, true> {
	try {
		const raw = globalThis.localStorage?.getItem(HOME_SELECTION_STORAGE_KEY);
		if (raw === null || raw === undefined) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
			return {};
		return Object.fromEntries(
			Object.entries(parsed)
				.filter((entry) => entry[1] === true)
				.map((entry) => [entry[0], true as const]),
		);
	} catch {
		return {};
	}
}

function writeHomeSelections(value: Record<string, true>): void {
	try {
		const entries = Object.entries(value).slice(-MAX_REMEMBERED_PROJECTS);
		globalThis.localStorage?.setItem(
			HOME_SELECTION_STORAGE_KEY,
			JSON.stringify(Object.fromEntries(entries)),
		);
	} catch {
		/* A device that cannot remember still works; it just starts on a project. */
	}
}

export function rememberHomeSelected(
	serverId: string,
	viewId: string | null,
	selected: boolean,
): void {
	if (serverId.length === 0 || viewId === null || viewId.length === 0) return;
	const key = homeSelectionKey(serverId, viewId);
	const all = readHomeSelections();
	if (selected) {
		if (all[key] === true) return;
		all[key] = true;
	} else {
		if (!(key in all)) return;
		delete all[key];
	}
	writeHomeSelections(all);
}

export function recallHomeSelected(
	serverId: string,
	viewId: string | null,
): boolean {
	if (serverId.length === 0 || viewId === null || viewId.length === 0)
		return false;
	return readHomeSelections()[homeSelectionKey(serverId, viewId)] === true;
}

/**
 * Which shape this device shows the dashboard in.
 *
 * The same kind of fact as which tab it has selected: it belongs to the person
 * at the screen, not to the workspace. It is stored once per device rather than
 * per server, because the dashboard spans every attached server and there is no
 * one server whose key it could hang from.
 *
 * A hint like everything else here — an unreadable, disabled, or nonsense value
 * is the List view and no error.
 */
const DASHBOARD_VIEW_MODE_STORAGE_KEY = 'terminay.view.dashboard-mode.v1';

export function rememberDashboardViewMode(mode: DashboardViewMode): void {
	try {
		globalThis.localStorage?.setItem(DASHBOARD_VIEW_MODE_STORAGE_KEY, mode);
	} catch {
		/* A device that cannot remember still works; it just starts on List. */
	}
}

export function recallDashboardViewMode(): DashboardViewMode {
	try {
		const raw = globalThis.localStorage?.getItem(
			DASHBOARD_VIEW_MODE_STORAGE_KEY,
		);
		return isDashboardViewMode(raw) ? raw : DEFAULT_DASHBOARD_VIEW_MODE;
	} catch {
		return DEFAULT_DASHBOARD_VIEW_MODE;
	}
}

/**
 * Which launcher the compact switcher's split new-terminal control repeats.
 *
 * A device hint keyed by server, since each server lists its own launchers:
 * `shell` for the default shell or a launcher id. A launcher the server no
 * longer lists, or a value this device cannot read, is the default shell.
 */
const COMPACT_LAUNCHER_STORAGE_KEY = 'terminay.view.compact-launcher.v1';

export const COMPACT_SHELL_LAUNCHER = 'shell';

function readCompactLaunchers(): Record<string, string> {
	try {
		const raw = globalThis.localStorage?.getItem(COMPACT_LAUNCHER_STORAGE_KEY);
		if (raw == null) return {};
		const parsed: unknown = JSON.parse(raw);
		if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
			return {};
		return Object.fromEntries(
			Object.entries(parsed).filter(
				(entry): entry is [string, string] => typeof entry[1] === 'string',
			),
		);
	} catch {
		return {};
	}
}

export function rememberCompactLauncher(
	serverId: string,
	launcherId: string,
): void {
	try {
		globalThis.localStorage?.setItem(
			COMPACT_LAUNCHER_STORAGE_KEY,
			JSON.stringify({ ...readCompactLaunchers(), [serverId]: launcherId }),
		);
	} catch {
		/* A device that cannot remember repeats the default shell. */
	}
}

/** The remembered launcher, resolved against what the server lists now. */
export function recallCompactLauncher(
	serverId: string,
	availableLauncherIds: readonly string[],
): string {
	const stored = readCompactLaunchers()[serverId];
	return stored !== undefined && availableLauncherIds.includes(stored)
		? stored
		: COMPACT_SHELL_LAUNCHER;
}

/**
 * Whether this device bands the Board by project.
 *
 * The same kind of hint as the view mode it refines, and kept beside it for the
 * same reason. Anything other than a stored `true` is the ungrouped Board.
 */
const DASHBOARD_BOARD_GROUPED_STORAGE_KEY =
	'terminay.view.dashboard-board-grouped.v1';

export function rememberDashboardBoardGrouped(grouped: boolean): void {
	try {
		globalThis.localStorage?.setItem(
			DASHBOARD_BOARD_GROUPED_STORAGE_KEY,
			grouped ? 'true' : 'false',
		);
	} catch {
		/* A device that cannot remember still works; it starts ungrouped. */
	}
}

export function recallDashboardBoardGrouped(): boolean {
	try {
		return (
			globalThis.localStorage?.getItem(DASHBOARD_BOARD_GROUPED_STORAGE_KEY) ===
			'true'
		);
	} catch {
		return false;
	}
}

/**
 * Whether this device keeps the Board's Untracked column collapsed.
 *
 * It holds tabs the person chose not to watch, so it starts collapsed: only a
 * stored `false` opens it.
 */
const DASHBOARD_BOARD_UNTRACKED_COLLAPSED_STORAGE_KEY =
	'terminay.view.dashboard-board-untracked-collapsed.v1';

export function rememberDashboardBoardUntrackedCollapsed(
	collapsed: boolean,
): void {
	try {
		globalThis.localStorage?.setItem(
			DASHBOARD_BOARD_UNTRACKED_COLLAPSED_STORAGE_KEY,
			collapsed ? 'true' : 'false',
		);
	} catch {
		/* A device that cannot remember still works; the column starts collapsed. */
	}
}

export function recallDashboardBoardUntrackedCollapsed(): boolean {
	try {
		return (
			globalThis.localStorage?.getItem(
				DASHBOARD_BOARD_UNTRACKED_COLLAPSED_STORAGE_KEY,
			) !== 'false'
		);
	} catch {
		return true;
	}
}

/**
 * Whether this device shows Home's sidebar.
 *
 * Kept apart from every project's sidebar visibility: Home is not a project, so
 * toggling one never touches the other. Stored once per device, like the
 * dashboard view mode, because Home spans every attached server. A device with
 * no answer — or one that cannot read it — shows the sidebar open.
 */
const HOME_SIDEBAR_VISIBLE_STORAGE_KEY =
	'terminay.view.home-sidebar-visible.v1';

export function rememberHomeSidebarVisible(visible: boolean): void {
	try {
		globalThis.localStorage?.setItem(
			HOME_SIDEBAR_VISIBLE_STORAGE_KEY,
			visible ? 'true' : 'false',
		);
	} catch {
		/* A device that cannot remember still works; it starts with it open. */
	}
}

export function recallHomeSidebarVisible(): boolean {
	try {
		return (
			globalThis.localStorage?.getItem(HOME_SIDEBAR_VISIBLE_STORAGE_KEY) !==
			'false'
		);
	} catch {
		return true;
	}
}

/**
 * Whether a bot tab's Chat shows its context rail on this device.
 *
 * One answer for every bot, kept on the device like the pane widths beside
 * it; it never travels to a server. A device with no answer, or one it cannot
 * read, shows the rail.
 */
export const BOT_RAIL_VISIBLE_STORAGE_KEY = 'terminay.view.bot-rail-visible.v1';

export function rememberBotRailVisible(visible: boolean): void {
	try {
		globalThis.localStorage?.setItem(
			BOT_RAIL_VISIBLE_STORAGE_KEY,
			visible ? 'true' : 'false',
		);
	} catch {
		/* A device that cannot remember still works; it shows the rail. */
	}
}

/** The stored answer read as a choice: only an explicit `false` hides. */
export function parseBotRailVisible(raw: string | null | undefined): boolean {
	return raw !== 'false';
}

export function recallBotRailVisible(): boolean {
	try {
		return parseBotRailVisible(
			globalThis.localStorage?.getItem(BOT_RAIL_VISIBLE_STORAGE_KEY),
		);
	} catch {
		return true;
	}
}

/**
 * How Home's Bots section draws its bots on this device: cards in a grid, or
 * rows in a list. A device with no answer, or one it cannot read, shows Grid.
 */
export const BOTS_SECTION_VIEW_STORAGE_KEY = 'terminay.view.bots-section.v1';

export const BOTS_SECTION_VIEWS = ['grid', 'list'] as const;
export type BotsSectionView = (typeof BOTS_SECTION_VIEWS)[number];
export const DEFAULT_BOTS_SECTION_VIEW: BotsSectionView = 'grid';

/** The stored answer read as a view: anything but a known one is Grid. */
export function parseBotsSectionView(
	raw: string | null | undefined,
): BotsSectionView {
	return (BOTS_SECTION_VIEWS as readonly unknown[]).includes(raw)
		? (raw as BotsSectionView)
		: DEFAULT_BOTS_SECTION_VIEW;
}

export function rememberBotsSectionView(view: BotsSectionView): void {
	try {
		globalThis.localStorage?.setItem(BOTS_SECTION_VIEW_STORAGE_KEY, view);
	} catch {
		/* A device that cannot remember still works; it starts on Grid. */
	}
}

export function recallBotsSectionView(): BotsSectionView {
	try {
		return parseBotsSectionView(
			globalThis.localStorage?.getItem(BOTS_SECTION_VIEW_STORAGE_KEY),
		);
	} catch {
		return DEFAULT_BOTS_SECTION_VIEW;
	}
}

/**
 * How wide this device draws each resizable column.
 *
 * A width is the device's, not a project's: the Folders tree has one width and
 * the project sidebar another, shared by every project, so switching projects
 * never makes a column jump. Home's sidebar keeps its own, and so does the
 * detail preview beside Home's Pull Requests and Issues lists, which both
 * sections share, and so does the Bots rail, which the Bots section and every
 * bot tab share. A bot's thread panel and Files preview each keep their own,
 * and its Sessions and Memories lists share one; every bot shares all three.
 * Nothing here travels to a server. A device with no answer, or an answer it
 * cannot read, uses the column's default.
 */
export type ResizableColumn =
	| 'folders'
	| 'sidebar'
	| 'home'
	| 'forgeDetail'
	| 'botsRail'
	| 'botThread'
	| 'botList'
	| 'botFilesPreview';

export const COLUMN_WIDTHS_STORAGE_KEY = 'terminay.view.column-widths.v1';

/** Home's sidebar is a short menu, so it starts narrower than a project's. */
export const DEFAULT_COLUMN_WIDTHS: Readonly<Record<ResizableColumn, number>> =
	{
		folders: 232,
		sidebar: 280,
		home: 220,
		forgeDetail: 380,
		botsRail: 300,
		botThread: 400,
		botList: 340,
		botFilesPreview: 360,
	};

const MINIMUM_COLUMN_WIDTH = 30;
const MAXIMUM_COLUMN_WIDTH = 2_000;
const RESIZABLE_COLUMNS = Object.keys(
	DEFAULT_COLUMN_WIDTHS,
) as ResizableColumn[];

/** The widths a stored value holds, with each missing or unusable one left
 * out. Shared with the listener that follows another window's resize. */
export function parseColumnWidths(
	raw: string | null | undefined,
): Partial<Record<ResizableColumn, number>> {
	if (raw === null || raw === undefined) return {};
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
			return {};
		const widths: Partial<Record<ResizableColumn, number>> = {};
		for (const column of RESIZABLE_COLUMNS) {
			const width = (parsed as Record<string, unknown>)[column];
			if (
				Number.isSafeInteger(width) &&
				(width as number) >= MINIMUM_COLUMN_WIDTH &&
				(width as number) <= MAXIMUM_COLUMN_WIDTH
			)
				widths[column] = width as number;
		}
		return widths;
	} catch {
		return {};
	}
}

function readColumnWidths(): Partial<Record<ResizableColumn, number>> {
	try {
		return parseColumnWidths(
			globalThis.localStorage?.getItem(COLUMN_WIDTHS_STORAGE_KEY),
		);
	} catch {
		return {};
	}
}

export function recallColumnWidth(column: ResizableColumn): number {
	return readColumnWidths()[column] ?? DEFAULT_COLUMN_WIDTHS[column];
}

export function rememberColumnWidth(
	column: ResizableColumn,
	width: number,
): void {
	const rounded = Math.min(
		MAXIMUM_COLUMN_WIDTH,
		Math.max(MINIMUM_COLUMN_WIDTH, Math.round(width)),
	);
	try {
		globalThis.localStorage?.setItem(
			COLUMN_WIDTHS_STORAGE_KEY,
			JSON.stringify({ ...readColumnWidths(), [column]: rounded }),
		);
	} catch {
		/* A device that cannot remember still works; it starts at the default. */
	}
}

/**
 * Which Home section this device last showed, from before Home had tabs. It is
 * read once, to choose the tab a device with no remembered arrangement opens
 * on, and is never written.
 */
const HOME_SECTION_STORAGE_KEY = 'terminay.view.home-section.v1';

export function recallHomeSection(): HomeSection {
	try {
		const raw = globalThis.localStorage?.getItem(HOME_SECTION_STORAGE_KEY);
		return isHomeSection(raw) ? raw : DEFAULT_HOME_SECTION;
	} catch {
		return DEFAULT_HOME_SECTION;
	}
}

/**
 * The Home tabs this device had open, and how they were arranged.
 *
 * Home's arrangement is this device's alone (ADR-0040), so unlike a project's
 * layout it is kept here as the tab host's own document. It is a hint like
 * everything else in this module: what comes back has been reduced to tabs
 * Home can still name, and anything unreadable is simply no arrangement.
 */
const HOME_LAYOUT_STORAGE_KEY = 'terminay.view.home-layout.v1';

export function rememberHomeLayout(layout: unknown): void {
	try {
		globalThis.localStorage?.setItem(
			HOME_LAYOUT_STORAGE_KEY,
			JSON.stringify(layout),
		);
	} catch {
		/* A device that cannot remember still works; it starts on Home's tab. */
	}
}

export function recallHomeLayout(): Record<string, unknown> | undefined {
	try {
		const raw = globalThis.localStorage?.getItem(HOME_LAYOUT_STORAGE_KEY);
		if (typeof raw !== 'string') return undefined;
		return sanitizeHomeLayout(JSON.parse(raw));
	} catch {
		return undefined;
	}
}

/** The tab a device with no remembered arrangement opens Home on. */
export function recallDefaultHomeTab(): HomeTabDescriptor {
	return { kind: 'section', section: recallHomeSection() };
}

export interface AdoptedTerminalActivation {
	/** True when this device asked for the terminal: a tab dragged into this
	 * project, or a terminal this device created. False when it merely appeared
	 * because another device created it. */
	readonly requestedLocally: boolean;
	/** False when this device has nothing selected and would otherwise show a
	 * blank workspace. */
	readonly hasActivePanel: boolean;
	/** The session this device had selected last time it saw this project. */
	readonly rememberedSessionId?: string | undefined;
	readonly sessionId: string;
}

/**
 * Whether adopting a terminal should make it the active tab.
 *
 * The default is no. A terminal appearing is a workspace fact, and acting on it
 * drags this device off whatever it was reading — the remote jumping to a
 * terminal the desktop just created. Three cases override that:
 */
export function shouldActivateAdoptedTerminal(
	options: AdoptedTerminalActivation,
): boolean {
	// This device asked for it. Focusing what you just created or dragged is the
	// whole point.
	if (options.requestedLocally) return true;
	// This device is showing nothing. It has no view to protect and must land
	// somewhere, so the first terminal it adopts becomes its default rather than
	// whatever another device is looking at.
	if (!options.hasActivePanel) return true;
	// This is the tab this device was on before it reconnected. Restoring it is
	// this device's own past choice, not another device's present one.
	return (
		options.rememberedSessionId !== undefined &&
		options.rememberedSessionId === options.sessionId
	);
}

/**
 * How far this device has read each bot's chat, as the highest message
 * sequence it has shown and then left. Which messages one device has looked at
 * is that device's business, exactly like the selected tab.
 */
const BOT_READ_STORAGE_KEY = 'terminay.view.bot-chat-read.v1';
const MAX_REMEMBERED_BOTS = 64;

function readBotReads(): Record<string, number> {
	try {
		const raw = globalThis.localStorage?.getItem(BOT_READ_STORAGE_KEY);
		if (raw === null || raw === undefined) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
			return {};
		return Object.fromEntries(
			Object.entries(parsed).filter(
				(entry): entry is [string, number] =>
					Number.isSafeInteger(entry[1]) && (entry[1] as number) >= 0,
			),
		);
	} catch {
		return {};
	}
}

/** The last message sequence read on this device, or undefined if never seen. */
export function recallBotChatRead(botId: string): number | undefined {
	if (botId.length === 0) return undefined;
	return readBotReads()[botId];
}

export function rememberBotChatRead(botId: string, sequence: number): void {
	if (botId.length === 0 || !Number.isSafeInteger(sequence) || sequence < 0)
		return;
	const all = readBotReads();
	if (all[botId] === sequence) return;
	delete all[botId];
	all[botId] = sequence;
	try {
		globalThis.localStorage?.setItem(
			BOT_READ_STORAGE_KEY,
			JSON.stringify(
				Object.fromEntries(Object.entries(all).slice(-MAX_REMEMBERED_BOTS)),
			),
		);
	} catch {
		/* A device that cannot remember shows no unread divider. */
	}
}

/**
 * The What's New post this device last opened (ADR-0137). Device presentation
 * only: another device keeps its own, and nothing reaches a server.
 */
const WHATS_NEW_VIEWED_STORAGE_KEY = 'terminay.view.whats-new-viewed.v1';
const WHATS_NEW_POST_ID = /^\d{4}-(0[1-9]|1[0-2])$/;

export function recallWhatsNewViewed(): string | undefined {
	try {
		const raw = globalThis.localStorage?.getItem(WHATS_NEW_VIEWED_STORAGE_KEY);
		return typeof raw === 'string' && WHATS_NEW_POST_ID.test(raw)
			? raw
			: undefined;
	} catch {
		return undefined;
	}
}

export function rememberWhatsNewViewed(postId: string): void {
	if (!WHATS_NEW_POST_ID.test(postId)) return;
	try {
		globalThis.localStorage?.setItem(WHATS_NEW_VIEWED_STORAGE_KEY, postId);
	} catch {
		/* A device that cannot remember shows the dot again next time. */
	}
}
