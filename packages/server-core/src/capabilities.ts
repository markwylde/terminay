import {
	FEATURE_CAPABILITIES,
	type FeatureCapability,
	SERVER_DESKTOP_PREFIX,
	SERVER_UPGRADE_OPERATIONS,
	TERMINAL_OPEN_PATH_OPERATIONS,
} from '@terminay/protocol';

const TERMINAL_OPEN_PATH_OPERATION_NAMES: ReadonlySet<string> = new Set(
	Object.values(TERMINAL_OPEN_PATH_OPERATIONS),
);

/**
 * Connection mechanics: health, liveness, event subscription, and the hello
 * itself. They are not features, so they are never advertised as a versioned
 * feature capability and never gate a feature client.
 */
export const CONNECTION_MECHANICS = 'connection.mechanics' as const;

export type OperationCapability =
	| FeatureCapability
	| typeof CONNECTION_MECHANICS;

/**
 * The operation namespace table. Every operation a composed server registers
 * belongs to exactly one declared capability; a namespace that cannot be
 * classified is a bug in this table, never a reason to leave the operation
 * unclassified.
 */
const OPERATION_NAMESPACES: ReadonlyMap<string, OperationCapability> = new Map<
	string,
	OperationCapability
>([
	['workspace', FEATURE_CAPABILITIES.workspace],
	['project', FEATURE_CAPABILITIES.workspace],
	['panel', FEATURE_CAPABILITIES.workspace],
	['view', FEATURE_CAPABILITIES.workspace],
	['recent', FEATURE_CAPABILITIES.projectStartChoice],
	['fs', FEATURE_CAPABILITIES.projectStartChoice],
	['terminal', FEATURE_CAPABILITIES.terminal],
	['terminals', FEATURE_CAPABILITIES.terminal],
	['terminal-titles', FEATURE_CAPABILITIES.terminalTitles],
	['files', FEATURE_CAPABILITIES.files],
	['file', FEATURE_CAPABILITIES.files],
	['docs', FEATURE_CAPABILITIES.files],
	['documentation', FEATURE_CAPABILITIES.files],
	['mdx', FEATURE_CAPABILITIES.files],
	['git', FEATURE_CAPABILITIES.git],
	['worktree', FEATURE_CAPABILITIES.git],
	['forge', FEATURE_CAPABILITIES.forge],
	['agent', FEATURE_CAPABILITIES.agents],
	['agents', FEATURE_CAPABILITIES.agents],
	['activity', FEATURE_CAPABILITIES.agents],
	['notifications', FEATURE_CAPABILITIES.notifications],
	['push', FEATURE_CAPABILITIES.push],
	['settings', FEATURE_CAPABILITIES.settings],
	['shell-profiles', FEATURE_CAPABILITIES.settings],
	['macros', FEATURE_CAPABILITIES.macros],
	['automations', FEATURE_CAPABILITIES.automations],
	['bots', FEATURE_CAPABILITIES.bots],
	['recordings', FEATURE_CAPABILITIES.recording],
	['recording', FEATURE_CAPABILITIES.recording],
	['ai', FEATURE_CAPABILITIES.dictation],
	['dictation', FEATURE_CAPABILITIES.dictation],
	['extensions', FEATURE_CAPABILITIES.extensions],
	['extension', FEATURE_CAPABILITIES.extensions],
	['language', FEATURE_CAPABILITIES.language],
	['workspace-view', FEATURE_CAPABILITIES.workspaceView],
	['mcp', FEATURE_CAPABILITIES.mcpApprovals],
	['app-windows', FEATURE_CAPABILITIES.appWindows],
	['host-stats', FEATURE_CAPABILITIES.hostStats],
	['server-performance', FEATURE_CAPABILITIES.serverPerformance],
	['server-diagnostics', FEATURE_CAPABILITIES.serverDiagnostics],
	['server', CONNECTION_MECHANICS],
	['events', CONNECTION_MECHANICS],
	['connection', CONNECTION_MECHANICS],
]);

/**
 * The capability an operation belongs to, or `undefined` when the namespace is
 * unknown. Callers treat `undefined` as a composition error rather than as an
 * ungated operation.
 */
export function capabilityOf(
	operation: string,
): OperationCapability | undefined {
	if (typeof operation !== 'string' || operation.length === 0) return undefined;
	if (
		[
			'bots.triggers.test',
			'bots.triggers.memory',
			'bots.triggers.reset',
			'bots.triggers.retry',
			'bots.enable',
		].includes(operation)
	)
		return FEATURE_CAPABILITIES.botSources;
	if (operation === 'bots.reorder') return FEATURE_CAPABILITIES.botOrder;
	if (operation === 'bots.messages.search')
		return FEATURE_CAPABILITIES.botMessageSearch;
	if (operation === 'bots.sessions.page')
		return FEATURE_CAPABILITIES.botSessionPages;
	if (operation.startsWith('bots.bookmarks.'))
		return FEATURE_CAPABILITIES.botBookmarks;
	// Opening a selected path is negotiated apart from the terminal itself
	// (ADR-0160).
	if (TERMINAL_OPEN_PATH_OPERATION_NAMES.has(operation))
		return FEATURE_CAPABILITIES.terminalOpenPath;
	// The server desktop is a feature a server may not serve. Everything
	// under its prefix belongs to it, before the bare `server` namespace of
	// the connection mechanics is considered.
	if (operation.startsWith(SERVER_DESKTOP_PREFIX))
		return FEATURE_CAPABILITIES.serverDesktop;
	// The view mirror is negotiated apart from the windows it mirrors.
	if (operation.startsWith('app-windows.mirror.'))
		return FEATURE_CAPABILITIES.appWindowMirror;
	// Attempts are negotiated apart from the status, so a client of another
	// release reads the status alone (ADR-0125).
	if (
		operation === SERVER_UPGRADE_OPERATIONS.attempt ||
		operation.startsWith(`${SERVER_UPGRADE_OPERATIONS.attempt}.`)
	)
		return FEATURE_CAPABILITIES.serverUpgradeAttempts;
	// The server's own upgrade is a feature a server may not serve, so it is
	// classified apart from the connection mechanics it shares a namespace with.
	if (
		operation === SERVER_UPGRADE_OPERATIONS.event ||
		operation.startsWith(`${SERVER_UPGRADE_OPERATIONS.event}.`)
	)
		return FEATURE_CAPABILITIES.serverUpgrade;
	const namespace = operation.split('.', 1)[0] ?? '';
	return OPERATION_NAMESPACES.get(namespace);
}

/** True when the capability is a feature a server advertises in its hello. */
export function isFeatureCapability(
	capability: OperationCapability,
): capability is FeatureCapability {
	return capability !== CONNECTION_MECHANICS;
}
