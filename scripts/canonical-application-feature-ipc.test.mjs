import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const main = await readFile(
	new URL('../electron/main.ts', import.meta.url),
	'utf8',
);
// The MCP tool adapters live in the host every server composes (ADR-0108).
const mcpHost = await readFile(
	new URL('../apps/terminay-server/src/mcp/host.ts', import.meta.url),
	'utf8',
);
const preload = await readFile(
	new URL('../electron/serverUiPreload.ts', import.meta.url),
	'utf8',
);
const terminalAuthority = await readFile(
	new URL('../electron/serverTerminalAuthority.ts', import.meta.url),
	'utf8',
);

test('application features have no renderer-owned Electron IPC backdoors', () => {
	const obsoleteChannels = [
		'desktop:connection-host:',
		'remote:get-status',
		'remote:toggle-server',
		'remote:revoke-device',
		'remote:close-connection',
		'remote:set-pairing-pin',
		'remote:get-pairing-pin-status',
		'remote:status-changed',
	];

	for (const channel of obsoleteChannels) {
		assert.doesNotMatch(
			main,
			new RegExp(channel.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'),
			channel,
		);
		assert.doesNotMatch(
			preload,
			new RegExp(channel.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'),
			channel,
		);
	}
});

test('obsolete renderer-owned profile and broadcast helpers stay deleted', () => {
	// `rememberRemoteConnection` is intentionally not listed here. It is a
	// main-process-only, atomic persistence helper for the sanitized Desktop
	// profile projection; it neither exposes renderer IPC nor retains pairing
	// credentials.
	for (const helper of [
		'connectRemoteServer',
		'openCanonicalRemoteServerWindow',
		'openCanonicalHttpRemoteServerWindow',
		'reconnectRememberedRemoteProfile',
		'saveRememberedRemoteConnections',
		'requireMutableDesktopConnectionProfile',
		'broadcastRemoteAccessStatus',
		'pendingRemoteConnectionWindowsByProfile',
	]) {
		assert.doesNotMatch(main, new RegExp(`\\b${helper}\\b`, 'u'), helper);
	}
});

test('Desktop pairing runs through the tested attempt sequence with the durable profile store', () => {
	// The ordering itself — profile saved before the first reconnect, kept when
	// that reconnect fails — is exercised in desktop-pairing-attempt.test.mjs.
	// This guards the wiring: main must hand that sequence its real persistence
	// helper rather than keep a private copy of the flow.
	const start = main.indexOf(
		'switchToPairedDesktopServer = async (pairingUrl, attemptId) =>',
	);
	const pairingFlow = main.slice(
		start,
		main.indexOf('const launchCanonical = async (): Promise<void> =>', start),
	);
	assert.match(pairingFlow, /await runDesktopPairingAttempt\(\{/u);
	assert.match(pairingFlow, /rememberProfile: \(profile\) => \{\s*rememberRemoteConnection\(profile\);/u);
	assert.doesNotMatch(pairingFlow, /rememberedRemoteConnections\.(?:set|delete)\(/u);
	assert.match(main, /case 'connection\.pair-cancel':/u);
	assert.match(
		pairingFlow,
		/prepareCanonicalDesktopRemoteConnection\([^;]+hooks\.abort,\s*\)/u,
	);
	assert.match(
		pairingFlow,
		/discard: async \(remote\) => \{\s*await remote\?\.transport\s*\.close/u,
	);
	assert.match(
		pairingFlow,
		/desktopPairingAttempts\.end\(attemptId, abort\);[^}]+child\.close\(\);\s*await target\.mountRemote/u,
	);

	const preparationStart = main.indexOf(
		'async function prepareCanonicalDesktopRemoteConnection(',
	);
	const preparation = main.slice(
		preparationStart,
		main.indexOf('async function reconnectCanonicalDesktopRemoteTransport(', preparationStart),
	);
	assert.match(preparation, /openDesktopRemoteLanes\([^;]+\babort,\s*\)/u);
	assert.match(
		preparation,
		/prepareCanonicalRemoteLaunch\(profile, lanes, abort\);\s*abort\?\.throwIfAborted\(\)/u,
	);
	assert.match(preparation, /catch \(error\) \{\s*await lanes\.transport\.close/u);
	assert.match(main, /await readRemoteServerIdentity\(profile\.origin, abort\)/u);
});

test('canonical host routes retain server-owned application operations', () => {
	assert.match(main, /applicationFeatures:\s*\{/u);
	assert.match(main, /mcpInstall:\s*\{\s*serverCommand:/u);
	assert.match(terminalAuthority, /new McpInstallRouter\(/u);
	assert.match(terminalAuthority, /'mcp-install\.status':/u);
	assert.match(terminalAuthority, /'mcp-install\.install':/u);
	assert.match(terminalAuthority, /'mcp-install\.uninstall':/u);
	assert.match(main, /remoteAccess:\s*\{/u);
	assert.match(
		main,
		/case 'route\.present':\s*await presentCanonicalAuxiliaryRoute/u,
	);
	assert.match(main, /presentCanonicalAuxiliaryRoute/u);
	assert.match(main, /prepareCanonicalRemoteLaunch/u);
	assert.match(main, /loadRememberedRemoteConnections\(\)/u);
});

test('MCP install commands name an extension install target, not a hardcoded client', () => {
	assert.match(
		terminalAuthority,
		/const mcpTarget = \(request: CommandRequest\): string =>/u,
	);
	for (const agent of [
		'claudeCode',
		'codex',
		'cursor',
		'antigravity',
		'grok',
		'openCode',
	])
		assert.doesNotMatch(
			terminalAuthority,
			new RegExp(`agent !== '${agent}'`, 'u'),
			agent,
		);
});

test('MCP terminal listing tolerates restored sessions without live activity records', () => {
	assert.match(
		mcpHost,
		/const activityBySession = authority\.activity\.snapshot\(\)\.sessions;/u,
	);
	assert.match(mcpHost, /const activity = activityBySession\[entry\.id\];/u);
});
