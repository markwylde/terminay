import type { BotAgentContribution } from '@terminay/extension-api';
import {
	botCustomProviderUrl,
	botEnvironmentId,
	type JsonValue,
	BOT_CREDENTIAL_OPERATIONS as op,
} from '@terminay/protocol';
import type {
	CommandRequest,
	OperationRegistries,
	QueryRequest,
	RequestContext,
} from '../types.js';
import { canCopyChatGpt } from './codexLogin.js';
import { customKeyVariable, listCustomModels } from './customProvider.js';
import { BotError } from './store.js';
import {
	assertBotStreamAuthority,
	type BotStreamAuthority,
} from './streamAuthority.js';
import type { BotTokenService } from './tokens.js';
export interface BotCredentialProtocolHooks {
	readonly authority: (context: RequestContext) => BotStreamAuthority;
	readonly agent: (botId: string) => BotAgentContribution;
	readonly tokens: BotTokenService;
	/** The bot's saved Custom Provider, as the service records it. */
	readonly customProvider: {
		readonly driver: (botId: string) => 'codex-cli' | 'claude-code-cli';
		readonly url: (botId: string) => string | null;
		/** Sign the bot in with this address, or with null forget it. */
		readonly set: (botId: string, baseUrl: string | null) => void;
	};
	/** The other bots that run the same agent as this one. */
	readonly peers: (botId: string) => readonly string[];
	readonly changed?: (botId: string) => void;
	/** Whether the bot's own home holds a device sign-in. */
	readonly deviceSignedIn: (botId: string) => boolean;
	readonly deviceCopy: (
		source: string,
		botId: string,
		recheck: () => void,
		signal: AbortSignal,
	) => Promise<void>;
	/** Run the agent's sign-out in the container and forget the device sign-in. */
	readonly deviceSignOut: (botId: string) => Promise<void>;
}
/** Each harness takes another address layout and speaks another API. */
const CUSTOM_PROVIDER_FACTS = {
	'claude-code-cli': {
		example: 'https://openrouter.ai/api',
		api: 'Anthropic Messages API',
	},
	'codex-cli': {
		example: 'https://openrouter.ai/api/v1',
		api: 'OpenAI Responses API',
	},
} as const;
/** Secrets are accepted as binary command bodies; responses contain metadata
 * only. Token options and copy destinations are rechecked against manifests. */
export function createBotCredentialOperations(
	hooks: BotCredentialProtocolHooks,
): OperationRegistries {
	const payload = (request: QueryRequest | CommandRequest) => {
		assertBotStreamAuthority(hooks.authority(request.context));
		request.context.signal.throwIfAborted();
		const p = request.envelope.payload;
		if (!p || typeof p !== 'object' || Array.isArray(p))
			throw new TypeError('invalid credential payload');
		botEnvironmentId(p.botId);
		return p;
	};
	const secret = (p: Record<string, JsonValue>) => {
		const agent = hooks.agent(botEnvironmentId(p.botId));
		const found = agent.credentialSecrets?.find(
			(s) => s.environmentVariable === p.variable,
		);
		if (!found) throw new Error('undeclared bot credential');
		return found;
	};
	// Eligibility is metadata only. A device login is never a vault token.
	const deviceSources = (botId: string) =>
		canCopyChatGpt(hooks.agent(botId))
			? hooks
					.peers(botId)
					.filter((peer) => peer !== botId && hooks.deviceSignedIn(peer))
			: [];
	const custom = hooks.customProvider;
	/** The saved address whose key is in the vault, or null. */
	const saved = (botId: string): string | null => {
		const url = custom.url(botId);
		return url !== null &&
			hooks.tokens.configured(botId, customKeyVariable(url))
			? url
			: null;
	};
	/** Peers run the same agent, so their address has the same layout. */
	const providerPeers = (botId: string) =>
		hooks.peers(botId).filter((peer) => saved(peer) !== null);
	/** Record the provider, then delete the key it replaces. */
	const adopt = async (botId: string, url: string): Promise<void> => {
		const earlier = custom.url(botId);
		try {
			if (earlier !== null && earlier !== url)
				await hooks.tokens.remove(botId, customKeyVariable(earlier));
			custom.set(botId, url);
		} catch (error) {
			// A bot being deleted takes no provider, and keeps no new key.
			if (earlier !== url)
				await hooks.tokens.remove(botId, customKeyVariable(url));
			throw error;
		}
		hooks.changed?.(botId);
	};
	return {
		policies: Object.fromEntries(
			Object.values(op).map((name) => [name, { scope: 'write' as const }]),
		),
		queries: {
			[op.options]: async (request) => {
				const p = payload(request),
					agent = hooks.agent(botEnvironmentId(p.botId));
				return {
					device: agent.deviceSignIn
						? {
								label: agent.deviceSignIn.label,
								help: agent.deviceSignIn.help,
								signedIn: hooks.deviceSignedIn(p.botId as string),
								...(canCopyChatGpt(agent)
									? { copySources: deviceSources(p.botId as string) }
									: {}),
							}
						: null,
					custom: {
						...CUSTOM_PROVIDER_FACTS[custom.driver(p.botId as string)],
						baseUrl: saved(p.botId as string),
						copySources: providerPeers(p.botId as string),
					},
					tokensReadableByTools: true,
					redactionLimits: [
						'device-login',
						'rotated-token',
						'transformed-credential',
					],
					tokens: (agent.credentialSecrets ?? []).map((s) => ({
						variable: s.environmentVariable,
						kind: s.kind,
						label: s.label,
						help: s.help,
						configured: hooks.tokens.configured(
							p.botId as string,
							s.environmentVariable,
						),
						copySources: hooks
							.peers(p.botId as string)
							.filter((peer) =>
								hooks.tokens.configured(peer, s.environmentVariable),
							),
					})),
				};
			},
			[op.customModels]: async (request) => {
				const botId = botEnvironmentId(payload(request).botId);
				const url = saved(botId);
				if (url === null)
					throw new BotError(
						'validation',
						'Save the Custom Provider’s Base URL and API key first.',
					);
				const driver = custom.driver(botId);
				const lease = await hooks.tokens.acquire(botId, [
					{
						environmentVariable: customKeyVariable(url),
						kind: 'api-key',
						label: 'API key',
						help: '',
					},
				]);
				try {
					return {
						models: await lease.withEnvironment((env) =>
							listCustomModels(
								driver,
								url,
								env[customKeyVariable(url)]!,
								request.context.signal,
							),
						),
					};
				} finally {
					lease.release();
				}
			},
		},
		commands: {
			[op.customSave]: async (request) => {
				try {
					const p = payload(request),
						botId = botEnvironmentId(p.botId),
						url = botCustomProviderUrl(p.baseUrl);
					if (url === null)
						throw new BotError(
							'validation',
							'The Base URL must be an http or https address with no user name, password, ? or #.',
						);
					custom.driver(botId);
					await hooks.tokens.save(botId, customKeyVariable(url), request.body);
					await adopt(botId, url);
					return { result: null };
				} finally {
					request.body.fill(0);
				}
			},
			[op.customCopy]: async (request) => {
				const p = payload(request),
					botId = botEnvironmentId(p.botId),
					source = botEnvironmentId(p.sourceBotId);
				const url = saved(source);
				if (url === null || !hooks.peers(botId).includes(source))
					throw new BotError(
						'validation',
						'That bot has no saved Custom Provider to copy.',
					);
				await hooks.tokens.copy(source, botId, customKeyVariable(url));
				await adopt(botId, url);
				return { result: null };
			},
			[op.customRemove]: async (request) => {
				const botId = botEnvironmentId(payload(request).botId);
				const url = custom.url(botId);
				if (url !== null) {
					await hooks.tokens.remove(botId, customKeyVariable(url));
					custom.set(botId, null);
					hooks.changed?.(botId);
				}
				return { result: null };
			},
			[op.save]: async (request) => {
				try {
					const p = payload(request),
						s = secret(p);
					await hooks.tokens.save(
						botEnvironmentId(p.botId),
						s.environmentVariable,
						request.body,
					);
					hooks.changed?.(botEnvironmentId(p.botId));
					return { result: null };
				} finally {
					request.body.fill(0);
				}
			},
			[op.copy]: async (request) => {
				const p = payload(request),
					s = secret(p),
					source = botEnvironmentId(p.sourceBotId);
				const sourceAgent = hooks.agent(source);
				if (
					!sourceAgent.credentialSecrets?.some(
						(d) => d.environmentVariable === s.environmentVariable,
					)
				)
					throw new Error('source credential does not match');
				if (!hooks.tokens.configured(source, s.environmentVariable))
					throw new BotError(
						'validation',
						`That bot has no saved ${s.label} to copy.`,
					);
				await hooks.tokens.copy(
					source,
					botEnvironmentId(p.botId),
					s.environmentVariable,
				);
				hooks.changed?.(botEnvironmentId(p.botId));
				return { result: null };
			},
			[op.remove]: async (request) => {
				const p = payload(request),
					s = secret(p);
				await hooks.tokens.remove(
					botEnvironmentId(p.botId),
					s.environmentVariable,
				);
				hooks.changed?.(botEnvironmentId(p.botId));
				return { result: null };
			},
			[op.deviceCopy]: async (request) => {
				const p = payload(request);
				const botId = botEnvironmentId(p.botId);
				const source = botEnvironmentId(p.sourceBotId);
				const authority = hooks.authority(request.context);
				const check = () => {
					assertBotStreamAuthority(authority);
					request.context.signal.throwIfAborted();
					if (
						p.confirmed !== true ||
						!deviceSources(botId).includes(source) ||
						!canCopyChatGpt(hooks.agent(source))
					)
						throw new BotError(
							'validation',
							'Choose another Codex bot signed in with ChatGPT and confirm the copy.',
						);
				};
				check();
				await hooks.deviceCopy(
					source,
					botId,
					check,
					AbortSignal.any([authority.signal, request.context.signal]),
				);
				return { result: null };
			},
			[op.deviceSignOut]: async (request) => {
				const p = payload(request);
				if (!hooks.agent(botEnvironmentId(p.botId)).deviceSignIn)
					throw new BotError('validation', 'this agent has no device sign-in');
				await hooks.deviceSignOut(botEnvironmentId(p.botId));
				hooks.changed?.(botEnvironmentId(p.botId));
				return { result: null };
			},
		},
	};
}
