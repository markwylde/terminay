import type { TerminayVersionRange } from './host.js';
import type { IncompatibleVersionEnvelope, ServerHello } from './types.js';
import { PROTOCOL_MAX_VERSION, PROTOCOL_MIN_VERSION } from './types.js';

/**
 * Versioned feature capabilities. A server advertises the ones it serves in
 * its hello; a client declares the ones it requires and the ones it can do
 * without. The application-protocol version is a separate, coarser gate.
 */
export const FEATURE_CAPABILITIES = Object.freeze({
	workspace: 'workspace.v1',
	terminal: 'terminal.v1',
	files: 'files.v1',
	git: 'git.v1',
	/** Pull requests and issues read from forge sources that extensions
	 * contribute, pulled on demand (ADR-0106). */
	forge: 'forge.v1',
	agents: 'agents.v1',
	settings: 'settings.v1',
	macros: 'macros.v1',
	macroBodyWrites: 'macros.body-writes',
	/** Workflow templates and the per-terminal workflows an agent reports
	 * progress on (ADR-0097). */
	workflows: 'workflows.v1',
	automations: 'automations.v1',
	bots: 'bots.v1',
	botSources: 'bots.sources.v1',
	/** A server keeps its bots in a user's order and reorders them on
	 * `bots.reorder` (ADR-0181). */
	botOrder: 'bots.order.v1',
	/** A server searches every bot's message log in one bounded query,
	 * `bots.messages.search` (ADR-0191). */
	botMessageSearch: 'bots.messages.search.v1',
	/** A server keeps the user's bookmarks of bot messages and threads
	 * (bot-bookmarks). */
	botBookmarks: 'bots.bookmarks.v1',
	/** A server pages a bot's sessions from an index, `bots.sessions.page`
	 * (ADR-0200). */
	botSessionPages: 'bots.sessions.page.v1',
	/** Server-owned MCP permission approvals answered inline by clients. */
	mcpApprovals: 'mcp-approvals.v1',
	/** Server-owned app windows shown beside the terminal that opened them. */
	appWindows: 'app-windows.v1',
	/** A terminal's app-window views mirrored live to the clients not controlling it. */
	appWindowMirror: 'app-window-mirror.v1',
	/** Files a person attaches to a message they send from an app window. */
	appWindowAttachments: 'app-window-attachments.v1',
	/** Files dropped on a terminal are streamed to the terminal's own server and
	 * become paths there (ADR-0113). */
	terminalFileDrop: 'terminal-file-drop.v1',
	/** A selected path is resolved by the terminal's own server, and a file
	 * outside the project is read through a single-file grant (ADR-0160). */
	terminalOpenPath: 'terminal-open-path.v1',
	/** An MCP agent reads and arranges the panes of the window it is talking
	 * from, which that window applies and answers (ADR-0070). */
	workspaceView: 'workspace-view.v1',
	recording: 'recording.v1',
	/** Workspace terminal creation applies the server's recording policy before spawn. */
	workspaceAutoRecording: 'workspace-auto-recording.v1',
	dictation: 'dictation.v1',
	extensions: 'extensions.v1',
	language: 'language.v1',
	/** A workspace change travels as the change record of its commit, on the
	 * change event and in the delta, instead of as the resulting state. */
	workspaceChanges: 'workspace-changes.v1',
	/** The title each terminal displays, published live as the server resolves
	 * it rather than as a field of workspace state. */
	terminalTitles: 'terminal-titles.v1',
	/** The launchers a new terminal can start, such as an installed coding
	 * agent, listed by `terminal.launchers` and named in `terminal.create`
	 * (ADR-0073). */
	terminalLaunchers: 'terminal-launchers.v1',
	/** Notifications the server owns and publishes after a settle period,
	 * instead of each client deriving them from terminal activity. */
	notifications: 'notifications.v1',
	/** Web Push to a paired device's installed PWA: enrolment, and whether a
	 * window is being looked at. */
	push: 'push.v1',
	/** The server's own upgrade: whether its channel carries a newer release,
	 * and a paired device asking for it to be installed (ADR-0062). */
	serverUpgrade: 'server.upgrade',
	/** Each upgrade is an attempt with an identity, published apart from the
	 * status so that a client which predates attempts reads the status as it
	 * always has (ADR-0125). */
	serverUpgradeAttempts: 'server.upgrade.attempts',
	/** A project created without a root waits for a start choice, and the
	 * server keeps recent project folders and browses its own folders for a
	 * root (ADR-0066). A connection that does not negotiate it gets a project
	 * created in the server's default folder instead. */
	projectStartChoice: 'project-start-choice.v1',
	/** Live CPU, memory, network and disk figures for the server's own host,
	 * sampled only while a client watches. */
	hostStats: 'host-stats.v1',
	/** The server's own process and terminal usage, measured only when a
	 * client asks (ADR-0211). */
	serverPerformance: 'server-performance.v1',
	/** Records kept, and layout reports taken, while the server's one
	 * diagnostics switch is on (ADR-0224). */
	serverDiagnostics: 'server-diagnostics.v1',
	/** One virtual desktop on a standalone server's own host, shown to the
	 * clients attached to it and reached only through Terminay. */
	serverDesktop: 'server-desktop.v1',
	/** Liveness and health are connection mechanics, not features. */
	heartbeat: 'connection.heartbeat',
	health: 'server.health',
} as const);

export type FeatureCapability =
	(typeof FEATURE_CAPABILITIES)[keyof typeof FEATURE_CAPABILITIES];

/** What a workspace bundle's client needs from any server it attaches to.
 * Declared in the bundle manifest and carried in the client hello. */
export interface ServerCompatibilityRequirements {
	readonly protocol: TerminayVersionRange;
	readonly requiredCapabilities: readonly string[];
	readonly optionalCapabilities: readonly string[];
}

/** The requirements every workspace bundle built from this client declares. */
export const CLIENT_SERVER_COMPATIBILITY: ServerCompatibilityRequirements =
	Object.freeze({
		protocol: Object.freeze({
			minimum: PROTOCOL_MIN_VERSION,
			maximum: PROTOCOL_MAX_VERSION,
		}),
		requiredCapabilities: Object.freeze([
			FEATURE_CAPABILITIES.workspace,
			FEATURE_CAPABILITIES.terminal,
			FEATURE_CAPABILITIES.files,
		]),
		optionalCapabilities: Object.freeze([
			FEATURE_CAPABILITIES.workspaceChanges,
			FEATURE_CAPABILITIES.workspaceAutoRecording,
			FEATURE_CAPABILITIES.terminalTitles,
			FEATURE_CAPABILITIES.terminalLaunchers,
			FEATURE_CAPABILITIES.notifications,
			FEATURE_CAPABILITIES.push,
			FEATURE_CAPABILITIES.serverUpgrade,
			FEATURE_CAPABILITIES.serverUpgradeAttempts,
			FEATURE_CAPABILITIES.agents,
			FEATURE_CAPABILITIES.git,
			FEATURE_CAPABILITIES.forge,
			FEATURE_CAPABILITIES.settings,
			FEATURE_CAPABILITIES.macros,
			FEATURE_CAPABILITIES.automations,
			FEATURE_CAPABILITIES.bots,
			FEATURE_CAPABILITIES.botSources,
			FEATURE_CAPABILITIES.botOrder,
			FEATURE_CAPABILITIES.botMessageSearch,
			FEATURE_CAPABILITIES.botBookmarks,
			FEATURE_CAPABILITIES.botSessionPages,
			FEATURE_CAPABILITIES.mcpApprovals,
			FEATURE_CAPABILITIES.appWindows,
			FEATURE_CAPABILITIES.appWindowMirror,
			FEATURE_CAPABILITIES.appWindowAttachments,
			FEATURE_CAPABILITIES.terminalFileDrop,
			FEATURE_CAPABILITIES.terminalOpenPath,
			FEATURE_CAPABILITIES.workspaceView,
			FEATURE_CAPABILITIES.recording,
			FEATURE_CAPABILITIES.dictation,
			FEATURE_CAPABILITIES.extensions,
			FEATURE_CAPABILITIES.language,
			// Sent so a project created without a root waits for a start choice
			// this bundle can present; a server without it creates the project
			// in its default folder, as before.
			FEATURE_CAPABILITIES.projectStartChoice,
			FEATURE_CAPABILITIES.hostStats,
			FEATURE_CAPABILITIES.serverPerformance,
			FEATURE_CAPABILITIES.serverDiagnostics,
			FEATURE_CAPABILITIES.serverDesktop,
		]),
	});

export type ConnectionCompatibility =
	| Readonly<{
			state: 'compatible';
			serverVersion: string;
			capabilities: readonly string[];
	  }>
	| Readonly<{
			state: 'degraded';
			serverVersion: string;
			capabilities: readonly string[];
			missingOptionalCapabilities: readonly string[];
	  }>
	| Readonly<{
			state: 'incompatible';
			reason: 'protocol' | 'capability';
			/** Which side has to move for the pair to work. */
			upgrade: 'server' | 'client';
			serverVersion?: string;
			serverProtocol?: TerminayVersionRange;
			missingRequiredCapabilities?: readonly string[];
			message: string;
	  }>;

const CAPABILITY = /^[a-z][a-z0-9.-]{0,63}$/u;

export function parseServerCompatibilityRequirements(
	value: unknown,
): ServerCompatibilityRequirements {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw new TypeError('invalid server compatibility requirements');
	const record = value as Record<string, unknown>;
	const protocol = record.protocol;
	if (
		typeof protocol !== 'object' ||
		protocol === null ||
		Array.isArray(protocol) ||
		!isVersion((protocol as Record<string, unknown>).minimum) ||
		!isVersion((protocol as Record<string, unknown>).maximum) ||
		((protocol as Record<string, number>).minimum as number) >
			((protocol as Record<string, number>).maximum as number)
	)
		throw new TypeError('invalid server compatibility protocol range');
	const required = capabilityList(
		record.requiredCapabilities,
		'requiredCapabilities',
	);
	const optional = capabilityList(
		record.optionalCapabilities,
		'optionalCapabilities',
	);
	if (required.some((capability) => optional.includes(capability)))
		throw new TypeError('a capability cannot be both required and optional');
	return Object.freeze({
		protocol: Object.freeze({
			minimum: (protocol as Record<string, number>).minimum as number,
			maximum: (protocol as Record<string, number>).maximum as number,
		}),
		requiredCapabilities: Object.freeze(required),
		optionalCapabilities: Object.freeze(optional),
	});
}

/** Classifies one server against the client's requirements. The host never
 * runs this; it is the bundle's client that knows what it needs. */
export function evaluateServerCompatibility(
	requirements: ServerCompatibilityRequirements,
	hello: ServerHello | IncompatibleVersionEnvelope,
): ConnectionCompatibility {
	if (hello.type === 'incompatible_version') {
		const serverProtocol = {
			minimum: hello.supportedMin,
			maximum: hello.supportedMax,
		};
		const upgrade =
			hello.supportedMax < requirements.protocol.minimum ? 'server' : 'client';
		return Object.freeze({
			state: 'incompatible',
			reason: 'protocol',
			upgrade,
			serverProtocol,
			message:
				upgrade === 'server'
					? `This server speaks protocol ${hello.supportedMin}–${hello.supportedMax}; this Terminay needs at least ${requirements.protocol.minimum}. Update the server.`
					: `This server needs protocol ${hello.supportedMin}–${hello.supportedMax}; this Terminay speaks up to ${requirements.protocol.maximum}. Update Terminay.`,
		});
	}
	if (
		hello.protocolVersion < requirements.protocol.minimum ||
		hello.protocolVersion > requirements.protocol.maximum
	) {
		const upgrade =
			hello.protocolVersion < requirements.protocol.minimum
				? 'server'
				: 'client';
		return Object.freeze({
			state: 'incompatible',
			reason: 'protocol',
			upgrade,
			serverVersion: hello.serverVersion,
			serverProtocol: {
				minimum: hello.protocolVersion,
				maximum: hello.protocolVersion,
			},
			message:
				upgrade === 'server'
					? `Server ${hello.serverVersion} speaks protocol ${hello.protocolVersion}; this Terminay needs at least ${requirements.protocol.minimum}. Update the server.`
					: `Server ${hello.serverVersion} speaks protocol ${hello.protocolVersion}; this Terminay speaks up to ${requirements.protocol.maximum}. Update Terminay.`,
		});
	}
	const advertised = new Set(hello.capabilities);
	const missingRequired = requirements.requiredCapabilities.filter(
		(capability) => !advertised.has(capability),
	);
	if (missingRequired.length > 0) {
		return Object.freeze({
			state: 'incompatible',
			reason: 'capability',
			upgrade: 'server',
			serverVersion: hello.serverVersion,
			missingRequiredCapabilities: Object.freeze(missingRequired),
			message: `Server ${hello.serverVersion} does not provide ${missingRequired.join(', ')}. Update the server.`,
		});
	}
	const missingOptional = requirements.optionalCapabilities.filter(
		(capability) => !advertised.has(capability),
	);
	if (missingOptional.length > 0) {
		return Object.freeze({
			state: 'degraded',
			serverVersion: hello.serverVersion,
			capabilities: Object.freeze([...hello.capabilities]),
			missingOptionalCapabilities: Object.freeze(missingOptional),
		});
	}
	return Object.freeze({
		state: 'compatible',
		serverVersion: hello.serverVersion,
		capabilities: Object.freeze([...hello.capabilities]),
	});
}

function isVersion(value: unknown): value is number {
	return (
		typeof value === 'number' &&
		Number.isSafeInteger(value) &&
		value >= 0 &&
		value <= 65_535
	);
}

function capabilityList(value: unknown, field: string): string[] {
	if (!Array.isArray(value) || value.length > 256)
		throw new TypeError(`invalid ${field}`);
	const list = value.map((entry) => {
		if (typeof entry !== 'string' || !CAPABILITY.test(entry))
			throw new TypeError(`invalid ${field}`);
		return entry;
	});
	if (new Set(list).size !== list.length)
		throw new TypeError(`duplicate ${field}`);
	return list;
}
