/**
 * Plain names for the features a server advertises (design-system rule 43).
 *
 * A capability id such as `server-desktop.v1` is a protocol detail: people see
 * what it does, never the id. Every capability has a name here, so a new one
 * cannot be added to the protocol without one.
 */

// A type import only: this module is loaded by tests that run without the
// protocol package built. The Record type still demands a name for every
// capability the protocol declares, and rejects any id it does not.
import type { FeatureCapability } from '@terminay/protocol';

const FEATURE_NAMES: Readonly<Record<FeatureCapability, string>> = Object.freeze({
	'workspace.v1': 'Workspaces',
	'terminal.v1': 'Terminals',
	'files.v1': 'Files',
	'git.v1': 'Git',
	'forge.v1': 'Pull requests and issues',
	'agents.v1': 'Agents',
	'settings.v1': 'Server settings',
	'macros.v1': 'Macros',
	'workflows.v1': 'Workflows',
	'automations.v1': 'Automations',
	'bots.v1': 'Bots',
	'bots.sources.v1': 'Bot sources',
	'bots.order.v1': 'Bot ordering',
	'bots.messages.search.v1': 'Bot message search',
	'bots.bookmarks.v1': 'Bot bookmarks',
	'bots.sessions.page.v1': 'Bot session history',
	'mcp-approvals.v1': 'MCP approvals',
	'app-windows.v1': 'App windows',
	'app-window-mirror.v1': 'Mirrored app windows',
	'app-window-attachments.v1': 'App window attachments',
	'terminal-file-drop.v1': 'Dropping files on terminals',
	'terminal-open-path.v1': 'Opening paths from terminals',
	'workspace-view.v1': 'Agent window layout',
	'recording.v1': 'Recordings',
	'workspace-auto-recording.v1': 'Record new terminals from startup',
	'dictation.v1': 'Dictation',
	'extensions.v1': 'Extensions',
	'language.v1': 'Language features',
	'workspace-changes.v1': 'Live workspace updates',
	'terminal-titles.v1': 'Live terminal titles',
	'terminal-launchers.v1': 'Terminal launchers',
	'notifications.v1': 'Notifications',
	'push.v1': 'Push notifications',
	'server.upgrade': 'Server upgrades',
	'server.upgrade.attempts': 'Upgrade progress',
	'project-start-choice.v1': 'New project start choice',
	'host-stats.v1': 'Host stats',
	'server-performance.v1': 'Server performance log',
	'server-diagnostics.v1': 'Server diagnostics',
	'server-desktop.v1': 'Server desktop',
	'connection.heartbeat': 'Connection heartbeat',
	'server.health': 'Server health',
});

/** Names that read as plural, so take "are". */
const PLURAL_NAMES: ReadonlySet<string> = new Set([
	'Workspaces',
	'Terminals',
	'Files',
	'Pull requests and issues',
	'Agents',
	'Server settings',
	'Macros',
	'Workflows',
	'Automations',
	'Bots',
	'Bot sources',
	'Bot bookmarks',
	'MCP approvals',
	'App windows',
	'Mirrored app windows',
	'App window attachments',
	'Recordings',
	'Extensions',
	'Language features',
	'Live workspace updates',
	'Live terminal titles',
	'Terminal launchers',
	'Notifications',
	'Push notifications',
	'Server upgrades',
	'Host stats',
]);

/** Proper names keep their capital mid-sentence. */
const PROPER_NAMES: ReadonlySet<string> = new Set(['Git']);

/** The plain name of a capability, or undefined for one this client does not
 * know. Never the id itself. */
export function featureName(capability: string): string | undefined {
	return Object.hasOwn(FEATURE_NAMES, capability)
		? FEATURE_NAMES[capability as FeatureCapability]
		: undefined;
}

/** Lower-cases a name's first letter mid-sentence, leaving acronyms such as
 * MCP as they are. */
function lowerFirst(name: string): string {
	return /^[A-Z][A-Z]/u.test(name) || PROPER_NAMES.has(name)
		? name
		: name.charAt(0).toLowerCase() + name.slice(1);
}

function features(count: number): string {
	return count === 1 ? '1 feature' : `${count} features`;
}

/**
 * A list of features in words: the first one or two by name, the rest
 * counted. A capability this client has no name for is counted, never shown
 * by its id. `plural` says whether the phrase takes a plural verb.
 */
export function featureList(
	capabilities: readonly string[],
): Readonly<{ text: string; plural: boolean }> {
	const named = [
		...new Set(
			capabilities
				.map(featureName)
				.filter((name): name is string => name !== undefined),
		),
	];
	const unnamed = new Set(
		capabilities.filter((capability) => featureName(capability) === undefined),
	).size;
	const [first, second] = named;
	if (first === undefined && unnamed === 0) return { text: '', plural: false };
	if (first === undefined) {
		return { text: features(unnamed), plural: unnamed !== 1 };
	}
	const rest = named.length - 1 + unnamed;
	if (rest === 0) return { text: first, plural: PLURAL_NAMES.has(first) };
	if (rest === 1 && second !== undefined) {
		return { text: `${first} and ${lowerFirst(second)}`, plural: true };
	}
	return {
		text: `${first} and ${rest} other ${rest === 1 ? 'feature' : 'features'}`,
		plural: true,
	};
}

/** What a connection without some optional features says about them, or
 * undefined when none is missing. */
export function describeMissingFeatures(
	capabilities: readonly string[],
): string | undefined {
	if (capabilities.length === 0) return undefined;
	const list = featureList(capabilities);
	return `${list.text} ${list.plural ? 'are' : 'is'} unavailable`;
}

/** What a server without features this client requires says, in words. */
export function describeRequiredFeatures(capabilities: readonly string[]): string {
	const list = featureList(capabilities);
	return list.text === ''
		? 'This server needs updating. Update the server.'
		: `This server does not provide ${lowerFirst(list.text)}. Update the server.`;
}

/** What an incompatible server says, in words: the protocol's own message
 * names capability ids, so a missing-capability result is said here. */
export function describeIncompatibility(
	compatibility: Readonly<{
		reason?: string;
		missingRequiredCapabilities?: readonly string[];
		message?: string;
	}>,
): string | undefined {
	return compatibility.reason === 'capability' &&
		compatibility.missingRequiredCapabilities?.length
		? describeRequiredFeatures(compatibility.missingRequiredCapabilities)
		: compatibility.message;
}
