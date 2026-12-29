import {
	BOT_MODEL_ID_PATTERN,
	EXTENSION_LIMITS,
} from '@terminay/extension-api';
import type { BotAgent, BotReasoningEffort } from '@terminay/protocol';
import { codexModelEntries } from '../aiService/cliProvider.js';
import { type EngineDriver, ownedResource } from './engine.js';
import { BOT_IMAGE } from './image.js';
import { acceptsNativeEffort, type BotNativeDriver } from './native.js';

export type BotCatalogModel = BotAgent['models']['value'][number];

function codexModels(output: string) {
	return codexModelEntries(output).map((model) => ({
		id: String(model.slug).trim(),
		label: model.display_name,
		efforts: Array.isArray(model.supported_reasoning_levels)
			? model.supported_reasoning_levels.map((level) => level?.effort)
			: [],
	}));
}

const initialize = {
	type: 'control_request',
	request_id: 'models',
	request: { subtype: 'initialize' },
};

function claudeModels(output: string) {
	for (const line of output.split('\n')) {
		if (!line.trim()) continue;
		const frame = JSON.parse(line);
		const result = frame?.response;
		if (
			frame?.type === 'control_response' &&
			result?.request_id === initialize.request_id &&
			result.subtype === 'success' &&
			Array.isArray(result.response?.models)
		)
			return result.response.models.map((m: Record<string, unknown>) => ({
				id: m?.value,
				label: m?.displayName,
				efforts:
					m?.supportsEffort === true && Array.isArray(m.supportedEffortLevels)
						? m.supportedEffortLevels
						: [],
			}));
	}
	return [];
}

/** Only compact choices may leave the driver. In particular, the raw Codex
 * catalog includes long model instructions and Claude's reply includes account
 * metadata. Never return either envelope or its parse errors. */
export function parseBotModels(
	driver: BotNativeDriver,
	output: string,
): BotCatalogModel[] {
	const choices =
		driver === 'codex-cli' ? codexModels(output) : claudeModels(output);
	const seen = new Set(['default']);
	const models: BotCatalogModel[] = [];
	for (const { id, label, efforts } of choices) {
		if (
			typeof id !== 'string' ||
			id.length > EXTENSION_LIMITS.agentModelLength ||
			!BOT_MODEL_ID_PATTERN.test(id) ||
			seen.has(id)
		)
			continue;
		const displayName =
			typeof label === 'string' &&
			label.trim() &&
			label.length <= EXTENSION_LIMITS.displayNameLength &&
			!/\p{Cc}/u.test(label)
				? label.trim()
				: id;
		if (displayName.length > EXTENSION_LIMITS.displayNameLength) continue;
		seen.add(id);
		const reasoningEfforts = new Set<BotReasoningEffort>();
		for (const effort of efforts) {
			if (acceptsNativeEffort(driver, effort)) reasoningEfforts.add(effort);
		}
		models.push({
			id,
			displayName,
			...(reasoningEfforts.size ? { reasoningEfforts: [...reasoningEfforts] } : {}),
		});
		if (models.length === EXTENSION_LIMITS.botModels) break;
	}
	return models;
}

// An offline catalog has no mounts, network, credentials or user settings.
// Its only inputs are the immutable image and CLI. Keep one successful
// read per CLI on this engine and share concurrent reads across Agent tabs.
const bundled = new WeakMap<
	EngineDriver,
	Map<BotNativeDriver, { imageId: string; models: Promise<BotCatalogModel[]> }>
>();

/** Ask only for metadata. No prompt, vault credentials, host process, or
 * project context. The inner timeout also ends an exec after socket loss. */
export async function nativeBotModels(
	engine: EngineDriver,
	driver: BotNativeDriver,
	serverId: string,
	deviceBotId?: string,
	signal?: AbortSignal,
): Promise<BotCatalogModel[]> {
	signal?.throwIfAborted();
	const codex = driver === 'codex-cli';
	const command = codex
		? ['codex', 'debug', 'models']
		: [
				'claude',
				'--print',
				'--input-format',
				'stream-json',
				'--output-format',
				'stream-json',
				'--verbose',
				'--no-session-persistence',
				'--setting-sources',
				'',
				'--strict-mcp-config',
				'--tools',
				'',
			];
	const options = {
		deadlineMs: 15_000,
		maxBytes: 8 * 1024 * 1024,
		...(signal ? { signal } : {}),
		...(codex ? {} : { input: `${JSON.stringify(initialize)}\n` }),
	};
	if (deviceBotId) {
		const name = `terminay-bot-${deviceBotId}`;
		const container = await engine.inspect('container', name);
		if (container && !ownedResource(container, serverId, deviceBotId))
			return [];
		if (container?.State?.Running && container.Id) {
			const output = await engine.exec(
				container.Id,
				// The login may have been copied since this bot last ran with
				// an API key. Use the device store even before its next session.
				[
					'timeout',
					'-k',
					'1',
					'12',
					...command,
					...(codex ? ['-c', 'cli_auth_credentials_store="file"'] : []),
				],
				{
					...options,
					user: 'bot',
					env: { HOME: '/home/bot' },
				},
			);
			return parseBotModels(driver, output);
		}
	}
	// No active device login: read the installed image's offline catalog in
	// an empty home. Neither a stopped bot nor a previously saved login is used.
	const image = await engine.inspect('image', BOT_IMAGE);
	if (!image?.Id) return [];
	signal?.throwIfAborted();
	let catalogs = bundled.get(engine);
	if (!catalogs) {
		catalogs = new Map();
		bundled.set(engine, catalogs);
	}
	const cached = catalogs.get(driver);
	if (cached?.imageId === image.Id) return cached.models;

	const models = engine
		.run(
			[
				'run',
				'--rm',
				'-i',
				'--pull',
				'never',
				'--network',
				'none',
				'--label',
				'terminay.role=helper',
				'--label',
				'terminay.purpose=model-catalog',
				'--user',
				'bot',
				'--env',
				'HOME=/home/bot',
				'--cap-drop',
				'ALL',
				'--entrypoint',
				'timeout',
				image.Id,
				'-k',
				'1',
				'12',
				...command,
				...(codex ? ['--bundled'] : []),
			],
			options,
		)
		.then((output) => parseBotModels(driver, output));
	const entry = { imageId: image.Id, models };
	catalogs.set(driver, entry);
	let available = false;
	try {
		const choices = await models;
		available = choices.length > 0;
		return choices;
	} finally {
		// Failures must allow Try again. A slow read for a replaced image
		// must never evict the replacement's catalog.
		if (!available && catalogs.get(driver) === entry) catalogs.delete(driver);
	}
}
