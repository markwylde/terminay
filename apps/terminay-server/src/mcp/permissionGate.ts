import {
	deniedMessage,
	type McpApprovalDetail,
	type McpApprovalService,
	type McpPermissionGroup,
} from '@terminay/server-core';
import {
	CONTROL_UNPROMPTED_OPERATIONS,
	type ControlError,
	type ControlOperation,
	type ControlRequestContext,
} from './controlEndpoint.js';
import type { ControlPermissionGate } from './dispatcher.js';

type ControlFailure = { readonly ok: false; readonly error: ControlError };

/** What a prompt shows about one request. */
export interface McpApprovalDescription {
	/** Detected agent name, or "An agent". */
	readonly agent: string;
	readonly terminalTitle: string;
	/** Completes "<agent> in <terminal> wants to …". */
	readonly summary: string;
	readonly details: readonly McpApprovalDetail[];
}

export interface McpPermissionGateOptions {
	readonly approvals: Pick<McpApprovalService, 'authorize' | 'effectivePolicy'>;
	/**
	 * Describe a request for its prompt. It may refuse a request that could
	 * never succeed (an invalid automation, say) so nobody is asked to approve
	 * it. Called only when the policy is `ask`.
	 */
	readonly describe: (request: {
		readonly op: ControlOperation;
		readonly group: McpPermissionGroup;
		readonly params: Readonly<Record<string, unknown>>;
		readonly context: ControlRequestContext;
	}) => Promise<McpApprovalDescription | ControlFailure>;
	/**
	 * How a chat caller is named in its prompt, e.g. "Pixel (Claude Code)".
	 * The agent chat service supplies it from its own record; absent, a chat
	 * is named "An agent".
	 */
	readonly chatAgentName?: (chatId: string) => string | undefined;
}

/** The server-side permission gate: stored policy, session grants, and
 * inline approvals. It never reads renderer state or caller-supplied claims. */
export function createMcpPermissionGate(
	options: McpPermissionGateOptions,
): ControlPermissionGate {
	return {
		async authorize(request) {
			const { context, group } = request;
			const policy = options.approvals.effectivePolicy(
				group,
				context.terminalSessionId,
			);
			if (policy === 'allow') return undefined;
			// Turning on a bot's Terminay MCP access is the user's standing
			// approval: Ask runs without a prompt, and only Never Allow still
			// refuses. A bot never creates an approval or a grant (ADR-0100).
			// An operation that only prepares another of its group is treated
			// the same way: the one it prepares is asked about (ADR-0213).
			if (context.bot !== undefined || CONTROL_UNPROMPTED_OPERATIONS.has(request.op))
				return policy === 'deny'
					? {
							ok: false,
							error: {
								code: 'permission_denied',
								message: deniedMessage(group),
							},
						}
					: undefined;
			let description: McpApprovalDescription | undefined;
			if (policy === 'ask') {
				// Nobody is asked to allow a request its handler would refuse.
				const invalid = request.validate?.();
				if (invalid !== undefined) return invalid;
				const described = await options.describe(request);
				if ('ok' in described) return described;
				description = described;
			}
			// The approval's own lifecycle bounds the wait, not the request timer.
			const resume = policy === 'ask' ? context.holdDeadline?.() : undefined;
			try {
				const chatId = context.chat?.chatId;
				// A chat has no terminal: its prompt names the chat, never a
				// terminal title the host might have guessed for the caller key.
				const agent =
					chatId === undefined
						? (description?.agent ?? 'An agent')
						: (options.chatAgentName?.(chatId) ?? 'An agent');
				const outcome = await options.approvals.authorize({
					terminalSessionId: context.terminalSessionId,
					...(chatId === undefined ? {} : { chatId }),
					projectId: context.projectId,
					operation: request.op,
					group,
					agent,
					terminalTitle:
						chatId === undefined
							? (description?.terminalTitle ?? 'a terminal')
							: '',
					summary: description?.summary ?? request.op,
					details: description?.details ?? [],
					signal: context.signal,
				});
				if (outcome.ok) return undefined;
				return {
					ok: false,
					error: { code: outcome.error.code, message: outcome.error.message },
				};
			} finally {
				resume?.();
			}
		},
	};
}
