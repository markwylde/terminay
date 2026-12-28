import type { BotAgentContribution } from '@terminay/extension-api';
import { botEnvironmentId } from '@terminay/protocol';
import { type EngineDriver, ownedResource } from './engine.js';
import { BotError } from './store.js';

/** This exception is specific to the built-in ChatGPT login (ADR-0244).
 * No extension may supply a path or a command for moving credentials. */
export function canCopyChatGpt(agent: BotAgentContribution): boolean {
	return (
		agent.id === 'com.terminay.builtin-agents/codex' &&
		agent.nativeDriver === 'codex-cli' &&
		!!agent.deviceSignIn
	);
}

type LoginCopy = {
	imageId: string;
	serverId: string;
	source: string;
	destination: string;
	recheck: () => void;
	signal: AbortSignal;
};

export async function copyCodexLogin(
	driver: EngineDriver,
	{ imageId, serverId, source, destination, recheck, signal }: LoginCopy,
): Promise<void> {
	const from = `terminay-bot-${botEnvironmentId(source)}-home`;
	const to = `terminay-bot-${botEnvironmentId(destination)}-home`;
	const [sourceHome, destinationHome] = await Promise.all([
		driver.inspect('volume', from),
		driver.inspect('volume', to),
	]);
	if (
		!imageId ||
		source === destination ||
		!sourceHome ||
		!ownedResource(sourceHome, serverId, source) ||
		!destinationHome ||
		!ownedResource(destinationHome, serverId, destination)
	)
		throw new BotError(
			'unavailable',
			'Check that both bots still have their own home on this server.',
		);
	recheck();
	signal.throwIfAborted();
	try {
		await driver.run(
			[
				'run',
				'--rm',
				'--read-only',
				'--pull',
				'never',
				'--network',
				'none',
				'--label',
				'terminay.role=helper',
				'--cap-drop',
				'ALL',
				'--user',
				'bot',
				'--pids-limit',
				'64',
				...(driver.details.pin.kind === 'podman' && driver.details.rootless
					? [
							'--userns',
							`keep-id:uid=${driver.details.botUid},gid=${driver.details.botGid}`,
						]
					: []),
				'--mount',
				`type=volume,source=${from},target=/source,readonly`,
				'--mount',
				`type=volume,source=${to},target=/home/bot`,
				'--entrypoint',
				'/usr/bin/python3',
				imageId,
				'-I',
				'/usr/local/lib/terminay/terminay-copy-codex-login.py',
			],
			{ signal, deadlineMs: 15_000, maxBytes: 1024 },
		);
	} catch {
		throw new BotError(
			'unavailable',
			'Could not copy the ChatGPT login. Check the other bot’s sign-in or sign in here.',
		);
	}
}
