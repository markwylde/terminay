export const EXTENSION_MANIFEST_VERSION = 1 as const;
/**
 * The public extension SDK version implemented by this host. 2.0 removed the
 * project-environment provider contribution kind. 2.1 added the language
 * server contribution kind. 3.0 replaced terminal-scoped agent providers, the
 * observation broker, the lifecycle publisher, and the driver toolkit with
 * machine-wide agent session sources, and added MCP install targets, so every
 * extension declaring `^2.x` is incompatible with this host. 3.1 added
 * worktree insight sources. 3.2 added chat providers. 3.3 added terminal
 * launchers and the agent icon marks. 3.4 added terminal command defaults. 3.5 added bot agents. 3.7 added forge
 * sources, the forge-source permission, and launchers' `initialPrompt`. 3.8
 * added session source readiness. 3.9 added terminal program status for
 * session sources. 3.10 added first-argument exceptions to terminal command
 * defaults. 3.11 added command environment to terminal command defaults.
 * 3.12 added native CLI model discovery for bot agents.
 */
export const EXTENSION_API_VERSION = '3.12.0' as const;

export const EXTENSION_LIMITS = Object.freeze({
	manifestBytes: 64 * 1024,
	extensionIdLength: 128,
	providerIdLength: 192,
	displayNameLength: 96,
	descriptionLength: 1_024,
	contributions: 32,
	permissions: 32,
	dependencies: 32,
	/** Target-owned opaque vault keys and purposes; never vault paths or ids. */
	providerVaultBindingKeyLength: 256,
	providerVaultBindingRefLength: 256,
	providerVaultPurposeLength: 128,
	providerVaultSecretBytes: 64 * 1024,
	providerVaultIdempotencyKeyLength: 256,
	stringLength: 4_096,
	messageBytes: 1024 * 1024,
	deadlineMs: 120_000,
	/** Harnesses one session source may report, e.g. Claude Code and Codex. */
	agentSourceHarnesses: 16,
	/** Server environment variable names one session source may request. */
	agentEnvironmentVariables: 32,
	agentEnvironmentVariableNameLength: 128,
	/** Live sessions in one reset; a larger machine is reported by upserts. */
	agentSessionsPerReset: 1_024,
	agentSessionIdLength: 256,
	agentPathLength: 4_096,
	agentTitleLength: 512,
	agentModelLength: 256,
	agentWaitingForLength: 1_024,
	agentToolNameLength: 256,
	agentErrorLength: 1_024,
	agentSubagents: 64,
	agentSubagentTypeLength: 128,
	agentDiagnosticCodeLength: 64,
	agentDiagnosticLength: 512,
	/** The largest OSC 7501 payload a session source receives, in UTF-8
	 * bytes. A larger one is dropped, never truncated. */
	terminalProgramStatusPayloadBytes: 4_096,
	/** MCP install targets and the host-supplied Terminay MCP server command. */
	mcpInstallTargets: 16,
	mcpCommandLength: 4_096,
	mcpCommandArgs: 64,
	mcpCommandEnvEntries: 32,
	mcpConfigPathLength: 4_096,
	mcpMessageLength: 1_024,
	/** Language server contributions and the launch they may describe. */
	maxLanguageServers: 8,
	maxLanguageIds: 32,
	maxFileExtensions: 32,
	maxLaunchArgs: 64,
	maxLaunchEnvEntries: 32,
	maxLaunchDescriptionLength: 200,
	/** Worktree insight sources and the properties they may publish. */
	worktreeInsightSources: 8,
	worktreeTitleLength: 512,
	worktreeUrlLength: 2_048,
	worktreeCheckNameLength: 256,
	worktreeCheckItems: 100,
	worktreeCheckCount: 10_000,
	worktreeProviderNameLength: 64,
	/** Chat providers and the events their sessions may report. */
	chatProviders: 8,
	botAgents: 8,
	botModels: 64,
	botInstallPackages: 32,
	botCredentialSecrets: 8,
	botConfigFiles: 8,
	botConfigContentsLength: 16 * 1024,
	botDetailLength: 1_024,
	chatSessionIdLength: 128,
	chatInstructionLength: 8_192,
	chatTextDeltaLength: 64 * 1024,
	chatPromptLength: 64 * 1024,
	chatToolCallIdLength: 256,
	chatToolNameLength: 256,
	chatDetailLength: 1_024,
	/** Terminal launchers and what their resolution may report. */
	terminalLaunchers: 8,
	launcherExecutablePathLength: 4_096,
	launcherDetailLength: 1_024,
	/** Terminal command defaults and the arguments they may add. */
	terminalCommandDefaults: 8,
	commandNameLength: 64,
	commandDefaultArgs: 8,
	commandDefaultArgLength: 256,
	commandDefaultEnvironment: 4,
	commandDefaultEnvironmentNameLength: 128,
	commandDefaultExceptions: 64,
	commandDefaultExceptionLength: 64,
	commandDefaultDetailLength: 1_024,
	/** Forge sources and the pull requests and issues they may answer with. */
	forgeSources: 8,
	forgeAccounts: 32,
	forgeOwnersPerAccount: 50,
	forgeLoginLength: 128,
	forgeRepositoryNameLength: 128,
	forgeBranchLength: 256,
	forgeCommitLength: 64,
	forgeTitleLength: 512,
	forgeBodyLength: 65_536,
	forgeComments: 10,
	forgeCommentLength: 8_192,
	forgeLabels: 20,
	forgeLabelNameLength: 128,
	forgePageSize: 50,
	forgeQueryRepositories: 50,
	forgeQueryOwners: 50,
	forgeQueryAccounts: 16,
	forgeTextLength: 256,
	forgeCursorLength: 1_024,
	forgeRemoteUrlLength: 2_048,
} as const);

/**
 * Terminay's icon allowlist. A contribution names an icon by one of these ids;
 * Terminay draws it, and an extension never supplies artwork.
 */
export const EXTENSION_ICONS = Object.freeze([
	'terminal',
	'server',
	'cloud',
	'key',
	'folder',
	'network',
	'database',
	'warning',
	'info',
	'agent-claude-code',
	'agent-codex',
] as const);

/** A language id such as `typescriptreact`; never a path or a selector. */
export const LANGUAGE_ID_PATTERN = /^[a-z][a-z0-9+#._-]{0,63}$/;
/** A lower-case file extension with its leading dot, e.g. `.tsx`. */
export const FILE_EXTENSION_PATTERN = /^\.[a-z0-9][a-z0-9._-]{0,63}$/;

export const EXTENSION_ID_PATTERN = /^[a-z0-9](?:[a-z0-9.-]{1,126}[a-z0-9])?$/;
export const LOCAL_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
/** A durable opaque token, never a vault path or a host-global secret id. */
export const PROVIDER_VAULT_BINDING_REF_PATTERN = /^[A-Za-z0-9_-]{16,256}$/;
/** A provider-owned logical key/purpose; never a filesystem or vault path. */
export const PROVIDER_VAULT_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;
export const ENVIRONMENT_VARIABLE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function namespacedId(extensionId: string, localId: string): string {
	if (!EXTENSION_ID_PATTERN.test(extensionId))
		throw new Error('invalid extension id');
	if (!LOCAL_ID_PATTERN.test(localId)) throw new Error('invalid local id');
	return `${extensionId}/${localId}`;
}

export function isNamespacedId(value: string, extensionId: string): boolean {
	const prefix = `${extensionId}/`;
	return (
		value.startsWith(prefix) &&
		LOCAL_ID_PATTERN.test(value.slice(prefix.length))
	);
}
