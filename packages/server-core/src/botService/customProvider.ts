/**
 * Custom Provider sign-in (ADR-0237): an Anthropic- or OpenAI-compatible
 * endpoint a bot's harness talks to with its own key.
 */
import { createHash } from 'node:crypto';
import { BOT_MODEL_ID_PATTERN } from '@terminay/extension-api';
import { BotError } from './store.js';

type Driver = 'codex-cli' | 'claude-code-cli';

/** The vault variable of the key for one address: another address has none. */
export function customKeyVariable(baseUrl: string): string {
	return `CUSTOM_PROVIDER_KEY_${createHash('sha256').update(baseUrl).digest('hex').toUpperCase()}`;
}
/** The variable the harness reads the key from. */
export function customKeyEnvironmentName(driver: Driver): string {
	return driver === 'claude-code-cli'
		? 'ANTHROPIC_AUTH_TOKEN'
		: 'CUSTOM_PROVIDER_API_KEY';
}
export function isBotCustomModelId(model: string): boolean {
	return Buffer.byteLength(model) <= 256 && BOT_MODEL_ID_PATTERN.test(model);
}
/** The non-secret environment a Custom Provider launch adds. */
export function customEnvironment(
	driver: Driver,
	baseUrl: string,
	model: string,
): Record<string, string> {
	if (driver !== 'claude-code-cli') return {};
	return {
		ANTHROPIC_BASE_URL: baseUrl,
		// The agent's own credentials never reach another provider.
		ANTHROPIC_API_KEY: '',
		CLAUDE_CODE_OAUTH_TOKEN: '',
		ANTHROPIC_DEFAULT_OPUS_MODEL: model,
		ANTHROPIC_DEFAULT_SONNET_MODEL: model,
		ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
		ANTHROPIC_SMALL_FAST_MODEL: model,
		CLAUDE_CODE_SUBAGENT_MODEL: model,
	};
}
/** The Codex overrides that point it at the provider. */
export function customCodexArguments(baseUrl: string): string[] {
	const provider = 'model_providers.terminay_custom';
	const key = customKeyEnvironmentName('codex-cli');
	return [
		'model_provider="terminay_custom"',
		`${provider}.name="Custom Provider"`,
		`${provider}.base_url=${JSON.stringify(baseUrl)}`,
		`${provider}.env_key="${key}"`,
		`${provider}.wire_api="responses"`,
		`${provider}.requires_openai_auth=false`,
		'cli_auth_credentials_store="ephemeral"',
		`shell_environment_policy.exclude=["CODEX_API_KEY","OPENAI_API_KEY","${key}"]`,
	].flatMap((value) => ['-c', value]);
}

export const BOT_CUSTOM_MODEL_LIMIT = 2000;
const BODY_LIMIT = 8 * 1024 * 1024;
export const BOT_CUSTOM_MODELS_TIMEOUT_MS = 20_000;
const unavailable = (message: string) => new BotError('unavailable', message);

/**
 * The models the provider lists. The key goes to this address only: a redirect
 * is refused. No failure carries the response body or the key.
 */
export async function listCustomModels(
	driver: Driver,
	baseUrl: string,
	key: string,
	signal: AbortSignal,
	timeoutMs = BOT_CUSTOM_MODELS_TIMEOUT_MS,
): Promise<{ id: string; displayName: string }[]> {
	const claude = driver === 'claude-code-cli';
	let body: unknown;
	try {
		const response = await fetch(
			claude ? `${baseUrl}/v1/models?limit=1000` : `${baseUrl}/models`,
			{
				headers: {
					authorization: `Bearer ${key}`,
					accept: 'application/json',
					...(claude ? { 'anthropic-version': '2023-06-01' } : {}),
				},
				redirect: 'error',
				signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
			},
		);
		if (!response.ok) {
			await response.body?.cancel().catch(() => undefined);
			throw unavailable(
				response.status === 401 || response.status === 403
					? `The provider refused the key (HTTP ${response.status}).`
					: `The provider did not list its models (HTTP ${response.status}).`,
			);
		}
		const chunks: Uint8Array[] = [];
		let size = 0;
		for await (const chunk of response.body ?? []) {
			size += chunk.byteLength;
			if (size > BODY_LIMIT)
				throw unavailable('The provider’s model list is too large to read.');
			chunks.push(chunk);
		}
		body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
	} catch (error) {
		if (error instanceof BotError) throw error;
		throw unavailable(
			'The models could not be read. Check the Base URL and that the provider is reachable from this server.',
		);
	}
	const data = (body as { data?: unknown } | null)?.data;
	if (!Array.isArray(data))
		throw unavailable('The provider’s answer was not a model list.');
	const models = new Map<string, string>();
	for (const entry of data) {
		if (models.size >= BOT_CUSTOM_MODEL_LIMIT) break;
		const model = entry as Record<string, unknown> | null;
		const id = model?.id;
		if (typeof id !== 'string' || !isBotCustomModelId(id)) continue;
		const name = model?.display_name ?? model?.name;
		models.set(id, typeof name === 'string' && name ? name.slice(0, 160) : id);
	}
	return [...models].map(([id, displayName]) => ({ id, displayName }));
}
