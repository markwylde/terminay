import type {
	BotAgentContribution,
	BotAgentLaunch,
} from '@terminay/extension-api';
import type { BotSessionSnapshot, JsonValue } from '@terminay/protocol';
import { type BotAgentStream, type BotCredentialLease } from './credentials.js';
import {
	customEnvironment,
	customKeyEnvironmentName,
} from './customProvider.js';
import { BOT_KILL_DEADLINE_MS, type EngineDriver } from './engine.js';
import {
	BotNativeClient,
	type BotNativePurpose,
	type BotNativeTimers,
	nativeApiKeyLaunch,
	nativeArguments,
	nativeDefaultEnvironment,
} from './native.js';
import { BotError } from './store.js';

/** Read by the bot image's `terminay-tool-shell`. */
export const CREDENTIAL_VARIABLES = 'TERMINAY_CREDENTIAL_VARIABLES';

export interface BotAgentProcessOptions {
	readonly driver: EngineDriver;
	readonly botId: string;
	readonly sessionId: string;
	readonly snapshot: BotSessionSnapshot;
	readonly agent: BotAgentContribution;
	readonly credential: BotCredentialLease;
	readonly loadId: string | null;
	readonly sessionEnvironment?: Readonly<Record<string, string>>;
	readonly launch: (model: string | null) => Promise<BotAgentLaunch>;
	readonly spawn?: (
		command: readonly string[],
		environment: Readonly<Record<string, string>>,
	) => BotAgentStream;
	readonly onClient: (client: BotNativeClient) => void;
	/** Timers for the done check; tests inject a fake clock. */
	readonly timers?: BotNativeTimers;
	readonly released?: () => void;
	readonly mcpServers?: readonly JsonValue[];
	/** Container paths of the triggering message's images. */
	readonly images?: readonly string[];
	readonly cleanupRuntime?: () => Promise<void>;
	/**
	 * `remember`: no MCP servers, every tool off, Autonomous mode, and any
	 * permission request denied at once (ADR-0152). Defaults to `work`.
	 */
	readonly purpose?: BotNativePurpose;
	/** The model to launch with instead of the snapshot's (remember only). */
	readonly modelId?: string | null;
}
async function deadline<T>(
	promise: Promise<T>,
	ms: number,
): Promise<T | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<undefined>((resolve) => {
				timer = setTimeout(() => resolve(undefined), ms);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}
/** Ending an agent's process group was not confirmed. */
export class BotCleanupError extends Error {
	constructor(cause: unknown) {
		super(
			`agent process cleanup failed: ${cause instanceof Error ? cause.message : String(cause)}`,
			{ cause },
		);
		this.name = 'BotCleanupError';
	}
}
/** A lease is released only after the root supervisor confirms its group is empty. */
export class BotAgentProcess {
	private clientValue?: BotNativeClient;
	private closing?: Promise<void>;
	private closedProcess: Promise<void> = Promise.resolve();
	private released = false;
	private spawned = false;
	constructor(private readonly options: BotAgentProcessOptions) {}
	get client(): BotNativeClient {
		if (!this.clientValue)
			throw new BotError('unavailable', 'agent is not open');
		return this.clientValue;
	}
	async open(): Promise<BotNativeClient> {
		const o = this.options;
		const remember = o.purpose === 'remember';
		const model = o.modelId === undefined ? o.snapshot.modelId : o.modelId;
		const mode = remember ? 'autonomous' : o.snapshot.approvalMode;
		try {
			const launch = await o.launch(model);
			if (launch.args.length)
				throw new BotError(
					'validation',
					'Native bot launch arguments are host-owned; use the declared model',
				);
			const provider =
				o.snapshot.signIn.kind === 'custom' ? o.snapshot.signIn.baseUrl : null;
			const providerEnvironment =
				provider === null
					? {}
					: customEnvironment(o.agent.nativeDriver, provider, model ?? '');
			const publicEnvironment = {
				...o.agent.launchEnvironment,
				...launch.env,
				...o.sessionEnvironment,
				...providerEnvironment,
				[CREDENTIAL_VARIABLES]: [
					...(o.agent.credentialSecrets ?? []).map(
						(s) => s.environmentVariable,
					),
					...(provider === null
						? []
						: [customKeyEnvironmentName(o.agent.nativeDriver)]),
				].join(' '),
			};
			const environment: Record<string, string> = {
				...nativeDefaultEnvironment(o.agent.nativeDriver, o.purpose ?? 'work'),
				...publicEnvironment,
				...o.credential.environment,
			};
			// Pinned over the bot's own settings: the declared launch
			// environment, such as the tool-shell prefix, and the credential
			// variable names. Both are public; secrets stay in the environment.
			const pinnedEnvironment: Record<string, string> = {
				[CREDENTIAL_VARIABLES]: publicEnvironment[CREDENTIAL_VARIABLES],
			};
			// Session values (runtime sockets and tokens) and credentials are
			// never pinned: they would reach argv.
			const declared: Record<string, string> = {
				...o.agent.launchEnvironment,
				...launch.env,
				...providerEnvironment,
			};
			for (const [key, value] of Object.entries(declared))
				if (
					!(key in (o.sessionEnvironment ?? {})) &&
					!(key in (o.credential.environment ?? {}))
				)
					pinnedEnvironment[key] = value;
			const args = nativeArguments(
				o.agent.nativeDriver,
				model,
				mode,
				remember ? [] : (o.mcpServers ?? []),
				// Only a remember launch still runs `--bare` with an API key.
				nativeApiKeyLaunch(o.agent.nativeDriver, environment),
				o.agent.nativeDriver === 'codex-cli' && !remember
					? (o.images ?? [])
					: [],
				o.purpose ?? 'work',
				{
					environment: pinnedEnvironment,
					...(provider === null ? {} : { provider }),
					...(o.agent.nativeMemory
						? { nativeMemory: o.agent.nativeMemory.directory }
						: {}),
				},
				o.agent.modelSource === 'native-cli' && model === o.snapshot.modelId
					? (o.snapshot.reasoningEffort ?? undefined)
					: undefined,
			);
			const command = [
				'terminay-run',
				o.sessionId,
				'--',
				o.agent.nativeDriver === 'codex-cli' ? 'codex' : 'claude',
				...args,
			];
			const child = o.spawn
				? o.spawn(command, environment)
				: spawnBotAgent(
						o.driver,
						o.botId,
						command,
						o.credential.environment,
						publicEnvironment,
					);
			this.spawned = true;
			this.closedProcess = new Promise((resolve) => {
				child.once('close', () => resolve());
				child.once('error', () => resolve());
			});
			const client = new BotNativeClient(
				child,
				o.credential,
				o.agent.nativeDriver,
				mode,
				async () => {
					await o.driver.exec(
						`terminay-bot-${o.botId}`,
						['terminay-run', '--interrupt', o.sessionId],
						{ user: 'root', deadlineMs: 5000 },
					);
				},
				o.timers,
				o.purpose ?? 'work',
			);
			this.clientValue = client;
			o.onClient(client);
			await client.initialize();
			await client.open(null, model);
			return client;
		} catch (error) {
			await this.close('end').catch(() => undefined);
			throw error;
		}
	}
	close(reason: 'stop' | 'end' | 'suspend' | 'bot-stop'): Promise<void> {
		if (this.closing) return this.closing;
		this.closing = (async () => {
			const client = this.clientValue;
			if (reason === 'stop' && client)
				await deadline(
					client.cancel().catch(() => undefined),
					10_000,
				);
			try {
				await this.endProcess(reason !== 'stop');
			} catch (error) {
				// The relays are still closed; the agent's lease stays held
				// because its process group was not confirmed gone.
				await this.options.cleanupRuntime?.().catch(() => undefined);
				throw new BotCleanupError(error);
			}
			await this.options.cleanupRuntime?.();
			if (!this.released) {
				this.released = true;
				this.options.credential.release();
				this.options.released?.();
			}
		})();
		void this.closing.catch(() => {
			this.closing = undefined;
		});
		return this.closing;
	}
	private async endProcess(grace: boolean): Promise<void> {
		if (!this.spawned) return;
		const client = this.clientValue;
		client?.closeInput();
		if (grace) await deadline(this.closedProcess, 5000);
		// --kill implements the start-time/nonce rules, SIGTERM, the 5 s grace,
		// SIGKILL and confirmation. A nonzero exit never releases the lease.
		await this.options.driver.exec(
			`terminay-bot-${this.options.botId}`,
			['terminay-run', '--kill', this.options.sessionId],
			{ user: 'root', deadlineMs: BOT_KILL_DEADLINE_MS },
		);
		client?.dispose();
		this.clientValue = undefined;
		this.spawned = false;
	}
}
/** The pinned socket receives credentials only in the exec request body.
 * Extension launch settings apply only inside the container. */
export function spawnBotAgent(
	driver: EngineDriver,
	botId: string,
	command: readonly string[],
	environment: Readonly<Record<string, string>>,
	containerEnvironment: Readonly<Record<string, string>> = {},
): BotAgentStream {
	const names = Object.keys(environment);
	if (
		[...names, ...Object.keys(containerEnvironment)].some(
			(name) => !/^(?:[A-Z][A-Z0-9_]*)$/.test(name),
		)
	)
		throw new BotError('validation', 'invalid agent environment');
	if (
		names.some((name) =>
			/^(?:PATH|HOME|SHELL|ENV|BASH_ENV|IFS|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONHOME|RUBYOPT|PERL5OPT|LD_.*|DYLD_.*|DOCKER_.*|PODMAN_.*|CONTAINER_.*|TERMINAY_.*)$/.test(
				name,
			),
		)
	)
		throw new BotError(
			'validation',
			'credential variable is reserved for the container runtime',
		);
	return driver.execStream(`terminay-bot-${botId}`, command, {
		user: 'root',
		env: { ...containerEnvironment, ...environment },
		environmentNames: [
			...new Set([...Object.keys(containerEnvironment), ...names]),
		],
	}) as BotAgentStream;
}
