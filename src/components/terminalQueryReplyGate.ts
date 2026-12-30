import type { Terminal } from '@xterm/xterm';

type ParserWrite = (
	data: Uint8Array | string,
	promiseResult?: boolean,
) => undefined | Promise<boolean>;

/**
 * xterm's onData also emits keyboard, paste and focus input. Only gate
 * emissions during the synchronous parser call for the exact queued bytes.
 * InputHandler slices large writes inside this call. On async continuation
 * WriteBuffer calls parse again with the same original byte array.
 */
export function installTerminalQueryReplyGate(terminal: Terminal) {
	const handler = (
		terminal as unknown as {
			_core: { _inputHandler: { parse: ParserWrite } };
		}
	)._core._inputHandler;
	const parse = handler.parse.bind(handler);
	const permission = new WeakMap<Uint8Array, () => boolean>();
	let suppress = false;
	handler.parse = (data, promiseResult) => {
		const previous = suppress;
		suppress = typeof data === 'string' || permission.get(data)?.() !== true;
		try {
			return parse(data, promiseResult);
		} finally {
			suppress = previous;
		}
	};

	return {
		permit(bytes: Uint8Array, isCurrent: () => boolean) {
			permission.set(bytes, isCurrent);
		},
		suppressesReply: () => suppress,
	};
}
