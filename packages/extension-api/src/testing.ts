import type { ForgeSourceRegistry } from './forge.js';
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import type {
	BotAgentLaunch,
	BotAgentLaunchRequest,
	BotAgentModel,
	BotAgentResult,
	BotAgentStatus,
} from './bots.js';
import { validateBotAgentContribution } from './bots.js';
import { BotAgentRuntimeHost } from './botRuntime.js';
import {
	type AgentChatAvailability,
	type AgentChatEvent,
	type AgentChatProviderRuntime,
	type AgentChatSession,
	type AgentChatSessionRequest,
	validateAgentChatAvailability,
	validateAgentChatEvent,
	validateAgentChatSessionRequest,
} from './chat.js';
import { EXTENSION_API_VERSION, EXTENSION_LIMITS } from './constants.js';
import {
	type TerminalCommandDefaultResolution,
	type TerminalCommandDefaultRuntime,
	type TerminalLauncherResolution,
	type TerminalLauncherRuntime,
	validateTerminalCommandDefaultResolution,
	validateTerminalLauncherResolution,
} from './terminals.js';
import type {
	AgentSessionPublisher,
	AgentSessionSnapshot,
	AgentSessionSourceDiagnostic,
	AgentSessionSourceReadiness,
	AgentSessionSourceRuntime,
	Disposable,
	ExtensionContext,
	JsonValue,
	LanguageServerLaunch,
	LanguageServerLaunchRequest,
	LanguageServerProviderRuntime,
	LanguageServerRegistration,
	McpInstallTargetActionResult,
	McpInstallTargetRequest,
	McpInstallTargetRuntime,
	McpInstallTargetStatus,
	McpServerCommand,
	ProviderVaultBinding,
	ProviderVaultBroker,
	TerminalProgramStatusEvent,
	TerminayExtension,
	TerminayExtensionManifest,
} from './types.js';
import {
	ExtensionSchemaError,
	type SchemaIssue,
	type ValidationResult,
	validateAgentSessionReset,
	validateAgentSessionSnapshot,
	validateAgentSessionSourceDiagnostic,
	validateAgentSessionSourceReadiness,
	validateMcpInstallTargetActionResult,
	validateMcpInstallTargetStatus,
	validateMcpServerCommand,
	validateProviderVaultPutRequest,
	validateProviderVaultRemoveRequest,
	validateProviderVaultWithSecretRequest,
} from './validation.js';

export { BotAgentRuntimeHost } from './botRuntime.js';

interface FixtureVaultEntry {
	binding: ProviderVaultBinding;
	bindingKey: string;
	purpose: string;
	value: Uint8Array;
	revision: number;
	state: 'active' | 'pending' | 'deleted';
	activeUses: number;
	putResults: Map<string, { binding: ProviderVaultBinding; revision: number }>;
	removeResults: Map<string, { state: 'deleted' | 'pending' }>;
}

/**
 * Creates a one-scope in-memory vault broker for extension tests. It validates
 * the public contract, models callback lifetime/zeroization and pending
 * removal, but deliberately does not pretend to enforce cross-extension or
 * installation security. Production hosts must enforce that boundary.
 */
export function createProviderVaultHarness(): ProviderVaultBroker {
	const entriesByKey = new Map<string, FixtureVaultEntry>();
	const entriesByBinding = new Map<string, FixtureVaultEntry>();
	const unavailable = (): never => {
		throw new Error('Vault binding unavailable');
	};
	const dispose = (entry: FixtureVaultEntry): void => {
		entry.value.fill(0);
		entry.state = 'deleted';
		entriesByKey.delete(entry.bindingKey);
	};
	const entryFor = (binding: ProviderVaultBinding): FixtureVaultEntry => {
		const entry = entriesByBinding.get(binding.bindingRef);
		if (entry?.state !== 'active') return unavailable();
		return entry;
	};

	return {
		async put(request) {
			assertValid(
				validateProviderVaultPutRequest(request),
				'Invalid provider vault put request',
			);
			const existing = entriesByKey.get(request.bindingKey);
			if (existing?.state === 'active') {
				const repeated = existing.putResults.get(request.idempotencyKey);
				if (repeated) return repeated;
				if (
					request.expectedRevision !== undefined &&
					request.expectedRevision !== existing.revision
				)
					throw new Error('Vault revision conflict');
				const received = request.value.slice();
				const stored = received.slice();
				received.fill(0);
				existing.value.fill(0);
				existing.value = stored;
				existing.purpose = request.purpose;
				existing.revision += 1;
				const result = {
					binding: existing.binding,
					revision: existing.revision,
				};
				existing.putResults.set(request.idempotencyKey, result);
				return result;
			}
			if (request.expectedRevision !== undefined)
				throw new Error('Vault revision conflict');
			const received = request.value.slice();
			const stored = received.slice();
			received.fill(0);
			const binding = Object.freeze({ bindingRef: fixtureBindingRef() });
			const entry: FixtureVaultEntry = {
				binding,
				bindingKey: request.bindingKey,
				purpose: request.purpose,
				value: stored,
				revision: 0,
				state: 'active',
				activeUses: 0,
				putResults: new Map(),
				removeResults: new Map(),
			};
			entriesByKey.set(entry.bindingKey, entry);
			entriesByBinding.set(binding.bindingRef, entry);
			const result = { binding, revision: entry.revision };
			entry.putResults.set(request.idempotencyKey, result);
			return result;
		},
		async withSecret(request, use) {
			assertValid(
				validateProviderVaultWithSecretRequest(request),
				'Invalid provider vault secret request',
			);
			if (typeof use !== 'function')
				throw new ExtensionSchemaError('Invalid provider vault callback', [
					{
						path: '$.use',
						code: 'invalid_type',
						message: 'Expected a local callback function',
					},
				]);
			const entry = entryFor(request.binding);
			if (entry.purpose !== request.purpose) return unavailable();
			entry.activeUses += 1;
			const parentCopy = entry.value.slice();
			const childCopy = parentCopy.slice();
			parentCopy.fill(0);
			try {
				return await use(childCopy);
			} finally {
				childCopy.fill(0);
				entry.activeUses -= 1;
				if (entry.state === 'pending' && entry.activeUses === 0) dispose(entry);
			}
		},
		async remove(request) {
			assertValid(
				validateProviderVaultRemoveRequest(request),
				'Invalid provider vault remove request',
			);
			const entry = entriesByBinding.get(request.binding.bindingRef);
			if (!entry || entry.state === 'deleted') return unavailable();
			const repeated = entry.removeResults.get(request.idempotencyKey);
			if (repeated) return repeated;
			if (
				request.expectedRevision !== undefined &&
				request.expectedRevision !== entry.revision
			)
				throw new Error('Vault revision conflict');
			const result = {
				state:
					entry.activeUses > 0 ? ('pending' as const) : ('deleted' as const),
			};
			entry.removeResults.set(request.idempotencyKey, result);
			if (result.state === 'pending') entry.state = 'pending';
			else dispose(entry);
			return result;
		},
	};
}

let fixtureBindingSequence = 0;
function fixtureBindingRef(): string {
	return `fixture_vault_ref_${(++fixtureBindingSequence).toString(36).padStart(16, '0')}`;
}

function assertValid<T>(
	result:
		| { ok: true; value: T }
		| {
				ok: false;
				issues: readonly { path: string; code: string; message: string }[];
		  },
	message: string,
): T {
	if (!result.ok) throw new ExtensionSchemaError(message, [...result.issues]);
	return result.value;
}

export type ExtensionReleaseReason =
	| 'disabled'
	| 'updated'
	| 'shutdown'
	| 'extension-host-failure';

/** One publisher call a session source made, in order. */
export type SessionPublication =
	| { kind: 'reset'; sourceId: string; sessions: AgentSessionSnapshot[] }
	| { kind: 'upsert'; sourceId: string; session: AgentSessionSnapshot }
	| { kind: 'remove'; sourceId: string; sessionId: string };

/** A contract breach the harness observed. The host would refuse the same call. */
export interface HarnessViolation {
	sourceId: string;
	call: 'reset' | 'upsert' | 'remove' | 'diagnostic' | 'readiness';
	issues: SchemaIssue[];
}

export interface AgentExtensionHarnessOptions {
	botAgentDeadlineMs?: number;
	/** When given, registration is checked against its declared contributions. */
	manifest?: TerminayExtensionManifest;
}

export interface SessionSourceStartOptions {
	/** Defaults to every declared harness, or to none checked without a manifest. */
	enabledHarnesses?: readonly string[];
}

export interface AgentExtensionHarness {
	/** Source ids the extension registered, in registration order. */
	registeredSourceIds(): readonly string[];
	/** MCP install target ids the extension registered, in registration order. */
	registeredTargetIds(): readonly string[];
	/** Starts one registered source (the first when omitted). */
	start(sourceId?: string, options?: SessionSourceStartOptions): Promise<void>;
	/** Delivers a harness switch change to a running source, as the host does. */
	setEnabledHarnesses(
		enabledHarnesses: readonly string[],
		sourceId?: string,
	): void;
	/**
	 * Delivers a terminal program status record or close notice to a running
	 * source's subscribers, as the host does, and keeps the host's replay
	 * state: a later subscription first receives each terminal's latest root
	 * record and latest record per child id (a root `state=clear` drops the
	 * children, at most 64 child ids), and a close notice discards the
	 * terminal. A payload the host would not forward is dropped: one over
	 * `EXTENSION_LIMITS.terminalProgramStatusPayloadBytes`, one starting with
	 * `?`, one without a known `state`, or one with an empty `id`. Since API
	 * 3.9.
	 */
	terminalProgramStatus(
		event: TerminalProgramStatusEvent,
		sourceId?: string,
	): void;
	/** How many terminal program status subscriptions a running source holds. */
	terminalProgramStatusSubscriptions(sourceId?: string): number;
	/** Aborts a running source's signal, as disabling agent status does. */
	stop(sourceId?: string): void;
	/** The live sessions the host would hold for a source, by id. */
	sessions(sourceId?: string): readonly AgentSessionSnapshot[];
	publications(): readonly SessionPublication[];
	diagnostics(): readonly AgentSessionSourceDiagnostic[];
	/** The running source's latest readiness report, if it made one. */
	readiness(sourceId?: string): AgentSessionSourceReadiness | undefined;
	violations(): readonly HarnessViolation[];
	/** Throws when any publication breached the contract. */
	assertConformant(): void;
	/**
	 * Resolves once `predicate` holds for the published state, re-checked after
	 * every publication. With `timeoutMs` it also rejects after that long;
	 * without one it waits on publications alone, so how fast the machine is
	 * cannot fail it.
	 */
	waitFor(
		predicate: (harness: AgentExtensionHarness) => boolean,
		timeoutMs?: number,
	): Promise<void>;
	mcpStatus(
		targetId: string,
		server?: McpServerCommand,
	): Promise<McpInstallTargetStatus>;
	mcpInstall(
		targetId: string,
		server?: McpServerCommand,
	): Promise<McpInstallTargetActionResult>;
	mcpUninstall(
		targetId: string,
		server?: McpServerCommand,
	): Promise<McpInstallTargetActionResult>;
	/** Rejects when the target does not implement `replace`. */
	mcpReplace(
		targetId: string,
		server?: McpServerCommand,
	): Promise<McpInstallTargetActionResult>;
	/** Chat provider ids the extension registered, in registration order. */
	registeredChatProviderIds(): readonly string[];
	registeredBotAgentIds(): readonly string[];
	botAgentModels(agentId: string): Promise<BotAgentResult<BotAgentModel[]>>;
	botAgentStatus(agentId: string): Promise<BotAgentResult<BotAgentStatus>>;
	botAgentLaunch(
		agentId: string,
		request: BotAgentLaunchRequest,
	): Promise<BotAgentResult<BotAgentLaunch>>;
	chatAvailability(providerId: string): Promise<AgentChatAvailability>;
	/**
	 * Opens a provider session as the host does and records every event it
	 * reports, validated. The session's agent processes end on `close` or on
	 * release.
	 */
	openChatSession(
		providerId: string,
		request?: Partial<AgentChatSessionRequest>,
	): Promise<ChatSessionHarness>;
	/** Terminal launcher ids the extension registered, in registration order. */
	registeredLauncherIds(): readonly string[];
	/** Resolves a launcher as the host does, validated. */
	resolveLauncher(launcherId: string): Promise<TerminalLauncherResolution>;
	/** Terminal command default ids the extension registered, in registration order. */
	registeredCommandDefaultIds(): readonly string[];
	/** Resolves a command default as the host does, validated. */
	resolveCommandDefault(
		commandDefaultId: string,
	): Promise<TerminalCommandDefaultResolution>;
	release(reason: ExtensionReleaseReason): Promise<void>;
	dispose(): Promise<void>;
}

export interface ChatSessionHarness {
	readonly session: AgentChatSession;
	/** Valid events in the order they were reported. */
	events(): readonly AgentChatEvent[];
	/** Reasons events were refused; a conformant provider has none. */
	violations(): readonly string[];
	/** The concatenated reply text reported so far. */
	text(): string;
	/** Runs one turn with a fresh signal and resolves when it ends. */
	prompt(text: string): Promise<void>;
}

/** A plausible host-built chat session request for provider tests. */
export const fixtureChatSessionRequest: AgentChatSessionRequest = Object.freeze(
	{
		sessionId: 'chat-session-1',
		workingDirectory: '/fixture/chat/session-1',
		instruction: 'You are a helpful assistant.',
		mcpServer: Object.freeze({
			name: 'terminay_chat',
			...fixtureMcpServerCommandValue(),
		}),
	},
);

function fixtureMcpServerCommandValue(): McpServerCommand {
	return {
		command: '/Applications/Terminay.app/Contents/MacOS/Terminay',
		args: ['/Applications/Terminay.app/Contents/Resources/serverMcpEntry.js'],
		env: { ELECTRON_RUN_AS_NODE: '1' },
	};
}

/** A plausible host-supplied MCP server command for target tests. */
export const fixtureMcpServerCommand: McpServerCommand = Object.freeze({
	command: '/Applications/Terminay.app/Contents/MacOS/Terminay',
	args: ['/Applications/Terminay.app/Contents/Resources/serverMcpEntry.js'],
	env: { ELECTRON_RUN_AS_NODE: '1' },
});

interface RunningSource {
	controller: AbortController;
	enabled: Set<string>;
	listeners: Set<(enabled: readonly string[]) => void>;
	live: Map<string, AgentSessionSnapshot>;
	readiness?: AgentSessionSourceReadiness;
	terminalListeners: Set<(event: TerminalProgramStatusEvent) => void>;
}

function deliverTerminalStatus(
	listener: (event: TerminalProgramStatusEvent) => void,
	event: TerminalProgramStatusEvent,
): void {
	try {
		listener(event);
	} catch {
		/* the host isolates a listener's failure */
	}
}

const TERMINAL_PROGRAM_STATES: ReadonlySet<string> = new Set([
	'idle',
	'working',
	'done',
	'blocked',
	'error',
	'clear',
]);
/** Child ids the host keeps per terminal for replay. */
const TERMINAL_PROGRAM_STATUS_CHILD_IDS = 64;

/**
 * The host's per-terminal replay state, by the same rules: `:`-separated
 * pairs split at their first `=`, nothing trimmed, only `id` and `state` read.
 */
class TerminalProgramStatusReplay {
	private readonly terminals = new Map<
		string,
		{ shellPid?: number; root?: string; children: Map<string, string> }
	>();

	/** Apply one event; returns what subscribers receive, or nothing. */
	apply(
		event: TerminalProgramStatusEvent,
	): TerminalProgramStatusEvent | undefined {
		if ('closed' in event) {
			this.terminals.delete(event.terminal);
			return Object.freeze({ terminal: event.terminal, closed: true });
		}
		const { payload } = event;
		if (
			new TextEncoder().encode(payload).byteLength >
			EXTENSION_LIMITS.terminalProgramStatusPayloadBytes
		)
			return undefined;
		const fields = terminalProgramStatusFields(payload);
		if (fields === undefined) return undefined;
		let terminal = this.terminals.get(event.terminal);
		if (terminal === undefined) {
			terminal = { children: new Map() };
			this.terminals.set(event.terminal, terminal);
		}
		if (event.shellPid !== undefined) terminal.shellPid = event.shellPid;
		if (fields.id === undefined) {
			terminal.root = payload;
			if (fields.state === 'clear') terminal.children.clear();
		} else {
			terminal.children.delete(fields.id);
			terminal.children.set(fields.id, payload);
			if (terminal.children.size > TERMINAL_PROGRAM_STATUS_CHILD_IDS) {
				const stalest = terminal.children.keys().next().value;
				if (stalest !== undefined) terminal.children.delete(stalest);
			}
		}
		return statusRecord(event.terminal, terminal.shellPid, payload);
	}

	/** Each terminal's replay, root before children. */
	*events(): Generator<TerminalProgramStatusEvent> {
		for (const [id, terminal] of this.terminals) {
			if (terminal.root !== undefined)
				yield statusRecord(id, terminal.shellPid, terminal.root);
			for (const payload of terminal.children.values())
				yield statusRecord(id, terminal.shellPid, payload);
		}
	}
}

function statusRecord(
	terminal: string,
	shellPid: number | undefined,
	payload: string,
): TerminalProgramStatusEvent {
	return Object.freeze(
		shellPid === undefined
			? { terminal, payload }
			: { terminal, shellPid, payload },
	);
}

function terminalProgramStatusFields(
	payload: string,
): { id?: string; state: string } | undefined {
	if (payload.startsWith('?')) return undefined;
	const fields = new Map<string, string>();
	for (const pair of payload.split(':')) {
		const equals = pair.indexOf('=');
		if (equals <= 0) continue;
		fields.set(pair.slice(0, equals), pair.slice(equals + 1));
	}
	const state = fields.get('state');
	if (state === undefined || !TERMINAL_PROGRAM_STATES.has(state))
		return undefined;
	const id = fields.get('id');
	if (id === undefined) return { state };
	return id === '' ? undefined : { id, state };
}

/**
 * Activates an agent extension in memory and applies the host's rules to its
 * session sources and MCP install targets: manifest/registration agreement,
 * snapshot bounds, declared and enabled harnesses, reset/upsert/removal
 * validity, cancellation, and privacy exclusions (snapshots are closed
 * objects, so transcript or raw record fields are refused).
 */
export async function createAgentExtensionHarness(
	extension: TerminayExtension,
	options: AgentExtensionHarnessOptions = {},
): Promise<AgentExtensionHarness> {
	const manifest = options.manifest;
	for (const declaration of manifest?.contributes.botAgents ?? []) {
		const validation = validateBotAgentContribution(declaration, manifest!.id);
		if (!validation.ok)
			throw new Error(
				`Invalid bot agent declaration: ${validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`,
			);
	}
	const sourceDeclarations = new Map(
		(manifest?.contributes.agentSessionSources ?? []).map((source) => [
			source.id,
			source,
		]),
	);
	const targetDeclarations = new Set(
		(manifest?.contributes.mcpInstallTargets ?? []).map((target) => target.id),
	);
	const chatDeclarations = new Set(
		(manifest?.contributes.agentChatProviders ?? []).map(
			(provider) => provider.id,
		),
	);
	const launcherDeclarations = new Set(
		(manifest?.contributes.terminalLaunchers ?? []).map(
			(launcher) => launcher.id,
		),
	);
	const launchers = new Map<string, TerminalLauncherRuntime>();
	const commandDefaultDeclarations = new Set(
		(manifest?.contributes.terminalCommandDefaults ?? []).map(
			(commandDefault) => commandDefault.id,
		),
	);
	const commandDefaults = new Map<string, TerminalCommandDefaultRuntime>();
	const sources = new Map<string, AgentSessionSourceRuntime>();
	const targets = new Map<string, McpInstallTargetRuntime>();
	const chatProviders = new Map<string, AgentChatProviderRuntime>();
	const botAgents = new BotAgentRuntimeHost(
		manifest?.contributes.botAgents ?? [],
		manifest?.permissions.includes('agent-bots') ?? false,
		options.botAgentDeadlineMs,
	);
	const openChats = new Set<AgentChatSession>();
	const running = new Map<string, RunningSource>();
	const subscriptions: Disposable[] = [];
	const publications: SessionPublication[] = [];
	const diagnostics: AgentSessionSourceDiagnostic[] = [];
	const violations: HarnessViolation[] = [];
	const waiters = new Set<() => void>();
	let released = false;

	const notify = (): void => {
		for (const waiter of [...waiters]) waiter();
	};
	const pickSource = (sourceId?: string): string => {
		const id = sourceId ?? sources.keys().next().value;
		if (id === undefined || !sources.has(id))
			throw new Error(`Unknown session source: ${String(sourceId)}`);
		return id;
	};

	const context: ExtensionContext = {
		extensionId: manifest?.id ?? 'test.extension',
		apiVersion: EXTENSION_API_VERSION,
		paths: {
			configuration: '/fixture/config',
			data: '/fixture/data',
			cache: '/fixture/cache',
		},
		agents: {
			registerBotAgent: botAgents.registerBotAgent.bind(botAgents),
			registerSessionSource(sourceId, runtime) {
				if (released) throw new Error('extension is deactivated');
				if (manifest && !sourceDeclarations.has(sourceId))
					throw new Error('session source registration is undeclared');
				if (sources.has(sourceId))
					throw new Error(`Duplicate session source: ${sourceId}`);
				sources.set(sourceId, runtime);
				return {
					sourceId,
					dispose(): void {
						running.get(sourceId)?.controller.abort();
						running.delete(sourceId);
						sources.delete(sourceId);
					},
				};
			},
			registerChatProvider(providerId, runtime) {
				if (released) throw new Error('extension is deactivated');
				if (manifest && !chatDeclarations.has(providerId))
					throw new Error('chat provider registration is undeclared');
				if (chatProviders.has(providerId))
					throw new Error(`Duplicate chat provider: ${providerId}`);
				chatProviders.set(providerId, runtime);
				return {
					providerId,
					dispose(): void {
						chatProviders.delete(providerId);
					},
				};
			},
		},
		worktrees: {
			registerInsightSource() {
				throw new Error('this harness serves agent extensions');
			},
		},
		forges: unavailableForgeRegistry('this harness serves agent extensions'),
		terminals: {
			registerLauncher(launcherId, runtime) {
				if (released) throw new Error('extension is deactivated');
				if (manifest && !launcherDeclarations.has(launcherId))
					throw new Error('terminal launcher registration is undeclared');
				if (launchers.has(launcherId))
					throw new Error(`Duplicate terminal launcher: ${launcherId}`);
				launchers.set(launcherId, runtime);
				return {
					launcherId,
					dispose(): void {
						launchers.delete(launcherId);
					},
				};
			},
			registerCommandDefault(commandDefaultId, runtime) {
				if (released) throw new Error('extension is deactivated');
				if (manifest && !commandDefaultDeclarations.has(commandDefaultId))
					throw new Error(
						'terminal command default registration is undeclared',
					);
				if (commandDefaults.has(commandDefaultId))
					throw new Error(
						`Duplicate terminal command default: ${commandDefaultId}`,
					);
				commandDefaults.set(commandDefaultId, runtime);
				return {
					commandDefaultId,
					dispose(): void {
						commandDefaults.delete(commandDefaultId);
					},
				};
			},
		},
		mcp: {
			registerInstallTarget(targetId, runtime) {
				if (released) throw new Error('extension is deactivated');
				if (manifest && !targetDeclarations.has(targetId))
					throw new Error('MCP install target registration is undeclared');
				if (targets.has(targetId))
					throw new Error(`Duplicate MCP install target: ${targetId}`);
				targets.set(targetId, runtime);
				return {
					targetId,
					dispose(): void {
						targets.delete(targetId);
					},
				};
			},
		},
		subscriptions: {
			add(subscription) {
				subscriptions.push(subscription);
				return subscription;
			},
		},
		registerLanguageServerProvider() {
			throw new Error(
				'this harness serves agent extensions; use createLanguageServerExtensionHarness',
			);
		},
	};
	await extension.activate(context);

	function publisherFor(
		sourceId: string,
		state: RunningSource,
	): AgentSessionPublisher {
		const violate = (
			call: HarnessViolation['call'],
			issues: SchemaIssue[],
		): void => {
			violations.push({ sourceId, call, issues });
			notify();
		};
		const active = (): boolean => !state.controller.signal.aborted;
		return {
			reset(sessions) {
				if (!active()) return;
				const result = validateAgentSessionReset(sessions, state.enabled);
				if (!result.ok) return violate('reset', result.issues);
				state.live.clear();
				for (const session of result.value)
					state.live.set(session.id, structuredClone(session));
				publications.push({
					kind: 'reset',
					sourceId,
					sessions: structuredClone(result.value),
				});
				notify();
			},
			upsert(session) {
				if (!active()) return;
				const result = validateAgentSessionSnapshot(session, state.enabled);
				if (!result.ok) return violate('upsert', result.issues);
				state.live.set(result.value.id, structuredClone(result.value));
				publications.push({
					kind: 'upsert',
					sourceId,
					session: structuredClone(result.value),
				});
				notify();
			},
			remove(sessionId) {
				if (!active()) return;
				if (typeof sessionId !== 'string' || !state.live.has(sessionId))
					return violate('remove', [
						{
							path: '$',
							code: 'unknown_session',
							message: 'Removed a session that is not live',
						},
					]);
				state.live.delete(sessionId);
				publications.push({ kind: 'remove', sourceId, sessionId });
				notify();
			},
			diagnostic(diagnostic) {
				if (!active()) return;
				const result = validateAgentSessionSourceDiagnostic(diagnostic);
				if (!result.ok) return violate('diagnostic', result.issues);
				diagnostics.push({ ...result.value });
				notify();
			},
			readiness(report) {
				if (!active()) return;
				const result = validateAgentSessionSourceReadiness(
					report,
					new Set(
						sourceDeclarations.get(sourceId)?.harnesses.map(({ id }) => id) ??
							state.enabled,
					),
				);
				if (!result.ok) return violate('readiness', result.issues);
				state.readiness = {
					pending: result.value.pending.filter((id) => state.enabled.has(id)),
					failed: result.value.failed.filter((id) => state.enabled.has(id)),
				};
				notify();
			},
		};
	}

	async function callTarget<T>(
		targetId: string,
		server: McpServerCommand,
		call: (
			runtime: McpInstallTargetRuntime,
			request: McpInstallTargetRequest,
		) => Promise<T>,
		validate: (value: unknown) => ValidationResult<T>,
	): Promise<T> {
		const runtime = targets.get(targetId);
		if (!runtime) throw new Error(`Unknown MCP install target: ${targetId}`);
		const command = assertValid(
			validateMcpServerCommand(server),
			'Invalid MCP server command',
		);
		const controller = new AbortController();
		const timer = setTimeout(
			() => controller.abort(new Error('deadline exceeded')),
			EXTENSION_LIMITS.deadlineMs,
		);
		try {
			return assertValid(
				validate(
					await call(runtime, { server: command, signal: controller.signal }),
				),
				'Invalid MCP install target result',
			);
		} finally {
			clearTimeout(timer);
		}
	}

	const terminalReplay = new TerminalProgramStatusReplay();

	async function release(reason: ExtensionReleaseReason): Promise<void> {
		void reason;
		released = true;
		botAgents.deactivate();
		for (const state of running.values()) {
			state.controller.abort();
			state.terminalListeners.clear();
		}
		running.clear();
		for (const session of [...openChats]) await session.close();
		openChats.clear();
		const owned = subscriptions.splice(0, subscriptions.length);
		for (const subscription of owned.reverse()) await subscription.dispose();
		sources.clear();
		targets.clear();
		chatProviders.clear();
		launchers.clear();
		commandDefaults.clear();
		await extension.deactivate?.();
	}

	const harness: AgentExtensionHarness = {
		registeredSourceIds() {
			return [...sources.keys()];
		},
		registeredTargetIds() {
			return [...targets.keys()];
		},
		async start(sourceId, startOptions = {}) {
			const id = pickSource(sourceId);
			if (running.has(id)) throw new Error(`Source already running: ${id}`);
			const declared = sourceDeclarations
				.get(id)
				?.harnesses.map((item) => item.id);
			const enabled = startOptions.enabledHarnesses ?? declared ?? [];
			if (declared)
				for (const harnessId of enabled)
					if (!declared.includes(harnessId))
						throw new Error(`Undeclared harness: ${harnessId}`);
			const state: RunningSource = {
				controller: new AbortController(),
				enabled: new Set(enabled),
				listeners: new Set(),
				live: new Map(),
				terminalListeners: new Set(),
			};
			running.set(id, state);
			await sources.get(id)?.start({
				enabledHarnesses: [...enabled],
				publisher: publisherFor(id, state),
				signal: state.controller.signal,
				onEnabledHarnessesChanged(listener) {
					state.listeners.add(listener);
					return {
						dispose(): void {
							state.listeners.delete(listener);
						},
					};
				},
				onTerminalProgramStatus(listener) {
					if (typeof listener !== 'function')
						throw new TypeError(
							'terminal program status listener must be a function',
						);
					// Each subscription is its own, so one listener may hold two.
					const subscription = (event: TerminalProgramStatusEvent): void =>
						listener(event);
					if (!state.controller.signal.aborted) {
						for (const event of terminalReplay.events())
							deliverTerminalStatus(subscription, event);
						state.terminalListeners.add(subscription);
					}
					return {
						dispose(): void {
							state.terminalListeners.delete(subscription);
						},
					};
				},
			});
		},
		terminalProgramStatus(event, sourceId) {
			const id = pickSource(sourceId);
			const state = running.get(id);
			if (!state) throw new Error(`Source is not running: ${id}`);
			const delivered = terminalReplay.apply(event);
			if (delivered === undefined) return;
			for (const listener of [...state.terminalListeners])
				deliverTerminalStatus(listener, delivered);
		},
		terminalProgramStatusSubscriptions(sourceId) {
			return running.get(pickSource(sourceId))?.terminalListeners.size ?? 0;
		},
		setEnabledHarnesses(enabledHarnesses, sourceId) {
			const id = pickSource(sourceId);
			const state = running.get(id);
			if (!state) throw new Error(`Source is not running: ${id}`);
			state.enabled = new Set(enabledHarnesses);
			if (state.readiness !== undefined)
				state.readiness = {
					pending: state.readiness.pending.filter((id) => state.enabled.has(id)),
					failed: state.readiness.failed.filter((id) => state.enabled.has(id)),
				};
			// The host stops showing a harness the moment it is switched off.
			for (const [sessionId, session] of state.live)
				if (!state.enabled.has(session.harness)) state.live.delete(sessionId);
			for (const listener of [...state.listeners])
				listener([...enabledHarnesses]);
			notify();
		},
		stop(sourceId) {
			const id = pickSource(sourceId);
			running.get(id)?.controller.abort();
			running.get(id)?.terminalListeners.clear();
			running.delete(id);
			notify();
		},
		sessions(sourceId) {
			const id = pickSource(sourceId);
			return [...(running.get(id)?.live.values() ?? [])];
		},
		publications() {
			return publications;
		},
		diagnostics() {
			return diagnostics;
		},
		readiness(sourceId) {
			return running.get(pickSource(sourceId))?.readiness;
		},
		violations() {
			return violations;
		},
		assertConformant() {
			if (violations.length > 0)
				throw new ExtensionSchemaError(
					`Session source breached the contract: ${violations
						.map(
							(violation) =>
								`${violation.call} ${violation.issues.map((issue) => `${issue.path} ${issue.code}`).join(', ')}`,
						)
						.join('; ')}`,
					violations.flatMap((violation) => violation.issues),
				);
		},
		waitFor(predicate, timeoutMs) {
			if (predicate(harness)) return Promise.resolve();
			return new Promise((resolve, reject) => {
				const check = (): void => {
					if (!predicate(harness)) return;
					waiters.delete(check);
					clearTimeout(timer);
					resolve();
				};
				const timer =
					timeoutMs === undefined
						? undefined
						: setTimeout(() => {
								waiters.delete(check);
								reject(new Error(`waitFor timed out after ${timeoutMs} ms`));
							}, timeoutMs);
				waiters.add(check);
			});
		},
		mcpStatus(targetId, server = fixtureMcpServerCommand) {
			return callTarget(
				targetId,
				server,
				(runtime, request) => runtime.status(request),
				validateMcpInstallTargetStatus,
			);
		},
		mcpInstall(targetId, server = fixtureMcpServerCommand) {
			return callTarget(
				targetId,
				server,
				(runtime, request) => runtime.install(request),
				validateMcpInstallTargetActionResult,
			);
		},
		mcpUninstall(targetId, server = fixtureMcpServerCommand) {
			return callTarget(
				targetId,
				server,
				(runtime, request) => runtime.uninstall(request),
				validateMcpInstallTargetActionResult,
			);
		},
		mcpReplace(targetId, server = fixtureMcpServerCommand) {
			return callTarget(
				targetId,
				server,
				(runtime, request) => {
					if (typeof runtime.replace !== 'function')
						throw new Error(`MCP install target cannot replace: ${targetId}`);
					return runtime.replace(request);
				},
				validateMcpInstallTargetActionResult,
			);
		},
		registeredBotAgentIds() {
			return botAgents.ids();
		},
		botAgentModels(agentId) {
			return botAgents.models(agentId);
		},
		botAgentStatus(agentId) {
			return botAgents.status(agentId);
		},
		botAgentLaunch(agentId, request) {
			return botAgents.launch(agentId, request);
		},
		registeredChatProviderIds() {
			return [...chatProviders.keys()];
		},
		registeredLauncherIds() {
			return [...launchers.keys()];
		},
		registeredCommandDefaultIds() {
			return [...commandDefaults.keys()];
		},
		async resolveCommandDefault(commandDefaultId) {
			const runtime = commandDefaults.get(commandDefaultId);
			if (!runtime)
				throw new Error(
					`Unknown terminal command default: ${commandDefaultId}`,
				);
			const result = validateTerminalCommandDefaultResolution(
				await runtime.resolve(new AbortController().signal),
			);
			if (!result.ok)
				throw new Error(`resolution breached the contract: ${result.reason}`);
			return result.value;
		},
		async resolveLauncher(launcherId) {
			const runtime = launchers.get(launcherId);
			if (!runtime) throw new Error(`Unknown terminal launcher: ${launcherId}`);
			const result = validateTerminalLauncherResolution(
				await runtime.resolve(new AbortController().signal),
			);
			if (!result.ok)
				throw new Error(`resolution breached the contract: ${result.reason}`);
			return result.value;
		},
		async chatAvailability(providerId) {
			const runtime = chatProviders.get(providerId);
			if (!runtime) throw new Error(`Unknown chat provider: ${providerId}`);
			const result = validateAgentChatAvailability(
				await runtime.availability(new AbortController().signal),
			);
			if (!result.ok)
				throw new Error(`availability breached the contract: ${result.reason}`);
			return result.value;
		},
		async openChatSession(providerId, partial = {}) {
			const runtime = chatProviders.get(providerId);
			if (!runtime) throw new Error(`Unknown chat provider: ${providerId}`);
			const checked = validateAgentChatSessionRequest({
				...fixtureChatSessionRequest,
				...partial,
			});
			if (!checked.ok)
				throw new Error(`invalid session request: ${checked.reason}`);
			const events: AgentChatEvent[] = [];
			const refused: string[] = [];
			let exited = false;
			const record = (event: unknown): void => {
				if (exited) return;
				const result = validateAgentChatEvent(event);
				if (!result.ok) {
					refused.push(result.reason);
					return;
				}
				events.push(result.value);
				if (result.value.type === 'exit') exited = true;
			};
			const session = await runtime.openSession(
				checked.value,
				{
					text: (delta) => record({ type: 'text', delta }),
					tool: (tool) => record({ type: 'tool', tool }),
					failure: (failure) => record({ type: 'failure', failure }),
					exit: (exit) => record({ type: 'exit', exit }),
				},
				new AbortController().signal,
			);
			openChats.add(session);
			const wrapped: AgentChatSession = {
				prompt: (text, signal) => session.prompt(text, signal),
				cancel: () => session.cancel(),
				async close() {
					openChats.delete(session);
					await session.close();
				},
			};
			return {
				session: wrapped,
				events: () => events,
				violations: () => refused,
				text: () =>
					events
						.map((event) => (event.type === 'text' ? event.delta : ''))
						.join(''),
				prompt: (text) => session.prompt(text, new AbortController().signal),
			};
		},
		release,
		async dispose() {
			if (!released) await release('shutdown');
		},
	};
	return harness;
}

export interface LanguageServerExtensionHarness {
	/** Ids the extension actually registered, in registration order. */
	registeredIds(): readonly string[];
	launch(
		request: LanguageServerLaunchRequest,
		signal?: AbortSignal,
	): Promise<LanguageServerLaunch>;
	dispose(): Promise<void>;
}

export interface LanguageServerExtensionHarnessOptions {
	manifest?: TerminayExtensionManifest;
}

/**
 * Activates a language server extension in memory and applies the host's
 * registration rules: an id the manifest did not contribute, or a second
 * registration of the same id, is refused.
 */
export async function createLanguageServerExtensionHarness(
	extension: TerminayExtension,
	options: LanguageServerExtensionHarnessOptions = {},
): Promise<LanguageServerExtensionHarness> {
	const registrations = new Map<string, LanguageServerProviderRuntime>();
	const order: string[] = [];
	const subscriptions: Disposable[] = [];
	const declared = new Set(
		options.manifest?.contributes.languageServers?.map((server) => server.id) ??
			[],
	);
	const context: ExtensionContext = {
		extensionId: options.manifest?.id ?? 'test.extension',
		apiVersion: EXTENSION_API_VERSION,
		paths: {
			configuration: '/fixture/config',
			data: '/fixture/data',
			cache: '/fixture/cache',
		},
		agents: {
			registerSessionSource() {
				throw new Error(
					'this harness serves language servers; use createAgentExtensionHarness',
				);
			},
			registerBotAgent() {
				throw new Error('this harness serves language servers');
			},
			registerChatProvider() {
				throw new Error(
					'this harness serves language servers; use createAgentExtensionHarness',
				);
			},
		},
		worktrees: {
			registerInsightSource() {
				throw new Error('this harness serves language servers');
			},
		},
		forges: unavailableForgeRegistry('this harness serves language servers'),
		terminals: {
			registerLauncher() {
				throw new Error(
					'this harness serves language servers; use createAgentExtensionHarness',
				);
			},
			registerCommandDefault() {
				throw new Error(
					'this harness serves language servers; use createAgentExtensionHarness',
				);
			},
		},
		mcp: {
			registerInstallTarget() {
				throw new Error(
					'this harness serves language servers; use createAgentExtensionHarness',
				);
			},
		},
		subscriptions: {
			add(subscription) {
				subscriptions.push(subscription);
				return subscription;
			},
		},
		registerLanguageServerProvider(registration: LanguageServerRegistration) {
			if (options.manifest && !declared.has(registration.id))
				throw new Error(
					'language server registration is undeclared or invalid',
				);
			if (registrations.has(registration.id))
				throw new Error(`Duplicate language server: ${registration.id}`);
			registrations.set(registration.id, registration.runtime);
			order.push(registration.id);
		},
	};
	await extension.activate(context);
	return {
		registeredIds() {
			return [...order];
		},
		async launch(request, signal) {
			const runtime = registrations.get(request.languageServerId);
			if (!runtime)
				throw new Error(`Unknown language server: ${request.languageServerId}`);
			return runtime.launch(request, signal ?? new AbortController().signal);
		},
		async dispose() {
			const owned = subscriptions.splice(0, subscriptions.length);
			for (const subscription of owned.reverse()) await subscription.dispose();
			registrations.clear();
			order.length = 0;
		},
	};
}

export interface LanguageServerPosition {
	line: number;
	character: number;
}

export interface LanguageServerSessionOptions {
	/** The working directory the host would give the server. */
	projectRoot: string;
	/** Overlaid on the launch's own environment overlay. */
	env?: Record<string, string>;
	timeoutMs?: number;
}

export interface LanguageServerOpenDocument {
	/** Absolute path of the document on disk. */
	path: string;
	languageId: string;
	text: string;
	version?: number;
}

/**
 * A minimal LSP client over stdio, exactly as much protocol as a conformance
 * test needs. The host owns the real one; this exists so an extension package
 * can prove its launch actually starts a language server that answers.
 */
export interface LanguageServerSession {
	initialize(): Promise<JsonValue>;
	request(method: string, params: JsonValue): Promise<JsonValue>;
	notify(method: string, params: JsonValue): void;
	didOpen(document: LanguageServerOpenDocument): void;
	completion(
		path: string,
		position: LanguageServerPosition,
	): Promise<JsonValue>;
	hover(path: string, position: LanguageServerPosition): Promise<JsonValue>;
	definition(
		path: string,
		position: LanguageServerPosition,
	): Promise<JsonValue>;
	/** Resolves with the first published diagnostics for `path` that match. */
	waitForDiagnostics(
		path: string,
		predicate?: (diagnostics: JsonValue[]) => boolean,
		timeoutMs?: number,
	): Promise<JsonValue[]>;
	dispose(): Promise<void>;
}

interface PendingCall {
	resolve(value: JsonValue): void;
	reject(error: Error): void;
}

function documentUri(path: string): string {
	return pathToFileURL(path).href;
}

/** Starts the launch an extension returned and speaks LSP to it over stdio. */
export async function openLanguageServerSession(
	launch: LanguageServerLaunch,
	options: LanguageServerSessionOptions,
): Promise<LanguageServerSession> {
	const timeout = options.timeoutMs ?? 60_000;
	const child: ChildProcessWithoutNullStreams = spawn(
		launch.command,
		launch.args,
		{
			cwd: options.projectRoot,
			env: {
				PATH: process.env.PATH ?? '',
				HOME: process.env.HOME ?? options.projectRoot,
				...launch.env,
				...options.env,
			} as unknown as NodeJS.ProcessEnv,
			stdio: ['pipe', 'pipe', 'pipe'],
		},
	);
	const pending = new Map<number, PendingCall>();
	const diagnostics = new Map<string, JsonValue[]>();
	const diagnosticWaiters: Array<{
		uri: string;
		predicate: (value: JsonValue[]) => boolean;
		resolve(value: JsonValue[]): void;
	}> = [];
	let nextId = 0;
	let buffer = Buffer.alloc(0);
	let exited: Error | undefined;

	function handle(message: Record<string, JsonValue>): void {
		if (typeof message.id === 'number' && !('method' in message)) {
			const call = pending.get(message.id);
			pending.delete(message.id);
			if (!call) return;
			if (message.error) call.reject(new Error(JSON.stringify(message.error)));
			else call.resolve((message.result ?? null) as JsonValue);
			return;
		}
		if (message.method !== 'textDocument/publishDiagnostics') return;
		const parameters = message.params as
			| { uri?: unknown; diagnostics?: unknown }
			| undefined;
		if (!parameters || typeof parameters.uri !== 'string') return;
		const published = Array.isArray(parameters.diagnostics)
			? (parameters.diagnostics as JsonValue[])
			: [];
		diagnostics.set(parameters.uri, published);
		for (let index = diagnosticWaiters.length - 1; index >= 0; index--) {
			const waiter = diagnosticWaiters[index];
			if (waiter.uri !== parameters.uri || !waiter.predicate(published))
				continue;
			diagnosticWaiters.splice(index, 1);
			waiter.resolve(published);
		}
	}

	child.stdout.on('data', (chunk: Buffer) => {
		buffer = Buffer.concat([buffer, chunk]);
		for (;;) {
			const separator = buffer.indexOf('\r\n\r\n');
			if (separator < 0) return;
			const header = buffer.subarray(0, separator).toString('utf8');
			const match = /content-length:\s*(\d+)/i.exec(header);
			if (!match) {
				buffer = buffer.subarray(separator + 4);
				continue;
			}
			const length = Number(match[1]);
			if (buffer.length < separator + 4 + length) return;
			const body = buffer
				.subarray(separator + 4, separator + 4 + length)
				.toString('utf8');
			buffer = buffer.subarray(separator + 4 + length);
			try {
				handle(JSON.parse(body) as Record<string, JsonValue>);
			} catch {
				// A frame this client cannot parse is not this test's business.
			}
		}
	});
	child.stderr.resume();
	child.on('exit', (code, signal) => {
		exited = new Error(
			`language server exited (code ${String(code)}, signal ${String(signal)})`,
		);
		for (const call of pending.values()) call.reject(exited);
		pending.clear();
	});
	child.on('error', (error: Error) => {
		exited = error;
		for (const call of pending.values()) call.reject(error);
		pending.clear();
	});

	function send(payload: Record<string, JsonValue>): void {
		if (exited) throw exited;
		const body = Buffer.from(JSON.stringify(payload), 'utf8');
		child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
		child.stdin.write(body);
	}

	function request(method: string, parameters: JsonValue): Promise<JsonValue> {
		nextId += 1;
		const id = nextId;
		return new Promise<JsonValue>((resolve, reject) => {
			const timer = setTimeout(() => {
				pending.delete(id);
				reject(new Error(`language server request timed out: ${method}`));
			}, timeout);
			pending.set(id, {
				resolve(value) {
					clearTimeout(timer);
					resolve(value);
				},
				reject(error) {
					clearTimeout(timer);
					reject(error);
				},
			});
			try {
				send({ jsonrpc: '2.0', id, method, params: parameters });
			} catch (error) {
				clearTimeout(timer);
				pending.delete(id);
				reject(error as Error);
			}
		});
	}

	function notify(method: string, parameters: JsonValue): void {
		send({ jsonrpc: '2.0', method, params: parameters });
	}

	const session: LanguageServerSession = {
		async initialize() {
			const result = await request('initialize', {
				processId: process.pid,
				rootUri: documentUri(options.projectRoot),
				workspaceFolders: [
					{
						uri: documentUri(options.projectRoot),
						name: 'fixture',
					},
				],
				capabilities: {
					textDocument: {
						synchronization: { dynamicRegistration: false },
						completion: { completionItem: { snippetSupport: false } },
						hover: { contentFormat: ['plaintext', 'markdown'] },
						definition: { linkSupport: false },
						publishDiagnostics: {},
					},
				},
				initializationOptions:
					launch.initializationOptions === undefined
						? null
						: launch.initializationOptions,
			});
			notify('initialized', {});
			return result;
		},
		request,
		notify,
		didOpen(document) {
			notify('textDocument/didOpen', {
				textDocument: {
					uri: documentUri(document.path),
					languageId: document.languageId,
					version: document.version ?? 1,
					text: document.text,
				},
			});
		},
		completion(path, position) {
			return request('textDocument/completion', {
				textDocument: { uri: documentUri(path) },
				position: { line: position.line, character: position.character },
			});
		},
		hover(path, position) {
			return request('textDocument/hover', {
				textDocument: { uri: documentUri(path) },
				position: { line: position.line, character: position.character },
			});
		},
		definition(path, position) {
			return request('textDocument/definition', {
				textDocument: { uri: documentUri(path) },
				position: { line: position.line, character: position.character },
			});
		},
		waitForDiagnostics(path, predicate, timeoutMs) {
			const uri = documentUri(path);
			const matches = predicate ?? ((value: JsonValue[]) => value.length > 0);
			const already = diagnostics.get(uri);
			if (already && matches(already)) return Promise.resolve(already);
			return new Promise<JsonValue[]>((resolve, reject) => {
				const waiter = {
					uri,
					predicate: matches,
					resolve(value: JsonValue[]) {
						clearTimeout(timer);
						resolve(value);
					},
				};
				const timer = setTimeout(() => {
					const index = diagnosticWaiters.indexOf(waiter);
					if (index >= 0) diagnosticWaiters.splice(index, 1);
					reject(new Error(`no matching diagnostics for ${path}`));
				}, timeoutMs ?? timeout);
				diagnosticWaiters.push(waiter);
			});
		},
		async dispose() {
			if (!exited) {
				try {
					await request('shutdown', null);
					notify('exit', null);
				} catch {
					// A server that is already gone needs no polite shutdown.
				}
			}
			await new Promise<void>((resolve) => {
				if (child.exitCode !== null || child.signalCode !== null) {
					resolve();
					return;
				}
				const timer = setTimeout(() => {
					child.kill('SIGKILL');
					resolve();
				}, 2_000);
				child.once('exit', () => {
					clearTimeout(timer);
					resolve();
				});
			});
		},
	};
	return session;
}

function unavailableForgeRegistry(message: string): ForgeSourceRegistry {
	return {
		registerSource() {
			throw new Error(message);
		},
		credentials: {
			async token() {
				return undefined;
			},
			async reject() {},
			onAvailable() {
				return { dispose() {} };
			},
		},
	};
}
