import {
	FEATURE_CAPABILITIES,
	TERMINAL_PATH_GRANT_READ_OPERATIONS,
} from '@terminay/protocol';
import { capabilityOf } from './capabilities.js';
import { refuseGrant } from './fileService/grantScope.js';
import type { CommandHandler, QueryHandler } from './types.js';

/** The features whose operations act on project files: files, Explorer
 * watches, Documentation, MDX, Git and language sessions. */
const FILE_CAPABILITIES: ReadonlySet<string> = new Set([
	FEATURE_CAPABILITIES.files,
	FEATURE_CAPABILITIES.git,
	FEATURE_CAPABILITIES.language,
]);

/** Whether an operation may carry a terminal-path read grant. */
export function acceptsTerminalPathGrant(operation: string): boolean {
	return TERMINAL_PATH_GRANT_READ_OPERATIONS.includes(operation);
}

/**
 * Refuse a terminal-path read grant on every file, Git and language operation
 * outside the read allow-list, before it runs (ADR-0160). Refusal is the
 * default, so an operation added later cannot read or write through a grant
 * until it is deliberately allowed. Adapters that accept a grant still check
 * it themselves.
 */
export function refuseTerminalPathGrants<
	T extends {
		readonly queries: ReadonlyMap<string, QueryHandler>;
		readonly commands: ReadonlyMap<string, CommandHandler>;
	},
>(registries: T): T {
	const guarded = (operation: string): boolean => {
		if (acceptsTerminalPathGrant(operation)) return false;
		const capability = capabilityOf(operation);
		return capability !== undefined && FILE_CAPABILITIES.has(capability);
	};
	const queries = new Map(
		[...registries.queries].map(
			([operation, handler]): [string, QueryHandler] =>
				guarded(operation)
					? [
							operation,
							(request) => {
								refuseGrant(request.envelope.payload);
								return handler(request);
							},
						]
					: [operation, handler],
		),
	);
	const commands = new Map(
		[...registries.commands].map(
			([operation, handler]): [string, CommandHandler] =>
				guarded(operation)
					? [
							operation,
							(request) => {
								refuseGrant(request.envelope.payload);
								return handler(request);
							},
						]
					: [operation, handler],
		),
	);
	return { ...registries, queries, commands };
}
