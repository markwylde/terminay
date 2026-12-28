import type { BotAgentRuntime } from '@terminay/extension-api';

export const BOT_AGENT_IDS = {
	claude: 'com.terminay.builtin-agents/claude-code',
	codex: 'com.terminay.builtin-agents/codex',
} as const;

/** Describes a native runtime only. Credentials injected into a bot belong to the
 * server; availability here never inspects the server account’s credentials. */
export function createBotAgent(
	_agent: keyof typeof BOT_AGENT_IDS,
): BotAgentRuntime {
	return {
		async models(signal) {
			signal.throwIfAborted();
			// modelSource delegates to the bot's installed CLI. The extension
			// has neither a fallback catalog nor access to the container.
			return [];
		},
		async status(signal) {
			signal.throwIfAborted();
			return { state: 'ready' };
		},
		async launch(_request, signal) {
			signal.throwIfAborted();
			return { args: [], env: {} };
		},
	};
}
