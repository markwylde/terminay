/**
 * Plain names for the features a server advertises (design-system rule 43).
 *
 * A capability id such as `server-desktop.v1` is a protocol detail: people see
 * what it does, never the id. Every capability has a name here, so a new one
 * cannot be added to the protocol without one.
 */

import {
	FEATURE_CAPABILITIES,
	type FeatureCapability,
} from '@terminay/protocol';

const C = FEATURE_CAPABILITIES;

const FEATURE_NAMES: Readonly<Record<FeatureCapability, string>> = Object.freeze({
	[C.workspace]: 'Workspaces',
	[C.terminal]: 'Terminals',
	[C.files]: 'Files',
	[C.git]: 'Git',
	[C.forge]: 'Pull requests and issues',
	[C.agents]: 'Agents',
	[C.settings]: 'Server settings',
	[C.macros]: 'Macros',
	[C.workflows]: 'Workflows',
	[C.automations]: 'Automations',
	[C.bots]: 'Bots',
	[C.botSources]: 'Bot sources',
	[C.botOrder]: 'Bot ordering',
	[C.botMessageSearch]: 'Bot message search',
	[C.botBookmarks]: 'Bot bookmarks',
	[C.botSessionPages]: 'Bot session history',
	[C.mcpApprovals]: 'MCP approvals',
	[C.appWindows]: 'App windows',
	[C.appWindowMirror]: 'Mirrored app windows',
	[C.appWindowAttachments]: 'App window attachments',
	[C.terminalFileDrop]: 'Dropping files on terminals',
	[C.terminalOpenPath]: 'Opening paths from terminals',
	[C.workspaceView]: 'Agent window layout',
	[C.recording]: 'Recordings',
	[C.dictation]: 'Dictation',
	[C.extensions]: 'Extensions',
	[C.language]: 'Language features',
	[C.workspaceChanges]: 'Live workspace updates',
	[C.terminalTitles]: 'Live terminal titles',
	[C.terminalLaunchers]: 'Terminal launchers',
	[C.notifications]: 'Notifications',
	[C.push]: 'Push notifications',
	[C.serverUpgrade]: 'Server upgrades',
	[C.serverUpgradeAttempts]: 'Upgrade progress',
	[C.projectStartChoice]: 'New project start choice',
	[C.hostStats]: 'Host stats',
	[C.serverPerformance]: 'Server performance log',
	[C.serverDesktop]: 'Server desktop',
	[C.heartbeat]: 'Connection heartbeat',
	[C.health]: 'Server health',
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
