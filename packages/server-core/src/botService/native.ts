/** Native CLI protocols adapted from the Atlas runner/stream parsers.
 * See docker/terminay-bot/PORTING.md. Execution and authority remain server-owned. */
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { StringDecoder } from 'node:string_decoder';
import {
	type BotApprovalMode,
	type BotPermission,
	type BotReasoningEffort,
	isBotReasoningEffort,
	type JsonValue,
} from '@terminay/protocol';
import {
	type BotAgentStream,
	type BotCredentialLease,
	redactBotJson,
} from './credentials.js';
import { customCodexArguments } from './customProvider.js';
import { BotError, object } from './store.js';

export type BotNativeDriver = 'codex-cli' | 'claude-code-cli';

export function acceptsNativeEffort(
	driver: BotNativeDriver,
	level: unknown,
): level is BotReasoningEffort {
	return (
		isBotReasoningEffort(level) &&
		(driver === 'codex-cli' ||
			level === 'low' ||
			level === 'medium' ||
			level === 'high' ||
			level === 'xhigh' ||
			level === 'max')
	);
}
/** Variables a server receives from the agent process rather than its config. */
function isForwarded(name: string): boolean {
	return (
		name.startsWith('TERMINAY_RUNTIME_') || name.startsWith('TERMINAY_MCP_')
	);
}

/**
 * Whether a launch signs in with an API key from its credential environment.
 * A Claude Code remember launch then runs with `--bare`; a work launch does
 * not, so it loads the bot's own configuration (ADR-0172). Codex reads the
 * key directly.
 */
export function nativeApiKeyLaunch(
	driver: BotNativeDriver,
	environment: Readonly<Record<string, string | undefined>>,
): boolean {
	return (
		!!environment.ANTHROPIC_API_KEY ||
		(driver === 'codex-cli' && !!environment.CODEX_API_KEY)
	);
}
/**
 * Whether this work launch loads the memory index natively: the agent
 * declares a native memory directory and the link to `memories` is in place.
 * Every work launch leaves native memory on, whatever the sign-in: none runs
 * `--bare`, and a Claude Code launch pins memory on over the bot's own
 * settings (ADR-0172). Whether the agent really reads the link is established
 * per pinned CLI version by the canary test, not here.
 */
export function launchLoadsNativeMemory(
	nativeMemory: string | undefined,
	link: string | null | undefined,
): boolean {
	return (
		nativeMemory !== undefined && (link === 'linked' || link === 'unchanged')
	);
}
/**
 * What an execution is for. A `remember` execution reads one message for a
 * rule and must run with every tool off (ADR-0152).
 */
export type BotNativePurpose = 'work' | 'remember';
/**
 * Whether the driver's pinned CLI can turn every built-in tool off. Only such
 * a driver runs remember executions. Codex's `--sandbox read-only` still
 * allows shell reads of the bot's home, so it cannot.
 */
export function canDisableAllTools(driver: BotNativeDriver): boolean {
	return driver === 'claude-code-cli';
}
/** Why remembering is unavailable for a driver that cannot turn tools off. */
export const BOT_REMEMBER_UNAVAILABLE_REASON =
	'This agent cannot run without tools, so it cannot check messages for rules to remember.';
/** The agent-status fact Profile shows beside Remember rules. */
export function botAgentRememberFact(
	driver: BotNativeDriver,
):
	| { readonly available: true }
	| { readonly available: false; readonly reason: string } {
	return canDisableAllTools(driver)
		? { available: true }
		: { available: false, reason: BOT_REMEMBER_UNAVAILABLE_REASON };
}
/**
 * What a Claude Code work launch fixes above the bot's own settings files
 * (ADR-0172). Never a secret: it is passed in argv.
 */
export interface BotNativePinned {
	/** The agent's declared launch environment and credential variable names. */
	readonly environment?: Readonly<Record<string, string>>;
	/** The declared native memory directory, relative to /home/bot. */
	readonly nativeMemory?: string;
	/** The Custom Provider address Codex is configured with. */
	readonly provider?: string;
}
/**
 * Environment a native work launch starts with, under everything else. A
 * default, never pinned: the bot's own settings can still turn it off.
 * Claude Code leaves its Artifact tool out of a `-p` launch unless
 * `CLAUDE_CODE_ARTIFACT` is set. A remember launch gets none of it.
 */
export function nativeDefaultEnvironment(
	driver: BotNativeDriver,
	purpose: BotNativePurpose = 'work',
): Record<string, string> {
	return driver === 'claude-code-cli' && purpose === 'work'
		? { CLAUDE_CODE_ARTIFACT: '1' }
		: {};
}
/** The `--settings` JSON that keeps Terminay's launch over the bot's settings. */
export function pinnedClaudeSettings(pinned: BotNativePinned): string {
	const env: Record<string, string> = { ...pinned.environment };
	const settings: Record<string, JsonValue> = {};
	if (pinned.nativeMemory !== undefined) {
		settings.autoMemoryEnabled = true;
		settings.autoMemoryDirectory = `/home/bot/${pinned.nativeMemory}`;
		env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '0';
	}
	settings.env = env;
	return JSON.stringify(settings);
}
export function nativeArguments(
	driver: BotNativeDriver,
	model: string | null,
	mode: BotApprovalMode,
	servers: readonly JsonValue[],
	/** An API-key sign-in; it adds `--bare` to a Claude remember launch only. */
	token: boolean,
	/** Container paths of the triggering message's images (Codex only). */
	images: readonly string[] = [],
	purpose: BotNativePurpose = 'work',
	pinned: BotNativePinned = {},
	reasoningEffort?: BotReasoningEffort,
): string[] {
	const remember = purpose === 'remember';
	const effort =
		!remember &&
		!pinned.provider &&
		model &&
		model !== 'default' &&
		acceptsNativeEffort(driver, reasoningEffort)
			? reasoningEffort
			: undefined;
	if (remember && !canDisableAllTools(driver))
		throw new BotError('unavailable', BOT_REMEMBER_UNAVAILABLE_REASON);
	// A remember execution gets no MCP server at all, whatever it is handed.
	if (remember) servers = [];
	// Each server's socket and secret are forwarded from the agent process by
	// name, never written into argv or the MCP config.
	const forwarded: Record<string, string[]> = {};
	const mcp = Object.fromEntries(
		servers.map((raw) => {
			const s = object(raw);
			const env = Array.isArray(s.env)
				? Object.fromEntries(
						s.env.map((raw) => {
							const e = object(raw);
							return [String(e.name), String(e.value)];
						}),
					)
				: {};
			forwarded[String(s.name)] = Object.keys(env).filter(isForwarded);
			return [
				String(s.name),
				{
					command: s.command,
					args: s.args,
					env: Object.fromEntries(
						Object.entries(env).filter(([key]) => !isForwarded(key)),
					),
				},
			];
		}),
	);
	if (driver === 'claude-code-cli')
		return [
			'-p',
			'--input-format',
			'stream-json',
			'--output-format',
			'stream-json',
			'--verbose',
			'--include-partial-messages',
			'--no-session-persistence',
			// A work launch loads the bot's own MCP servers, settings and
			// CLAUDE.md beside Terminay's servers, which win a name clash; its
			// pinned settings take precedence over the bot's (ADR-0172). A
			// remember launch loads none of it (ADR-0152).
			...(remember
				? ['--setting-sources', '', '--strict-mcp-config']
				: ['--settings', pinnedClaudeSettings(pinned)]),
			'--mcp-config',
			JSON.stringify({ mcpServers: mcp }),
			'--permission-prompt-tool',
			'stdio',
			'--permission-prompts',
			'host',
			'--permission-mode',
			'manual',
			...(remember && token ? ['--bare'] : []),
			// Every built-in tool off: the pass can only answer (ADR-0152).
			...(remember ? ['--tools', ''] : []),
			...(model ? ['--model', model] : []),
			...(effort ? ['--effort', effort] : []),
		];
	if (mode !== 'autonomous')
		throw new BotError(
			'unavailable',
			'Codex bots support Autonomous mode only',
		);
	const config: string[] = pinned.provider
		? customCodexArguments(pinned.provider)
		: token
			? [
					'-c',
					'model_providers.openai.env_key="CODEX_API_KEY"',
					'-c',
					'model_providers.openai.requires_openai_auth=false',
					'-c',
					'cli_auth_credentials_store="ephemeral"',
				]
			: [];
	for (const [name, value] of Object.entries(mcp)) {
		if (!/^[a-zA-Z0-9_-]+$/.test(name))
			throw new BotError('validation', 'invalid MCP name');
		config.push(
			'-c',
			`mcp_servers.${name}.command=${JSON.stringify(value.command)}`,
			'-c',
			`mcp_servers.${name}.args=${JSON.stringify(value.args)}`,
		);
		const names = forwarded[name] ?? [];
		if (names.length > 0)
			config.push(
				'-c',
				`mcp_servers.${name}.env_vars=${JSON.stringify(names)}`,
			);
		for (const [key, envValue] of Object.entries(value.env))
			config.push(
				'-c',
				`mcp_servers.${name}.env.${key}=${JSON.stringify(envValue)}`,
			);
	}
	return [
		'exec',
		'--json',
		'--skip-git-repo-check',
		'--dangerously-bypass-approvals-and-sandbox',
		...(model ? ['--model', model] : []),
		...config,
		...(effort
			? ['-c', `model_reasoning_effort=${JSON.stringify(effort)}`]
			: []),
		...images.flatMap((path) => ['--image', path]),
		'-',
	];
}
const NATIVE_FRAME_LIMIT = 16 * 1024 * 1024;
/** Screenshots reach the CLI, but diagnostic transcripts retain text/metadata,
 * not megabytes of inline image data. Posted screenshots use durable attachments. */
function diagnosticOutput(value: unknown): string {
	return (
		typeof value === 'string'
			? value
			: JSON.stringify(value, (key, entry) =>
					key === 'data' && typeof entry === 'string' && entry.length > 4096
						? '[binary result omitted]'
						: entry,
				)
	).slice(-65536);
}
/** How long an execution waits on background work before it is asked, and
 * again after each further wait (ADR-0149). */
export const BOT_DONE_CHECK_INTERVAL_MS = 5 * 60_000;
/** How long an agent has to exit once its done answer is accepted. */
export const BOT_DONE_SHUTDOWN_MS = 30_000;
export interface BotNativeTimers {
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}
const nativeTimers: BotNativeTimers = {
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) =>
		clearTimeout(handle as ReturnType<typeof setTimeout>),
};
/** One background task Claude Code lists as running. */
export interface BotNativeTask {
	readonly id: string;
	readonly kind: string;
	readonly description: string;
}
/** What holds an execution open. Descriptions are redacted agent text. */
export interface BotNativeWait {
	readonly waiting: boolean;
	readonly items: readonly BotNativeTask[];
	/** Follow-up turns still expected for finished background tasks. */
	readonly followUps: number;
}
const doneLine = (nonce: string) => `TERMINAY-DONE ${nonce}`;
/** A whole line, so a quotation inside a sentence never counts. */
function saysDone(reply: string, nonce: string): boolean {
	return reply
		.split('\n')
		.some((line) => line.replace(/[`*]/g, '').trim() === doneLine(nonce));
}
function doneCheck(
	nonce: string,
	tasks: readonly BotNativeTask[],
	followUps: number,
): string {
	const listed = tasks
		.slice(0, 8)
		.map(
			(task) =>
				`- ${task.kind}: ${JSON.stringify(task.description.slice(0, 128))}`,
		);
	if (tasks.length > 8) listed.push(`- and ${tasks.length - 8} more`);
	if (followUps > 0)
		listed.push('- a follow-up turn for a finished background task');
	return [
		'Terminay check: your turn ended, but this session is still running because it is waiting on background work.',
		...(listed.length ? listed : ['- nothing Terminay can list']),
		'Are you done? If your task is completely finished, including anything you meant to post, reply with this line on its own:',
		doneLine(nonce),
		'Terminay will then stop your background work and end this session as completed. If you are still waiting for something you need, do not write that line; say what you are waiting for. The session keeps running and you will be asked again in 5 minutes. Do not post to chat about this check.',
	].join('\n');
}
/**
 * The one follow-up for a chat session that ended without posting (ADR-0163).
 * Calm on purpose: no reply is often right, so it must not push the agent to
 * post.
 */
export const BOT_CHAT_FOLLOW_UP =
	"Just checking: you didn't post anything to chat this session. The user only sees chat, not your session output. If they're expecting a reply, post it with chat_post now, in the thread of the message you're answering (pass its threadId as the briefing says). If no reply is needed, that's fine, you don't need to do anything.";
interface Approval {
	requestId: string;
	input: JsonValue;
	permission: BotPermission;
}
/**
 * The whole line Claude Code writes to its own stderr when it ends background
 * work at its print-mode ceiling. Tool output and replies travel on stdout.
 */
const BACKGROUND_STOPPED_LINE =
	/^Background tasks still running .+ after the last turn \(.*\); stopping them\. Set CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 to wait indefinitely\.$/;
const STDERR_LINE_LIMIT = 8192;
/** The agent ended its own background work, so its task did not finish. */
export const BOT_BACKGROUND_STOPPED_REASON =
	'The agent stopped its background work at a time limit before it finished, so this task may be incomplete.';
export class BotBackgroundStoppedError extends BotError {
	constructor() {
		super('unavailable', BOT_BACKGROUND_STOPPED_REASON);
		this.name = 'BotBackgroundStoppedError';
	}
}
/** One execution per process. The public shape deliberately matches the host's
 * existing session lifecycle; no ACP messages or adapter are involved. */
export class BotNativeClient extends EventEmitter {
	readonly canLoad = false;
	readonly session = null;
	private readonly stdout = new StringDecoder('utf8');
	private readonly stderr = new StringDecoder('utf8');
	private readonly runner;
	private readonly message;
	private buffer = '';
	private active = false;
	private expired = false;
	private initialized = false;
	private closed = false;
	private terminal = false;
	private resultFailed = false;
	private claudeTasks: BotNativeTask[] = [];
	private claudePendingWakeups = 0;
	/**
	 * Notifications counted in the running turn that no main-agent tool result
	 * has followed yet, and those one has. Claude hands a notification to the
	 * model call after such a tool result, so it then starts no turn of its
	 * own (openspec/adr/evidence/claude-code-absorbed-task-notifications.md).
	 */
	private uncarriedWakeups = 0;
	private carriedWakeups = 0;
	/** The agent's input is held open and no turn is running. */
	private waiting = false;
	private checkTimer?: unknown;
	/** The latest done check's nonce; only its line is accepted. */
	private checkNonce?: string;
	/** Checks sent whose turn has not started. */
	private unstartedChecks = 0;
	private checkTurn = false;
	/** Set once the done answer is accepted. */
	private done?: { readonly failed: boolean };
	/** Whether a chat follow-up is wanted now; unset when none is offered. */
	private chatFollowUp?: () => boolean;
	private chatFollowUpSent = false;
	/** The follow-up was written and its turn has not started. */
	private unstartedFollowUps = 0;
	/** The running turn is the follow-up's own. */
	private followUpTurn = false;
	private doneTimer?: unknown;
	private readonly stopping = new Set<string>();
	private claudeApprovalStreamClosed = false;
	private textDelta = false;
	private nextRequest = 0;
	private initialization?: {
		resolve: () => void;
		reject: (e: Error) => void;
		timer: ReturnType<typeof setTimeout>;
	};
	private promptResult?: Promise<void>;
	private turn?: {
		resolve: () => void;
		reject: (e: Error) => void;
	};
	private stderrLine = '';
	private backgroundStopped = false;
	private readonly approvals = new Map<string, Approval>();
	private readonly answered = new Set<string>();
	constructor(
		readonly process: BotAgentStream,
		private readonly credential: BotCredentialLease,
		private readonly driver: BotNativeDriver,
		private readonly mode: BotApprovalMode,
		private readonly interrupt?: () => Promise<void>,
		private readonly timers: BotNativeTimers = nativeTimers,
		private readonly purpose: BotNativePurpose = 'work',
	) {
		super();
		this.runner = credential.stream();
		this.message = credential.stream();
		process.stdout.on('data', (chunk: Buffer) =>
			this.receive(this.stdout.write(chunk)),
		);
		process.stderr.on('data', (chunk: Buffer) => {
			const raw = this.stderr.write(chunk);
			this.scanStderr(raw);
			const value = this.runner.push(raw);
			if (value) this.emit('runner', value);
		});
		process.stdin.on('error', () => this.fail());
		process.once('error', () => this.fail());
		process.once('close', (code: number | null) => {
			if (this.closed) return;
			this.receive(this.stdout.end());
			if (this.buffer.trim()) this.fail();
			const rest = this.stderr.end();
			this.scanStderr(`${rest}\n`);
			const tail = this.runner.push(rest) + this.runner.finish();
			if (tail) this.emit('runner', tail);
			this.flushText();
			this.rejectPermissions();
			this.closed = true;
			this.endWait();
			if (this.done) this.settleDone();
			else if (
				this.terminal &&
				!this.resultFailed &&
				!this.claudeApprovalStreamClosed &&
				!this.backgroundStopped &&
				code === 0
			)
				this.finish();
			else this.fail();
			this.emit('closed');
		});
	}
	/**
	 * The final answer of the last turn, from Claude Code's result event,
	 * redacted with this execution's credential lease when it arrives and cut
	 * to 64 KiB. Untrusted agent text; a remember execution's server validates
	 * it before using it.
	 */
	get finalAnswer(): string | undefined {
		return this.lastResult;
	}
	private lastResult?: string;
	get permissions(): BotPermission[] {
		return structuredClone(
			[...this.approvals.values()].map((a) => a.permission),
		);
	}
	initialize(): Promise<void> {
		if (this.driver === 'codex-cli') {
			this.initialized = true;
			return Promise.resolve();
		}
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => this.fail(), 30000);
			this.initialization = { resolve, reject, timer };
			this.write({
				type: 'control_request',
				request_id: 'initialize',
				request: { subtype: 'initialize' },
			});
		});
	}
	async open(
		load: string | null,
		_model: string | null,
		_mcp: readonly JsonValue[] = [],
	): Promise<boolean> {
		if (load)
			throw new BotError(
				'unavailable',
				'Native bot executions cannot resume historical sessions',
			);
		return true;
	}
	/** `images` reach Claude Code as content blocks; Codex receives them as `--image` launch arguments. */
	prompt(
		prompt: string,
		images: readonly { mime: string; bytes: Uint8Array }[] = [],
	): Promise<void> {
		if (!this.initialized || this.active || this.closed)
			return Promise.reject(
				new BotError('unavailable', 'Native agent is not ready'),
			);
		this.active = true;
		const result = new Promise<void>((resolve, reject) => {
			this.turn = { resolve, reject };
		});
		this.promptResult = result;
		if (this.driver === 'codex-cli') this.process.stdin.end(`${prompt}\n`);
		else
			this.write({
				type: 'user',
				message: {
					role: 'user',
					content: images.length
						? [
								{ type: 'text', text: prompt },
								...images.map((image) => ({
									type: 'image',
									source: {
										type: 'base64',
										media_type: image.mime,
										data: Buffer.from(image.bytes).toString('base64'),
									},
								})),
							]
						: prompt,
				},
				parent_tool_use_id: null,
				session_id: '',
			});
		return result;
	}
	async cancel(): Promise<void> {
		this.expired = true;
		this.endWait();
		this.rejectPermissions();
		if (this.closed || !this.active) return;
		if (this.driver === 'claude-code-cli')
			this.write({
				type: 'control_request',
				request_id: `interrupt-${++this.nextRequest}`,
				request: { subtype: 'interrupt' },
			});
		if (this.driver === 'codex-cli') await this.interrupt?.();
		// The supervisor owns termination for both CLIs; never signal an engine exec client.
		await this.promptResult;
	}
	/** Whole lines only, so a fragment of other stderr can never match. */
	private scanStderr(value: string): void {
		if (this.driver !== 'claude-code-cli') return;
		const lines = `${this.stderrLine}${value}`.split('\n');
		this.stderrLine = (lines.pop() ?? '').slice(-STDERR_LINE_LIMIT);
		if (lines.some((line) => BACKGROUND_STOPPED_LINE.test(line.trimEnd())))
			this.backgroundStopped = true;
	}
	/**
	 * Offer one follow-up turn when a turn ends with nothing pending (ADR-0163).
	 * `wanted` is asked at that moment, so a post made during the turn counts.
	 */
	offerChatFollowUp(wanted: () => boolean): void {
		this.chatFollowUp = wanted;
	}
	answer(id: string, optionId: string): void {
		const a = this.approvals.get(id);
		if (!a)
			throw new BotError(
				'conflict',
				this.answered.has(id)
					? 'already answered'
					: 'permission request is no longer active',
			);
		if (!a.permission.options.some((o) => o.optionId === optionId))
			throw new BotError('validation', 'unknown permission option');
		this.respond(id, optionId === 'allow' && !this.expired && this.active);
	}
	closeInput(): void {
		this.endWait();
		this.rejectPermissions();
		this.process.stdin.end();
	}
	dispose(): void {
		this.fail();
		this.removeAllListeners();
	}
	private write(value: unknown): void {
		// After an accepted done answer the input may already be closed.
		if (this.done && (this.closed || this.process.stdin.writableEnded)) return;
		if (this.closed || this.process.stdin.writableLength > 262144) {
			this.fail();
			return;
		}
		const line = `${JSON.stringify(value)}\n`;
		if (Buffer.byteLength(line) > NATIVE_FRAME_LIMIT) {
			this.fail();
			return;
		}
		this.process.stdin.write(line);
	}
	private receive(chunk: string): void {
		this.buffer += chunk;
		let index = this.buffer.indexOf('\n');
		while (index >= 0) {
			const line = this.buffer.slice(0, index);
			this.buffer = this.buffer.slice(index + 1);
			if (Buffer.byteLength(line) > NATIVE_FRAME_LIMIT) {
				this.fail();
				return;
			}
			try {
				if (line.trim()) this.event(object(JSON.parse(line)));
			} catch {
				this.fail();
				return;
			}
			index = this.buffer.indexOf('\n');
		}
		if (Buffer.byteLength(this.buffer) > NATIVE_FRAME_LIMIT) this.fail();
	}
	private emitMessage(text: string): void {
		if (text)
			this.emit('update', {
				sessionUpdate: 'agent_message_chunk',
				content: { type: 'text', text },
			});
	}
	private text(value: string): void {
		this.emitMessage(this.message.push(value));
	}
	/** End a known message before a tool call, prompt or next turn. */
	private releaseText(): void {
		this.emitMessage(this.message.flush?.() ?? '');
	}
	/** At process close the redactor releases the last of the text. */
	private flushText(): void {
		this.emitMessage(this.message.finish());
	}
	private update(value: Record<string, unknown>): void {
		// A tool call ends the text before it, so that text's held-back end
		// goes in first. Other updates (progress, plans) can arrive in the
		// middle of a text, where releasing could split a secret.
		if (value.sessionUpdate === 'tool_call') this.releaseText();
		this.emit('update', redactBotJson(value as JsonValue, this.credential));
	}
	private event(e: Record<string, unknown>): void {
		if (this.driver === 'claude-code-cli') {
			if (e.type === 'control_response') {
				const response = object(e.response);
				if (response.request_id === 'initialize') {
					if (response.subtype !== 'success') {
						this.fail();
						return;
					}
					this.initialized = true;
					const init = this.initialization;
					this.initialization = undefined;
					if (init) {
						clearTimeout(init.timer);
						init.resolve();
					}
				}
			} else if (e.type === 'control_request') {
				const request = object(e.request);
				if (Buffer.byteLength(JSON.stringify(request)) > 131072) {
					this.fail();
					return;
				}
				if (
					request.subtype !== 'can_use_tool' ||
					typeof e.request_id !== 'string'
				) {
					this.fail();
					return;
				}
				if (this.approvals.size >= 64) {
					this.fail();
					return;
				}
				// A remember execution has no tools to approve: deny at once,
				// with no permission record and no needs-you (ADR-0152).
				if (this.purpose === 'remember') {
					this.write({
						type: 'control_response',
						response: {
							subtype: 'success',
							request_id: e.request_id,
							response: { behavior: 'deny', message: 'Denied by Terminay' },
						},
					});
					return;
				}
				const permission: BotPermission = {
					id: randomBytes(12).toString('hex'),
					options: [
						{ optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
						{ optionId: 'deny', name: 'Deny', kind: 'reject_once' },
					],
					toolCall: redactBotJson(
						{
							title: String(request.tool_name),
							rawInput: (request.input ?? null) as JsonValue,
						},
						this.credential,
					),
				};
				this.approvals.set(permission.id, {
					requestId: e.request_id,
					input: (request.input ?? {}) as JsonValue,
					permission,
				});
				if (this.expired || !this.active || this.done) {
					this.respond(permission.id, false);
					return;
				}
				this.releaseText();
				this.emit('permission-request', permission);
				if (this.mode === 'autonomous') this.respond(permission.id, true);
				else this.emit('permission', permission);
			} else if (e.type === 'stream_event') {
				const event = object(e.event);
				if (event.type === 'content_block_delta') {
					const delta = object(event.delta);
					// Structured private thinking and signatures never become diagnostics.
					if (
						delta.type === 'thinking_delta' ||
						delta.type === 'signature_delta' ||
						typeof delta.thinking === 'string'
					)
						return;
					if (typeof delta.text === 'string') {
						this.textDelta = true;
						this.text(delta.text);
					}
				}
			} else if (
				e.type === 'system' &&
				e.subtype === 'background_tasks_changed' &&
				Array.isArray(e.tasks)
			) {
				this.claudeTasks = e.tasks.map((raw) => {
					const task = object(raw);
					return {
						id: String(task.task_id),
						kind: String(task.task_type ?? 'task'),
						description: String(task.description ?? ''),
					};
				});
				if (this.done) this.stopTasks();
				else if (this.waiting) this.emitWait();
			} else if (
				e.type === 'system' &&
				e.subtype === 'task_notification' &&
				(e.status === 'completed' || e.status === 'failed')
			) {
				// Claude queues a turn per completed or failed background task.
				this.claudePendingWakeups++;
				this.uncarriedWakeups++;
				if (this.waiting) this.emitWait();
			} else if (e.type === 'system' && e.subtype === 'init') {
				// One init per check sent is the check's own, so a check never
				// accounts for a notification's turn, whichever starts first.
				this.checkTurn = this.unstartedChecks > 0;
				this.followUpTurn = false;
				this.uncarriedWakeups = 0;
				this.carriedWakeups = 0;
				if (this.checkTurn) this.unstartedChecks--;
				else if (this.unstartedFollowUps > 0) {
					this.unstartedFollowUps--;
					this.followUpTurn = true;
				} else if (this.claudePendingWakeups > 0) this.claudePendingWakeups--;
				this.endWait();
			} else if (e.type === 'system' && e.subtype === 'task_progress') {
				this.update({
					sessionUpdate: 'plan',
					entries: [
						{
							content: String(e.description ?? 'Working'),
							status: 'in_progress',
							priority: 'medium',
						},
					],
				});
			} else if (e.type === 'assistant') {
				// The task had already ended well before the follow-up (ADR-0163).
				if (e.error && !this.followUpTurn) this.resultFailed = true;
				// A main-agent model call after a main-agent tool result carried
				// the notifications that came before that tool result.
				if (
					!e.error &&
					e.parent_tool_use_id == null &&
					this.carriedWakeups > 0
				) {
					this.claudePendingWakeups = Math.max(
						0,
						this.claudePendingWakeups - this.carriedWakeups,
					);
					// No wait is open mid-turn; the next result reports the count.
					this.carriedWakeups = 0;
				}
				const message = object(e.message);
				for (const raw of Array.isArray(message.content)
					? message.content
					: []) {
					const part = object(raw);
					if (
						part.type === 'text' &&
						!this.textDelta &&
						typeof part.text === 'string'
					)
						this.text(part.text);
					if (part.type === 'tool_use')
						this.update({
							sessionUpdate: 'tool_call',
							toolCallId: String(part.id),
							title: String(part.name),
							kind: 'other',
							status: 'in_progress',
							rawInput: part.input ?? null,
							...(part.name === 'child' ? { rawOutput: part.input } : {}),
						});
				}
			} else if (e.type === 'user') {
				const message = object(e.message);
				for (const raw of Array.isArray(message.content)
					? message.content
					: []) {
					const part = object(raw);
					if (part.type !== 'tool_result') continue;
					if (e.parent_tool_use_id == null) {
						this.carriedWakeups += this.uncarriedWakeups;
						this.uncarriedWakeups = 0;
					}
					if (
						part.is_error === true &&
						part.content ===
							'Tool permission request failed: AbortError: Stream closed' &&
						Array.isArray(e.tool_result_meta) &&
						e.tool_result_meta.some((raw) => {
							const meta = object(raw);
							return (
								meta.id === part.tool_use_id &&
								meta.non_execution_kind === 'permission-rule'
							);
						})
					)
						this.claudeApprovalStreamClosed = true;
					this.update({
						sessionUpdate: 'tool_call_update',
						toolCallId: String(part.tool_use_id),
						status: part.is_error ? 'failed' : 'completed',
						rawOutput: diagnosticOutput(part.content ?? ''),
					});
				}
			} else if (e.type === 'result') {
				// A notification no model call has carried yet starts a turn.
				this.uncarriedWakeups = 0;
				this.carriedWakeups = 0;
				// The turn is over: its last words go in before any prompt that
				// follows it, so the next turn's text is never joined onto them.
				if (!this.textDelta && typeof e.result === 'string')
					this.text(e.result);
				this.releaseText();
				// Redacted here, under this execution's own lease, so no
				// unredacted answer outlives it: a sign-in changed later could
				// not cover this credential.
				if (typeof e.result === 'string')
					this.lastResult = this.credential.redact(e.result).slice(0, 65536);
				// The done answer already decided the outcome.
				if (this.done) return;
				const followUpTurn = this.followUpTurn;
				this.followUpTurn = false;
				// An error answering the follow-up does not fail finished work.
				const failed =
					!followUpTurn && (e.is_error === true || e.subtype !== 'success');
				const checked = this.checkTurn;
				this.checkTurn = false;
				if (
					!failed &&
					!this.expired &&
					this.active &&
					this.checkNonce !== undefined &&
					typeof e.result === 'string' &&
					saysDone(e.result, this.checkNonce)
				) {
					this.acceptDone();
					return;
				}
				if (checked) this.emit('done-answer', 'waiting');
				this.terminal =
					this.claudeTasks.length === 0 &&
					this.claudePendingWakeups === 0 &&
					this.unstartedChecks === 0 &&
					this.unstartedFollowUps === 0;
				this.resultFailed ||= failed;
				if (this.terminal && this.sendChatFollowUp()) this.terminal = false;
				// A background notification can wake Claude for another turn.
				else if (this.terminal) this.closeInput();
				else this.startWait();
			}
		} else {
			if (e.type === 'turn.completed') this.terminal = true;
			if (e.type === 'turn.failed' || e.type === 'error') {
				this.resultFailed = true;
				this.update({
					sessionUpdate: 'agent_message_chunk',
					content: { type: 'text', text: JSON.stringify(e) },
				});
			}
			if (
				['item.started', 'item.updated', 'item.completed'].includes(
					String(e.type),
				)
			) {
				const item = object(e.item),
					done = e.type === 'item.completed';
				if (
					item.type === 'agent_message' &&
					done &&
					typeof item.text === 'string'
				)
					this.text(item.text);
				else if (item.type === 'todo_list')
					this.update({
						sessionUpdate: 'plan',
						entries: (Array.isArray(item.items)
							? item.items.slice(0, 128)
							: []
						).map((raw) => {
							const todo = object(raw);
							return {
								content: String(todo.text ?? ''),
								priority: 'medium',
								status: todo.completed ? 'completed' : 'pending',
							};
						}),
					});
				else if (item.type !== 'agent_message' && item.type !== 'reasoning')
					this.update({
						sessionUpdate:
							e.type === 'item.started' ? 'tool_call' : 'tool_call_update',
						toolCallId: String(item.id),
						title: String(item.command ?? item.tool ?? item.type),
						kind: 'other',
						status: done
							? item.status === 'failed'
								? 'failed'
								: 'completed'
							: 'in_progress',
						rawInput: done ? (item.arguments ?? null) : null,
						rawOutput: done
							? typeof item.aggregated_output === 'string'
								? item.aggregated_output
								: diagnosticOutput(item)
							: '',
					});
			}
		}
	}
	private emitWait(): void {
		const wait: BotNativeWait = {
			waiting: this.waiting,
			items: this.claudeTasks.map((task) => ({
				id: this.credential.redact(task.id),
				kind: this.credential.redact(task.kind),
				// Redacted before anything cuts it, so no part of a secret stays.
				description: this.credential.redact(task.description),
			})),
			followUps: this.claudePendingWakeups,
		};
		this.emit('background-wait', wait);
	}
	private startWait(): void {
		if (this.expired || !this.active || this.closed) return;
		this.waiting = true;
		this.armCheck();
		this.emitWait();
	}
	private endWait(): void {
		if (this.checkTimer !== undefined)
			this.timers.clearTimeout(this.checkTimer);
		this.checkTimer = undefined;
		if (!this.waiting) return;
		this.waiting = false;
		this.emitWait();
	}
	/**
	 * ADR-0028: a repeating timer the owner approved on 2026-11-28 in ticket
	 * 680 ("asks again after another 5 minutes"), recorded in ADR-0149. A
	 * process held open by background work emits nothing that could be watched.
	 */
	private armCheck(): void {
		if (this.checkTimer !== undefined)
			this.timers.clearTimeout(this.checkTimer);
		this.checkTimer = this.timers.setTimeout(
			() => this.askWhetherDone(),
			BOT_DONE_CHECK_INTERVAL_MS,
		);
		(this.checkTimer as { unref?: () => void } | undefined)?.unref?.();
	}
	private askWhetherDone(): void {
		this.checkTimer = undefined;
		if (!this.waiting || this.expired || !this.active || this.closed) return;
		this.armCheck();
		// The agent cannot answer while the user is deciding.
		if (this.approvals.size > 0) return;
		this.checkNonce = randomBytes(8).toString('hex');
		this.unstartedChecks++;
		const text = doneCheck(
			this.checkNonce,
			this.claudeTasks.map((task) => ({
				...task,
				kind: this.credential.redact(task.kind),
				description: this.credential.redact(task.description),
			})),
			this.claudePendingWakeups,
		);
		this.releaseText();
		this.emit('done-check', this.credential.redact(text));
		this.write({
			type: 'user',
			message: { role: 'user', content: text },
			parent_tool_use_id: null,
			session_id: '',
		});
	}
	/**
	 * At most once, and only at a turn end that would close the session: never
	 * after a failure or a done answer, whose check already covers posting.
	 */
	private sendChatFollowUp(): boolean {
		if (
			this.driver !== 'claude-code-cli' ||
			this.chatFollowUpSent ||
			!this.chatFollowUp ||
			this.resultFailed ||
			this.claudeApprovalStreamClosed ||
			this.backgroundStopped ||
			this.expired ||
			!this.active ||
			this.closed ||
			this.done ||
			this.process.stdin.writableEnded
		)
			return false;
		let wanted = false;
		try {
			wanted = this.chatFollowUp();
		} catch {
			wanted = false;
		}
		if (!wanted) return false;
		this.chatFollowUpSent = true;
		this.unstartedFollowUps++;
		this.releaseText();
		this.emit('chat-follow-up', BOT_CHAT_FOLLOW_UP);
		this.write({
			type: 'user',
			message: { role: 'user', content: BOT_CHAT_FOLLOW_UP },
			parent_tool_use_id: null,
			session_id: '',
		});
		return true;
	}
	/** Nothing but the follow-up's own turn happened after the task ended well. */
	private followUpOnlyLeft(): boolean {
		return (
			this.chatFollowUpSent &&
			!this.resultFailed &&
			!this.backgroundStopped &&
			this.claudeTasks.length === 0 &&
			this.claudePendingWakeups === 0 &&
			this.unstartedChecks === 0
		);
	}
	/** The agent says its task is finished, so the execution now ends. */
	private acceptDone(): void {
		this.endWait();
		this.done = {
			failed: this.resultFailed || this.claudeApprovalStreamClosed,
		};
		this.emit('done-answer', 'done');
		this.rejectPermissions();
		// Bounds shutdown only. The host then ends the process group.
		this.doneTimer = this.timers.setTimeout(
			() => this.settleDone(),
			BOT_DONE_SHUTDOWN_MS,
		);
		(this.doneTimer as { unref?: () => void } | undefined)?.unref?.();
		this.stopTasks();
	}
	/** Subagents first, so that ending one of their commands cannot resume them. */
	private stopTasks(): void {
		if (this.closed || this.process.stdin.writableEnded) return;
		if (this.claudeTasks.length === 0) {
			this.closeInput();
			return;
		}
		const agentsFirst = [...this.claudeTasks].sort(
			(a, b) =>
				Number(b.kind === 'local_agent') - Number(a.kind === 'local_agent'),
		);
		for (const task of agentsFirst) {
			if (this.stopping.has(task.id)) continue;
			this.stopping.add(task.id);
			this.write({
				type: 'control_request',
				request_id: `stop-${++this.nextRequest}`,
				request: { subtype: 'stop_task', task_id: task.id },
			});
		}
	}
	private settleDone(): void {
		if (this.doneTimer !== undefined) this.timers.clearTimeout(this.doneTimer);
		this.doneTimer = undefined;
		if (this.backgroundStopped || this.done?.failed)
			this.reject(this.failure());
		else this.finish();
	}
	private respond(id: string, allow: boolean): void {
		const a = this.approvals.get(id);
		if (!a) return;
		this.approvals.delete(id);
		this.answered.add(id);
		if (this.answered.size > 256)
			this.answered.delete(this.answered.values().next().value!);
		this.write({
			type: 'control_response',
			response: {
				subtype: 'success',
				request_id: a.requestId,
				response: allow
					? { behavior: 'allow', updatedInput: a.input }
					: { behavior: 'deny', message: 'Denied by Terminay' },
			},
		});
		this.emit('permission-answered', id);
	}
	private rejectPermissions(): void {
		for (const id of this.approvals.keys()) this.respond(id, false);
	}
	private finish(): void {
		this.active = false;
		const turn = this.turn;
		this.turn = undefined;
		turn?.resolve();
	}
	private failure(): BotError {
		if (this.backgroundStopped) return new BotBackgroundStoppedError();
		// A closed approval stream after a done answer is not what failed it.
		const approvalLost = this.done ? false : this.claudeApprovalStreamClosed;
		return new BotError(
			'unavailable',
			approvalLost
				? 'Claude Code lost its approval channel before a tool could run.'
				: 'The native agent could not complete the request. See Runner output for details.',
		);
	}
	private fail(): void {
		this.endWait();
		// A broken pipe or frame while shutting down does not undo the answer.
		if (this.done) {
			this.settleDone();
			return;
		}
		// The task had ended well when the follow-up was sent; how the
		// follow-up turn ends (an error, a crash, a non-zero exit) does not
		// undo that (ADR-0163).
		if (this.followUpOnlyLeft()) {
			this.finish();
			return;
		}
		this.reject(this.failure());
		this.emit('failure');
	}
	private reject(error: BotError): void {
		const init = this.initialization;
		this.initialization = undefined;
		if (init) {
			clearTimeout(init.timer);
			init.reject(error);
		}
		const turn = this.turn;
		this.turn = undefined;
		turn?.reject(error);
		this.active = false;
	}
}
